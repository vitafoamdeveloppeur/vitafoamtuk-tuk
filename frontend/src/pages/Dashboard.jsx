import { qs } from '../lib/api.js'
import { ariary, nombre, periodes, nomComplet, dateFr } from '../lib/format.js'
import { navigate } from '../lib/router.js'
import { useApi, useApp, useCan, useFilters, useDetail, PageHead, Stat, Card, BarChart, Loading, ErrorBox, Select, AgenceSelect, DataTable, Link, Badge, Empty, Toolbar, Icon } from '../components/ui.jsx'

export default function Dashboard() {
  const { ref } = useApp()
  const can = useCan()
  const P = periodes()
  // Filtres gardés dans l'adresse : on les retrouve en revenant d'un détail
  const [f, set] = useFilters({ periode: 'mois' })
  const per = P[f.periode] ? f.periode : 'mois'
  const agence = f.agence || ''
  const type = f.type || ''
  const detail = useDetail({ du: P[per].du, au: P[per].au, agence, type })
  const { data, error, loading, reload } = useApi(`tableau-de-bord${qs({ du: P[per].du, au: P[per].au, agence, type })}`)
  const i = data?.indicateurs
  const a = data?.attente
  const taches = a ? [
    [a.fiches_a_valider, 'visites à valider', `/fiches${qs({ statut: 'enregistree', agence })}`, false, 'fiches.valider'],
    [a.commissions_a_valider, 'commissions à valider', `/commissions${qs({ statut: 'a_valider', agence })}`, false, 'commissions.valider'],
    [a.ventes_a_approuver, 'achats hors Odoo à valider', `/ventes${qs({ origine: 'a_approuver', agence })}`, false, 'ventes.lire'],
    [a.inscriptions, 'inscriptions de conducteurs à valider', '/inscriptions', false, 'inscriptions.valider'],
    [a.demandes_paiement, 'demandes de paiement', `/paiements${qs({ agence })}`, false, 'paiements.lire'],
    [a.commissions_a_payer, 'commissions à payer', `/paiements${qs({ agence })}`, false, 'paiements.lire'],
    [a.alertes_ouvertes, 'alertes ouvertes', `/alertes${qs({ agence })}`, true, 'alertes.lire'],
    [a.comptes_rendus_a_valider, 'comptes-rendus à relire', `/comptes-rendus${qs({ statut: 'brouillon', agence })}`, false, 'comptes_rendus.lire'],
  ].filter(t => t[0] > 0 && can(t[4])) : []
  return (
    <>
      <PageHead title="Tableau de bord" />
      <div className="filtre-barre">
        <div className="segments" role="tablist" aria-label="Période">
          {Object.entries(P).map(([k, v]) => <button key={k} type="button" role="tab" aria-selected={per === k} className={per === k ? 'on' : ''} onClick={() => set('periode', k)}>{v.label}</button>)}
        </div>
        <Toolbar>
          <AgenceSelect value={agence} onChange={v => set('agence', v)} />
          <Select value={type} onChange={v => set('type', v)} options={ref.TYPES_VEHICULE} placeholder="Tous véhicules" />
        </Toolbar>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : data && (
        <>
          {taches.length > 0 && (
            <section className="a-faire" aria-label="À faire">
              <h2>À faire</h2>
              <div className="a-faire-liste">
                {taches.map(([nb, libelle, lien, rouge]) => (
                  <button type="button" key={lien} className={rouge ? 'rouge' : ''} onClick={() => navigate(lien)}>
                    <b>{nombre(nb)}</b><span>{libelle}</span><Icon name="chevron_right" size={14} />
                  </button>
                ))}
              </div>
            </section>
          )}
          <div className="stats">
            <Stat label="Conducteurs actifs" onClick={detail('conducteurs')} value={nombre(i.conducteurs_actifs)} hint={`${i.tuktuk_actifs} tuk-tuk · ${i.cyclo_actifs} cyclo`} />
            <Stat label="Clients orientés" onClick={detail('orientes')} value={nombre(i.clients_orientes)} hint={`${i.visites} visite(s)`} />
            <Stat label="Clients acheteurs" onClick={detail('acheteurs')} value={nombre(i.clients_acheteurs)} hint={`Taux de transformation ${i.taux_transformation} %`} />
            <Stat label="CA encaissé" onClick={detail('ca')} value={ariary(i.ca)} hint="Factures payées rattachées à une fiche" />
            <Stat label="Commissions de la période" onClick={detail('commissions')} value={ariary(i.cout_commissions)} hint={`Coût / CA : ${i.ratio_cout_ca} %`} />
            <Stat label="Payé aux conducteurs" onClick={detail('payes')} value={ariary(i.commissions_payees)} hint={`Reste dû : ${ariary(i.commissions_dues)}`} />
          </div>
          <div className="grid-2">
            <Card title="8 dernières semaines">
              <BarChart labels={data.series.libelles} series={[{ label: 'Visites', values: data.series.visites }, { label: 'Acheteurs', values: data.series.acheteurs }]} />
            </Card>
            <Card title="Meilleurs conducteurs" pad={false}>
              <DataTable rows={data.top.map(t => ({ ...t, id: t.conducteur.id }))} empty="Aucune visite sur la période." onRow={r => navigate(`/conducteurs/${r.id}`)} columns={[
                { label: 'Conducteur', render: r => <><b>{r.conducteur.code}</b><div className="muted small">{nomComplet(r.conducteur.nom, r.conducteur.prenom)}</div></> },
                { label: 'Orientés', key: 'orientes', num: true }, { label: 'Acheteurs', key: 'acheteurs', num: true },
                { label: 'Taux', num: true, render: r => `${r.taux} %` }, { label: 'CA', num: true, render: r => ariary(r.ca) },
              ]} />
            </Card>
          </div>
          <div className="grid-2">
            {data.parType && (
              <Card title="Tuk-tuk / cyclo-pousse" pad={false}>
                <DataTable rows={Object.entries(data.parType).map(([t, v]) => ({ id: t, t, ...v }))} onRow={r => set('type', r.t)} columns={[
                  { label: 'Type', render: r => ref.TYPES_VEHICULE[r.t] }, { label: 'Actifs', key: 'conducteurs_actifs', num: true },
                  { label: 'Orientés', key: 'clients_orientes', num: true }, { label: 'Acheteurs', key: 'clients_acheteurs', num: true },
                  { label: 'CA', num: true, render: r => ariary(r.ca) }, { label: 'Commissions', num: true, render: r => ariary(r.cout_commissions) },
                ]} />
              </Card>
            )}
            {can('alertes.lire') && (
              <Card title="Dernières alertes" actions={<Link to="/alertes">Tout voir</Link>}>
                {data.alertes.length ? <ul className="liste">{data.alertes.map(al => <li key={al.id}><Badge statut={al.gravite}>{ref.TYPES_ALERTE[al.type]}</Badge> {al.message} <span className="muted small">{dateFr(al.created_at)}</span></li>)}</ul> : <Empty icon="verified">Aucune alerte ouverte.</Empty>}
              </Card>
            )}
          </div>
        </>
      )}
    </>
  )
}
