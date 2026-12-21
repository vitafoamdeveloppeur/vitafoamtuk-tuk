import { useState } from 'react'
import { post, put, qs, exportUrl } from '../lib/api.js'
import { ariary, dateFr, tel, nomComplet } from '../lib/format.js'
import { navigate } from '../lib/router.js'
import {
  useApp, useCan, useApi, useFilters, useAction, PageHead, Card, DataTable, Pagination, Toolbar, PlusFiltres, SearchBox, Select, AgenceSelect, PeriodePicker,
  Badge, Button, ErrorBox, Loading, Modal, Field, Input, Textarea, DL, Timeline, Link, Icon, Info,
} from '../components/ui.jsx'
import { ChampsAjoutes, useFormulaire } from '../components/perso.jsx'
import ImportModal from '../components/Import.jsx'
import SuppressionModal, { estSuperAdmin } from '../components/Suppression.jsx'

const aujourdhui = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Indian/Antananarivo' })

/** Lien vers le document Odoo, ou mention « hors Odoo » pour un achat validé manuellement */
function DocumentVente({ v, typeLibelle, lien }) {
  const { odoo, odooUrl } = useApp()
  if (v.manuelle) return <>{v.reference}<div className="muted small">{odoo ? 'Achat hors Odoo' : 'Achat déclaré'}</div></>
  if (v.importee) return <>{v.reference}<div className="muted small">{typeLibelle} importée</div></>
  if (!lien) return <>{v.reference}<div className="muted small">{typeLibelle}</div></>
  return <>{odooUrl ? <a href={`${odooUrl}/web#id=${v.odoo_id}&model=${v.odoo_modele}&view_type=form`} target="_blank" rel="noreferrer">{v.reference}</a> : v.reference}<div className="muted small">{typeLibelle}</div></>
}

/** Valider, refuser ou annuler un achat hors Odoo : validateur de l'agence ou super administrateur */
function ActionsVente({ v, onDone }) {
  const { ref } = useApp()
  const [busy, run] = useAction()
  const [motif, setMotif] = useState(null)
  if (!v.peut_valider || v.etat === 'cancel') return null
  const attente = v.etat === 'draft'
  const valider = () => run('v', () => post(`ventes/${v.id}/approuver`),
    r => `Achat ${r.reference} validé. ${r.credit.montant ? `${ariary(r.credit.montant)} crédités au conducteur ${r.conducteur}.`
      : r.credit.attente ? `Commission de ${ariary(r.credit.attente)} à valider : ${r.credit.raison}`
      : ['bloquee', 'rejetee'].includes(r.commission_statut) ? `Conducteur ${r.conducteur} non crédité : commission ${ref.STATUTS_COMMISSION[r.commission_statut].toLowerCase()}.`
      : 'Rien à créditer : le conducteur a déjà reçu le montant prévu pour ce client.'}`, onDone)
  const refuser = () => run('r', () => post(`ventes/${v.id}/refuser`, { motif }), attente ? 'Achat refusé.' : 'Achat annulé, commission recalculée.', () => { setMotif(null); onDone() })
  return (
    <><div className="row-actions">
      {attente && <Button icon="check" busy={busy === 'v'} onClick={valider}>Valider</Button>}
      <Button variant="ghost" onClick={() => setMotif('')}>{attente ? 'Refuser' : 'Annuler'}</Button>
    </div>
      {motif !== null && (
        <Modal title={`${attente ? 'Refuser' : 'Annuler'} l’achat ${v.reference}`} onClose={() => setMotif(null)} footer={<><Button variant="ghost" onClick={() => setMotif(null)}>Fermer</Button>
          <Button icon="cancel" busy={busy === 'r'} onClick={refuser} disabled={!motif.trim()}>{attente ? 'Refuser l’achat' : 'Annuler l’achat'}</Button></>}>
          <p>{attente ? 'L’achat ne sera pas compté et aucune commission ne sera versée.'
            : 'La commission liée est annulée si elle n’est pas encore payée ; sinon, une régularisation est déduite du prochain paiement du conducteur.'}</p>
          <Field label="Motif" required><Textarea value={motif} onChange={setMotif} maxLength={200} /></Field>
        </Modal>
      )}
    </>
  )
}

export default function Clients({ path, params }) {
  if (path === '/ventes') return <Ventes />
  return params.id ? <FicheClient id={params.id} /> : <Liste />
}

function Liste() {
  const can = useCan()
  const form = useFormulaire('clients')
  const { odoo, agences } = useApp()
  const [f, set] = useFilters({})
  const [importer, setImporter] = useState(false)
  const { data, error, loading, reload } = useApi(`clients${qs(f)}`)
  return (
    <>
      <PageHead title="Clients" subtitle="Clients amenés par les conducteurs (attribution 12 mois)">
        {can('clients.exporter') && <a className="btn btn-ghost" href={exportUrl('clients', f)}><Icon name="download" size={18} /> Export Excel (CSV)</a>}
        {can('clients.importer') && <Button variant="ghost" icon="upload" onClick={() => setImporter(true)}>Importer</Button>}
      </PageHead>
      {importer && <ImportModal titre="Importer des clients" url="clients/import" nomModele="modele_clients.csv" onClose={() => setImporter(false)} onDone={reload}
        modele={[['Nom', 'Prénom', 'Téléphone', 'Quartier', 'Code agence', ...form.colonnes.map(c => c.label)], ['RABE', 'Marie', '034 11 222 33', 'Analakely', agences[0]?.code || 'TNR', ...form.colonnes.map(() => '')]]}
        colonnes={[['Téléphone', 'obligatoire ; un téléphone déjà connu met à jour le client, sinon le client est créé'], ['Nom', 'obligatoire pour un nouveau client'], ['Prénom, Quartier', 'facultatifs'],
          ['Code agence', 'obligatoire pour un nouveau client (code ou nom de l’agence)'], ['Champs ajoutés', 'une colonne par champ ajouté dans Personnalisation, avec son nom exact']]}
        note="Le conducteur attributaire ne change pas par import : il vient toujours des fiches de suivi. Pour importer les ventes de ces clients, utilisez ensuite « Importer » dans Ventes."
        resultat={r => `${r.creer} client(s) créé(s), ${r.modifier} mis à jour.`} />}
      <Toolbar>
        <SearchBox value={f.q} onChange={v => set('q', v)} placeholder="Nom, téléphone, quartier, code conducteur" />
        <Select value={f.attribution} onChange={v => set('attribution', v)} options={{ active: 'Attribution en cours', libre: 'Sans attribution' }} placeholder="Toutes attributions" />
        {odoo && <Select value={f.odoo} onChange={v => set('odoo', v)} options={{ synchronise: 'Envoyé à Odoo', en_attente: 'En attente', erreur: 'Erreur Odoo' }} placeholder="Odoo : tous" />}
        <AgenceSelect value={f.agence} onChange={v => set('agence', v)} />
      </Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : (
          <DataTable rows={data?.rows} empty="Aucun client." onRow={r => navigate(`/clients/${r.id}`)} columns={[
            { label: 'Client', render: r => <b>{nomComplet(r.nom, r.prenom)}</b> }, { label: 'Téléphone', champ: 'clients.telephone', render: r => tel(r.telephone) },
            { label: 'Quartier', champ: 'clients.quartier', render: r => r.quartier || '—' }, { label: 'Agence', key: 'agence' },
            { label: 'Conducteur', render: r => r.conducteur_code || '—' },
            { label: "Fin d'attribution", render: r => dateFr(r.attribution_fin, false) }, { label: 'Visites', key: 'visites', num: true }, ...form.colonnes,
            odoo && { label: 'Odoo', render: r => <Badge statut={r.odoo_statut}>{{ synchronise: 'Envoyé', en_attente: 'En attente', erreur: 'Erreur' }[r.odoo_statut]}</Badge> },
          ].filter(Boolean)} />
        )}
      </Card>
      <Pagination data={data} onPage={p => set('page', p)} />
    </>
  )
}

function FicheClient({ id }) {
  const { ref, toast, odoo, user } = useApp()
  const [suppression, setSuppression] = useState(false)
  const horsOdoo = odoo ? ' (hors Odoo)' : ''
  const can = useCan()
  const form = useFormulaire('clients')
  const formAchat = useFormulaire('achats')
  const [busy, run] = useAction()
  const [edit, setEdit] = useState(null)
  const [achat, setAchat] = useState(null)
  const { data, error, loading, reload } = useApi(`clients/${id}`)
  if (loading && !data) return <Loading />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const { client: c, fiches, ventes, commissions, chronologie, fiches_achat: fichesAchat = [], validateur_vente: validateur } = data
  const save = async () => { try { await put(`clients/${c.id}`, edit); toast('Client modifié.'); setEdit(null); reload() } catch (e) { toast(e.message, 'erreur') } }
  const ouvrirAchat = () => setAchat({ fiche_suivi_id: String(fichesAchat[0]?.id || ''), niveau: 'entree_gamme', montant: '', date: aujourdhui(), reference: '', commentaire: '', perso: {} })
  const ficheChoisie = achat && fichesAchat.find(x => String(x.id) === String(achat.fiche_suivi_id))
  const declarerAchat = () => run('achat', () => post(`clients/${c.id}/achats`, { ...achat, montant: Number(String(achat.montant).replace(/\s/g, '')) }),
    r => `Achat ${r.reference} déclaré : en attente de validation par ${r.validateur}.`, () => { setAchat(null); reload() })
  return (
    <>
      <PageHead title={nomComplet(c.nom, c.prenom)} subtitle={`${tel(c.telephone)} — ${c.agence}`} back="/clients">
        {can('fiches.creer') && c.conducteur_id && <Button icon="shopping_cart" onClick={ouvrirAchat} disabled={!fichesAchat.length || !validateur}
          title={!validateur ? 'Aucun validateur des ventes paramétré pour cette agence (Réglages › Agences)'
            : fichesAchat.length ? `Vente conclue${odoo ? ' sans document Odoo' : ''} : à faire valider par un validateur de l’agence` : 'Aucune visite validée de ce client avec son conducteur attributaire'}>Déclarer un achat{horsOdoo}</Button>}
        {can('clients.modifier') && <Button variant="ghost" icon="edit" onClick={() => setEdit({ nom: c.nom, prenom: c.prenom || '', quartier: c.quartier || '', perso: c.perso })}>Modifier</Button>}
        {odoo && can('ventes.synchroniser') && c.odoo_statut !== 'synchronise' && <Button variant="ghost" icon="sync" busy={busy === 'o'} onClick={() => run('o', () => post(`clients/${c.id}/odoo`), 'Client envoyé vers Odoo.', reload)}>Envoyer vers Odoo</Button>}
        {estSuperAdmin(user) && <Button variant="ghost" className="btn-texte-danger" icon="delete" onClick={() => setSuppression(true)}>Supprimer</Button>}
      </PageHead>
      {suppression && <SuppressionModal type="client" id={c.id} onClose={() => setSuppression(false)} />}
      {odoo && c.odoo_statut === 'erreur' && <Info tone="rouge" icon="sync_problem">Envoi vers Odoo en échec : {c.odoo_erreur}</Info>}
      {ventes.some(v => v.manuelle && v.etat === 'draft') && (ventes.some(v => v.peut_valider && v.etat === 'draft')
        ? <Info tone="orange" icon="hourglass_top">Un achat{horsOdoo} attend votre validation : bouton « Valider » dans le tableau « Ventes » ci-dessous.</Info>
        : <Info icon="hourglass_top">Un achat{horsOdoo} attend la validation de {validateur?.nom || 'du validateur de l’agence'}.</Info>)}
      <div className="grid-2">
        <Card title="Client">
          <DL items={[form.ligne('telephone', 'Téléphone', tel(c.telephone)), form.ligne('quartier', 'Quartier', c.quartier), ...form.lignes(c.perso), ['Agence', c.agence], ['Créé le', dateFr(c.created_at)],
            ...(odoo ? [['Contact Odoo', c.odoo_partenaire_id ? `#${c.odoo_partenaire_id}` : '—'], ['Dernier envoi Odoo', dateFr(c.odoo_synchronise_le)]] : [])]} />
        </Card>
        <Card title="Attribution">
          {c.conducteur_id ? <DL items={[['Conducteur', <Link key="c" to={`/conducteurs/${c.conducteur_id}`}>{c.conducteur_code} — {nomComplet(c.conducteur_nom, c.conducteur_prenom)}</Link>],
            ['Depuis le', dateFr(c.attribue_le, false)], ["Jusqu'au", dateFr(c.attribution_fin, false)]]} /> : <p className="muted">Aucune attribution en cours : le prochain conducteur qui l’amène sera attributaire.</p>}
        </Card>
      </div>
      <Card title="Visites" pad={false}>
        <DataTable rows={fiches} onRow={r => navigate(`/fiches/${r.id}`)} columns={[{ label: 'Fiche', render: r => <b>{r.numero}</b> }, { label: 'Date', render: r => dateFr(r.date_visite) },
          { label: 'Conducteur', key: 'conducteur_code' }, { label: 'Statut', render: r => <><Badge statut={r.statut} refName="STATUTS_FICHE" />{r.est_doublon ? <Badge statut="rejetee">Doublon</Badge> : null}</> }]} />
      </Card>
      <Card title="Ventes" pad={false}>
        <DataTable rows={ventes} empty="Aucune vente." columns={[{ label: 'Document', render: v => <DocumentVente v={v} typeLibelle={ref.TYPES_VENTE[v.type]} /> },
          { label: 'Date', render: v => dateFr(v.date_document, false) }, { label: 'État', key: 'etat_libelle' }, { label: 'Montant', num: true, render: v => ariary(v.montant_total) }, ...formAchat.colonnes,
          { label: '', render: v => <ActionsVente v={v} onDone={reload} /> }]} />
      </Card>
      <Card title="Commissions" pad={false}>
        <DataTable rows={commissions} empty="Aucune commission." columns={[{ label: 'Conducteur', key: 'conducteur_code' }, { label: 'Type', render: r => ref.TYPES_COMMISSION[r.type] },
          { label: 'Montant', num: true, render: r => ariary(r.montant) }, { label: 'Statut', render: r => <Badge statut={r.statut} refName="STATUTS_COMMISSION" /> }]} />
      </Card>
      <Card title="Chronologie"><Timeline items={chronologie} /></Card>
      {edit && (
        <Modal title="Modifier le client" onClose={() => setEdit(null)} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Annuler</Button><Button onClick={save}>Enregistrer</Button></>}>
          <Field champ="clients.nom" label="Nom" required><Input value={edit.nom} onChange={v => setEdit({ ...edit, nom: v })} /></Field>
          <Field champ="clients.prenom" label="Prénom"><Input value={edit.prenom} onChange={v => setEdit({ ...edit, prenom: v })} /></Field>
          <Field champ="clients.quartier" label="Quartier"><Input value={edit.quartier} onChange={v => setEdit({ ...edit, quartier: v })} /></Field>
          <ChampsAjoutes entite="clients" value={edit.perso} onChange={perso => setEdit({ ...edit, perso })} />
          <p className="muted small">Le téléphone identifie le client (contrôle doublon) : il ne se modifie pas.</p>
        </Modal>
      )}
      {achat && (
        <Modal title={`Déclarer un achat${horsOdoo}`} onClose={() => setAchat(null)} footer={<><Button variant="ghost" onClick={() => setAchat(null)}>Annuler</Button>
          <Button icon="send" busy={busy === 'achat'} onClick={declarerAchat} disabled={!achat.fiche_suivi_id || !achat.montant || !achat.commentaire.trim()}>Envoyer pour validation</Button></>}>
          <Info icon="info">{odoo ? 'La vente est conclue mais aucune facture n’arrive d’Odoo. ' : ''}L’achat sera soumis à <b>{validateur?.nom}</b>{validateur?.nom?.includes(' ou ') ? ', validateurs' : ', validateur'} des ventes de l’agence.
            Une fois validé, il compte comme une facture encaissée : la commission du conducteur <b>{c.conducteur_code}</b> est calculée selon le barème
            (ce qui est déjà accordé est déduit) et créditée aussitôt sur son compte.</Info>
          <Field champ="achats.fiche_suivi_id" label="Visite à l’origine de l’achat" required>
            <Select value={achat.fiche_suivi_id} onChange={v => setAchat({ ...achat, fiche_suivi_id: v })}
              options={fichesAchat.map(x => ({ value: String(x.id), label: `${x.numero} — ${dateFr(x.date_visite, false)} (achat avant le ${dateFr(x.date_limite, false)})` }))} />
          </Field>
          <Field champ="achats.niveau" label="Niveau du produit acheté" required hint="Facture mixte : choisissez le niveau le plus élevé.">
            <Select value={achat.niveau} onChange={v => setAchat({ ...achat, niveau: v })} options={ref.NIVEAUX_PRODUIT} />
          </Field>
          <Field champ="achats.montant" label="Montant de la vente (Ar)" required><Input inputMode="numeric" value={achat.montant} onChange={v => setAchat({ ...achat, montant: v.replace(/[^\d\s]/g, '') })} /></Field>
          <Field champ="achats.date" label="Date d’achat" required hint={ficheChoisie ? `Entre le ${dateFr(ficheChoisie.date_visite, false)} et le ${dateFr(ficheChoisie.date_limite, false)}` : undefined}>
            <Input type="date" value={achat.date} max={aujourdhui()} onChange={v => setAchat({ ...achat, date: v })} />
          </Field>
          <Field champ="achats.reference" label="Référence (bon de livraison, ticket de caisse…)" hint="Facultatif : un numéro MAN-xxxxx est attribué sinon."><Input value={achat.reference} onChange={v => setAchat({ ...achat, reference: v })} /></Field>
          <Field champ="achats.commentaire" label="Justification" required hint={odoo ? 'Pourquoi la vente n’apparaît pas dans Odoo.' : 'Ce qui prouve la vente (ticket, bon de livraison, vendeur…).'}><Textarea value={achat.commentaire} onChange={v => setAchat({ ...achat, commentaire: v })} maxLength={200} /></Field>
          <ChampsAjoutes entite="achats" value={achat.perso} onChange={perso => setAchat({ ...achat, perso })} />
        </Modal>
      )}
    </>
  )
}

function Ventes() {
  const { ref, odoo } = useApp()
  const [importer, setImporter] = useState(false)
  const formAchat = useFormulaire('achats')
  const can = useCan()
  const [f, set] = useFilters({})
  const [busy, run] = useAction()
  const { data, error, loading, reload } = useApi(`ventes${qs(f)}`)
  return (
    <>
      <PageHead title="Ventes" subtitle={odoo ? 'Devis, commandes et factures venus d’Odoo, et achats hors Odoo' : 'Achats déclarés dans l’application et leur validation'}>
        {can('ventes.exporter') && <a className="btn btn-ghost" href={exportUrl('ventes', f)}><Icon name="download" size={18} /> Export Excel (CSV)</a>}
        {can('ventes.importer') && <Button variant="ghost" icon="upload" onClick={() => setImporter(true)}>Importer</Button>}
        {odoo && can('ventes.synchroniser') && <Button icon="sync" busy={busy === 's'} onClick={() => run('s', () => post('odoo/synchroniser'), r => `${r.elements} document(s) importé(s), ${r.clients_envoyes} client(s) envoyé(s)${r.erreurs ? `, ${r.erreurs} erreur(s)` : ''}.`, reload)}>Synchroniser maintenant</Button>}
      </PageHead>
      <Toolbar>
        <SearchBox value={f.q} onChange={v => set('q', v)} placeholder="Référence, client, téléphone, code conducteur" />
        <Select value={f.origine} onChange={v => set('origine', v)} options={odoo ? { odoo: 'Odoo', manuel: 'Hors Odoo', a_approuver: 'Hors Odoo à valider', import: 'Importées' } : { a_approuver: 'À valider', manuel: 'Achats déclarés', import: 'Importées' }} placeholder={odoo ? 'Toutes origines' : 'Toutes les ventes'} />
        <PlusFiltres valeurs={{ type: f.type, paiement: f.paiement, agence: f.agence, du: f.du, au: f.au }} onEffacer={set}>
          <Select value={f.type} onChange={v => set('type', v)} options={ref.TYPES_VENTE} placeholder="Tous les documents" />
          <Select value={f.paiement} onChange={v => set('paiement', v)} options={ref.ETATS_PAIEMENT} placeholder="Tous paiements" />
          <AgenceSelect value={f.agence} onChange={v => set('agence', v)} />
          <PeriodePicker du={f.du} au={f.au} onChange={(du, au) => set({ du, au })} />
        </PlusFiltres>
      </Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : (
          <DataTable rows={data?.rows} empty={odoo ? 'Aucune vente importée.' : 'Aucune vente.'} columns={[
            { label: 'Document', render: v => <DocumentVente v={v} lien typeLibelle={ref.TYPES_VENTE[v.type]} /> },
            { label: 'Date', render: v => dateFr(v.date_document, false) },
            { label: 'Client', render: v => <Link to={`/clients/${v.client_id}`}>{nomComplet(v.client_nom, v.client_prenom)}</Link> },
            { label: 'Fiche', render: v => (v.fiche_suivi_id ? <Link to={`/fiches/${v.fiche_suivi_id}`}>{v.fiche}</Link> : '—') },
            { label: 'Conducteur', render: v => v.conducteur_code || '—' },
            { label: 'Niveau', render: v => <>{ref.NIVEAUX[v.niveau] || '—'}{v.niveau_par_defaut ? <div className="muted small">par défaut (produit non classé)</div> : null}</> },
            { label: 'État', render: v => <Badge statut={v.encaissee ? 'paid' : v.etat === 'cancel' ? 'cancel' : 'orange'}>{v.etat_libelle}</Badge> },
            { label: 'Montant', num: true, render: v => ariary(v.montant_total) }, ...formAchat.colonnes,
            { label: '', render: v => <ActionsVente v={v} onDone={reload} /> },
          ]} />
        )}
      </Card>
      <Pagination data={data} onPage={p => set('page', p)} />
      {importer && <ImportModal titre="Importer des ventes de clients" url="ventes/import" nomModele="modele_ventes.csv" onClose={() => setImporter(false)} onDone={reload}
        modele={[['Référence', 'Téléphone client', 'Date', 'Montant', 'Reste dû', 'Niveau', 'Type'], ['FAC-2026-0001', '034 11 222 33', '15/12/2026', '850000', '0', 'Matelas haut de gamme', 'Facture']]}
        colonnes={[['Référence', 'obligatoire ; une référence déjà présente pour ce client est ignorée'], ['Téléphone client', 'obligatoire ; le client doit déjà exister (importez d’abord les clients)'],
          ['Montant', 'obligatoire, en ariary'], ['Date', 'JJ/MM/AAAA'], ['Reste dû', 'facultatif, 0 par défaut'], ['Niveau', 'Entrée de gamme, Coussins ou Matelas haut de gamme'], ['Type', 'Facture (par défaut), Devis, Commande ou Avoir']]}
        note="Les ventes importées sont un historique : elles s’affichent sur la fiche du client et dans cette liste, mais ne créent aucune commission et ne comptent pas dans le chiffre d’affaires. Pour payer un conducteur sur un achat, utilisez « Déclarer un achat » sur la fiche du client."
        resultat={r => `${r.creer} vente(s) importée(s)${r.ignorer ? `, ${r.ignorer} déjà présente(s)` : ''}.`} />}
    </>
  )
}
