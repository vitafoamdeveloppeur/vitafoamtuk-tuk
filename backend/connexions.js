/**
 * Journal des connexions (Réglages › Connexions) : personnel et conducteurs, réussites et échecs,
 * adresse IP, appareil (marque, modèle, système, navigateur), position si la personne l'accepte,
 * sessions ouvertes et déconnexion à distance.
 */
import { query, queryOne, execute } from './db.js'
import { now, nowSeconds } from './util.js'

const court = (v, max) => (v == null ? null : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) || null)

// ---------------------------------------------------------------- lecture de l'appareil
/** Préfixe du modèle (Android) → marque. Les téléphones les plus vendus à Madagascar d'abord. */
const MARQUES = [
  [/^(SM-|GT-|SAMSUNG|Galaxy)/i, 'Samsung'], [/^(TECNO|KE\d|KF\d|KG\d|KH\d|KI\d|BG\d|CK\d|CI\d|LH\d)/i, 'Tecno'],
  [/^(Infinix|X6\d\d)/i, 'Infinix'], [/^(itel|A\d\dL|W\d\d\d\d|P\d\d\d\d?L)/i, 'itel'],
  [/^(Redmi|POCO|Mi |MI |M\d{4}|2\d{3}[A-Z0-9]{4,}|Xiaomi)/i, 'Xiaomi'], [/^(RMX)/i, 'realme'], [/^(CPH|OPPO)/i, 'Oppo'],
  [/^(vivo|V\d{4})/i, 'vivo'], [/^(HUAWEI|ANE-|ELE-|VOG-|MAR-|JNY-|NOH-|LIO-|STK-|JKM-|POT-|DUB-|MRD-|AMN-|KSA-)/i, 'Huawei'],
  [/^(HONOR|HRY-|BMH-|ANY-)/i, 'Honor'], [/^(Nokia|TA-)/i, 'Nokia'], [/^(moto|motorola|XT\d)/i, 'Motorola'], [/^(Pixel)/i, 'Google'],
  [/^(LM-|LG-)/i, 'LG'], [/^(ONEPLUS|[A-Z]{2}\d{4}$)/i, 'OnePlus'], [/^(Lenovo|TB-)/i, 'Lenovo'], [/^(Alcatel|\d{4}[A-Z]$)/i, 'Alcatel'],
]

function systeme(ua) {
  let m
  if ((m = ua.match(/Android\s?([\d.]+)?/i))) return `Android${m[1] ? ` ${m[1].split('.')[0]}` : ''}`
  if ((m = ua.match(/(?:iPhone|CPU) OS (\d+)/i))) return `iOS ${m[1]}`
  if (/iPad/i.test(ua)) return 'iPadOS'
  if (/Windows NT 10/i.test(ua)) return 'Windows 10 ou 11'
  if ((m = ua.match(/Windows NT ([\d.]+)/i))) return { '6.3': 'Windows 8.1', '6.2': 'Windows 8', '6.1': 'Windows 7' }[m[1]] || 'Windows'
  if ((m = ua.match(/Mac OS X (\d+)[._](\d+)/i))) return `macOS ${m[1]}.${m[2]}`
  if (/CrOS/i.test(ua)) return 'ChromeOS'
  if (/Linux/i.test(ua)) return 'Linux'
  return null
}

function navigateur(ua) {
  const t = [[/OPR\/(\d+)|Opera Mini/i, 'Opera'], [/Edg\w*\/(\d+)/i, 'Edge'], [/SamsungBrowser\/(\d+)/i, 'Samsung Internet'], [/UCBrowser\/(\d+)/i, 'UC Browser'],
    [/Firefox\/(\d+)/i, 'Firefox'], [/(?:Chrome|CriOS)\/(\d+)/i, 'Chrome'], [/Version\/(\d+).*Safari/i, 'Safari']]
  for (const [re, nom] of t) { const m = ua.match(re); if (m) return m[1] ? `${nom} ${m[1]}` : nom }
  return null
}

/** ua : en-tête User-Agent ; indices : modèle et plateforme donnés par le navigateur (Chrome, Edge) */
export function analyserAppareil(ua, indices = {}) {
  ua = String(ua || '')
  const majeure = Number(String(indices.version || '').split('.')[0])
  // Windows : version 13 et plus = Windows 11 (convention des navigateurs)
  const sys = indices.plateforme === 'Windows' && indices.version ? (majeure >= 13 ? 'Windows 11' : 'Windows 10') : indices.plateforme ? `${indices.plateforme === 'macOS' ? 'macOS' : indices.plateforme}${indices.version ? ` ${majeure}` : ''}` : systeme(ua)
  let modele = court(indices.modele, 80)
  if (!modele) {
    const m = ua.match(/Android [\d.]+;(?: [a-z]{2}[-_][a-z]{2};)? ([^;)]+?)(?: Build|\))/i)
    if (m && !/^K$/.test(m[1].trim())) modele = m[1].trim()   // « K » : modèle masqué par Chrome
  }
  let marque = null
  if (/iPhone/i.test(ua)) { marque = 'Apple'; modele = modele || 'iPhone' } else if (/iPad/i.test(ua)) { marque = 'Apple'; modele = modele || 'iPad' } else if (/Macintosh/i.test(ua)) { marque = 'Apple'; modele = modele || 'Mac' } else if (modele) marque = (MARQUES.find(([re]) => re.test(modele)) || [])[1] || null
  if (marque && modele && modele.toLowerCase().startsWith(marque.toLowerCase())) modele = modele.slice(marque.length).trim() || modele
  const mobile = indices.mobile === true || /Mobi|iPhone|Android.*Mobile/i.test(ua)
  const type = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua) && indices.mobile !== true) ? 'tablette' : mobile ? 'téléphone' : ua ? 'ordinateur' : null
  return { type_appareil: type, marque, modele: court(modele, 80), systeme: court(sys, 60), navigateur: court(navigateur(ua), 60) }
}

/** Indices envoyés par l'écran de connexion (navigator.userAgentData) */
export function lireIndices(b) {
  const a = b && typeof b === 'object' ? b : {}
  return { modele: court(a.modele, 80), plateforme: court(a.plateforme, 30), version: court(a.version, 20), mobile: a.mobile === true }
}

// ---------------------------------------------------------------- écriture
export async function enregistrer(req, { type, user_id = null, conducteur_id = null, nom = null, identifiant = null, succes, motif = null, appareil }) {
  try {
    const ua = court(req.headers['user-agent'], 400)
    const a = analyserAppareil(ua, lireIndices(appareil))
    const r = await execute(`INSERT INTO connexions (type, user_id, conducteur_id, nom, identifiant, succes, motif, ip, user_agent, type_appareil, marque, modele, systeme, navigateur, debut)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [type, user_id, conducteur_id, court(nom, 150), court(identifiant, 190), succes ? 1 : 0, court(motif, 150), court(req.ip, 45), ua, a.type_appareil, a.marque, a.modele, a.systeme, a.navigateur, now()])
    return r.insertId
  } catch (e) {
    console.error('[connexions]', e.message)   // le journal ne doit jamais empêcher la connexion
    return null
  }
}

/** Position envoyée juste après la connexion, si la personne l'a acceptée sur son appareil */
export async function position(connexionId, b) {
  const lat = Number(b?.latitude), lon = Number(b?.longitude), prec = Math.round(Number(b?.precision))
  if (!connexionId || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { ok: false }
  await execute('UPDATE connexions SET latitude = ?, longitude = ?, precision_m = ?, position_le = ? WHERE id = ? AND position_le IS NULL',
    [lat.toFixed(6), lon.toFixed(6), Number.isFinite(prec) && prec >= 0 ? Math.min(prec, 4000000000) : null, now(), connexionId])
  return { ok: true }
}

export async function terminer(connexionId, motif) {
  if (connexionId) await execute('UPDATE connexions SET fin = ?, fin_motif = ? WHERE id = ? AND fin IS NULL', [now(), court(motif, 60), connexionId])
}

/** Sessions fermées en bloc (compte archivé, mot de passe changé…) : leurs lignes du journal sont terminées */
export async function terminerSessions(table, colonne, id, motif, saufToken = null) {
  const rows = await query(`SELECT connexion_id FROM ${table} WHERE ${colonne} = ? AND connexion_id IS NOT NULL${saufToken ? ' AND token_hash <> ?' : ''}`, saufToken ? [id, saufToken] : [id])
  for (const r of rows) await terminer(r.connexion_id, motif)
}

// ---------------------------------------------------------------- lecture
export const COLONNES = `c.id, c.type, c.user_id, c.conducteur_id, c.nom, c.identifiant, c.succes, c.motif, c.ip, c.user_agent, c.type_appareil, c.marque, c.modele,
  c.systeme, c.navigateur, c.latitude, c.longitude, c.precision_m, c.position_le, c.debut, c.fin, c.fin_motif`

/** Sessions encore ouvertes (personnel et conducteurs), avec leur ligne du journal */
export async function sessionsOuvertes() {
  const t = nowSeconds()
  const perso = await query(`SELECT 'utilisateur' AS type_session, s.expires_at, s.connexion_id, u.nom AS personne, u.email AS identifiant_compte, ${COLONNES}
    FROM sessions s JOIN utilisateurs u ON u.id = s.user_id LEFT JOIN connexions c ON c.id = s.connexion_id WHERE s.expires_at > ?`, [t])
  const cond = await query(`SELECT 'conducteur' AS type_session, s.expires_at, s.connexion_id, CONCAT(ct.code, ' — ', ct.nom, COALESCE(CONCAT(' ', ct.prenom), '')) AS personne, ct.code AS identifiant_compte, ${COLONNES}
    FROM conducteurs_sessions s JOIN conducteurs ct ON ct.id = s.conducteur_id LEFT JOIN connexions c ON c.id = s.connexion_id WHERE s.expires_at > ?`, [t])
  return [...perso, ...cond].map(s => ({ ...s, expire_le: now(new Date(s.expires_at * 1000)) }))
    .sort((a, b) => String(b.debut || '').localeCompare(String(a.debut || '')))
}

/** Déconnexion à distance d'une session (repérée par sa ligne du journal) */
export async function fermerSession(typeSession, connexionId) {
  const table = typeSession === 'conducteur' ? 'conducteurs_sessions' : 'sessions'
  const r = await execute(`DELETE FROM ${table} WHERE connexion_id = ?`, [connexionId])
  await terminer(connexionId, 'Déconnecté par un administrateur')
  return r.affectedRows
}

export async function resume(depuis) {
  const r = await queryOne(`SELECT SUM(succes = 1) AS reussies, SUM(succes = 0) AS echecs, COUNT(DISTINCT CASE WHEN succes = 1 THEN COALESCE(CONCAT('u', user_id), CONCAT('c', conducteur_id)) END) AS personnes,
    COUNT(DISTINCT ip) AS ips FROM connexions WHERE debut >= ?`, [depuis])
  return { reussies: Number(r?.reussies || 0), echecs: Number(r?.echecs || 0), personnes: Number(r?.personnes || 0), ips: Number(r?.ips || 0) }
}
