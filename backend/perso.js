/**
 * Personnalisation sans développement (page Réglages › Personnalisation)
 *
 *  - pages   : libellé de menu, titre, sous-titre, consigne, boutons ajoutés, page masquée du menu
 *  - champs  : libellé, aide, visibilité et caractère obligatoire des champs d'origine
 *  - listes  : libellés des listes de choix (statuts, motifs, niveaux…)
 *  - champs ajoutés (table champs_perso, valeurs dans champs_valeurs) sur les formulaires d'origine
 *  - pages ajoutées (table pages_perso) : formulaire, liste et export, avec droits par rôle
 *
 * Les champs « verrouillés » portent les règles de calcul ou de contrôle : on peut les renommer, jamais les masquer.
 */
import { query, queryOne, execute, inList } from './db.js'
import { ApiError, regle, text, textOrNull, oneOf, parseJson, validDate, dateFr, now } from './util.js'
import { REFERENTIELS } from './ref.js'

// ---------------------------------------------------------------- ce qui est personnalisable
/** chemin => [nom, toujours visible dans le menu] */
export const PAGES = {
  '/tableau-de-bord': ['Tableau de bord'], '/fiches/nouvelle': ['Nouveau client'], '/fiches': ['Fiches de suivi'], '/conducteurs': ['Conducteurs'],
  '/conducteurs/nouveau': ['Inscrire un conducteur'], '/clients': ['Clients'], '/ventes': ['Ventes'], '/commissions': ['Commissions'], '/paiements': ['Paiements'],
  '/alertes': ['Alertes'], '/rapports': ['Rapports'], '/comptes-rendus': ['Comptes-rendus'], '/historique': ['Historique'], '/audit': ["Journal d'audit"],
  '/odoo': ['Journal Odoo'], '/agences': ['Agences', true], '/utilisateurs': ['Utilisateurs', true], '/roles': ['Rôles et droits', true], '/parametres': ['Paramètres', true],
  '/inscriptions': ['Inscriptions des conducteurs', true], '/acces-conducteurs': ['Logins des conducteurs', true], '/connexions': ['Journal des connexions', true],
  '/mon-espace': ['Mon espace', true],
}

const V = 'verrouille' // ni masquable, ni facultatif
const S = 'simple' // masquable, mais « obligatoire » n'a pas de sens (case à cocher)
/** formulaire => { libelle, champs: { cle: [libellé, mode] } } */
export const FORMULAIRES = {
  conducteurs: { libelle: 'Conducteur', champs: {
    type: ['Type de véhicule', V], agence_id: ['Agence', V], nom: ['Nom', V], prenom: ['Prénom'], telephone: ['Téléphone', V], cin: ['N° CIN', V],
    immatriculation: ['Immatriculation', V], photo: ['Photo'], cin_recto: ['Photo de la CIN (recto)'], cin_verso: ['Photo de la CIN (verso)'], mode_paiement: ['Mode de paiement', V], operateur_mobile: ['Opérateur', V], numero_mobile_money: ['Numéro Mobile Money', V] } },
  clients: { libelle: 'Client', champs: { telephone: ['Téléphone du client', V], nom: ['Nom', V], prenom: ['Prénom'], quartier: ['Quartier'] } },
  fiches: { libelle: 'Fiche de suivi (visite)', champs: {
    motif: ['Motif de la visite', V], produits_interet: ["Produits d'intérêt"], conseiller_id: ['Conseiller'], remarque: ['Remarque'],
    saisie_papier: ["Ressaisie d'une fiche papier (coupure réseau ou électricité)", S], numero_fiche_papier: ['N° de la fiche papier', V], date_visite: ['Date et heure de la visite', V] } },
  achats: { libelle: 'Achat hors Odoo', champs: {
    fiche_suivi_id: ["Visite à l'origine de l'achat", V], niveau: ['Niveau du produit acheté', V], montant: ['Montant de la vente (Ar)', V], date: ["Date d'achat", V],
    reference: ['Référence (bon de livraison, ticket de caisse…)'], commentaire: ['Justification', V] } },
  agences: { libelle: 'Agence', champs: {
    nom: ['Nom', V], code: ['Code (3 lettres)', V], ville: ['Ville'], telephone: ['Téléphone'], adresse: ['Adresse'], horaires: ['Horaires'], responsable_id: ['Responsables'],
    validateur_vente_id: ['Validateurs des ventes hors Odoo'], odoo_nom: ['Nom dans Odoo'], statut: ['Statut', V] } },
}

/** Listes dont on peut changer les libellés (les clés, utilisées par les règles, ne changent pas) */
export const LISTES = {
  MOTIFS_VISITE: 'Motifs de visite', NIVEAUX: 'Niveaux de rémunération', NIVEAUX_PRODUIT: 'Niveaux de produit', TYPES_VEHICULE: 'Types de véhicule',
  STATUTS_CONDUCTEUR: 'Statuts des conducteurs', STATUTS_FICHE: 'Statuts des fiches', TYPES_COMMISSION: 'Types de commission', STATUTS_COMMISSION: 'Statuts des commissions',
  MODES_PAIEMENT_CONDUCTEUR: 'Modes de paiement souhaités', MODES_PAIEMENT: 'Modes de paiement', OPERATEURS: 'Opérateurs Mobile Money', TYPES_VENTE: 'Types de vente',
  ETATS_PAIEMENT: 'États de paiement', TYPES_ALERTE: "Types d'alerte", STATUTS_CR: 'Statuts des comptes-rendus',
}
const LISTES_ORIGINE = Object.fromEntries(Object.keys(LISTES).map(k => [k, { ...REFERENTIELS[k] }]))

export const TYPES_CHAMP = {
  texte: 'Texte court', texte_long: 'Texte long', nombre: 'Nombre', montant: 'Montant (Ar)', date: 'Date', telephone: 'Téléphone',
  liste: 'Liste de choix', choix_multiple: 'Choix multiples', oui_non: 'Oui / Non',
}
const A_OPTIONS = ['liste', 'choix_multiple']
const entitePage = id => `page:${id}`

// ---------------------------------------------------------------- lecture (mise en cache : un seul processus serveur)
let cache = null
export const vider = () => { cache = null }

async function tout() {
  if (cache) return cache
  const r = Object.fromEntries((await query('SELECT cle, valeur FROM personnalisation')).map(x => [x.cle, parseJson(x.valeur, {}) || {}]))
  const champs = (await query('SELECT * FROM champs_perso ORDER BY ordre, id')).map(c => ({
    id: c.id, entite: c.entite, libelle: c.libelle, type: c.type, options: parseJson(c.options, []) || [], aide: c.aide,
    obligatoire: !!c.obligatoire, dans_liste: !!c.dans_liste, ordre: c.ordre, actif: !!c.actif,
  }))
  const pages = (await query('SELECT * FROM pages_perso ORDER BY ordre, titre')).map(p => ({
    id: p.id, titre: p.titre, description: p.description, icone: p.icone, actif: !!p.actif, ordre: p.ordre,
    roles_lecture: parseJson(p.roles_lecture, []) || [], roles_ecriture: parseJson(p.roles_ecriture, []) || [],
  }))
  cache = { pages: r.pages || {}, natifs: r.champs || {}, listes: r.listes || {}, champs, pagesPerso: pages }
  return cache
}

/** Applique les libellés de listes aux référentiels utilisés par tout le serveur (écrans, exports, reçus) */
export async function appliquerListes() {
  const { listes } = await tout()
  for (const [nom, origine] of Object.entries(LISTES_ORIGINE)) {
    for (const [cle, defaut] of Object.entries(origine)) REFERENTIELS[nom][cle] = listes[nom]?.[cle] || defaut
  }
}

const peutLire = (p, u) => u.role === 'super-admin' || p.roles_lecture.includes(u.role) || p.roles_ecriture.includes(u.role)
const peutEcrire = (p, u) => u.role === 'super-admin' || p.roles_ecriture.includes(u.role)

/** Réglages (libellé, aide, masqué, obligatoire) des champs d'origine d'un formulaire */
export const reglagesNatifs = async entite => (await tout()).natifs[entite] || {}

/** Ce dont l'interface a besoin, pour l'utilisateur connecté */
export async function pourInterface(u) {
  const t = await tout()
  const visibles = t.pagesPerso.filter(p => p.actif && peutLire(p, u))
  const entites = new Set([...Object.keys(FORMULAIRES), ...visibles.map(p => entitePage(p.id))])
  const ajoutes = {}
  for (const c of t.champs) if (c.actif && entites.has(c.entite)) (ajoutes[c.entite] ||= []).push(c)
  return {
    pages: t.pages, champs: t.natifs, ajoutes,
    pagesPerso: visibles.map(p => ({ id: p.id, titre: p.titre, description: p.description, icone: p.icone, ecriture: peutEcrire(p, u) })),
  }
}

/** Ce dont la page Personnalisation a besoin */
export async function pourAdministration() {
  const t = await tout()
  const nb = Object.fromEntries((await query("SELECT champ_id, COUNT(*) AS n FROM champs_valeurs GROUP BY champ_id")).map(x => [x.champ_id, Number(x.n)]))
  const np = Object.fromEntries((await query('SELECT page_id, COUNT(*) AS n FROM pages_enregistrements GROUP BY page_id')).map(x => [x.page_id, Number(x.n)]))
  return {
    pages: Object.entries(PAGES).map(([chemin, [nom, fixe]]) => ({ chemin, nom, fixe: !!fixe, ...(t.pages[chemin] || {}) })),
    formulaires: Object.entries(FORMULAIRES).map(([entite, f]) => ({
      entite, libelle: f.libelle,
      champs: Object.entries(f.champs).map(([cle, [defaut, mode]]) => ({ cle, defaut, verrouille: mode === V, simple: mode === S, ...(t.natifs[entite]?.[cle] || {}) })),
    })),
    ajoutes: t.champs.map(c => ({ ...c, nb_valeurs: nb[c.id] || 0 })),
    pagesPerso: t.pagesPerso.map(p => ({ ...p, nb: np[p.id] || 0 })),
    listes: Object.entries(LISTES).map(([nom, libelle]) => ({ nom, libelle, valeurs: Object.entries(LISTES_ORIGINE[nom]).map(([cle, defaut]) => ({ cle, defaut, libelle: t.listes[nom]?.[cle] || '' })) })),
    types: TYPES_CHAMP,
  }
}

// ---------------------------------------------------------------- réglages
async function enregistrerReglage(cle, valeur) {
  await execute('INSERT INTO personnalisation (cle, valeur) VALUES (?, ?) ON DUPLICATE KEY UPDATE valeur = VALUES(valeur)', [cle, JSON.stringify(valeur)])
  vider()
}

/** Lien d'un bouton ajouté : page de l'application ou site web (jamais javascript:, data:, etc.) */
function lireLien(v) {
  const l = text(v, 'Lien du bouton', { required: true, max: 500 })
  if (/^\/(?![/\\])/.test(l)) return l
  try { if (['http:', 'https:'].includes(new URL(l).protocol)) return l } catch { /* adresse illisible */ }
  throw regle(`Lien « ${l} » non accepté : indiquez une page de l'application (ex. /conducteurs) ou une adresse https://…`)
}

export async function reglerPage(chemin, b) {
  if (!Object.prototype.hasOwnProperty.call(PAGES, chemin)) throw new ApiError(404, 'Page inconnue.')
  const boutons = (Array.isArray(b.boutons) ? b.boutons : []).slice(0, 6).map(x => ({
    libelle: text(x?.libelle, 'Texte du bouton', { required: true, max: 40 }), lien: lireLien(x?.lien), icone: text(x?.icone, 'Icône', { max: 40 }).replace(/[^a-z0-9_]/g, ''),
  }))
  const cfg = {
    menu: text(b.menu, 'Nom dans le menu', { max: 40 }), titre: text(b.titre, 'Titre', { max: 80 }), sous_titre: text(b.sous_titre, 'Sous-titre', { max: 200 }),
    note: text(b.note, 'Consigne', { max: 600 }), masquee: !PAGES[chemin][1] && b.masquee === true, boutons,
  }
  const pages = { ...(await tout()).pages }
  const utile = Object.fromEntries(Object.entries(cfg).filter(([, v]) => (Array.isArray(v) ? v.length : v)))
  if (Object.keys(utile).length) pages[chemin] = utile
  else delete pages[chemin]
  await enregistrerReglage('pages', pages)
}

export async function reglerChamps(entite, champs) {
  const def = Object.prototype.hasOwnProperty.call(FORMULAIRES, entite) ? FORMULAIRES[entite] : null
  if (!def) throw new ApiError(404, 'Formulaire inconnu.')
  const r = {}
  for (const [cle, [, mode]] of Object.entries(def.champs)) {
    const x = champs?.[cle] || {}
    const masque = mode !== V && x.masque === true
    const c = {
      libelle: text(x.libelle, 'Libellé', { max: 100 }), aide: text(x.aide, "Texte d'aide", { max: 250 }),
      masque, obligatoire: !mode && !masque && x.obligatoire === true,
    }
    const utile = Object.fromEntries(Object.entries(c).filter(([, v]) => v))
    if (Object.keys(utile).length) r[cle] = utile
  }
  await enregistrerReglage('champs', { ...(await tout()).natifs, [entite]: r })
}

export async function reglerListe(nom, valeurs) {
  if (!Object.prototype.hasOwnProperty.call(LISTES, nom)) throw new ApiError(404, 'Liste inconnue.')
  const r = {}
  for (const cle of Object.keys(LISTES_ORIGINE[nom])) {
    const l = text(valeurs?.[cle], 'Libellé', { max: 60 })
    if (l && l !== LISTES_ORIGINE[nom][cle]) r[cle] = l
  }
  await enregistrerReglage('listes', { ...(await tout()).listes, [nom]: r })
  await appliquerListes()
}

// ---------------------------------------------------------------- champs ajoutés
export async function enregistrerChamp(b, id = null) {
  const t = await tout()
  const ancien = id ? t.champs.find(c => c.id === id) : null
  if (id && !ancien) throw new ApiError(404, 'Champ introuvable.')
  const entite = ancien?.entite || String(b.entite || '')
  if (!FORMULAIRES[entite] && !t.pagesPerso.some(p => entitePage(p.id) === entite)) throw regle('Formulaire inconnu.')
  const libelle = text(b.libelle, 'Nom du champ', { required: true, max: 100 })
  const type = oneOf(b.type, TYPES_CHAMP, 'Type de champ')
  if (t.champs.some(c => c.entite === entite && c.id !== id && c.libelle.toLowerCase() === libelle.toLowerCase())) throw regle(`Le champ « ${libelle} » existe déjà dans ce formulaire.`)
  if (ancien && type !== ancien.type && await queryOne('SELECT champ_id FROM champs_valeurs WHERE champ_id = ? LIMIT 1', [id])) throw regle('Ce champ contient déjà des données : son type ne peut plus changer. Désactivez-le et créez-en un autre.')
  const options = A_OPTIONS.includes(type) ? [...new Set((Array.isArray(b.options) ? b.options : []).map(o => String(o).trim().slice(0, 100)).filter(Boolean))].slice(0, 100) : []
  if (A_OPTIONS.includes(type) && options.length < 2) throw regle('Indiquez au moins deux choix (un par ligne).')
  const vals = [libelle, type, JSON.stringify(options), textOrNull(b.aide, "Texte d'aide", { max: 250 }), b.obligatoire && type !== 'oui_non' ? 1 : 0, b.dans_liste ? 1 : 0, b.actif === false ? 0 : 1]
  if (id) await execute('UPDATE champs_perso SET libelle = ?, type = ?, options = ?, aide = ?, obligatoire = ?, dans_liste = ?, actif = ? WHERE id = ?', [...vals, id])
  else {
    const ordre = Math.max(0, ...t.champs.filter(c => c.entite === entite).map(c => c.ordre)) + 1
    id = (await execute('INSERT INTO champs_perso (libelle, type, options, aide, obligatoire, dans_liste, actif, entite, ordre, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [...vals, entite, ordre, now()])).insertId
  }
  vider()
  return { id, libelle }
}

export async function ordonnerChamps(ids) {
  let i = 0
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 200)) await execute('UPDATE champs_perso SET ordre = ? WHERE id = ?', [++i, Number(id) || 0])
  vider()
}
export async function supprimerChamp(id) {
  await execute('DELETE FROM champs_perso WHERE id = ?', [id]) // valeurs supprimées en cascade
  vider()
}

// ---------------------------------------------------------------- valeurs saisies
const champsActifs = async entite => (await tout()).champs.filter(c => c.entite === entite && c.actif)

/**
 * Import d'un fichier : les colonnes dont le titre est le libellé d'un champ ajouté deviennent ses valeurs.
 * cellules : { titre de colonne (en minuscules) : texte }. Retourne { champId: valeur } pour controler().
 */
export async function depuisCsv(entite, cellules) {
  const perso = {}
  for (const c of await champsActifs(entite)) {
    const brut = cellules[c.libelle.trim().toLowerCase()]
    if (brut == null) continue
    const v = String(brut).trim()
    if (!v) { perso[c.id] = null; continue }
    if (c.type === 'date') { const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); perso[c.id] = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v.slice(0, 10) } else if (c.type === 'oui_non') perso[c.id] = /^(oui|o|1|vrai|yes|x)$/i.test(v) ? '1' : '0'
    else if (c.type === 'choix_multiple') perso[c.id] = v.split(/\s*[,;|]\s*/).filter(Boolean)
    else perso[c.id] = v
  }
  return perso
}

function normaliser(c, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null
  switch (c.type) {
    case 'nombre': case 'montant': {
      const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
      if (!Number.isFinite(n)) throw regle(`${c.libelle} : nombre attendu.`)
      return String(c.type === 'montant' ? Math.round(n) : n)
    }
    case 'date': if (!validDate(v)) throw regle(`${c.libelle} : date invalide.`); return v
    case 'oui_non': return v === true || v === '1' || v === 1 ? '1' : '0'
    case 'liste': if (!c.options.includes(v)) throw regle(`${c.libelle} : choix invalide.`); return v
    case 'choix_multiple': {
      const l = Array.isArray(v) ? v : [v]
      if (l.some(x => !c.options.includes(x))) throw regle(`${c.libelle} : choix invalide.`)
      return JSON.stringify(l)
    }
    default: return text(String(v), c.libelle, { max: c.type === 'texte_long' ? 2000 : 250 }) || null
  }
}

/** Valeur stockée → valeur pour l'interface */
const lireValeur = (c, v) => (v == null ? null : c.type === 'choix_multiple' ? parseJson(v, []) : v)
/** Valeur lisible (exports) */
function afficher(c, v) {
  if (v == null || v === '') return ''
  if (c.type === 'date') return dateFr(v)
  if (c.type === 'oui_non') return v === '1' ? 'Oui' : 'Non'
  return Array.isArray(v) ? v.join(', ') : v
}

/** Champs d'origine rendus obligatoires dans Personnalisation */
export async function controlerNatifs(entite, corps) {
  const natifs = (await tout()).natifs[entite] || {}
  for (const [cle, cfg] of Object.entries(natifs)) {
    const v = corps?.[cle]
    if (corps && cfg.obligatoire && (v == null || String(v).trim() === '' || (Array.isArray(v) && !v.length))) {
      throw regle(`${cfg.libelle || FORMULAIRES[entite].champs[cle]?.[0] || cle} : ce champ est obligatoire.`)
    }
  }
}

/**
 * Contrôle une saisie AVANT l'enregistrement de l'objet : champs d'origine rendus obligatoires, puis champs ajoutés.
 * objetId : objet déjà existant (ses valeurs déjà enregistrées satisfont « obligatoire »).
 * Retourne les valeurs à passer à ecrire().
 */
export async function controler(entite, corps, perso, objetId = null) {
  await controlerNatifs(entite, corps)
  const champs = await champsActifs(entite)
  if (!champs.length) return []
  const deja = objetId ? await valeurs(entite, objetId) : {}
  const r = []
  for (const c of champs) {
    const fourni = perso && Object.prototype.hasOwnProperty.call(perso, c.id)
    const v = fourni ? normaliser(c, perso[c.id]) : undefined
    if (c.obligatoire && (fourni ? v == null : deja[c.id] == null)) throw regle(`${c.libelle} : ce champ est obligatoire.`)
    if (fourni) r.push([c.id, v])
  }
  return r
}

/** Enregistre les valeurs contrôlées. completer : ne remplit que ce qui est vide (client déjà connu). */
export async function ecrire(objetId, vals, { completer = false, conn } = {}) {
  for (const [champId, v] of vals) {
    if (v == null) { if (!completer) await execute('DELETE FROM champs_valeurs WHERE champ_id = ? AND objet_id = ?', [champId, objetId], conn) }
    else await execute(`INSERT INTO champs_valeurs (champ_id, objet_id, valeur) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE valeur = ${completer ? 'valeur' : 'VALUES(valeur)'}`, [champId, objetId, v], conn)
  }
}

export async function valeurs(entite, objetId) {
  return (await attacher(entite, [{ id: objetId }]))[0].perso
}

/** Ajoute à chaque ligne { perso: { idChamp: valeur } } */
export async function attacher(entite, rows) {
  const champs = new Map((await champsActifs(entite)).map(c => [c.id, c]))
  const r = rows.map(x => ({ ...x, perso: {} }))
  if (!champs.size || !r.length) return r
  const parId = new Map(r.map(x => [Number(x.id), x]))
  const ids = [...parId.keys()]
  for (let i = 0; i < ids.length; i += 1000) {
    const lot = ids.slice(i, i + 1000)
    for (const v of await query(`SELECT champ_id, objet_id, valeur FROM champs_valeurs WHERE champ_id IN (${inList([...champs.keys()])}) AND objet_id IN (${inList(lot)})`, [...champs.keys(), ...lot])) {
      parId.get(Number(v.objet_id)).perso[v.champ_id] = lireValeur(champs.get(v.champ_id), v.valeur)
    }
  }
  return r
}
export const colonnesCsv = async entite => (await champsActifs(entite)).map(c => ({ label: c.libelle, value: x => afficher(c, x.perso?.[c.id]) }))

// ---------------------------------------------------------------- pages ajoutées
export async function enregistrerPage(b, rolesConnus, id = null) {
  if (id && !(await tout()).pagesPerso.some(p => p.id === id)) throw new ApiError(404, 'Page introuvable.')
  const lire = l => [...new Set((Array.isArray(l) ? l : []).map(String))].filter(r => rolesConnus.includes(r))
  const vals = [text(b.titre, 'Nom de la page', { required: true, max: 60 }), textOrNull(b.description, 'Description', { max: 200 }),
    text(b.icone, 'Icône', { max: 40 }).replace(/[^a-z0-9_]/g, '') || 'description', JSON.stringify(lire(b.roles_lecture)), JSON.stringify(lire(b.roles_ecriture)), b.actif === false ? 0 : 1]
  if (id) await execute('UPDATE pages_perso SET titre = ?, description = ?, icone = ?, roles_lecture = ?, roles_ecriture = ?, actif = ? WHERE id = ?', [...vals, id])
  else id = (await execute('INSERT INTO pages_perso (titre, description, icone, roles_lecture, roles_ecriture, actif, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [...vals, now()])).insertId
  vider()
  return { id, titre: vals[0] }
}
export async function supprimerPage(id) {
  await execute('DELETE FROM champs_perso WHERE entite = ?', [entitePage(id)])
  await execute('DELETE FROM pages_perso WHERE id = ?', [id])
  vider()
}

/** Page ajoutée, si l'utilisateur y a accès */
export async function ouvrirPage(id, u, ecriture = false) {
  const p = (await tout()).pagesPerso.find(x => x.id === id && x.actif)
  if (!p || !peutLire(p, u)) throw new ApiError(404, 'Page introuvable.')
  if (ecriture && !peutEcrire(p, u)) throw new ApiError(403, 'Votre rôle permet de consulter cette page, pas de la modifier.')
  return { ...p, entite: entitePage(p.id) }
}
