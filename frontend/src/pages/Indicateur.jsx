import { qs } from '../lib/api.js'
import { ariary, dateFr, nombre, nomComplet, tel } from '../lib/format.js'
import { navigate } from '../lib/router.js'
import { useApp, useApi, useCan, useFilters, INDICATEURS, PageHead, Card, DataTable, Pagination, Toolbar, PeriodePicker, AgenceSelect, Select, Badge, ErrorBox, Loading } from '../components/ui.jsx'

const PRECISIONS = { conducteurs: 'Situation actuelle ; visites comptées sur la période.', acheteurs: 'Clients dont une visite de la période a abouti à un achat.', dues: 'Toutes les commissions non payées à ce jour, quelle que soit la période.' }

/** Détail d'un indicateur du tableau de bord : la liste exacte derrière le chiffre de la carte */
export default function Indicateur({ params }) {
  const { ref, odoo } = useApp()
  const can = useCan()
  const cle = params.cle
  const connu = Object.hasOwn(INDICATEURS, cle)
  const [f, set] = useFilters({})
  const { data, error, loading, reload } = useApi(connu ? `indicateurs/${cle}${qs(f)}` : null)
  if (!connu) return <ErrorBox error={new Error('Indicateur inconnu.')} />
  const conducteur = { label: 'Conducteur', render: r => <><b>{r.conducteur_code}</b><div className="muted small">{nomComplet(r.conducteur_nom, r.conducteur_prenom)}</div></> }
  const client = { label: 'Client', render: r => <b>{nomComplet(r.nom, r.prenom)}</b> }
  const clients = [client, { label: 'Téléphone', champ: 'clients.telephone', render: r => tel(r.telephone) }, { label: 'Quartier', champ: 'clients.quartier', render: r => r.quartier || '—' }, { label: 'Agence', key: 'agence' },
    { label: 'Amené par', key: 'conducteurs' }, { label: 'Dernière visite', render: r => dateFr(r.derniere_visite) }, { label: 'Visites', key: 'visites', num: true }]
  const commissions = [{ label: 'Date', render: r => dateFr(r.created_at) }, conducteur, { label: 'Client', render: r => nomComplet(r.client_nom, r.client_prenom) }, { label: 'Type', render: r => ref.TYPES_COMMISSION[r.type] },
    { label: 'Fiche', render: r => r.fiche || '—' }, { label: 'Statut', render: r => <Badge statut={r.statut} refName="STATUTS_COMMISSION" /> }, { label: 'Montant', num: true, render: r => ariary(r.montant) }]
  const vue = {
    conducteurs: { vers: r => `/conducteurs/${r.id}`, colonnes: [{ label: 'Code', render: r => <><b>{r.code}</b><div className="muted small">{ref.TYPES_VEHICULE[r.type]}</div></> }, { label: 'Nom', render: r => nomComplet(r.nom, r.prenom) },
      { label: 'Téléphone', render: r => tel(r.telephone) }, { label: 'Agence', key: 'agence' }, { label: 'Visites', key: 'visites', num: true }] },
    orientes: { vers: r => `/clients/${r.id}`, colonnes: clients }, acheteurs: { vers: r => `/clients/${r.id}`, colonnes: clients },
    ca: { vers: can('clients.lire') ? r => `/clients/${r.client_id}` : null, colonnes: [{ label: 'Facture', render: r => <><b>{r.reference}</b>{r.odoo_modele === 'manuel' && <div className="muted small">{odoo ? 'Hors Odoo' : 'Achat déclaré'}</div>}</> },
      { label: 'Date', render: r => dateFr(r.date_document, false) }, { label: 'Client', render: r => nomComplet(r.client_nom, r.client_prenom) }, { label: 'Conducteur', key: 'conducteur_code' }, { label: 'Agence', key: 'agence' },
      { label: 'Niveau', render: r => ref.NIVEAUX[r.niveau] || '—' }, { label: 'Montant', num: true, render: r => ariary(r.montant_total) }] },
    commissions: { vers: can('fiches.lire') ? r => r.fiche_suivi_id && `/fiches/${r.fiche_suivi_id}` : null, colonnes: commissions },
    dues: { vers: can('fiches.lire') ? r => r.fiche_suivi_id && `/fiches/${r.fiche_suivi_id}` : null, colonnes: commissions },
    payes: { vers: can('conducteurs.lire') ? r => `/conducteurs/${r.conducteur_id}` : null, colonnes: [{ label: 'N°', render: r => <b>{r.numero}</b> }, { label: 'Payé le', render: r => dateFr(r.paye_le) }, conducteur, { label: 'Mode', render: r => ref.MODES_PAIEMENT[r.mode] },
      { label: 'Payé par', key: 'paye_par_nom' }, { label: 'Agence', key: 'agence' }, { label: 'Net', num: true, render: r => ariary(r.montant_net) }] },
  }[cle]
  return (
    <>
      <PageHead title={INDICATEURS[cle][0]} subtitle={PRECISIONS[cle] || (data && `Du ${dateFr(data.periode.du, false)} au ${dateFr(data.periode.au, false)}`)} back="precedent" />
      <div className="segments" aria-label="Indicateur">
        {Object.entries(INDICATEURS).filter(([, [, d]]) => can(d)).map(([k, [l]]) => <button key={k} type="button" aria-pressed={k === cle} className={k === cle ? 'on' : ''} onClick={() => navigate(`/tableau-de-bord/detail/${k}${qs({ ...f, page: '' })}`, { replace: true })}>{l}</button>)}
      </div>
      <Toolbar>
        <PeriodePicker du={f.du} au={f.au} onChange={(du, au) => set({ du, au })} />
        <AgenceSelect value={f.agence} onChange={v => set('agence', v)} />
        <Select value={f.type} onChange={v => set('type', v)} options={ref.TYPES_VEHICULE} placeholder="Tous véhicules" aria-label="Type de véhicule" />
      </Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : data && (
        <>
          <Card pad={false} title={<>{nombre(data.total)} <span className="muted">{data.total > 1 ? 'éléments' : 'élément'}</span></>} actions={data.somme != null && <span>Total : <b>{ariary(data.somme)}</b></span>}>
            <DataTable rows={data.rows} empty="Rien sur cette période. Élargissez la période ou changez d’agence." columns={vue.colonnes} onRow={vue.vers ? r => { const l = vue.vers(r); if (l) navigate(l) } : null} />
          </Card>
          <Pagination data={data} onPage={p => set('page', p)} />
        </>
      )}
    </>
  )
}
