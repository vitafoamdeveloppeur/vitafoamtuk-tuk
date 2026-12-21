/**
 * Achats conclus sans document Odoo (« ventes hors Odoo »)
 *
 * Circuit :
 *  1. Un utilisateur de l'agence déclare l'achat depuis la fiche du client → vente « en attente d'approbation »
 *     (odoo_modele = 'manuel', etat = 'draft') : aucune commission.
 *  2. Un des validateurs des ventes de l'agence (table agence_validateurs, plusieurs possibles), ou un super administrateur, la valide ou la refuse.
 *  3. À l'approbation, la vente devient une facture encaissée (posted / paid) : le moteur de commissions la traite
 *     exactement comme une facture Odoo payée (barème par niveau, délai d'achat, déduction de ce qui est déjà accordé,
 *     puis crédit immédiat du conducteur : ses commissions de cette visite passent à « validée », prêtes à être payées).
 * La synchronisation Odoo ne touche jamais ces lignes (clé odoo_modele + odoo_id distincte).
 */
import { query, queryOne, execute, transaction, scalar } from './db.js'
import { ApiError, regle, text, textOrNull, recordId, oneOf, now, today, validDate, dateFr, ariary, parseJson } from './util.js'
import { NIVEAUX_PRODUIT, lib } from './ref.js'
import { assertAgence } from './auth.js'
import * as P from './parametres.js'
import { evenement, liensFiche } from './journal.js'
import { envoyerModele } from './mail.js'
import * as Fiches from './fiches.js'
import * as Commissions from './commissions.js'
import * as Agences from './agences.js'

export const MODELE_MANUEL = 'manuel'

/**
 * Validateurs des ventes hors Odoo de l'agence, regroupés : { ids, nom (« A, B »), emails } — null s'il n'y en a aucun d'actif
 */
export async function validateurAgence(agenceId, conn) {
  const l = await Agences.validateurs(agenceId, conn)
  if (!l.length) return null
  return { id: l[0].id, ids: l.map(x => x.id), nom: l.length > 1 ? `${l.slice(0, -1).map(x => x.nom).join(', ')} ou ${l.at(-1).nom}` : l[0].nom, emails: l.map(x => x.email).filter(Boolean) }
}

/** Un validateur de l'agence traite ses achats hors Odoo ; le super administrateur ceux de toutes les agences */
export function peutValider(user, validateurs) {
  if (user.role === 'super-admin') return true
  const ids = Array.isArray(validateurs) ? validateurs : typeof validateurs === 'string' ? validateurs.split(',').map(Number) : validateurs ? [validateurs] : []
  return ids.includes(user.id)
}

/** Règles qu'une vente hors Odoo doit respecter, contrôlées à la déclaration puis de nouveau à l'approbation */
async function controlerFiche(client, fiche, date) {
  if (fiche.statut === 'enregistree') throw regle(`La visite ${fiche.numero} doit d'abord être validée.`)
  if (fiche.statut === 'rejetee') throw regle(`La visite ${fiche.numero} a été rejetée : aucun achat ne peut y être rattaché.`)
  if (client.conducteur_id !== fiche.conducteur_id) throw regle("Le conducteur de cette visite n'est pas l'attributaire du client : aucune commission ne peut lui être versée.")
  const jourVisite = String(fiche.date_visite).slice(0, 10)
  if (!client.attribue_le || jourVisite < client.attribue_le || jourVisite > client.attribution_fin) throw regle(`La visite ${fiche.numero} est hors de la période d'attribution du client.`)
  if (date < jourVisite) throw regle(`L'achat ne peut pas précéder la visite (${dateFr(fiche.date_visite)}).`)
  if (date > fiche.date_limite) throw regle(`Achat hors délai : la visite ${fiche.numero} devait aboutir avant le ${dateFr(fiche.date_limite)}. Seule la visite est rémunérée.`)
}

/** Étape 1 : déclaration de l'achat (en attente d'approbation) */
export async function declarer(clientId, body, user) {
  const b = body || {}
  const ficheId = recordId(b.fiche_suivi_id)
  const niveau = oneOf(b.niveau, NIVEAUX_PRODUIT, 'Niveau du produit')
  const montant = Math.round(Number(b.montant))
  if (!Number.isFinite(montant) || montant <= 0) throw regle('Indiquez le montant de la vente (en ariary).')
  const date = b.date || today()
  if (!validDate(date)) throw regle("Date d'achat invalide.")
  if (date > today()) throw regle("La date d'achat ne peut pas être dans le futur.")
  const reference = textOrNull(b.reference, 'Référence (bon, ticket de caisse)', { max: 80 })
  const commentaire = text(b.commentaire, 'Justification', { required: true, max: 200 })

  const res = await transaction(async conn => {
    const client = await queryOne('SELECT * FROM clients WHERE id = ? FOR UPDATE', [clientId], conn)
    if (!client) throw new ApiError(404, 'Client introuvable.')
    assertAgence(user, client.agence_id)
    const fiche = await queryOne('SELECT f.*, a.nom AS agence FROM fiches_suivi f JOIN agences a ON a.id = f.agence_id WHERE f.id = ? AND f.client_id = ?', [ficheId, client.id], conn)
    if (!fiche) throw regle('Cette visite ne concerne pas ce client.')
    assertAgence(user, fiche.agence_id)
    await controlerFiche(client, fiche, date)
    const validateur = await validateurAgence(fiche.agence_id, conn)
    if (!validateur) throw regle(`Aucun validateur des ventes hors Odoo n'est paramétré pour l'agence ${fiche.agence} (Réglages › Agences).`)
    const enAttente = await queryOne("SELECT reference FROM ventes WHERE odoo_modele = ? AND fiche_suivi_id = ? AND etat = 'draft' LIMIT 1", [MODELE_MANUEL, fiche.id], conn)
    if (enAttente) throw regle(`L'achat ${enAttente.reference} de cette visite attend déjà la validation de ${validateur.nom}.`)

    const odooId = Number(await scalar('SELECT COALESCE(MAX(odoo_id), 0) + 1 FROM ventes WHERE odoo_modele = ? FOR UPDATE', [MODELE_MANUEL], conn))
    const ref = reference || `MAN-${String(odooId).padStart(5, '0')}`
    const lignes = [{ produit: `Achat hors Odoo — ${lib(NIVEAUX_PRODUIT, niveau)}`, niveau, montant, commentaire, declare_par: user.id, declare_par_nom: user.nom, declare_le: now() }]
    const id = (await execute(`INSERT INTO ventes (odoo_modele, odoo_id, type, reference, client_id, fiche_suivi_id, agence_id, etat, etat_paiement,
        montant_total, montant_restant, niveau, niveau_par_defaut, lignes, date_document, created_at)
      VALUES (?, ?, 'facture', ?, ?, ?, ?, 'draft', 'not_paid', ?, ?, ?, 0, ?, ?, ?)`,
    [MODELE_MANUEL, odooId, ref, client.id, fiche.id, fiche.agence_id, montant, montant, niveau, JSON.stringify(lignes), date, now()], conn)).insertId
    await evenement('vente', 'declaration', `Achat hors Odoo ${ref} déclaré : ${ariary(montant)} (${lib(NIVEAUX_PRODUIT, niveau)}) — en attente de validation par ${validateur.nom}. ${commentaire}`,
      liensFiche(fiche, user.id), montant, conn)
    return { id, reference: ref, validateur, agence: fiche.agence, client: [client.nom, client.prenom].filter(Boolean).join(' '), montant }
  })

  await envoyerModele('vente_a_approuver', res.validateur.emails, {
    reference: res.reference, montant: ariary(res.montant), client: res.client, agence: res.agence, declarant: user.nom,
  }).catch(e => console.error('[mail]', e.message))
  return { id: res.id, reference: res.reference, validateur: res.validateur.nom }
}

/** Charge une vente hors Odoo et vérifie que l'utilisateur peut la valider */
async function chargerPourValidateur(venteId, user, conn) {
  const vente = await queryOne('SELECT * FROM ventes WHERE id = ? FOR UPDATE', [venteId], conn)
  if (!vente) throw new ApiError(404, 'Vente introuvable.')
  if (vente.odoo_modele !== MODELE_MANUEL) throw regle("Cette vente vient d'Odoo : elle se gère dans Odoo.")
  const validateur = await validateurAgence(vente.agence_id, conn)
  if (!peutValider(user, validateur?.ids)) {
    if (!validateur) throw regle("Aucun validateur des ventes hors Odoo n'est paramétré pour cette agence (Réglages › Agences).")
    throw new ApiError(403, `Seul ${validateur.nom} (validateur${validateur.ids.length > 1 ? 's' : ''} des ventes de cette agence) ou un super administrateur peut traiter cet achat.`)
  }
  const fiche = vente.fiche_suivi_id ? await queryOne('SELECT * FROM fiches_suivi WHERE id = ?', [vente.fiche_suivi_id], conn) : null
  return { vente, fiche, lignes: parseJson(vente.lignes, []) || [] }
}
const liensVente = (vente, fiche, userId) => (fiche ? liensFiche(fiche, userId) : { agence_id: vente.agence_id, client_id: vente.client_id, user_id: userId })

async function apres(vente) {
  if (vente.fiche_suivi_id) await Fiches.majStatutDepuisVentes(vente.fiche_suivi_id)
  await Commissions.recalculerClient(vente.client_id)
}

/** Étape 2 : approbation par le validateur → facture encaissée, la commission du conducteur est calculée */
export async function approuver(venteId, user) {
  const vente = await transaction(async conn => {
    const { vente: v, fiche, lignes } = await chargerPourValidateur(venteId, user, conn)
    if (v.etat !== 'draft') throw regle("Seul un achat en attente de validation peut être validé.")
    if (lignes[0]?.declare_par === user.id && await P.get('separation_saisie_validation')) throw regle('Séparation des tâches : vous avez déclaré cet achat, vous ne pouvez pas le valider.')
    const client = await queryOne('SELECT * FROM clients WHERE id = ? FOR UPDATE', [v.client_id], conn)
    if (!fiche) throw regle("La visite d'origine n'existe plus : refusez cet achat.")
    await controlerFiche(client, fiche, v.date_document)
    lignes[0] = { ...lignes[0], approuve_par: user.id, approuve_par_nom: user.nom, approuve_le: now() }
    await execute("UPDATE ventes SET etat = 'posted', etat_paiement = 'paid', montant_restant = 0, encaisse_le = ?, lignes = ?, updated_at = ? WHERE id = ?",
      [now(), JSON.stringify(lignes), now(), v.id], conn)
    await evenement('vente', 'approbation', `Achat hors Odoo ${v.reference} validé par ${user.nom} (${ariary(v.montant_total)})`, liensVente(v, fiche, user.id), v.montant_total, conn)
    return v
  })
  await apres(vente)
  const credit = await Commissions.crediterAchat(vente, user)
  const c = await queryOne(`SELECT ct.code, (SELECT cm.statut FROM commissions cm WHERE cm.vente_id = ? AND cm.statut <> 'annulee' ORDER BY cm.id DESC LIMIT 1) AS statut
    FROM fiches_suivi f JOIN conducteurs ct ON ct.id = f.conducteur_id WHERE f.id = ?`, [vente.id, vente.fiche_suivi_id])
  return { ok: true, reference: vente.reference, conducteur: c?.code, credit, commission_statut: c?.statut || null }
}

/** Refus (achat en attente) ou annulation (achat déjà approuvé : complément annulé s'il n'est pas payé, sinon régularisé) */
export async function refuser(venteId, motif, user) {
  const m = text(motif, 'Motif', { required: true, max: 200 })
  const vente = await transaction(async conn => {
    const { vente: v, fiche, lignes } = await chargerPourValidateur(venteId, user, conn)
    if (v.etat === 'cancel') throw regle('Cet achat est déjà refusé ou annulé.')
    const action = v.etat === 'draft' ? 'refus' : 'annulation'
    lignes[0] = { ...lignes[0], [`${action}_par_nom`]: user.nom, [`${action}_le`]: now(), motif: m }
    // 'refuse' : jamais approuvé, sans effet sur la visite ; 'cancel' : vente approuvée puis annulée
    await execute("UPDATE ventes SET etat = 'cancel', etat_paiement = ?, lignes = ?, updated_at = ? WHERE id = ?",
      [action === 'refus' ? 'refuse' : 'cancel', JSON.stringify(lignes), now(), v.id], conn)
    await evenement('vente', action, `Achat hors Odoo ${v.reference} ${action === 'refus' ? 'refusé' : 'annulé'} par ${user.nom} : ${m}`, liensVente(v, fiche, user.id),
      action === 'refus' ? 0 : -v.montant_total, conn)
    return v
  })
  await apres(vente)
  return { ok: true }
}

/** Visites d'un client auxquelles un achat hors Odoo peut être rattaché */
export const fichesEligibles = clientId => query(`SELECT f.id, f.numero, f.date_visite, f.date_limite, f.statut, ct.code AS conducteur_code
  FROM fiches_suivi f JOIN clients cl ON cl.id = f.client_id JOIN conducteurs ct ON ct.id = f.conducteur_id
  WHERE f.client_id = ? AND f.conducteur_id = cl.conducteur_id AND f.statut NOT IN ('enregistree', 'rejetee')
    AND DATE(f.date_visite) BETWEEN cl.attribue_le AND cl.attribution_fin
  ORDER BY f.date_visite DESC`, [clientId])
