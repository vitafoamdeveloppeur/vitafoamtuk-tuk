/**
 * Inscriptions faites par les conducteurs depuis /espace-conducteur.
 * Une inscription reste à part (aucun code, aucune apparition parmi les conducteurs) jusqu'à son approbation
 * par un super administrateur ou par un validateur désigné, dans la limite de ses agences.
 */
import { query, queryOne, execute, transaction, inList } from './db.js'
import { ApiError, regle, text, textOrNull, oneOf, now, afficherTelephone } from './util.js'
import { TYPES_VEHICULE } from './ref.js'
import { lireTelephone, lireImmatriculation, lireModePaiement, refuserDoublon, creerConducteur } from './conducteurs.js'
import { enregistrerImage, supprimerFichier } from './storage.js'
import { audit } from './journal.js'
import { envoyerModele } from './mail.js'
import * as P from './parametres.js'
import * as Perso from './perso.js'

export const IMAGES = { photo: 'photos', cin_recto: 'cin', cin_verso: 'cin' }
const DROIT = 'inscriptions.valider'

const nomDe = x => [x.nom, x.prenom].filter(Boolean).join(' ')

async function refuserEnAttente(v, id = 0) {
  const d = await queryOne(`SELECT id FROM inscriptions_conducteurs WHERE statut = 'en_attente' AND id <> ? AND (telephone = ? OR cin = ? OR immatriculation = ?) LIMIT 1`, [id, v.telephone, v.cin, v.immatriculation])
  if (d) throw regle('Une inscription est déjà en attente avec ce téléphone, ce N° CIN ou cette immatriculation.')
}

/** Dépose une inscription. hash : mot de passe choisi par le conducteur, déjà haché. */
export async function deposer(req, hash) {
  const b = req.body || {}
  const type = oneOf(b.type, TYPES_VEHICULE, 'Type de véhicule')
  const agence = await queryOne("SELECT id, nom FROM agences WHERE id = ? AND statut = 'active'", [Number(b.agence_id) || 0])
  if (!agence) throw regle('Choisissez votre agence.')
  const v = {
    type, agence_id: agence.id, nom: text(b.nom, 'Nom', { required: true, max: 100 }).toUpperCase(), prenom: textOrNull(b.prenom, 'Prénom', { max: 100 }),
    telephone: lireTelephone(b.telephone), cin: text(b.cin, 'N° CIN', { required: true, max: 20 }).replace(/\s+/g, ''),
    immatriculation: lireImmatriculation(b.immatriculation), ...lireModePaiement(b),
  }
  if (type === 'tuktuk' && !v.immatriculation) throw regle("L'immatriculation est obligatoire pour un tuk-tuk.")
  await Perso.controlerNatifs('conducteurs', b)
  await refuserDoublon(v, 0, false)
  await refuserEnAttente(v)
  const fichiers = {}
  try {
    for (const [col, dossier] of Object.entries(IMAGES)) fichiers[col] = b[col] ? enregistrerImage(b[col], dossier, `inscription-${col.replace('_', '-')}`) : null
    const ligne = { ...v, ...fichiers, password_hash: hash, created_at: now() }
    const cols = Object.keys(ligne)
    const { insertId } = await execute(`INSERT INTO inscriptions_conducteurs (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, Object.values(ligne))
    await audit(req, { id: null, nom: `Inscription ${nomDe(v)}`.slice(0, 150) }, 'inscription', 'inscriptions', insertId, `${TYPES_VEHICULE[type]}, ${agence.nom}`)
  } catch (e) {
    Object.values(fichiers).forEach(supprimerFichier)
    throw e
  }
  envoyerModele('inscription_a_valider', await emailsValidateurs(agence.id), { conducteur: nomDe(v), telephone: afficherTelephone(v.telephone), agence: agence.nom, vehicule: TYPES_VEHICULE[type] }).catch(e => console.error('[mail]', e.message))
}

async function emailsValidateurs(agenceId) {
  const ids = await P.validateursInscription()
  return (await query(`SELECT DISTINCT u.email FROM utilisateurs u LEFT JOIN agence_utilisateur au ON au.user_id = u.id
    WHERE u.actif = 1 AND (u.role = 'super-admin' OR (u.id IN (${inList(ids)}) AND (u.portee = 'toutes' OR au.agence_id = ?)))`, [...ids, agenceId])).map(u => u.email)
}

/** Dernière inscription non approuvée de ce téléphone (pour informer le conducteur à la connexion) */
export const parTelephone = telephone => queryOne("SELECT id, statut, motif, password_hash FROM inscriptions_conducteurs WHERE telephone = ? AND statut <> 'approuvee' ORDER BY id DESC LIMIT 1", [telephone])

export async function liste(user, statut) {
  const rows = await query(`SELECT i.id, i.type, i.nom, i.prenom, i.telephone, i.cin, i.immatriculation, i.mode_paiement, i.operateur_mobile, i.numero_mobile_money, i.statut, i.motif, i.created_at, i.traite_le, i.conducteur_id,
      i.photo IS NOT NULL AS photo, i.cin_recto IS NOT NULL AS cin_recto, i.cin_verso IS NOT NULL AS cin_verso, a.nom AS agence, u.nom AS traite_par_nom, c.code
    FROM inscriptions_conducteurs i JOIN agences a ON a.id = i.agence_id LEFT JOIN utilisateurs u ON u.id = i.traite_par LEFT JOIN conducteurs c ON c.id = i.conducteur_id
    WHERE i.statut = ? AND i.agence_id IN (${inList(user.agenceIds)}) ORDER BY i.id ${statut === 'en_attente' ? 'ASC' : 'DESC'} LIMIT 200`, [statut, ...user.agenceIds])
  return rows.map(r => ({ ...r, photo: !!r.photo, cin_recto: !!r.cin_recto, cin_verso: !!r.cin_verso }))
}

export async function charger(id, user, conn) {
  const i = await queryOne(`SELECT * FROM inscriptions_conducteurs WHERE id = ?${conn ? ' FOR UPDATE' : ''}`, [id], conn)
  if (!i) throw new ApiError(404, 'Inscription introuvable.')
  if (!user.agenceIds.includes(i.agence_id) || !user.droits.includes(DROIT)) throw new ApiError(403, "Vous n'avez pas accès à cette inscription.")
  return i
}
function enAttente(i) { if (i.statut !== 'en_attente') throw regle('Cette inscription a déjà été traitée.') }

/** Crée le conducteur, avec son code partenaire et son login (le mot de passe qu'il a choisi) */
export async function approuver(req, id, user) {
  const c = await transaction(async conn => {
    const i = await charger(id, user, conn)
    enAttente(i)
    await refuserDoublon(i)
    const cree = await creerConducteur(conn, i, user.id)
    await execute('INSERT INTO conducteurs_acces (conducteur_id, password_hash, actif, provisoire, created_at) VALUES (?, ?, 1, 0, ?)', [cree.id, i.password_hash, now()], conn)
    await execute("UPDATE inscriptions_conducteurs SET statut = 'approuvee', password_hash = NULL, conducteur_id = ?, traite_par = ?, traite_le = ? WHERE id = ?", [cree.id, user.id, now(), i.id], conn)
    return cree
  })
  await audit(req, user, 'approuver', 'inscriptions', id, c.code)
  return c
}

/** Refuse et efface les photos : seul le motif est gardé pour le conducteur */
export async function refuser(req, id, motifSaisi, user) {
  const motif = text(motifSaisi, 'Motif du refus', { required: true, max: 250 })
  const i = await transaction(async conn => {
    const x = await charger(id, user, conn)
    enAttente(x)
    await execute("UPDATE inscriptions_conducteurs SET statut = 'refusee', motif = ?, photo = NULL, cin_recto = NULL, cin_verso = NULL, traite_par = ?, traite_le = ? WHERE id = ?", [motif, user.id, now(), x.id], conn)
    return x
  })
  for (const col of Object.keys(IMAGES)) supprimerFichier(i[col])
  await audit(req, user, 'refuser', 'inscriptions', id, `${nomDe(i)} : ${motif}`)
}
