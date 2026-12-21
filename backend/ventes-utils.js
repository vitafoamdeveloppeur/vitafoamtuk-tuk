/** Règles de lecture d'une vente Odoo */
import { ETATS_PAIEMENT, lib } from './ref.js'

/** Facture Odoo, ou achat validé manuellement hors Odoo (enregistré comme une facture encaissée) */
export const estFacture = v => v.odoo_modele === 'account.move' || v.odoo_modele === 'manuel'
export const estManuelle = v => v.odoo_modele === 'manuel'
/** Vente importée d'un fichier : historique seulement, sans commission ni chiffre d'affaires */
export const estImportee = v => v.odoo_modele === 'import'
/** Achat hors Odoo pas (encore) approuvé : en attente ou refusé. Il ne compte nulle part. */
export const estNonApprouvee = v => estManuelle(v) && (v.etat === 'draft' || v.etat_paiement === 'refuse')
export const estEncaissee = v => estFacture(v) && v.type === 'facture' && v.etat === 'posted' && v.etat_paiement === 'paid'
export const estAnnulee = v => v.etat === 'cancel' || v.etat_paiement === 'reversed'

export function libelleEtat(v) {
  if (estImportee(v)) return v.etat_paiement === 'partial' ? 'Importée (reste dû)' : 'Importée'
  if (estManuelle(v)) return { draft: 'En attente de validation', posted: 'Validée (hors Odoo)' }[v.etat] || (v.etat_paiement === 'refuse' ? 'Refusée' : 'Annulée')
  if (estFacture(v)) return v.etat === 'cancel' ? 'Annulée' : v.etat === 'draft' ? 'Brouillon' : lib(ETATS_PAIEMENT, v.etat_paiement)
  return { draft: 'Devis', sent: 'Devis envoyé', sale: 'Commande confirmée', done: 'Verrouillée', cancel: 'Annulée' }[v.etat] || v.etat
}
