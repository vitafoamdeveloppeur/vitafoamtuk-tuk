/**
 * Import de fichiers Excel enregistrés en CSV (séparateur ; ou ,) : utilisateurs, clients, ventes des clients.
 * Deux temps : « vérifier » (rien n'est écrit, chaque ligne est contrôlée) puis « importer ».
 * Une ligne en erreur bloque tout l'import : on corrige le fichier, puis on recommence.
 */
import crypto from 'crypto'
import { query, queryOne, execute, transaction } from './db.js'
import { ApiError, regle, now, normaliserTelephone, validDate } from './util.js'
import { NIVEAUX_PRODUIT, TYPES_VENTE } from './ref.js'
import { roles, saveUser, assertCan, listUsers } from './auth.js'
import * as Perso from './perso.js'
import { audit } from './journal.js'
import * as Agences from './agences.js'

const MAX_LIGNES = 5000

// ---------------------------------------------------------------- lecture du fichier
/** Clé de colonne : minuscules, sans accents ni ponctuation (« Téléphone client » → telephone_client) */
export const cle = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

export function lireCsv(texte) {
  const t = String(texte || '').replace(/^\uFEFF/, '')
  if (!t.trim()) throw regle('Le fichier est vide.')
  const premiere = t.split(/\r?\n/, 1)[0]
  const sep = (premiere.match(/;/g) || []).length >= (premiere.match(/,/g) || []).length ? ';' : ','
  const lignes = []
  let ligne = [], cell = '', guillemets = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (guillemets) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') guillemets = false
      else cell += ch
    } else if (ch === '"') guillemets = true
    else if (ch === sep) { ligne.push(cell); cell = '' } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      ligne.push(cell); lignes.push(ligne); ligne = []; cell = ''
    } else cell += ch
  }
  if (cell || ligne.length) { ligne.push(cell); lignes.push(ligne) }
  const [entete, ...corps] = lignes
  const titres = entete.map(x => x.trim())
  const rows = corps.map((cells, i) => ({ numero: i + 2, cells }))
    .filter(r => r.cells.some(c => c.trim()))
    .map(r => ({ numero: r.numero, v: Object.fromEntries(titres.map((h, j) => [cle(h), (r.cells[j] ?? '').trim()])), brut: Object.fromEntries(titres.map((h, j) => [h.toLowerCase(), r.cells[j] ?? ''])) }))
  if (!rows.length) throw regle('Le fichier ne contient aucune ligne après la ligne des titres.')
  if (rows.length > MAX_LIGNES) throw regle(`Trop de lignes (${rows.length}) : ${MAX_LIGNES} au maximum par import.`)
  return { titres, cles: titres.map(cle), rows }
}

/** Première colonne présente parmi plusieurs noms possibles */
/** « — » (valeur vide des exports) compte comme une case vide */
const col = (v, ...noms) => { for (const n of noms) if (v[n] !== undefined) return /^[—–]$/.test(v[n]) ? '' : v[n]; return undefined }
const exiger = (cles, noms, libelle) => { if (!noms.some(n => cles.includes(n))) throw regle(`Colonne « ${libelle} » absente du fichier.`) }

function lireDate(v) {
  if (!v || /^[—–-]$/.test(v)) return null
  let m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)
  if (m) v = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = v.match(/^\d{4}-\d{2}-\d{2}/)
  return m && validDate(m[0]) ? m[0] : undefined
}
function lireMontant(v) {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/ar/i, '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : undefined
}
const lireOuiNon = v => (v === '' || v == null ? undefined : /^(oui|o|1|vrai|actif|active|yes|x)$/i.test(v.trim()))
/** Libellé ou code d'une liste fermée */
function lireChoix(v, liste) {
  if (!v) return null
  const c = cle(v)
  return Object.keys(liste).find(k => k === v || cle(k) === c || cle(liste[k]) === c)
}

/** Agences connues : par code ou par nom */
async function agences(user) {
  const rows = await query('SELECT id, code, nom FROM agences')
  return {
    trouver: v => rows.find(a => cle(a.code) === cle(v) || cle(a.nom) === cle(v)),
    permise: a => user.agenceIds.includes(a.id),
  }
}

function rapport(lignes, appliquer) {
  const erreurs = lignes.filter(l => l.erreur)
  const compte = a => lignes.filter(l => !l.erreur && l.action === a).length
  return {
    applique: appliquer && !erreurs.length, total: lignes.length, creer: compte('creer'), modifier: compte('modifier'), ignorer: compte('ignorer'),
    erreurs: erreurs.length, lignes: lignes.slice(0, 500).map(({ numero, action, resume, erreur }) => ({ numero, action, resume, erreur })),
  }
}

// ---------------------------------------------------------------- utilisateurs
const STATUT_COMPTE = v => (v === '' || v == null ? undefined : !/archiv|inactif|desactiv|non|0/i.test(cle(v)))

export async function importerUtilisateurs(req, current, texte, appliquer) {
  assertCan(current, 'utilisateurs.importer')
  const { cles, rows } = lireCsv(texte)
  exiger(cles, ['email', 'e_mail', 'adresse_e_mail', 'mail'], 'E-mail')
  const tousRoles = await roles()
  const ag = await agences(current)
  const existants = new Map((await listUsers()).map(u => [u.email, u]))
  const vus = new Set()
  const lignes = rows.map(({ numero, v }) => {
    const l = { numero }
    try {
      const email = String(col(v, 'email', 'e_mail', 'adresse_e_mail', 'mail') || '').trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw regle('E-mail absent ou invalide.')
      if (vus.has(email)) throw regle('E-mail présent deux fois dans le fichier.')
      vus.add(email)
      const ex = existants.get(email)
      l.action = ex ? 'modifier' : 'creer'
      if (ex && !(current.droits.includes('utilisateurs.modifier'))) throw regle('Vous n’avez pas le droit de modifier les utilisateurs.')
      if (!ex && !(current.droits.includes('utilisateurs.creer'))) throw regle('Vous n’avez pas le droit de créer des utilisateurs.')
      const nom = col(v, 'nom', 'nom_complet') || ex?.nom
      if (!nom) throw regle('Nom absent.')
      const roleTxt = col(v, 'code_role', 'role')
      let role = ex?.role
      if (roleTxt) {
        const r = tousRoles.find(x => x.cle === roleTxt.trim() || cle(x.libelle) === cle(roleTxt) || cle(x.cle) === cle(roleTxt))
        if (!r) throw regle(`Rôle inconnu : « ${roleTxt} ».`)
        role = r.cle
      }
      if (!role) throw regle('Rôle absent.')
      if (role === 'super-admin' && current.role !== 'super-admin') throw regle('Seul un super administrateur peut créer ou modifier un super administrateur.')
      const agTxt = col(v, 'agences', 'agence', 'codes_agences')
      let agenceIds = ex?.agences || []
      if (agTxt !== undefined && agTxt !== '') {
        agenceIds = agTxt.split(/\s*[,;|/]\s*/).filter(Boolean).map(x => {
          const a = ag.trouver(x)
          if (!a) throw regle(`Agence inconnue : « ${x} ».`)
          return a.id
        })
      }
      const porteeTxt = col(v, 'portee', 'portee_des_donnees')
      const portee = porteeTxt ? (/toute/i.test(porteeTxt) ? 'toutes' : 'agences') : ex?.portee || 'agences'
      const st = STATUT_COMPTE(col(v, 'statut', 'actif'))
      const actif = st === undefined ? (ex ? ex.actif : true) : st
      if (ex?.protege && (role !== 'super-admin' || !actif)) throw regle('Le compte administrateur initial reste super administrateur et actif.')
      if (ex && ex.id === current.id && (!actif || role !== current.role)) throw regle('Vous ne pouvez pas changer votre propre rôle ni archiver votre compte.')
      let mdp = String(col(v, 'mot_de_passe', 'mot_de_passe_provisoire', 'mdp') || '')
      if (mdp && (mdp.length < 10 || mdp.length > 200)) throw regle('Mot de passe : 10 caractères minimum.')
      if (!ex && !mdp) mdp = `${crypto.randomBytes(9).toString('base64url')}7`
      const tel = col(v, 'telephone', 'tel')
      if (tel && !normaliserTelephone(tel)) throw regle(`Téléphone invalide : « ${tel} ».`)
      l.corps = { nom, email, telephone: tel === undefined ? ex?.telephone : tel || null, role, portee, actif, agences: agenceIds, motDePasse: mdp }
      l.id = ex?.id
      l.mdpGenere = !ex && !col(v, 'mot_de_passe', 'mot_de_passe_provisoire', 'mdp')
      l.resume = `${nom} — ${email} (${tousRoles.find(r => r.cle === role)?.libelle || role}${actif ? '' : ', archivé'})${mdp && ex ? ', nouveau mot de passe' : ''}`
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      l.erreur = e.message
    }
    return l
  })
  const r = rapport(lignes, appliquer)
  if (!r.applique) return r
  const motsDePasse = []
  for (const l of lignes) {
    // Même contrôle que le formulaire Utilisateurs (droits, rôle, agences) ; l'historique est écrit ligne par ligne
    const fait = await saveUser(Object.create(req, { body: { value: l.corps } }), current, l.id || null)
    if (l.mdpGenere) motsDePasse.push({ nom: l.corps.nom, email: l.corps.email, motDePasse: l.corps.motDePasse })
    l.id = l.id || fait.id
  }
  await audit(req, current, 'importer', 'utilisateurs', '', `${r.creer} créé(s), ${r.modifier} mis à jour`)
  return { ...r, motsDePasse }
}

// ---------------------------------------------------------------- clients
export async function importerClients(req, current, texte, appliquer) {
  assertCan(current, 'clients.importer')
  const { cles, rows } = lireCsv(texte)
  exiger(cles, ['telephone', 'telephone_client', 'tel'], 'Téléphone')
  const ag = await agences(current)
  const vus = new Set()
  const lignes = []
  for (const { numero, v, brut } of rows) {
    const l = { numero }
    try {
      const telTxt = col(v, 'telephone', 'telephone_client', 'tel')
      const tel = normaliserTelephone(telTxt)
      if (!tel) throw regle(`Téléphone absent ou invalide : « ${telTxt || ''} ».`)
      if (vus.has(tel)) throw regle('Téléphone présent deux fois dans le fichier.')
      vus.add(tel)
      const ex = await queryOne('SELECT id, nom, prenom, quartier, agence_id FROM clients WHERE telephone = ?', [tel])
      if (ex && !current.agenceIds.includes(ex.agence_id)) throw regle('Ce client appartient à une agence hors de vos agences.')
      const nom = col(v, 'nom', 'nom_client')
      const prenom = col(v, 'prenom')
      const quartier = col(v, 'quartier')
      let agenceId = ex?.agence_id
      if (!ex) {
        if (!nom) throw regle('Nom absent (obligatoire pour un nouveau client).')
        const agTxt = col(v, 'code_agence', 'agence')
        const a = agTxt ? ag.trouver(agTxt) : current.agenceIds.length === 1 ? { id: current.agenceIds[0] } : null
        if (!a) throw regle(agTxt ? `Agence inconnue : « ${agTxt} ».` : 'Agence absente (colonne « Code agence »).')
        if (!current.agenceIds.includes(a.id)) throw regle('Agence hors de vos agences.')
        agenceId = a.id
      }
      const champs = { nom: nom || ex?.nom, prenom: prenom === undefined ? ex?.prenom : prenom || null, quartier: quartier === undefined ? ex?.quartier : quartier || null }
      for (const [k, max] of [['nom', 100], ['prenom', 100], ['quartier', 100]]) if (champs[k] && champs[k].length > max) throw regle(`${k} : ${max} caractères au maximum.`)
      const perso = await Perso.controler('clients', null, await Perso.depuisCsv('clients', brut), ex?.id || null)
      const change = !ex || ['nom', 'prenom', 'quartier'].some(k => (champs[k] || null) !== (ex[k] || null)) || perso.length
      Object.assign(l, { action: !ex ? 'creer' : change ? 'modifier' : 'ignorer', id: ex?.id, tel, agenceId, champs, perso,
        resume: `${[champs.nom, champs.prenom].filter(Boolean).join(' ')} — ${telTxt}${ex ? '' : ' (nouveau)'}` })
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      l.erreur = e.message
    }
    lignes.push(l)
  }
  const r = rapport(lignes, appliquer)
  if (!r.applique) return r
  await transaction(async conn => {
    for (const l of lignes.filter(x => x.action !== 'ignorer')) {
      if (l.action === 'creer') {
        l.id = (await execute('INSERT INTO clients (nom, prenom, telephone, quartier, agence_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [l.champs.nom, l.champs.prenom, l.tel, l.champs.quartier, l.agenceId, now()], conn)).insertId
      } else {
        await execute('UPDATE clients SET nom = ?, prenom = ?, quartier = ?, updated_at = ? WHERE id = ?', [l.champs.nom, l.champs.prenom, l.champs.quartier, now(), l.id], conn)
      }
      await Perso.ecrire(l.id, l.perso, { conn })
    }
  })
  await audit(req, current, 'importer', 'clients', '', `${r.creer} créé(s), ${r.modifier} mis à jour`)
  return r
}

// ---------------------------------------------------------------- ventes des clients (historique)
/**
 * Ventes importées : historique seulement (origine « import »). Elles s'affichent sur la fiche du client et dans Ventes,
 * mais ne créent aucune commission et ne comptent pas dans le chiffre d'affaires encaissé, réservé aux factures Odoo
 * et aux achats validés par le validateur de l'agence.
 */
export async function importerVentes(req, current, texte, appliquer) {
  assertCan(current, 'ventes.importer')
  const { cles, rows } = lireCsv(texte)
  exiger(cles, ['telephone_client', 'telephone', 'tel'], 'Téléphone client')
  exiger(cles, ['montant', 'montant_total'], 'Montant')
  const vus = new Set()
  const lignes = []
  for (const { numero, v } of rows) {
    const l = { numero }
    try {
      const telTxt = col(v, 'telephone_client', 'telephone', 'tel')
      const tel = normaliserTelephone(telTxt)
      if (!tel) throw regle(`Téléphone du client absent ou invalide : « ${telTxt || ''} ».`)
      const client = await queryOne('SELECT id, nom, prenom, agence_id FROM clients WHERE telephone = ?', [tel])
      if (!client) throw regle(`Aucun client avec le téléphone ${telTxt} : importez d’abord les clients.`)
      if (!current.agenceIds.includes(client.agence_id)) throw regle('Ce client appartient à une agence hors de vos agences.')
      const reference = String(col(v, 'reference', 'ref', 'numero', 'n') || '').trim().slice(0, 100)
      if (!reference) throw regle('Référence absente.')
      const k = `${client.id}|${reference.toLowerCase()}`
      if (vus.has(k)) throw regle('Même référence deux fois pour ce client dans le fichier.')
      vus.add(k)
      const montant = lireMontant(col(v, 'montant', 'montant_total'))
      if (montant === undefined || montant === null || montant < 0) throw regle('Montant absent ou invalide.')
      const reste = lireMontant(col(v, 'reste_du', 'reste', 'montant_restant')) ?? 0
      if (reste === undefined || reste < 0 || reste > montant) throw regle('Reste dû invalide.')
      const dateTxt = col(v, 'date', 'date_vente', 'date_document')
      const date = lireDate(dateTxt)
      if (date === undefined) throw regle(`Date invalide : « ${dateTxt} » (JJ/MM/AAAA).`)
      const niveauTxt = col(v, 'niveau', 'niveau_produit')
      const niveau = lireChoix(niveauTxt, NIVEAUX_PRODUIT)
      if (niveauTxt && !niveau) throw regle(`Niveau inconnu : « ${niveauTxt} » (Entrée de gamme, Coussins, Matelas haut de gamme).`)
      const typeTxt = col(v, 'type', 'document')
      const type = typeTxt ? lireChoix(typeTxt, TYPES_VENTE) : 'facture'
      if (!type) throw regle(`Type inconnu : « ${typeTxt} » (Facture, Devis, Commande, Avoir).`)
      const deja = await queryOne('SELECT id FROM ventes WHERE client_id = ? AND reference = ?', [client.id, reference])
      Object.assign(l, { action: deja ? 'ignorer' : 'creer', client, reference, montant, reste, date, niveau, type,
        resume: `${reference} — ${[client.nom, client.prenom].filter(Boolean).join(' ')} — ${Math.round(montant).toLocaleString('fr-FR')} Ar${deja ? ' (déjà présente)' : ''}` })
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      l.erreur = e.message
    }
    lignes.push(l)
  }
  const r = rapport(lignes, appliquer)
  if (!r.applique) return r
  await transaction(async conn => {
    let id = Number((await queryOne("SELECT COALESCE(MAX(odoo_id), 0) AS m FROM ventes WHERE odoo_modele = 'import' FOR UPDATE", [], conn)).m)
    for (const l of lignes.filter(x => x.action === 'creer')) {
      await execute(`INSERT INTO ventes (odoo_modele, odoo_id, type, reference, client_id, agence_id, etat, etat_paiement, montant_total, montant_restant, niveau, date_document, created_at)
        VALUES ('import', ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?)`,
      [++id, l.type, l.reference, l.client.id, l.client.agence_id, l.reste > 0 ? 'partial' : 'paid', l.montant, l.reste, l.niveau, l.date, now()], conn)
    }
  })
  await audit(req, current, 'importer', 'ventes', '', `${r.creer} vente(s) importée(s), ${r.ignorer} déjà présente(s)`)
  return r
}

// ---------------------------------------------------------------- agences
/**
 * Agences reconnues par leur code (3 lettres). Case absente ou vide : valeur gardée.
 * Responsables et validateurs : e-mails séparés par des virgules ; colonne absente = liste inchangée, case vide = liste vidée.
 */
export async function importerAgences(req, current, texte, appliquer) {
  assertCan(current, 'agences.importer')
  const { cles, rows } = lireCsv(texte)
  exiger(cles, ['code', 'code_agence'], 'Code')
  const existantes = new Map((await query('SELECT * FROM agences')).map(a => [a.code, a]))
  const pers = await Agences.personnes([...existantes.values()].map(a => a.id))
  const actifs = new Map((await query('SELECT id, email FROM utilisateurs WHERE actif = 1 AND supprime_le IS NULL')).map(u => [u.email.toLowerCase(), u.id]))
  const lireEmails = (txt, libelle) => {
    if (txt === undefined) return undefined
    const ids = String(txt).split(/\s*[,;|\s]\s*/).filter(Boolean).map(e => {
      const id = actifs.get(e.toLowerCase())
      if (!id) throw regle(`${libelle} : aucun utilisateur actif avec l’e-mail « ${e} ».`)
      return id
    })
    if (ids.length > 20) throw regle(`${libelle} : 20 personnes au maximum.`)
    return [...new Set(ids)]
  }
  const vus = new Set()
  const lignes = []
  for (const { numero, v, brut } of rows) {
    const l = { numero }
    try {
      const code = String(col(v, 'code', 'code_agence') || '').trim().toUpperCase()
      if (!/^[A-Z0-9]{3}$/.test(code)) throw regle(`Code absent ou invalide : « ${code} » (3 lettres ou chiffres).`)
      if (vus.has(code)) throw regle('Code présent deux fois dans le fichier.')
      vus.add(code)
      const ex = existantes.get(code)
      if (ex && !current.agenceIds.includes(ex.id)) throw regle('Cette agence est hors de vos agences.')
      if (ex && !current.droits.includes('agences.modifier')) throw regle('Vous n’avez pas le droit de modifier les agences.')
      if (!ex && !current.droits.includes('agences.creer')) throw regle('Vous n’avez pas le droit de créer des agences.')
      // case absente ou vide : valeur actuelle gardée (comme l'import des utilisateurs)
      const garde = (cleCsv, champ, ...autres) => { const x = col(v, cleCsv, ...autres); return x ? x : ex?.[champ] ?? null }
      const statutTxt = col(v, 'statut')
      const corps = {
        code, nom: garde('nom', 'nom', 'nom_agence'), ville: garde('ville', 'ville'), adresse: garde('adresse', 'adresse'), telephone: garde('telephone', 'telephone', 'tel'),
        horaires: garde('horaires', 'horaires'), odoo_nom: garde('nom_dans_odoo', 'odoo_nom', 'odoo_nom'),
        statut: statutTxt === undefined || statutTxt === '' ? ex?.statut || 'active' : /ferm/i.test(statutTxt) ? 'fermee' : 'active',
      }
      if (!corps.nom) throw regle('Nom absent (obligatoire pour une nouvelle agence).')
      const champs = Agences.lireChamps(corps)
      const resp = lireEmails(col(v, 'responsables', 'responsable'), 'Responsables') ?? (pers.responsables[ex?.id] || []).map(x => x.id)
      const valid = lireEmails(col(v, 'validateurs_des_ventes', 'validateurs', 'validateur_des_ventes', 'validateur'), 'Validateurs des ventes') ?? (pers.validateurs[ex?.id] || []).map(x => x.id)
      const perso = await Perso.controler('agences', null, await Perso.depuisCsv('agences', brut), ex?.id || null)
      const avant = ex ? JSON.stringify([ex.nom, ex.ville, ex.adresse, ex.telephone, ex.horaires, ex.odoo_nom, ex.statut, (pers.responsables[ex.id] || []).map(x => x.id).sort(), (pers.validateurs[ex.id] || []).map(x => x.id).sort()]) : ''
      const apres = JSON.stringify([champs.nom, champs.ville, champs.adresse, champs.telephone, champs.horaires, champs.odoo_nom, champs.statut, [...resp].sort(), [...valid].sort()])
      Object.assign(l, { action: !ex ? 'creer' : avant !== apres || perso.length ? 'modifier' : 'ignorer', id: ex?.id, champs, resp, valid, perso,
        resume: `${code} — ${champs.nom}${champs.statut === 'fermee' ? ' (fermée)' : ''} · ${resp.length} responsable(s), ${valid.length} validateur(s)` })
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      l.erreur = e.message
    }
    lignes.push(l)
  }
  const r = rapport(lignes, appliquer)
  if (!r.applique) return r
  const COLS = ['nom', 'code', 'ville', 'adresse', 'telephone', 'horaires', 'statut', 'odoo_nom']
  await transaction(async conn => {
    for (const l of lignes.filter(x => x.action !== 'ignorer')) {
      if (l.action === 'creer') {
        l.id = (await execute(`INSERT INTO agences (${COLS.join(', ')}, created_at) VALUES (${COLS.map(() => '?').join(', ')}, ?)`, [...COLS.map(k => l.champs[k]), now()], conn)).insertId
      } else {
        await execute(`UPDATE agences SET ${COLS.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...COLS.map(k => l.champs[k]), now(), l.id], conn)
      }
      await Agences.enregistrerPersonnes(l.id, l.resp, l.valid, conn)
      await Perso.ecrire(l.id, l.perso, { conn })
    }
  })
  await audit(req, current, 'importer', 'agences', '', `${r.creer} créée(s), ${r.modifier} mise(s) à jour`)
  return r
}
