/** Réglages › Connexions : qui s'est connecté, quand, d'où (IP, position), avec quel appareil ; sessions ouvertes */
import { useState } from 'react'
import { del, qs, exportUrl } from '../lib/api.js'
import { dateFr } from '../lib/format.js'
import {
  useApi, useCan, useFilters, PageHead, Card, DataTable, Pagination, Toolbar, PlusFiltres, SearchBox, Select, PeriodePicker, Badge, Button,
  ErrorBox, Loading, Modal, DL, Icon, Info, Stat, ConfirmModal,
} from '../components/ui.jsx'

const ICONE_APPAREIL = { téléphone: 'phone', tablette: 'tablet', ordinateur: 'pc-display' }
const TYPES = { utilisateur: 'Personnel', conducteur: 'Conducteur' }
const lienCarte = c => `https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=17/${c.latitude}/${c.longitude}`
const carteIntegree = c => {
  const lat = Number(c.latitude), lon = Number(c.longitude), d = 0.006
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}`
}

function Appareil({ c }) {
  const nom = [c.marque, c.modele].filter(Boolean).join(' ') || (c.type_appareil ? c.type_appareil[0].toUpperCase() + c.type_appareil.slice(1) : 'Inconnu')
  return (
    <div className="appareil"><Icon name={ICONE_APPAREIL[c.type_appareil] || 'question-circle'} />
      <div>{nom}<div className="muted small">{[c.systeme, c.navigateur].filter(Boolean).join(' · ') || '—'}</div></div>
    </div>
  )
}

function Personne({ c }) {
  return <><b>{c.nom || c.personne || c.identifiant || '—'}</b><div className="muted small">{TYPES[c.type || c.type_session]}{c.identifiant && c.nom ? ` · ${c.identifiant}` : ''}</div></>
}

export default function Connexions() {
  const can = useCan()
  const [vue, setVue] = useState('historique')
  const sessions = useApi('connexions/sessions')
  return (
    <>
      <PageHead title="Journal des connexions" subtitle="Personnel et conducteurs : réussites et échecs, adresse IP, appareil, position et sessions ouvertes">
        {can('connexions.exporter') && vue === 'historique' && <a className="btn btn-ghost" href={exportUrl('connexions', Object.fromEntries(new URLSearchParams(window.location.search)))}><Icon name="download" size={18} /> Export Excel (CSV)</a>}
      </PageHead>
      <div className="segments" role="tablist">
        <button type="button" className={vue === 'historique' ? 'on' : ''} onClick={() => setVue('historique')}>Historique des connexions</button>
        <button type="button" className={vue === 'sessions' ? 'on' : ''} onClick={() => setVue('sessions')}>Sessions ouvertes{sessions.data ? ` (${sessions.data.length})` : ''}</button>
      </div>
      {vue === 'historique' ? <Historique /> : <Sessions {...sessions} />}
    </>
  )
}

function Historique() {
  const [f, set] = useFilters({})
  const [detail, setDetail] = useState(null)
  const { data, error, loading, reload } = useApi(`connexions${qs(f)}`)
  const r = data?.resume
  return (
    <>
      {r && <div className="stats">
        <Stat label="Connexions réussies aujourd’hui" value={r.reussies} />
        <Stat label="Échecs aujourd’hui" value={r.echecs} onClick={() => set({ succes: '0', du: '', au: '' })} hint={r.echecs ? 'Voir les échecs' : null} />
        <Stat label="Personnes connectées aujourd’hui" value={r.personnes} />
        <Stat label="Adresses IP différentes aujourd’hui" value={r.ips} />
      </div>}
      <Toolbar>
        <SearchBox value={f.q} onChange={v => set('q', v)} placeholder="Nom, e-mail, identifiant, IP, marque…" />
        <Select value={f.succes} onChange={v => set('succes', v)} options={{ 1: 'Réussies', 0: 'Échecs' }} placeholder="Réussies et échecs" />
        <PlusFiltres valeurs={{ type: f.type, position: f.position, du: f.du, au: f.au }} onEffacer={set}>
          <Select value={f.type} onChange={v => set('type', v)} options={TYPES} placeholder="Personnel et conducteurs" />
          <Select value={f.position} onChange={v => set('position', v)} options={{ 1: 'Avec position sur la carte' }} placeholder="Avec ou sans position" />
          <PeriodePicker du={f.du} au={f.au} onChange={(du, au) => set({ du, au })} />
        </PlusFiltres>
      </Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : <DataTable rows={data?.rows} empty="Aucune connexion." onRow={setDetail} columns={[
          { label: 'Date', render: c => dateFr(c.debut) },
          { label: 'Personne', render: c => <Personne c={c} /> },
          { label: 'Résultat', render: c => (c.succes ? <Badge tone={c.en_cours ? 'vert' : 'gris'}>{c.etat}</Badge> : <><Badge tone="rouge">Échec</Badge><div className="muted small">{c.motif}</div></>) },
          { label: 'Adresse IP', render: c => <span className="mono">{c.ip || '—'}</span> },
          { label: 'Appareil', render: c => <Appareil c={c} /> },
          { label: 'Position', render: c => (c.latitude != null ? <a href={lienCarte(c)} target="_blank" rel="noreferrer"><Icon name="geo-alt" /> Carte</a> : <span className="muted small">—</span>) },
        ]} />}
      </Card>
      <Pagination data={data} onPage={p => set('page', p)} />
      {detail && <Detail c={detail} onClose={() => setDetail(null)} />}
    </>
  )
}

function Detail({ c, onClose }) {
  return (
    <Modal wide title={`Connexion du ${dateFr(c.debut)}`} onClose={onClose} footer={<Button variant="ghost" onClick={onClose}>Fermer</Button>}>
      <DL items={[
        ['Personne', <Personne key="p" c={c} />], ['Identifiant saisi', c.identifiant], ['Résultat', c.succes ? 'Réussie' : `Échec : ${c.motif || ''}`],
        c.succes && ['Session', c.en_cours ? 'Ouverte' : c.fin ? `${c.fin_motif || 'Terminée'} le ${dateFr(c.fin)}` : 'Expirée'],
        ['Adresse IP', c.ip], ['Appareil', <Appareil key="a" c={c} />], ['Type d’appareil', c.type_appareil], ['Navigateur (texte complet)', <span key="u" className="small mono">{c.user_agent || '—'}</span>],
        ['Position', c.latitude != null ? `${c.latitude}, ${c.longitude}${c.precision_m != null ? ` (à ${c.precision_m} m près)` : ''}` : 'Non partagée (refusée sur l’appareil, ou connexion échouée)'],
      ]} />
      {c.latitude != null && <>
        <iframe className="carte-osm" title="Position de la connexion" src={carteIntegree(c)} loading="lazy" referrerPolicy="no-referrer" />
        <p className="small"><a href={lienCarte(c)} target="_blank" rel="noreferrer">Ouvrir la carte en grand</a> · Carte © contributeurs OpenStreetMap</p>
      </>}
    </Modal>
  )
}

function Sessions({ data, error, loading, reload }) {
  const can = useCan()
  const [fermer, setFermer] = useState(null)
  return (
    <>
      <Info icon="shield-lock">Toutes les sessions encore ouvertes. « Déconnecter » ferme la session tout de suite : la personne devra se reconnecter sur cet appareil.</Info>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : <DataTable rowKey="connexion_id" rows={(data || []).map(s => ({ ...s, connexion_id: s.connexion_id || `${s.type_session}-${s.expires_at}-${s.personne}` }))} empty="Aucune session ouverte." columns={[
          { label: 'Personne', render: s => <><b>{s.personne}</b><div className="muted small">{TYPES[s.type_session]} · {s.identifiant_compte}</div></> },
          { label: 'Connecté le', render: s => (s.debut ? dateFr(s.debut) : '—') },
          { label: 'Adresse IP', render: s => <span className="mono">{s.ip || '—'}</span> },
          { label: 'Appareil', render: s => (s.debut ? <Appareil c={s} /> : <span className="muted small">Ouverte avant le journal</span>) },
          { label: 'Expire le', render: s => dateFr(s.expire_le) },
          can('connexions.modifier') && { label: '', render: s => (typeof s.connexion_id === 'number' ? <Button variant="ghost" icon="logout" onClick={() => setFermer(s)}>Déconnecter</Button> : null) },
        ].filter(Boolean)} />}
      </Card>
      {fermer && <ConfirmModal title={`Déconnecter ${fermer.personne} ?`} confirm="Déconnecter" danger onClose={() => setFermer(null)}
        onConfirm={async () => { await del(`connexions/sessions/${fermer.type_session}/${fermer.connexion_id}`); reload() }}>
        <p>La session ouverte le {dateFr(fermer.debut)} ({[fermer.marque, fermer.modele].filter(Boolean).join(' ') || fermer.type_appareil || 'appareil inconnu'}, IP {fermer.ip}) sera fermée.</p>
      </ConfirmModal>}
    </>
  )
}
