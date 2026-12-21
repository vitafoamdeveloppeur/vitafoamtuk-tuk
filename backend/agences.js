/**
 * Agences : enregistrement (avec plusieurs responsables et plusieurs validateurs des ventes) et suppression.
 *
 * - Responsables : affichés sur l'agence (aucun droit en plus : les droits viennent du rôle).
 * - Validateurs des ventes : chacun peut valider ou refuser les achats déclarés pour l'agence ; tous reçoivent l'e-mail.
 *   Un super administrateur peut toujours valider.
 * Les personnes choisies sont aussi rattachées à l'agence (elles voient ses données).
 *
 * Suppression (super administrateur seulement) : seulement une agence vide. Dès qu'elle a des conducteurs, clients,
 * visites, ventes, commissions, paiements, comptes-rendus ou inscriptions, on la ferme (statut « Fermée ») à la place,
 * pour garder l'historique.
 */
import { query, queryOne, execute, transaction, scalar, inList } from './db.js'
import { ApiError, regle, text, textOrNull, normaliserTelephone } from './util.js'
import { audit } from './journal.js'

/** Champs de base d'une agence, contrôlés */
export function lireChamps(b) {
  const code = text(b.code, 'Code', { required: true, max: 3 }).toUpperCase()
  if (!/^[A-Z0-9]{3}$/.test(code)) throw regle('Le code agence fait exactement 3 lettres ou chiffres (ex. TNR).')
  const tel = b.telephone ? normaliserTelephone(b.telephone) : null
  if (b.telephone && !tel) throw regle('Téléphone invalide.')
  return {
    nom: text(b.nom, 'Nom', { required: true, max: 150 }), code, ville: textOrNull(b.ville, 'Ville', { max: 100 }), adresse: textOrNull(b.adresse, 'Adresse', { max: 200 }),
    telephone: tel, horaires: textOrNull(b.horaires, 'Horaires', { max: 150 }), statut: b.statut === 'fermee' ? 'fermee' : 'active', odoo_nom: textOrNull(b.odoo_nom, 'Nom Odoo', { max: 150 }),
  }
}

/** Liste d'utilisateurs actifs choisis (ids) ; accepte aussi l'ancien champ unique (responsable_id, validateur_vente_id) */
export async function lirePersonnes(liste, ancien, libelle) {
  const brut = Array.isArray(liste) ? liste : ancien ? [ancien] : []
  const ids = [...new Set(brut.map(Number).filter(n => Number.isInteger(n) && n > 0))]
  if (ids.length > 20) throw regle(`${libelle} : 20 personnes au maximum.`)
  if (!ids.length) return []
  const ok = await query(`SELECT id FROM utilisateurs WHERE id IN (${inList(ids)}) AND actif = 1 AND supprime_le IS NULL`, ids)
  if (ok.length !== ids.length) throw regle(`${libelle} : une des personnes choisies n’existe plus ou est archivée.`)
  return ids
}

/** Remplace les responsables et validateurs de l'agence, et les rattache à l'agence */
export async function enregistrerPersonnes(agenceId, responsables, validateurs, conn) {
  await execute('DELETE FROM agence_responsables WHERE agence_id = ?', [agenceId], conn)
  await execute('DELETE FROM agence_validateurs WHERE agence_id = ?', [agenceId], conn)
  for (const id of responsables) await execute('INSERT INTO agence_responsables (agence_id, user_id) VALUES (?, ?)', [agenceId, id], conn)
  for (const id of validateurs) await execute('INSERT INTO agence_validateurs (agence_id, user_id) VALUES (?, ?)', [agenceId, id], conn)
  for (const id of new Set([...responsables, ...validateurs])) await execute('INSERT IGNORE INTO agence_utilisateur (agence_id, user_id) VALUES (?, ?)', [agenceId, id], conn)
}

/** Responsables et validateurs (actifs) de plusieurs agences : { responsables: {agenceId: [..]}, validateurs: {agenceId: [..]} } */
export async function personnes(agenceIds) {
  const res = { responsables: {}, validateurs: {} }
  if (!agenceIds.length) return res
  for (const [cle, table] of [['responsables', 'agence_responsables'], ['validateurs', 'agence_validateurs']]) {
    const rows = await query(`SELECT x.agence_id, u.id, u.nom, u.email FROM ${table} x JOIN utilisateurs u ON u.id = x.user_id
      WHERE x.agence_id IN (${inList(agenceIds)}) AND u.actif = 1 AND u.supprime_le IS NULL ORDER BY u.nom`, agenceIds)
    for (const r of rows) (res[cle][r.agence_id] ||= []).push({ id: r.id, nom: r.nom, email: r.email })
  }
  return res
}

/** Validateurs actifs des ventes d'une agence */
export const validateurs = (agenceId, conn) => query(`SELECT u.id, u.nom, u.email FROM agence_validateurs x JOIN utilisateurs u ON u.id = x.user_id
  WHERE x.agence_id = ? AND u.actif = 1 AND u.supprime_le IS NULL ORDER BY u.nom`, [agenceId], conn)

// ---------------------------------------------------------------- suppression
const LIENS = [
  ['conducteurs', 'conducteur(s)'], ['clients', 'client(s)'], ['fiches_suivi', 'visite(s)'], ['ventes', 'vente(s)'], ['commissions', 'commission(s)'],
  ['paiements', 'paiement(s)'], ['comptes_rendus', 'compte(s)-rendu(s)'], ['inscriptions_conducteurs', 'inscription(s) de conducteur'], ['pages_enregistrements', 'fiche(s) de pages ajoutées'],
]

export async function apercuSuppression(id, user) {
  if (user?.role !== 'super-admin') throw new ApiError(403, 'Seul un super administrateur peut supprimer une agence.')
  const a = await queryOne('SELECT id, nom, code FROM agences WHERE id = ?', [id])
  if (!a) throw new ApiError(404, 'Agence introuvable.')
  const liens = []
  for (const [table, libelle] of LIENS) {
    const n = Number(await scalar(`SELECT COUNT(*) FROM ${table} WHERE agence_id = ?`, [id]))
    if (n) liens.push(`${n} ${libelle}`)
  }
  const utilisateurs = Number(await scalar('SELECT COUNT(*) FROM agence_utilisateur WHERE agence_id = ?', [id]))
  return {
    nom: `${a.nom} (${a.code})`, utilisateurs,
    bloque: liens.length ? `Cette agence a encore ${liens.join(', ')} : elle ne peut pas être supprimée sans perdre leur historique. Fermez-la plutôt (Modifier › Statut : Fermée).` : null,
  }
}

export async function supprimer(req, user, id) {
  const a = await apercuSuppression(id, user)
  if (a.bloque) throw regle(a.bloque)
  await transaction(async conn => {
    // rattachements des utilisateurs, responsables, validateurs : ON DELETE CASCADE ; alertes : agence remise à vide
    await execute('DELETE v FROM champs_valeurs v JOIN champs_perso c ON c.id = v.champ_id WHERE c.entite = ? AND v.objet_id = ?', ['agences', id], conn)
    await execute('DELETE FROM agences WHERE id = ?', [id], conn)
  })
  await audit(req, user, 'supprimer', 'agences', id, `${a.nom}${a.utilisateurs ? ` : ${a.utilisateurs} utilisateur(s) détaché(s)` : ''}`)
  return { ok: true }
}
