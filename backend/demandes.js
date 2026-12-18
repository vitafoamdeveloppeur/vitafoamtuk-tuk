/**
 * Demandes de paiement faites par les conducteurs depuis leur espace.
 * Une demande ne paie rien : le caissier paie comme d'habitude (paiements.js), ce qui clôt la demande.
 */
import { query, queryOne, execute, transaction, inList } from './db.js'
import { ApiError, regle, text, now, ariary } from './util.js'
import { evenement } from './journal.js'
import { apercu } from './paiements.js'

export const enAttente = (conducteurId, conn) => queryOne("SELECT id, montant, created_at FROM demandes_paiement WHERE conducteur_id = ? AND statut = 'en_attente' LIMIT 1", [conducteurId], conn)

/** Demande le paiement de tout ce qui est validé et non payé. Une seule demande ouverte à la fois. */
export function creer(conducteurId) {
  return transaction(async conn => {
    // Verrou partagé avec le paiement : pas de demande créée pendant qu'un caissier paie
    const c = await queryOne('SELECT id, code, agence_id FROM conducteurs WHERE id = ? FOR UPDATE', [conducteurId], conn)
    if (await enAttente(c.id, conn)) throw regle('Vous avez déjà une demande en attente.')
    const { net } = await apercu(c.id, conn)
    if (net <= 0) throw regle('Aucune commission validée à payer pour le moment.')
    const r = await execute('INSERT INTO demandes_paiement (conducteur_id, montant, created_at) VALUES (?, ?, ?)', [c.id, net, now()], conn)
    await evenement('paiement', 'demande', `${c.code} demande le paiement de ${ariary(net)}`, { agence_id: c.agence_id, conducteur_id: c.id }, net, conn)
    return { id: r.insertId, montant: net }
  })
}

export async function annuler(conducteurId) {
  const r = await execute("UPDATE demandes_paiement SET statut = 'annulee', traite_le = ? WHERE conducteur_id = ? AND statut = 'en_attente'", [now(), conducteurId])
  if (!r.affectedRows) throw regle('Cette demande a déjà été traitée.')
}

/** Demandes en attente dans les agences de l'utilisateur, avec le net réellement dû aujourd'hui */
export const liste = agenceIds => query(`SELECT d.id, d.montant, d.created_at, c.id AS conducteur_id, c.code, c.nom, c.prenom, c.mode_paiement, c.operateur_mobile, c.numero_mobile_money, a.nom AS agence,
    ac.paiement_modifie_le, (SELECT COALESCE(SUM(cm.montant), 0) FROM commissions cm WHERE cm.conducteur_id = c.id AND cm.statut = 'validee' AND cm.paiement_id IS NULL) AS net
  FROM demandes_paiement d JOIN conducteurs c ON c.id = d.conducteur_id JOIN agences a ON a.id = c.agence_id LEFT JOIN conducteurs_acces ac ON ac.conducteur_id = c.id
  WHERE d.statut = 'en_attente' AND c.agence_id IN (${inList(agenceIds)}) ORDER BY d.created_at`, agenceIds).then(l => l.map(d => ({ ...d, net: Number(d.net) })))

export async function refuser(id, motifSaisi, user) {
  const motif = text(motifSaisi, 'Motif du refus', { required: true, max: 250 })
  const d = await queryOne('SELECT d.id, d.montant, c.id AS conducteur_id, c.code, c.agence_id FROM demandes_paiement d JOIN conducteurs c ON c.id = d.conducteur_id WHERE d.id = ?', [id])
  if (!d) throw new ApiError(404, 'Demande introuvable.')
  if (!user.agenceIds.includes(d.agence_id)) throw new ApiError(403, "Vous n'avez pas accès à ce conducteur.")
  const r = await execute("UPDATE demandes_paiement SET statut = 'refusee', motif = ?, traite_par = ?, traite_le = ? WHERE id = ? AND statut = 'en_attente'", [motif, user.id, now(), d.id])
  if (!r.affectedRows) throw regle('Cette demande a déjà été traitée.')
  await evenement('paiement', 'demande_refusee', `Demande de paiement de ${d.code} refusée : ${motif}`, { agence_id: d.agence_id, conducteur_id: d.conducteur_id, user_id: user.id }, d.montant)
}
