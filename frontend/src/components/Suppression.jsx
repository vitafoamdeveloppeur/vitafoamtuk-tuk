/**
 * Suppression définitive d'un conducteur, d'un client ou d'une agence vide (super administrateur seulement).
 * La fenêtre montre ce qui sera effacé, puis demande de taper SUPPRIMER pour confirmer.
 */
import { useState } from 'react'
import { del } from '../lib/api.js'
import { ariary } from '../lib/format.js'
import { navigate } from '../lib/router.js'
import { Button, ErrorBox, Field, Info, Input, Loading, Modal, useApi, useApp } from './ui.jsx'

export const estSuperAdmin = user => user?.role === 'super-admin'

const MOT = 'SUPPRIMER'

const TYPES = {
  conducteur: ['conducteurs', 'ce conducteur', 'Conducteur supprimé'],
  client: ['clients', 'ce client', 'Client supprimé'],
  agence: ['agences', 'cette agence', 'Agence supprimée'],
}

export default function SuppressionModal({ type, id, onClose }) {
  const { toast, reloadRef } = useApp()
  const [base, libelle, fait] = TYPES[type]
  const { data: a, error, loading } = useApi(`${base}/${id}/suppression`)
  const [mot, setMot] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const supprimer = async () => {
    setBusy(true); setErr(null)
    try {
      await del(`${base}/${id}`)
      toast(`${fait} définitivement.`)
      if (type === 'agence') reloadRef()
      navigate(`/${base}`, { replace: true })
    } catch (e) { setErr(e); setBusy(false) }
  }
  const lignes = !a ? [] : type === 'conducteur' ? [
    [a.fiches, 'fiche(s) de suivi (visites) effacée(s)'],
    [a.commissions, `commission(s) effacée(s)${a.montant_commissions ? ` (${ariary(a.montant_commissions)})` : ''}`],
    [a.paiements, `paiement(s) déjà fait(s) et leurs reçus effacés${a.montant_paiements ? ` (${ariary(a.montant_paiements)})` : ''}`, true],
    [a.demandes, 'demande(s) de paiement effacée(s)'],
    [a.clients, 'client(s) gardé(s), mais sans conducteur attribué'],
  ] : type === 'agence' ? [
    [a.utilisateurs, 'utilisateur(s) détaché(s) de cette agence (leurs comptes restent)'],
  ] : [
    [a.fiches, 'fiche(s) de suivi (visites) effacée(s)'],
    [a.ventes, `vente(s) effacée(s)${a.montant_ventes ? ` (${ariary(a.montant_ventes)})` : ''}`],
    [a.commissions, `commission(s) des conducteurs effacée(s)${a.montant_commissions ? ` (${ariary(a.montant_commissions)})` : ''}`],
    [a.commissions_payees, `de ces commissions déjà payée(s)${a.montant_payees ? ` (${ariary(a.montant_payees)})` : ''} : les paiements restent, sans ces lignes`, true],
  ]
  return (
    <Modal title={`Supprimer définitivement ${libelle} ?`} onClose={onClose} footer={<>
      <Button variant="ghost" onClick={onClose}>Annuler</Button>
      {a && !a.bloque && <Button variant="danger" icon="delete" busy={busy} disabled={mot.trim().toUpperCase() !== MOT} onClick={supprimer}>Supprimer définitivement</Button>}
    </>}>
      {loading && !a ? <Loading /> : error ? <ErrorBox error={error} /> : a && (
        <>
          <p><b>{a.nom}</b></p>
          {a.bloque ? <Info tone="orange" icon="block">{a.bloque}</Info> : <>
          <Info tone="rouge" icon="warning">Cette action ne peut pas être annulée. La suppression reste notée dans l’Historique et le Journal d’audit.</Info>
          <ul className="liste-suppression">{lignes.filter(([nb, , argent]) => nb || !argent).map(([nb, txt, argent]) => <li key={txt} className={argent ? 'texte-erreur' : nb ? '' : 'muted'}><b>{nb}</b> {txt}</li>)}</ul>
          {(a.paiements > 0 || a.commissions_payees > 0) && <p className="texte-erreur small">De l’argent a déjà été versé : pensez à exporter les paiements (Rémunération › Paiements) avant de supprimer si vous devez garder une trace comptable.</p>}
          {a.odoo && <p className="muted small">Le contact reste dans Odoo : seule la copie dans cette application est effacée.</p>}
          <ErrorBox error={err} />
          <Field label={`Pour confirmer, tapez ${MOT}`}><Input value={mot} onChange={setMot} autoComplete="off" placeholder={MOT} /></Field>
          </>}
        </>
      )}
    </Modal>
  )
}
