/** Contrôles communs à la fiche conducteur (personnel) et au profil modifié par le conducteur lui-même */
import { queryOne, execute } from './db.js'
import { regle, oneOf, normaliserTelephone, now } from './util.js'
import { MODES_PAIEMENT_CONDUCTEUR, OPERATEURS, TYPES_VEHICULE } from './ref.js'
import { codeConducteur } from './numerotation.js'
import { evenement } from './journal.js'

export function lireTelephone(v) {
  const t = normaliserTelephone(v)
  if (!t) throw regle('Numéro de téléphone invalide (ex. 034 12 345 67).')
  return t
}

export const lireImmatriculation = v => (v ? String(v).trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 30) || null : null)

export function lireModePaiement(b) {
  const mode = oneOf(b.mode_paiement || 'especes', MODES_PAIEMENT_CONDUCTEUR, 'Mode de paiement')
  if (mode !== 'mobile_money') return { mode_paiement: mode, operateur_mobile: null, numero_mobile_money: null }
  const operateur = oneOf(b.operateur_mobile, OPERATEURS, 'Opérateur Mobile Money')
  const numero = normaliserTelephone(b.numero_mobile_money)
  if (!numero) throw regle('Numéro Mobile Money invalide.')
  return { mode_paiement: mode, operateur_mobile: operateur, numero_mobile_money: numero }
}

/** Conducteur déjà inscrit avec ce téléphone, ce CIN ou cette immatriculation. avecCode : réservé au personnel. */
export async function refuserDoublon({ telephone, cin, immatriculation }, id = 0, avecCode = true) {
  for (const [col, val, label] of [['telephone', telephone, 'ce téléphone'], ['cin', cin, 'ce N° CIN'], ['immatriculation', immatriculation, 'cette immatriculation']]) {
    if (!val) continue
    const d = await queryOne(`SELECT code FROM conducteurs WHERE ${col} = ? AND id <> ?`, [val, id])
    if (d) throw regle(avecCode ? `Doublon : ${label} est déjà celui de ${d.code}.` : `Doublon : ${label} est déjà utilisé par un autre partenaire. Adressez-vous à votre agence.`)
  }
}

/** Crée un conducteur actif et lui attribue son code partenaire. v : valeurs déjà contrôlées. À appeler dans une transaction. */
export async function creerConducteur(conn, v, userId) {
  const agence = await queryOne('SELECT * FROM agences WHERE id = ? FOR UPDATE', [v.agence_id], conn)
  const { code, numero } = await codeConducteur(conn, agence, v.type)
  const { insertId: id } = await execute(`INSERT INTO conducteurs (code, numero, type, agence_id, nom, prenom, telephone, cin, immatriculation, photo, cin_recto, cin_verso, mode_paiement, operateur_mobile,
    numero_mobile_money, statut, cree_par, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'actif', ?, ?)`,
  [code, numero, v.type, v.agence_id, v.nom, v.prenom, v.telephone, v.cin, v.immatriculation, v.photo, v.cin_recto, v.cin_verso, v.mode_paiement, v.operateur_mobile, v.numero_mobile_money, userId, now()], conn)
  await evenement('conducteur', 'inscription', `Inscription de ${code} ${[v.nom, v.prenom].filter(Boolean).join(' ')} (${TYPES_VEHICULE[v.type]})`, { agence_id: v.agence_id, conducteur_id: id, user_id: userId }, null, conn)
  return { id, code }
}
