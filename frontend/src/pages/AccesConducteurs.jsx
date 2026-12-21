/** Conducteurs › Inscriptions (demandes à approuver) et Logins conducteurs */
import { useEffect, useState } from 'react'
import { post, put, qs } from '../lib/api.js'
import { dateFr, nomComplet, tel } from '../lib/format.js'
import { navigate } from '../lib/router.js'
import {
  useApp, useApi, useAction, useCan, useFilters, AgenceSelect, Badge, Button, Card, Check, DataTable, DL, Empty, ErrorBox, Field, Icon, Link, Loading, Modal, PageHead, Pagination, PromptModal, SearchBox, Select, Toolbar,
} from '../components/ui.jsx'
import { ModaleAcces } from './Conducteurs.jsx'

export default function AccesConducteurs({ path }) {
  return path === '/inscriptions' ? <Inscriptions /> : <Logins />
}

// ---------------------------------------------------------------- logins
function Logins() {
  const can = useCan()
  const [f, set] = useFilters({})
  const { data, error, loading, reload } = useApi(`acces-conducteurs${qs(f)}`)
  const [choisi, setChoisi] = useState(null)
  return (
    <>
      <PageHead title="Logins des conducteurs" subtitle="Créer, modifier, archiver, réactiver ou supprimer le login de chaque conducteur">
        {can('conducteurs.creer') && <Link to="/conducteurs/nouveau" className="btn btn-ghost"><Icon name="add" /><span>Inscrire un conducteur</span></Link>}
      </PageHead>
      <Toolbar>
        <SearchBox value={f.q} onChange={v => set('q', v)} placeholder="Code, nom, identifiant ou téléphone" />
        <Select value={f.etat} onChange={v => set('etat', v)} options={{ ouvert: 'Login actif', archive: 'Login archivé', sans: 'Sans login', jamais: 'Jamais connectés' }} placeholder="Tous les conducteurs" />
        <AgenceSelect value={f.agence} onChange={v => set('agence', v)} />
      </Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : <DataTable rows={data?.rows} empty="Aucun conducteur." columns={[
          { label: 'Code', render: c => <Link to={`/conducteurs/${c.id}`}><b>{c.code}</b></Link> }, { label: 'Nom', render: c => nomComplet(c.nom, c.prenom) },
          { label: 'Téléphone', render: c => tel(c.telephone) }, { label: 'Agence', key: 'agence' },
          { label: 'Identifiant', render: c => (c.actif || c.archive ? c.identifiant || c.code : '—') },
          { label: 'Login', render: c => (c.actif ? <Badge tone="vert">Actif</Badge> : c.archive ? <Badge tone="orange">Archivé</Badge> : <Badge tone="gris">Aucun</Badge>) },
          { label: 'Dernière connexion', render: c => (c.derniere_connexion_le ? dateFr(c.derniere_connexion_le) : '—') },
          { label: '', render: c => (c.actif || c.archive || c.statut !== 'radie' ? <Button variant={c.actif || c.archive ? 'ghost' : 'primary'} onClick={() => setChoisi(c)}>{c.actif ? 'Gérer' : c.archive ? 'Réactiver ou supprimer' : 'Créer le login'}</Button> : <Badge statut={c.statut} refName="STATUTS_CONDUCTEUR" />) },
        ]} />}
      </Card>
      <Pagination data={data} onPage={p => set('page', p)} />
      {choisi && <ModaleAcces c={choisi} acces={{ actif: !!choisi.actif, archive: !!choisi.archive, identifiant: choisi.identifiant }} onClose={() => setChoisi(null)} onDone={reload} />}
    </>
  )
}

// ---------------------------------------------------------------- inscriptions
const STATUTS = { en_attente: 'À valider', approuvee: 'Approuvées', refusee: 'Refusées' }

function Inscriptions() {
  const { ref } = useApp()
  const [f, set] = useFilters({ statut: 'en_attente' })
  const { data, error, loading, reload } = useApi(`inscriptions${qs(f)}`)
  const [ouverte, setOuverte] = useState(null)
  return (
    <>
      <PageHead title="Inscriptions des conducteurs" subtitle="Demandes envoyées depuis la page de connexion des conducteurs" />
      <Toolbar><div className="segments">{Object.entries(STATUTS).map(([k, l]) => <button key={k} type="button" className={f.statut === k ? 'on' : ''} onClick={() => set('statut', k)}>{l}</button>)}</div></Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : !data?.lignes.length ? <Empty>{f.statut === 'en_attente' ? 'Aucune inscription à valider.' : 'Aucune inscription.'}</Empty> : (
          <DataTable rows={data.lignes} onRow={setOuverte} columns={[
            { label: 'Date', render: i => dateFr(i.created_at) }, { label: 'Nom', render: i => <b>{nomComplet(i.nom, i.prenom)}</b> }, { label: 'Téléphone', render: i => tel(i.telephone) },
            { label: 'Véhicule', render: i => ref.TYPES_VEHICULE[i.type] }, { label: 'Agence', key: 'agence' },
            f.statut === 'approuvee' && { label: 'Conducteur', render: i => i.code && <Link to={`/conducteurs/${i.conducteur_id}`}>{i.code}</Link> },
            f.statut === 'refusee' && { label: 'Motif', key: 'motif' },
            f.statut !== 'en_attente' && { label: 'Par', render: i => i.traite_par_nom },
            f.statut === 'en_attente' && { label: '', render: i => <Button onClick={() => setOuverte(i)}>Examiner</Button> },
          ].filter(Boolean)} />
        )}
      </Card>
      {data?.reglages && <Reglages r={data.reglages} onFait={reload} />}
      {ouverte && <Examen i={ouverte} onClose={() => setOuverte(null)} onFait={reload} />}
    </>
  )
}

function Examen({ i, onClose, onFait }) {
  const { ref } = useApp()
  const can = useCan()
  const [busy, run] = useAction()
  const [refus, setRefus] = useState(false)
  const images = [['photo', 'Photo'], ['cin_recto', 'CIN, recto'], ['cin_verso', 'CIN, verso']].filter(([k]) => i[k])
  if (refus) return <PromptModal title={`Refuser ${nomComplet(i.nom, i.prenom)}`} label="Motif (visible par le conducteur)" confirm="Refuser" danger onClose={onClose} onSubmit={async m => { await post(`inscriptions/${i.id}/refuser`, { motif: m }); onFait() }} />
  return (
    <Modal wide title={nomComplet(i.nom, i.prenom)} onClose={onClose} footer={i.statut === 'en_attente' ? <>
      <Button variant="ghost" onClick={() => setRefus(true)}>Refuser</Button>
      <Button icon="check" busy={busy === 'ok'} onClick={() => run('ok', () => post(`inscriptions/${i.id}/approuver`), r => `Inscription approuvée : ${r.code}`, r => { onClose(); if (can('conducteurs.lire')) navigate(`/conducteurs/${r.id}`); else onFait() })}>Approuver</Button></> : null}>
      <DL items={[
        ['Véhicule', `${ref.TYPES_VEHICULE[i.type]}${i.immatriculation ? ` — ${i.immatriculation}` : ''}`], ['Agence', i.agence], ['Téléphone', tel(i.telephone)], ['N° CIN', i.cin],
        ['Paiement', i.mode_paiement === 'mobile_money' ? `${ref.OPERATEURS[i.operateur_mobile]} ${tel(i.numero_mobile_money)}` : ref.MODES_PAIEMENT_CONDUCTEUR[i.mode_paiement]],
        ['Demande reçue le', dateFr(i.created_at)], i.motif && ['Motif du refus', i.motif],
      ]} />
      {images.length > 0 ? <div className="inscription-images">{images.map(([k, l]) => <figure key={k}><a href={`/api/inscriptions/${i.id}/image/${k}`} target="_blank" rel="noreferrer"><img src={`/api/inscriptions/${i.id}/image/${k}`} alt={l} /></a><figcaption>{l}</figcaption></figure>)}</div>
        : i.statut === 'en_attente' && <p className="muted">Aucune photo envoyée.</p>}
      {i.statut === 'en_attente' && <p className="muted">L’approbation crée la fiche, le code partenaire et le login du conducteur.</p>}
    </Modal>
  )
}

function Reglages({ r, onFait }) {
  const [ouverte, setOuverte] = useState(r.ouverte)
  const [ids, setIds] = useState(r.validateurs)
  const [busy, run] = useAction()
  useEffect(() => { setOuverte(r.ouverte); setIds(r.validateurs) }, [r])
  return (
    <Card title="Réglages des inscriptions">
      <Check checked={ouverte} onChange={setOuverte} label="Les conducteurs peuvent s’inscrire depuis leur page de connexion" />
      <Field groupe label="Qui peut approuver, en plus des super administrateurs ?" hint="Chaque personne choisie voit seulement les inscriptions de ses agences.">
        {r.utilisateurs.length ? <div className="chips">{r.utilisateurs.map(u => <button type="button" key={u.id} aria-pressed={ids.includes(u.id)} className={`chip${ids.includes(u.id) ? ' on' : ''}`} onClick={() => setIds(ids.includes(u.id) ? ids.filter(x => x !== u.id) : [...ids, u.id])}>{u.nom} ({u.role})</button>)}</div> : <span className="muted">Créez d’abord des utilisateurs.</span>}
      </Field>
      <div className="form-actions"><Button icon="save" busy={busy === 'r'} onClick={() => run('r', () => put('inscriptions/reglages', { ouverte, validateurs: ids }), 'Réglages enregistrés.', onFait)}>Enregistrer</Button></div>
    </Card>
  )
}
