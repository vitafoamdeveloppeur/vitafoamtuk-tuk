/**
 * Migrations légères : appliquent le schéma complet (CREATE TABLE IF NOT EXISTS) à chaque démarrage.
 * Ajoutez ici les ALTER TABLE des versions suivantes (chacun protégé : sans erreur s'il est déjà appliqué).
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import pool from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCHEMA = path.resolve(__dirname, '../database/schema.sql')

const instructions = sql => sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n').split(/;\s*$/m).map(s => s.trim()).filter(Boolean)

const existe = async (conn, table, col, objet, nom) => (await conn.query(
  `SELECT 1 FROM information_schema.${table} WHERE table_schema = DATABASE() AND table_name = ? AND ${col} = ? LIMIT 1`, [objet, nom]))[0].length > 0
const ajouterColonne = async (conn, table, colonne, def) => {
  if (!await existe(conn, 'columns', 'column_name', table, colonne)) await conn.query(`ALTER TABLE ${table} ADD COLUMN ${colonne} ${def}`)
}
const ajouterContrainte = async (conn, table, nom, def) => {
  if (!await existe(conn, 'table_constraints', 'constraint_name', table, nom)) await conn.query(`ALTER TABLE ${table} ADD CONSTRAINT ${nom} ${def}`)
}

export async function migrate() {
  const conn = await pool.getConnection()
  try {
    for (const s of instructions(fs.readFileSync(SCHEMA, 'utf8'))) await conn.query(s)
    // v2 : validateur des ventes hors Odoo par agence
    await ajouterColonne(conn, 'agences', 'validateur_vente_id', 'INT UNSIGNED NULL AFTER odoo_nom')
    await ajouterContrainte(conn, 'agences', 'fk_agences_validateur', 'FOREIGN KEY (validateur_vente_id) REFERENCES utilisateurs(id) ON DELETE SET NULL')
    // photos de la CIN des conducteurs
    await ajouterColonne(conn, 'conducteurs', 'cin_recto', 'VARCHAR(200) NULL AFTER photo')
    await ajouterColonne(conn, 'conducteurs', 'cin_verso', 'VARCHAR(200) NULL AFTER cin_recto')
    // identifiant de connexion personnalisé des conducteurs
    await ajouterColonne(conn, 'conducteurs_acces', 'identifiant', 'VARCHAR(40) NULL UNIQUE AFTER conducteur_id')
    // archivage et suppression des logins
    await ajouterColonne(conn, 'utilisateurs', 'supprime_le', 'DATETIME NULL AFTER derniere_connexion_le')
    await ajouterColonne(conn, 'conducteurs_acces', 'archive_le', 'DATETIME NULL AFTER paiement_modifie_le')
    // journal des connexions : chaque session pointe vers sa ligne du journal
    await ajouterColonne(conn, 'sessions', 'connexion_id', 'INT UNSIGNED NULL')
    await ajouterColonne(conn, 'conducteurs_sessions', 'connexion_id', 'INT UNSIGNED NULL')
  } finally {
    conn.release()
  }
}
