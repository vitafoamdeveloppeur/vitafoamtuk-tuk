/** Informations de connexion envoyées au journal des connexions (Réglages › Connexions) */
import { post } from './api.js'

/** Modèle et système de l'appareil, quand le navigateur les donne (Chrome, Edge, navigateurs Android récents) */
export async function indicesAppareil() {
  const d = navigator.userAgentData
  if (!d) return undefined
  try {
    const h = await Promise.race([d.getHighEntropyValues(['model', 'platformVersion']), new Promise(r => setTimeout(() => r(null), 800))])
    return { modele: h?.model || null, plateforme: d.platform || null, version: h?.platformVersion || null, mobile: !!d.mobile }
  } catch {
    return { plateforme: d.platform || null, mobile: !!d.mobile }
  }
}

/** Position de l'appareil juste après la connexion : le navigateur demande l'accord de la personne */
export function envoyerPosition(chemin) {
  if (!navigator.geolocation || !window.isSecureContext) return
  navigator.geolocation.getCurrentPosition(
    p => post(chemin, { latitude: p.coords.latitude, longitude: p.coords.longitude, precision: p.coords.accuracy }).catch(() => {}),
    () => {},
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
  )
}

export const MENTION = 'Pour la sécurité des comptes, chaque connexion est enregistrée (appareil, adresse IP et, si vous l’acceptez, position).'
