/**
 * Suppression définitive d'un conducteur ou d'un client — réservée au rôle Super administrateur.
 *
 * Le super administrateur peut tout supprimer, même ce qui a déjà été payé : la fenêtre de confirmation
 * annonce alors les paiements et reçus effacés (conducteur) ou les commissions payées retirées (client).
 *
 * Ce qui part avec un conducteur : ses fiches de suivi (visites), toutes ses commissions, ses paiements et
 * leurs reçus, ses demandes de paiement, son login et ses photos. Ses clients restent, sans conducteur attribué.
 * Ce qui part avec un client : ses fiches de suivi, ses ventes (Odoo, hors Odoo, importées) et les commissions
 * liées (les paiements déjà faits restent, avec leur montant). L'Historique et le Journal d'audit gardent la trace.
 */
import { query, queryOne, execute, transaction, scalar, inList } from './db.js'
import { ApiError } from './util.js'
import { assertAgence } from './auth.js'
import { audit, evenement } from './journal.js'
import { supprimerFichier } from './storage.js'

export function exigerAdministrateur(user) {
  if (user?.role !== 'super-admin') throw new ApiError(403, 'Seul un super administrateur peut supprimer définitivement un conducteur ou un client.')
}

const n = async (sql, params) => Number(await scalar(sql, params))

/** Valeurs des champs ajoutés (Personnalisation) d'objets supprimés */
async function effacerPerso(entite, ids, conn) {
  if (!ids.length) return
  await execute(`DELETE v FROM champs_valeurs v JOIN champs_perso c ON c.id = v.champ_id WHERE c.entite = ? AND v.objet_id IN (${inList(ids)})`, [entite, ...ids], conn)
}

// ---------------------------------------------------------------- conducteur
async function chargerConducteur(id, user) {
  const c = await queryOne('SELECT * FROM conducteurs WHERE id = ?', [id])
  if (!c) throw new ApiError(404, 'Conducteur introuvable.')
  assertAgence(user, c.agence_id)
  return c
}

export async function apercuConducteur(id, user) {
  exigerAdministrateur(user)
  const c = await chargerConducteur(id, user)
  return {
    nom: `${c.code} — ${[c.nom, c.prenom].filter(Boolean).join(' ')}`,
    paiements: await n('SELECT COUNT(*) FROM paiements WHERE conducteur_id = ?', [c.id]),
    montant_paiements: await n('SELECT COALESCE(SUM(montant_net), 0) FROM paiements WHERE conducteur_id = ?', [c.id]),
    fiches: await n('SELECT COUNT(*) FROM fiches_suivi WHERE conducteur_id = ?', [c.id]),
    commissions: await n('SELECT COUNT(*) FROM commissions WHERE conducteur_id = ?', [c.id]),
    montant_commissions: await n('SELECT COALESCE(SUM(montant), 0) FROM commissions WHERE conducteur_id = ?', [c.id]),
    clients: await n('SELECT COUNT(*) FROM clients WHERE conducteur_id = ?', [c.id]),
    demandes: await n('SELECT COUNT(*) FROM demandes_paiement WHERE conducteur_id = ?', [c.id]),
  }
}

export async function supprimerConducteur(req, user, id) {
  const a = await apercuConducteur(id, user)
  const c = await chargerConducteur(id, user)
  const fiches = (await query('SELECT id FROM fiches_suivi WHERE conducteur_id = ?', [c.id])).map(x => x.id)
  const recus = (await query('SELECT signature FROM paiements WHERE conducteur_id = ? AND signature IS NOT NULL', [c.id])).map(x => x.signature)
  await transaction(async conn => {
    await execute('DELETE FROM commissions WHERE conducteur_id = ?', [c.id], conn)
    await execute('DELETE FROM demandes_paiement WHERE conducteur_id = ?', [c.id], conn)
    await execute('DELETE FROM paiements WHERE conducteur_id = ?', [c.id], conn)
    await effacerPerso('fiches', fiches, conn)
    // les ventes et alertes liées à ces fiches perdent le lien (clé étrangère ON DELETE SET NULL)
    await execute('DELETE FROM fiches_suivi WHERE conducteur_id = ?', [c.id], conn)
    await effacerPerso('conducteurs', [c.id], conn)
    // login, sessions : ON DELETE CASCADE ; clients, alertes, inscription : conducteur remis à vide
    await execute('DELETE FROM conducteurs WHERE id = ?', [c.id], conn)
    await evenement('conducteur', 'supprime', `Conducteur ${a.nom} supprimé définitivement (${a.fiches} visite(s), ${a.commissions} commission(s), ${a.paiements} paiement(s), ${a.clients} client(s) détaché(s))`, { agence_id: c.agence_id, user_id: user.id }, null, conn)
  })
  // photos : effacées sauf si le dossier d'inscription les utilise encore
  for (const f of recus) supprimerFichier(f)
  for (const f of [c.photo, c.cin_recto, c.cin_verso, c.charte_signature].filter(Boolean)) {
    const garde = await n('SELECT COUNT(*) FROM inscriptions_conducteurs WHERE photo = ? OR cin_recto = ? OR cin_verso = ?', [f, f, f])
    if (!garde) supprimerFichier(f)
  }
  await audit(req, user, 'supprimer', 'conducteurs', c.id, `${a.nom} : ${a.fiches} visite(s), ${a.commissions} commission(s), ${a.paiements} paiement(s) (${a.montant_paiements} Ar), ${a.clients} client(s) détaché(s)`)
  return { ok: true }
}

// ---------------------------------------------------------------- client
async function chargerClient(id, user) {
  const cl = await queryOne('SELECT * FROM clients WHERE id = ?', [id])
  if (!cl) throw new ApiError(404, 'Client introuvable.')
  assertAgence(user, cl.agence_id)
  return cl
}

export async function apercuClient(id, user) {
  exigerAdministrateur(user)
  const cl = await chargerClient(id, user)
  return {
    nom: `${[cl.nom, cl.prenom].filter(Boolean).join(' ')} (${cl.telephone})`,
    commissions_payees: await n('SELECT COUNT(*) FROM commissions WHERE client_id = ? AND paiement_id IS NOT NULL', [cl.id]),
    montant_payees: await n('SELECT COALESCE(SUM(montant), 0) FROM commissions WHERE client_id = ? AND paiement_id IS NOT NULL', [cl.id]),
    fiches: await n('SELECT COUNT(*) FROM fiches_suivi WHERE client_id = ?', [cl.id]),
    ventes: await n('SELECT COUNT(*) FROM ventes WHERE client_id = ?', [cl.id]),
    montant_ventes: await n('SELECT COALESCE(SUM(montant_total), 0) FROM ventes WHERE client_id = ?', [cl.id]),
    commissions: await n('SELECT COUNT(*) FROM commissions WHERE client_id = ?', [cl.id]),
    montant_commissions: await n('SELECT COALESCE(SUM(montant), 0) FROM commissions WHERE client_id = ?', [cl.id]),
    odoo: !!cl.odoo_partenaire_id,
  }
}

export async function supprimerClient(req, user, id) {
  const a = await apercuClient(id, user)
  const cl = await chargerClient(id, user)
  const fiches = (await query('SELECT id FROM fiches_suivi WHERE client_id = ?', [cl.id])).map(x => x.id)
  const ventes = (await query('SELECT id FROM ventes WHERE client_id = ?', [cl.id])).map(x => x.id)
  await transaction(async conn => {
    await execute('DELETE FROM commissions WHERE client_id = ?', [cl.id], conn)
    await effacerPerso('achats', ventes, conn)
    await execute('DELETE FROM ventes WHERE client_id = ?', [cl.id], conn)
    await effacerPerso('fiches', fiches, conn)
    await execute('DELETE FROM fiches_suivi WHERE client_id = ?', [cl.id], conn)
    await effacerPerso('clients', [cl.id], conn)
    await execute('DELETE FROM clients WHERE id = ?', [cl.id], conn)
    await evenement('client', 'supprime', `Client ${a.nom} supprimé définitivement (${a.fiches} visite(s), ${a.ventes} vente(s), ${a.commissions} commission(s) dont ${a.commissions_payees} déjà payée(s))`, { agence_id: cl.agence_id, user_id: user.id }, null, conn)
  })
  await audit(req, user, 'supprimer', 'clients', cl.id, `${a.nom} : ${a.fiches} visite(s), ${a.ventes} vente(s), ${a.commissions} commission(s)`)
  return { ok: true }
}
