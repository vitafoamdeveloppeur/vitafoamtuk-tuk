/**
 * Espace des conducteurs (/api/espace-conducteur) : consultation, profil, demande de paiement.
 *
 * Connexion indépendante de celle du personnel (autre table, autre cookie) : une session de conducteur n'ouvre
 * aucune autre route. Chaque requête ne lit que les données de req.conducteur ; aucune n'accepte l'id d'un conducteur.
 * Les ventes (documents, montants) n'y figurent pas et rien ne permet de modifier un client, une visite ou une commission.
 */
import express from 'express'
import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import { query, queryOne, execute, scalar } from './db.js'
import { ApiError, regle, text, textOrNull, recordId, now, nowSeconds, normaliserTelephone, afficherTelephone } from './util.js'
import { REFERENTIELS, MODES_PAIEMENT_CONDUCTEUR, OPERATEURS } from './ref.js'
import { assertNotLimited, registerAttempt, clearAttempts, hashPassword } from './auth.js'
import { lireTelephone, lireImmatriculation, lireModePaiement, refuserDoublon } from './conducteurs.js'
import { evenement, audit } from './journal.js'
import { enregistrerImage, envoyerFichier } from './storage.js'
import * as P from './parametres.js'
import * as Perso from './perso.js'
import * as Inscriptions from './inscriptions.js'
import * as Demandes from './demandes.js'
import * as Connexions from './connexions.js'
import * as Docs from './documents.js'
import { apercu } from './paiements.js'

const COOKIE = 'tuktuk_conducteur'
const CHEMIN = '/api/espace-conducteur'
const MDP_MIN = 8
const PAGE = 30
const sha256 = v => crypto.createHash('sha256').update(v).digest('base64url')
const HASH_LEURRE = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12)
const qui = c => ({ id: null, nom: `Conducteur ${c.code}` })

// ---------------------------------------------------------------- accès ouvert par l'agence
/** Mot de passe provisoire facile à dicter : sans 0/O, 1/I/L */
function motDePasseProvisoire() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 8 }, () => A[crypto.randomInt(A.length)]).join('')
}

/** Identifiant choisi par l'agence, en majuscules. Il ne peut pas être confondu avec un code partenaire ou un téléphone. */
async function lireIdentifiant(v, c) {
  const x = text(v, 'Identifiant', { max: 40 }).toUpperCase()
  if (!x || x === c.code) return null
  if (!/^[A-Z0-9][A-Z0-9._@-]{2,39}$/.test(x)) throw regle('Identifiant : 3 à 40 caractères, lettres sans accent, chiffres, point, tiret ou @, sans espace.')
  if (normaliserTelephone(x) || /^(TT|CP)-/.test(x)) throw regle('Cet identifiant ressemble à un téléphone ou à un code partenaire : choisissez-en un autre. Le code et le téléphone du conducteur fonctionnent déjà.')
  if (await queryOne('SELECT conducteur_id FROM conducteurs_acces WHERE identifiant = ? AND conducteur_id <> ?', [x, c.id])) throw regle('Cet identifiant est déjà pris.')
  return x
}
async function ecrireIdentifiant(c, x) {
  try { await execute('UPDATE conducteurs_acces SET identifiant = ? WHERE conducteur_id = ?', [x, c.id]) } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw regle('Cet identifiant est déjà pris.')
    throw e
  }
}

/** Ouvre l'accès ou renouvelle le mot de passe (automatique si aucun n'est choisi). Toujours provisoire : le conducteur le change. */
export async function ouvrirAcces(req, c, user) {
  if (c.statut === 'radie') throw regle('Ce conducteur est radié : son espace ne peut pas être ouvert.')
  const b = req.body || {}
  const ident = b.identifiant === undefined ? (await etatAcces(c.id)).identifiant : await lireIdentifiant(b.identifiant, c)
  const mdp = b.motDePasse ? lireNouveauMotDePasse(b.motDePasse, { ...c, identifiant: ident }) : motDePasseProvisoire()
  await execute(`INSERT INTO conducteurs_acces (conducteur_id, password_hash, actif, provisoire, created_at) VALUES (?, ?, 1, 1, ?)
    ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), actif = 1, provisoire = 1, archive_le = NULL`, [c.id, await hashPassword(mdp), now()])
  await ecrireIdentifiant(c, ident)
  await Connexions.terminerSessions('conducteurs_sessions', 'conducteur_id', c.id, 'Nouveau mot de passe donné par l’agence')
  await execute('DELETE FROM conducteurs_sessions WHERE conducteur_id = ?', [c.id])
  await clearAttempts(`conducteur:${c.id}`)
  await audit(req, user, 'acces_conducteur', 'conducteurs', c.id, `${c.code} : accès ouvert, mot de passe provisoire créé`)
  return { motDePasse: mdp, identifiant: ident || c.code }
}

/** Change l'identifiant seul : mot de passe et appareils connectés sont conservés */
export async function modifierIdentifiant(req, c, user) {
  const avant = await etatAcces(c.id)
  if (!avant.actif) throw regle("Créez d'abord le login de ce conducteur.")
  const ident = await lireIdentifiant(req.body?.identifiant, c)
  await ecrireIdentifiant(c, ident)
  await audit(req, user, 'acces_conducteur', 'conducteurs', c.id, `${c.code} : identifiant ${avant.identifiant || c.code} → ${ident || c.code}`)
  return { identifiant: ident || c.code }
}

/** Archiver : connexion impossible, identifiant et mot de passe gardés pour réactiver le login tel quel */
export async function archiverAcces(req, c, user) {
  if (!(await etatAcces(c.id)).actif) throw regle("Ce conducteur n'a pas de login actif.")
  await execute('UPDATE conducteurs_acces SET actif = 0, archive_le = ? WHERE conducteur_id = ?', [now(), c.id])
  await Connexions.terminerSessions('conducteurs_sessions', 'conducteur_id', c.id, 'Login archivé')
  await execute('DELETE FROM conducteurs_sessions WHERE conducteur_id = ?', [c.id])
  await audit(req, user, 'archiver', 'conducteurs', c.id, `${c.code} : login archivé`)
  return { ok: true }
}

/** Réactiver un login archivé, avec le même identifiant et le même mot de passe */
export async function activerAcces(req, c, user) {
  if (c.statut === 'radie') throw regle('Ce conducteur est radié : son login ne peut pas être réactivé.')
  const a = await queryOne('SELECT actif, archive_le, password_hash FROM conducteurs_acces WHERE conducteur_id = ?', [c.id])
  if (!a?.archive_le || a.actif) throw regle("Ce login n'est pas archivé.")
  if (!a.password_hash) throw regle('Ce login n’a plus de mot de passe : créez-en un nouveau.')
  await execute('UPDATE conducteurs_acces SET actif = 1, archive_le = NULL WHERE conducteur_id = ?', [c.id])
  await clearAttempts(`conducteur:${c.id}`)
  await audit(req, user, 'activer', 'conducteurs', c.id, `${c.code} : login réactivé`)
  return { ok: true }
}

/** Supprimer le login : identifiant libéré, appareils déconnectés. La fiche du conducteur et ses gains ne changent pas. */
export async function supprimerAcces(req, c, user) {
  await Connexions.terminerSessions('conducteurs_sessions', 'conducteur_id', c.id, 'Login supprimé')
  await execute('DELETE FROM conducteurs_sessions WHERE conducteur_id = ?', [c.id])
  const r = await execute('DELETE FROM conducteurs_acces WHERE conducteur_id = ?', [c.id])
  if (!r.affectedRows) throw regle("Ce conducteur n'a pas de login.")
  await audit(req, user, 'supprimer', 'conducteurs', c.id, `${c.code} : login supprimé`)
  return { ok: true }
}

export async function etatAcces(conducteurId) {
  const a = await queryOne('SELECT actif, archive_le, identifiant, provisoire, derniere_connexion_le, paiement_modifie_le FROM conducteurs_acces WHERE conducteur_id = ?', [conducteurId])
  return { actif: !!a?.actif, archive: !a?.actif && !!a?.archive_le, identifiant: a?.identifiant || null, provisoire: !!a?.provisoire, derniere_connexion_le: a?.derniere_connexion_le || null, paiement_modifie_le: a?.paiement_modifie_le || null }
}

// ---------------------------------------------------------------- session
const COLONNES = `c.id, c.code, c.type, c.nom, c.prenom, c.telephone, c.cin, c.immatriculation, c.photo, c.mode_paiement, c.operateur_mobile, c.numero_mobile_money,
  c.statut, c.commissions_bloquees, c.charte_signee_le, c.created_at, c.updated_at, c.agence_id, a.nom AS agence, a.telephone AS agence_telephone, ac.identifiant, ac.provisoire, ac.password_hash`
const JOINTURES = 'FROM conducteurs c JOIN agences a ON a.id = c.agence_id JOIN conducteurs_acces ac ON ac.conducteur_id = c.id AND ac.actif = 1'

function optionsCookie(req, maxAge) {
  const f = process.env.COOKIE_SECURE
  return { httpOnly: true, secure: f === 'true' ? true : f === 'false' ? false : req.secure, sameSite: 'lax', path: CHEMIN, ...(maxAge ? { maxAge } : {}) }
}

async function ouvert() {
  if (!(await P.get('espace_conducteur_actif'))) throw new ApiError(403, "L'espace conducteur est fermé pour le moment. Adressez-vous à votre agence.")
}

async function connecte(req) {
  const token = req.cookies?.[COOKIE]
  if (!token) return null
  const c = await queryOne(`SELECT ${COLONNES} ${JOINTURES} JOIN conducteurs_sessions s ON s.conducteur_id = c.id WHERE s.token_hash = ? AND s.expires_at > ?`, [sha256(token), nowSeconds()])
  return c && c.statut !== 'radie' ? c : null
}

const r = express.Router()
const route = h => (req, res, next) => Promise.resolve(h(req, res)).then(x => { if (x !== undefined && !res.headersSent) res.json(x) }).catch(next)
/** Route d'un conducteur connecté. provisoire : accessible avant le choix d'un mot de passe personnel. */
const moi = (h, { provisoire = false } = {}) => route(async (req, res) => {
  await ouvert()
  const c = await connecte(req)
  if (!c) throw new ApiError(401, 'Session expirée. Connectez-vous à nouveau.')
  if (c.provisoire && !provisoire) throw new ApiError(403, 'Choisissez d’abord votre mot de passe.')
  return h(req, res, c)
})

async function verifierMotDePasse(c, saisi) {
  await assertNotLimited(`conducteur:${c.id}`, 10, 900)
  if (await bcrypt.compare(String(saisi || '').slice(0, 72), c.password_hash)) return
  await registerAttempt(`conducteur:${c.id}`, 900)
  throw new ApiError(422, saisi ? 'Mot de passe incorrect.' : 'Indiquez votre mot de passe pour confirmer.')
}

function lireNouveauMotDePasse(v, { code = '', telephone = '', identifiant = '' }) {
  const mdp = String(v || '')
  if (mdp.length < MDP_MIN || mdp.length > 72) throw regle(`Le mot de passe doit contenir au moins ${MDP_MIN} caractères.`)
  if ([code, identifiant, telephone.slice(1), `0${telephone.slice(4)}`].includes(mdp.toUpperCase().replace(/\s/g, ''))) throw regle('Le mot de passe ne peut pas être le code, l’identifiant ou le téléphone.')
  return mdp
}

// ---------------------------------------------------------------- inscription (sans session)
async function inscriptionOuverte() {
  await ouvert()
  if (!(await P.get('inscription_ouverte'))) throw new ApiError(403, 'Les inscriptions sont fermées pour le moment. Adressez-vous à votre agence.')
}
r.get('/inscription', route(async () => {
  await inscriptionOuverte()
  return {
    agences: await query("SELECT id, nom, ville FROM agences WHERE statut = 'active' ORDER BY nom"), champs: await Perso.reglagesNatifs('conducteurs'),
    ref: Object.fromEntries(['TYPES_VEHICULE', 'MODES_PAIEMENT_CONDUCTEUR', 'OPERATEURS'].map(k => [k, REFERENTIELS[k]])),
  }
}))
r.post('/inscription', route(async (req, res) => {
  await inscriptionOuverte()
  const cle = `inscription-ip:${req.ip || '?'}`
  await assertNotLimited(cle, 10, 3600)
  const mdp = lireNouveauMotDePasse(req.body?.motDePasse, { telephone: lireTelephone(req.body?.telephone) })
  await Inscriptions.deposer(req, await hashPassword(mdp))
  await registerAttempt(cle, 3600)
  return { ok: true }
}))

r.post('/connexion', route(async (req, res) => {
  const b = req.body || {}
  const ident = String(b.identifiant || '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 40)
  const trace = { type: 'conducteur', identifiant: ident, appareil: b.appareil }
  try {
    return await connecter(req, res, b, ident, trace)
  } catch (e) {
    if (e instanceof ApiError) await Connexions.enregistrer(req, { ...trace, succes: false, motif: e.message })
    throw e
  }
}))

async function connecter(req, res, b, ident, trace) {
  await ouvert()
  const telephone = normaliserTelephone(ident)
  const c = ident ? await queryOne(`SELECT ${COLONNES} ${JOINTURES} WHERE c.code = ? OR c.telephone = ? OR ac.identifiant = ?`, [ident, telephone || '§', ident]) : null
  if (c) Object.assign(trace, { conducteur_id: c.id, nom: `${c.code} — ${[c.nom, c.prenom].filter(Boolean).join(' ')}` })
  const inscription = !c && telephone ? await Inscriptions.parTelephone(telephone) : null
  // Même compteur pour le code et le téléphone d'un conducteur ; second compteur par adresse contre l'essai de nombreux codes
  const cle = c ? `conducteur:${c.id}` : `conducteur:${ident}`
  const parIp = `conducteur-ip:${req.ip || '?'}`
  await assertNotLimited(cle, 10, 900)
  await assertNotLimited(parIp, 60, 900)
  const ok = await bcrypt.compare(String(b.motDePasse || '').slice(0, 72), c?.password_hash || inscription?.password_hash || HASH_LEURRE)
  if (inscription && ok) {
    throw new ApiError(403, inscription.statut === 'refusee' ? `Votre inscription a été refusée : ${inscription.motif}` : 'Votre inscription est en attente de validation. Revenez après l’accord de Vitafoam.')
  }
  if (!c || !ok) {
    await registerAttempt(cle, 900)
    await registerAttempt(parIp, 900)
    await audit(req, null, 'connexion_echec', 'conducteurs', c?.id || '', `Espace conducteur « ${ident} »`)
    throw new ApiError(401, 'Identifiant ou mot de passe incorrect.')
  }
  if (c.statut === 'radie') throw new ApiError(403, 'Votre compte partenaire est fermé. Adressez-vous à votre agence.')
  await clearAttempts(cle)
  const token = crypto.randomBytes(32).toString('base64url')
  const duree = b.rester === true ? 30 * 86400 : 12 * 3600
  await execute('DELETE FROM conducteurs_sessions WHERE expires_at < ?', [nowSeconds()])
  const connexionId = await Connexions.enregistrer(req, { ...trace, succes: true })
  await execute('INSERT INTO conducteurs_sessions (token_hash, conducteur_id, expires_at, connexion_id) VALUES (?, ?, ?, ?)', [sha256(token), c.id, nowSeconds() + duree, connexionId])
  await execute('UPDATE conducteurs_acces SET derniere_connexion_le = ? WHERE conducteur_id = ?', [now(), c.id])
  await audit(req, qui(c), 'connexion', 'conducteurs', c.id)
  res.cookie(COOKIE, token, optionsCookie(req, duree * 1000))
  return { ok: true, position: !!(await P.get('connexions_position')) }
}

/** Position de l'appareil, envoyée juste après la connexion si le conducteur l'accepte */
r.post('/position', moi(async (req, res, c) => {
  const s = await queryOne('SELECT connexion_id FROM conducteurs_sessions WHERE token_hash = ? AND conducteur_id = ?', [sha256(req.cookies[COOKIE]), c.id])
  return Connexions.position(s?.connexion_id, req.body)
}, { provisoire: true }))

r.post('/deconnexion', route(async (req, res) => {
  const token = req.cookies?.[COOKIE]
  if (token) {
    const s = await queryOne('SELECT connexion_id FROM conducteurs_sessions WHERE token_hash = ?', [sha256(token)])
    await Connexions.terminer(s?.connexion_id, 'Déconnexion')
    await execute('DELETE FROM conducteurs_sessions WHERE token_hash = ?', [sha256(token)])
  }
  res.clearCookie(COOKIE, optionsCookie(req))
  return { ok: true }
}))

r.post('/mot-de-passe', moi(async (req, res, c) => {
  await verifierMotDePasse(c, req.body?.actuel)
  const nouveau = lireNouveauMotDePasse(req.body?.nouveau, c)
  if (nouveau === String(req.body?.actuel)) throw regle('Choisissez un mot de passe différent de l’actuel.')
  await execute('UPDATE conducteurs_acces SET password_hash = ?, provisoire = 0 WHERE conducteur_id = ?', [await hashPassword(nouveau), c.id])
  await Connexions.terminerSessions('conducteurs_sessions', 'conducteur_id', c.id, 'Mot de passe changé sur un autre appareil', sha256(req.cookies[COOKIE]))
  await execute('DELETE FROM conducteurs_sessions WHERE conducteur_id = ? AND token_hash <> ?', [c.id, sha256(req.cookies[COOKIE])])
  await audit(req, qui(c), 'mot_de_passe', 'conducteurs', c.id, 'Mot de passe modifié')
  return { ok: true }
}, { provisoire: true }))

// ---------------------------------------------------------------- consultation
const REFS = ['TYPES_VEHICULE', 'STATUTS_CONDUCTEUR', 'MODES_PAIEMENT_CONDUCTEUR', 'MODES_PAIEMENT', 'OPERATEURS', 'STATUTS_COMMISSION', 'TYPES_COMMISSION', 'STATUTS_FICHE']

/** Profil, gains et demande en cours. Répond « conducteur: null » sans session, pour afficher la connexion. */
r.get('/moi', route(async req => {
  const entreprise = await P.get('entreprise_nom')
  if (!(await P.get('espace_conducteur_actif'))) return { conducteur: null, ferme: true, entreprise }
  const c = await connecte(req)
  if (!c) return { conducteur: null, entreprise, inscription: await P.get('inscription_ouverte') }
  if (c.provisoire) return { conducteur: { code: c.code, nom: c.nom, prenom: c.prenom, provisoire: true }, entreprise }
  const { password_hash: _h, agence_id: _a, photo, updated_at: maj, provisoire: _p, ...profil } = c
  const a = await apercu(c.id)
  const n = async (sql, p = [c.id]) => Number(await scalar(sql, p))
  return {
    entreprise,
    conducteur: { ...profil, photo: photo ? `${CHEMIN}/photo?v=${encodeURIComponent(sha256(photo).slice(0, 10))}` : null, maj },
    gains: {
      disponible: a.net, nb_validees: a.nb_validees, a_valider: a.a_valider, nb_a_valider: a.nb_a_valider, regularisations: a.regularisations,
      bloque: await n("SELECT COALESCE(SUM(montant), 0) FROM commissions WHERE conducteur_id = ? AND statut = 'bloquee'"),
      paye: await n('SELECT COALESCE(SUM(montant_net), 0) FROM paiements WHERE conducteur_id = ?'),
    },
    nb_clients: await n('SELECT COUNT(*) FROM clients WHERE conducteur_id = ?'),
    nb_visites: await n("SELECT COUNT(*) FROM fiches_suivi WHERE conducteur_id = ? AND statut <> 'rejetee'"),
    demande: await Demandes.enAttente(c.id),
    derniere_demande: await queryOne(`SELECT statut, montant, motif, traite_le FROM demandes_paiement d WHERE conducteur_id = ? AND statut <> 'annulee'
      AND NOT EXISTS (SELECT 1 FROM paiements p WHERE p.conducteur_id = d.conducteur_id AND p.paye_le >= d.traite_le) ORDER BY id DESC LIMIT 1`, [c.id]),
    jour_paiement: await P.entier('jour_paiement'),
    ref: Object.fromEntries(REFS.map(k => [k, REFERENTIELS[k]])),
    champs: await Perso.reglagesNatifs('conducteurs'),
  }
}))

async function paginer(req, sql, params, ordre) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1)
  const total = Number(await scalar(`SELECT COUNT(*) FROM (${sql}) t`, params))
  return { rows: await query(`${sql} ORDER BY ${ordre} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params), total, page, pages: Math.max(1, Math.ceil(total / PAGE)) }
}

/** Téléphone d'un client : assez pour le reconnaître, pas pour le réutiliser */
const masquer = t => (t ? `${afficherTelephone(t).replace('+261 ', '0').slice(0, 3)} •• ••• ${t.slice(-2)}` : null)

r.get('/clients', moi(async (req, res, c) => {
  const q = String(req.query.q || '').trim().slice(0, 100)
  const p = await paginer(req, `SELECT cl.id, cl.nom, cl.prenom, cl.telephone, cl.quartier, cl.attribue_le, cl.attribution_fin,
      (SELECT f.statut FROM fiches_suivi f WHERE f.client_id = cl.id AND f.conducteur_id = cl.conducteur_id ORDER BY f.date_visite DESC, f.id DESC LIMIT 1) AS statut,
      (SELECT COUNT(*) FROM fiches_suivi f WHERE f.client_id = cl.id AND f.conducteur_id = cl.conducteur_id) AS visites,
      (SELECT COALESCE(SUM(cm.montant), 0) FROM commissions cm WHERE cm.client_id = cl.id AND cm.conducteur_id = cl.conducteur_id AND cm.statut IN ('a_valider','validee','payee')) AS gagne
    FROM clients cl WHERE cl.conducteur_id = ?${q ? ' AND (cl.nom LIKE ? OR cl.prenom LIKE ?)' : ''}`, q ? [c.id, `%${q}%`, `%${q}%`] : [c.id], 'attribue_le DESC, id DESC')
  return { ...p, rows: p.rows.map(x => ({ ...x, telephone: masquer(x.telephone), visites: Number(x.visites), gagne: Number(x.gagne) })) }
}))

r.get('/commissions', moi((req, res, c) => paginer(req, `SELECT cm.id, cm.created_at, cm.type, cm.montant, cm.statut, IF(cm.statut = 'rejetee', cm.motif, NULL) AS motif, cl.nom, cl.prenom
  FROM commissions cm JOIN clients cl ON cl.id = cm.client_id WHERE cm.conducteur_id = ?`, [c.id], 'id DESC')))
r.get('/paiements', moi((req, res, c) => paginer(req, 'SELECT id, numero, paye_le, mode, reference_transaction, montant_net FROM paiements WHERE conducteur_id = ?', [c.id], 'paye_le DESC, id DESC')))

// ---------------------------------------------------------------- demande de paiement
r.post('/demande', moi((req, res, c) => Demandes.creer(c.id)))
r.delete('/demande', moi(async (req, res, c) => { await Demandes.annuler(c.id); return { ok: true } }))

// ---------------------------------------------------------------- profil
const changement = (libelle, avant, apres) => `${libelle} : ${avant || '—'} → ${apres || '—'}`
const libellePaiement = x => [MODES_PAIEMENT_CONDUCTEUR[x.mode_paiement], OPERATEURS[x.operateur_mobile], x.numero_mobile_money].filter(Boolean).join(' ')

r.put('/profil', moi(async (req, res, c) => {
  const b = req.body || {}
  const champs = await Perso.reglagesNatifs('conducteurs')
  const v = {
    nom: text(b.nom, 'Nom', { required: true, max: 100 }).toUpperCase(),
    prenom: champs.prenom?.masque ? c.prenom : textOrNull(b.prenom, 'Prénom', { max: 100 }),
    telephone: lireTelephone(b.telephone), immatriculation: lireImmatriculation(b.immatriculation), ...lireModePaiement(b),
  }
  if (champs.prenom?.obligatoire && !v.prenom) throw regle(`${champs.prenom.libelle || 'Prénom'} : ce champ est obligatoire.`)
  if (c.type === 'tuktuk' && !v.immatriculation) throw regle("L'immatriculation est obligatoire pour un tuk-tuk.")
  const paiementChange = libellePaiement(v) !== libellePaiement(c)
  // Téléphone (identifiant de connexion) et paiement (où va l'argent) : un téléphone laissé ouvert ne suffit pas
  if (paiementChange || v.telephone !== c.telephone) await verifierMotDePasse(c, b.motDePasse)
  const changes = [
    v.nom !== c.nom && changement('nom', c.nom, v.nom), v.prenom !== c.prenom && changement('prénom', c.prenom, v.prenom),
    v.telephone !== c.telephone && changement('téléphone', c.telephone, v.telephone),
    v.immatriculation !== c.immatriculation && changement('immatriculation', c.immatriculation, v.immatriculation),
    paiementChange && changement('paiement', libellePaiement(c), libellePaiement(v)),
  ].filter(Boolean)
  if (!changes.length) return { ok: true, change: false }
  await refuserDoublon(v, c.id, false)
  try {
    await execute('UPDATE conducteurs SET nom = ?, prenom = ?, telephone = ?, immatriculation = ?, mode_paiement = ?, operateur_mobile = ?, numero_mobile_money = ?, updated_at = ? WHERE id = ?',
      [v.nom, v.prenom, v.telephone, v.immatriculation, v.mode_paiement, v.operateur_mobile, v.numero_mobile_money, now(), c.id])
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw regle('Ce téléphone ou cette immatriculation est déjà utilisé par un autre partenaire.')
    throw e
  }
  if (paiementChange) await execute('UPDATE conducteurs_acces SET paiement_modifie_le = ? WHERE conducteur_id = ?', [now(), c.id])
  for (const x of changes) await evenement('conducteur', 'profil', `${c.code} a modifié son profil — ${x}`, { agence_id: c.agence_id, conducteur_id: c.id })
  await audit(req, qui(c), 'modifier', 'conducteurs', c.id, changes.join(' ; '))
  return { ok: true, change: true }
}))

r.put('/photo', moi(async (req, res, c) => {
  await assertNotLimited(`conducteur-photo:${c.id}`, 10, 86400)
  const chemin = enregistrerImage(req.body?.photo, 'photos', 'conducteur')
  await registerAttempt(`conducteur-photo:${c.id}`, 86400)
  await execute('UPDATE conducteurs SET photo = ?, updated_at = ? WHERE id = ?', [chemin, now(), c.id])
  await evenement('conducteur', 'profil', `${c.code} a changé sa photo`, { agence_id: c.agence_id, conducteur_id: c.id })
  return { ok: true }
}))
r.get('/photo', moi((req, res, c) => envoyerFichier(res, c.photo)))

// ---------------------------------------------------------------- documents
const html = h => moi(async (req, res, c) => { const page = await h(req, c); res.set('content-type', 'text/html; charset=utf-8'); res.send(page) })
r.get('/carte', html((req, c) => Docs.carte(c.id, { agenceIds: [c.agence_id] })))
r.get('/charte', html((req, c) => Docs.charte(c.id, { agenceIds: [c.agence_id] })))
r.get('/paiements/:id/recu', html(async (req, c) => {
  const p = await queryOne('SELECT id, agence_id FROM paiements WHERE id = ? AND conducteur_id = ?', [recordId(req.params.id), c.id])
  if (!p) throw new ApiError(404, 'Paiement introuvable.')
  return Docs.recu(p.id, { agenceIds: [p.agence_id] })
}))

export default r
