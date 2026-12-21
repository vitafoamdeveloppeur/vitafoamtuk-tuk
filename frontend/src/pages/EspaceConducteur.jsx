/** Espace des conducteurs (/espace-conducteur) : pensé d'abord pour le téléphone */
import { useCallback, useEffect, useState } from 'react'
import { api, del, post, put, qs, lireImage } from '../lib/api.js'
import { ariary, dateFr, nomComplet, tel } from '../lib/format.js'
import { navigate, useLocation } from '../lib/router.js'
import {
  AppContext, useApp, useApi, useAction, useToasts, Badge, Button, Card, Check, DL, Empty, ErrorBox, Field, Icon, Info, Input, Link, Loading, Modal, Pagination, SearchBox, Select, Stat, Tabs, ThemeToggle, PiedPage,
} from '../components/ui.jsx'
import { AuthPage, MotDePasse } from './Login.jsx'
import { indicesAppareil, envoyerPosition, MENTION } from '../lib/appareil.js'

const E = 'espace-conducteur'
const JOURS = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']
const ONGLETS = [['', 'Accueil', 'dashboard'], ['/clients', 'Mes clients', 'groups'], ['/gains', 'Mes gains', 'payments'], ['/profil', 'Mon profil', 'person']]

export default function EspaceConducteur() {
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const [toast, toasts] = useToasts()
  const { path } = useLocation()
  const recharger = useCallback(() => api(`${E}/moi`).then(x => { setD(x); setError(null) }).catch(setError), [])
  useEffect(() => { document.title = 'Espace conducteur — Vitafoam'; recharger() }, [recharger])
  useEffect(() => {
    window.addEventListener('tuktuk:unauthorized', recharger)
    return () => window.removeEventListener('tuktuk:unauthorized', recharger)
  }, [recharger])
  const quitter = async () => {
    try { await post(`${E}/deconnexion`) } catch (e) { return toast(e.message, 'erreur') }
    navigate('/espace-conducteur')
    recharger()
  }

  if (!d) return error ? <div className="content"><ErrorBox error={error} onRetry={recharger} /></div> : <Loading />
  const c = d.conducteur
  const ctx = { ref: d.ref || {}, perso: { champs: { conducteurs: d.champs || {} } }, toast, d, c, recharger, quitter, path }
  if (!c) return <AppContext.Provider value={ctx}>{d.ferme ? <Ferme /> : path === '/espace-conducteur/inscription' && d.inscription ? <Inscription /> : <Connexion onFait={recharger} />}</AppContext.Provider>
  if (c.provisoire) return <AppContext.Provider value={ctx}><PremierMotDePasse /></AppContext.Provider>
  const onglet = path.replace(/^\/espace-conducteur/, '').replace(/\/$/, '')
  const Page = { '': Accueil, '/clients': Clients, '/gains': Gains, '/profil': Profil }[onglet] || Accueil
  return (
    <AppContext.Provider value={ctx}>
      <div className="ec">
        <header className="ec-tete">
          <div className="ec-large">
            <Link to="/espace-conducteur" className="ec-logo"><img src="/vitafoam-logo.png" alt="Vitafoam" /></Link>
            <nav aria-label="Menu">
              {ONGLETS.map(([p, nom, icone]) => <Link key={p} to={`/espace-conducteur${p}`} className={p === onglet ? 'on' : ''}><Icon name={icone} size={20} /><span>{nom}</span></Link>)}
            </nav>
            <ThemeToggle className="ec-btn" />
            <button type="button" className="ec-btn" onClick={quitter} title="Se déconnecter" aria-label="Se déconnecter"><Icon name="logout" size={18} /></button>
          </div>
        </header>
        <main className="ec-large page" key={onglet}><ErrorBox error={error} onRetry={recharger} /><Page /></main>
        <PiedPage className="ec-large" />
      </div>
      {toasts}
    </AppContext.Provider>
  )
}

// ---------------------------------------------------------------- connexion
function Ferme() {
  return <AuthPage titre="Espace fermé" description="L’espace conducteur est fermé pour le moment. Adressez-vous à votre agence." />
}

function Connexion({ onFait }) {
  const { d } = useApp()
  const [v, setV] = useState({ identifiant: '', motDePasse: '', rester: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = k => x => setV(o => ({ ...o, [k]: x }))
  const submit = async e => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await post(`${E}/connexion`, { ...v, appareil: await indicesAppareil() })
      if (r.position) envoyerPosition(`${E}/position`)
      await onFait()
    } catch (err) { setError(err) } finally { setBusy(false) }
  }
  return (
    <AuthPage titre="Espace conducteur" description="Suivez vos clients et vos gains, et demandez votre paiement." pied={<>Mot de passe oublié ? Demandez à votre agence Vitafoam.<br /><span className="muted small">{MENTION}</span><br /><a href="/">Vous travaillez chez Vitafoam ? Connexion du personnel</a></>}>
      <form className="auth-formulaire" onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="Identifiant, code partenaire ou téléphone"><Input value={v.identifiant} onChange={set('identifiant')} placeholder="TT-ABC-0001 ou 034 12 345 67" autoComplete="username" autoCapitalize="characters" required autoFocus /></Field>
        <Field label="Mot de passe"><MotDePasse value={v.motDePasse} onChange={set('motDePasse')} autoComplete="current-password" required /></Field>
        <Check checked={v.rester} onChange={set('rester')} label="Rester connecté 30 jours sur ce téléphone" />
        <Button type="submit" busy={busy} className="btn-block">Se connecter</Button>
        {d.inscription && <Link to="/espace-conducteur/inscription" className="btn btn-ghost btn-block">Devenir conducteur partenaire</Link>}
      </form>
    </AuthPage>
  )
}

const PHOTOS = [['photo', 'Votre photo', 900], ['cin_recto', 'Photo de la CIN (recto)', 1600], ['cin_verso', 'Photo de la CIN (verso)', 1600]]

/** Inscription par le conducteur lui-même : approuvée par Vitafoam avant d'exister comme conducteur */
function Inscription() {
  const app = useApp()
  const { data, error: indisponible } = useApi(`${E}/inscription`)
  const [v, setV] = useState({ type: 'tuktuk', mode_paiement: 'especes' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fait, setFait] = useState(false)
  const set = k => x => setV(o => ({ ...o, [k]: x }))
  const image = (cle, max) => async e => {
    const file = e.target.files?.[0]
    setError(null)
    const x = file ? await lireImage(file, max).catch(err => { setError(err); return undefined }) : undefined
    setV(o => ({ ...o, [cle]: x }))
  }
  const submit = async e => {
    e.preventDefault()
    if (v.motDePasse !== v.confirme) return setError(new Error('Les deux mots de passe ne correspondent pas.'))
    setBusy(true)
    setError(null)
    try { await post(`${E}/inscription`, { ...v, confirme: undefined }); setFait(true); window.scrollTo(0, 0) } catch (err) { setError(err) } finally { setBusy(false) }
  }
  const retour = <Link to="/espace-conducteur" className="btn btn-ghost btn-block">Retour à la connexion</Link>
  if (fait) return <AuthPage titre="Inscription envoyée" description={`Vitafoam va vérifier vos informations. Ensuite, connectez-vous avec le ${v.telephone} et le mot de passe que vous venez de choisir.`}>{retour}</AuthPage>
  if (indisponible) return <AuthPage titre="Inscription" description={indisponible.message}>{retour}</AuthPage>
  if (!data) return <Loading />
  const { ref } = data
  return (
    <AppContext.Provider value={{ ...app, ref, perso: { champs: { conducteurs: data.champs } } }}>
      <AuthPage titre="Devenir conducteur partenaire" description="Remplissez ce formulaire. Vitafoam vérifie vos informations avant d’ouvrir votre espace.">
        <form className="auth-formulaire" onSubmit={submit}>
          <Field champ="conducteurs.type" label="Type de véhicule" required><Select value={v.type} onChange={set('type')} options={ref.TYPES_VEHICULE} /></Field>
          <Field champ="conducteurs.agence_id" label="Agence" required><Select value={v.agence_id} onChange={set('agence_id')} options={data.agences.map(a => ({ value: a.id, label: a.ville ? `${a.nom} (${a.ville})` : a.nom }))} placeholder="Choisir…" required /></Field>
          <Field champ="conducteurs.nom" label="Nom" required><Input value={v.nom} onChange={set('nom')} maxLength={100} autoComplete="family-name" required /></Field>
          <Field champ="conducteurs.prenom" label="Prénom"><Input value={v.prenom} onChange={set('prenom')} maxLength={100} autoComplete="given-name" /></Field>
          <Field champ="conducteurs.telephone" label="Téléphone" required hint="Il servira à vous connecter"><Input value={v.telephone} onChange={set('telephone')} inputMode="tel" placeholder="034 12 345 67" autoComplete="tel" required /></Field>
          <Field champ="conducteurs.cin" label="N° CIN" required><Input value={v.cin} onChange={set('cin')} maxLength={20} inputMode="numeric" required /></Field>
          <Field champ="conducteurs.immatriculation" label="Immatriculation" required={v.type === 'tuktuk'}><Input value={v.immatriculation} onChange={set('immatriculation')} maxLength={30} required={v.type === 'tuktuk'} /></Field>
          {PHOTOS.map(([cle, libelle, max]) => (
            <Field key={cle} champ={`conducteurs.${cle}`} label={libelle}>
              <input type="file" accept="image/*" className="input" onChange={image(cle, max)} />
              {v[cle] && <img src={v[cle]} alt="" className="cin-apercu" />}
            </Field>
          ))}
          <Field champ="conducteurs.mode_paiement" label="Mode de paiement" required><Select value={v.mode_paiement} onChange={set('mode_paiement')} options={ref.MODES_PAIEMENT_CONDUCTEUR} /></Field>
          {v.mode_paiement === 'mobile_money' && <>
            <Field champ="conducteurs.operateur_mobile" label="Opérateur" required><Select value={v.operateur_mobile} onChange={set('operateur_mobile')} options={ref.OPERATEURS} placeholder="Choisir…" required /></Field>
            <Field champ="conducteurs.numero_mobile_money" label="Numéro Mobile Money" required><Input value={v.numero_mobile_money} onChange={set('numero_mobile_money')} inputMode="tel" required /></Field>
          </>}
          <Field label="Choisissez un mot de passe" required hint="8 caractères minimum. Ne le donnez à personne."><MotDePasse value={v.motDePasse} onChange={set('motDePasse')} autoComplete="new-password" minLength={8} required /></Field>
          <Field label="Confirmer le mot de passe" required><MotDePasse value={v.confirme} onChange={set('confirme')} autoComplete="new-password" required /></Field>
          <ErrorBox error={error} />
          <Button type="submit" busy={busy} className="btn-block">Envoyer mon inscription</Button>
          {retour}
        </form>
      </AuthPage>
    </AppContext.Provider>
  )
}

function FormulaireMotDePasse({ onFait, bloc }) {
  const vide = { actuel: '', nouveau: '', confirme: '' }
  const [v, setV] = useState(vide)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = k => x => setV(o => ({ ...o, [k]: x }))
  const submit = async e => {
    e.preventDefault()
    if (v.nouveau !== v.confirme) return setError(new Error('Les deux nouveaux mots de passe ne correspondent pas.'))
    setBusy(true)
    setError(null)
    try { await post(`${E}/mot-de-passe`, v); setV(vide); await onFait() } catch (err) { setError(err) } finally { setBusy(false) }
  }
  return (
    <form className={bloc ? 'auth-formulaire' : ''} onSubmit={submit}>
      <ErrorBox error={error} />
      <Field label={bloc ? 'Mot de passe donné par l’agence' : 'Mot de passe actuel'}><MotDePasse value={v.actuel} onChange={set('actuel')} autoComplete="current-password" required /></Field>
      <Field label="Nouveau mot de passe" hint="8 caractères minimum"><MotDePasse value={v.nouveau} onChange={set('nouveau')} autoComplete="new-password" minLength={8} required /></Field>
      <Field label="Confirmer le nouveau mot de passe"><MotDePasse value={v.confirme} onChange={set('confirme')} autoComplete="new-password" required /></Field>
      <div className={bloc ? '' : 'form-actions'}><Button type="submit" busy={busy} className={bloc ? 'btn-block' : ''}>Enregistrer le mot de passe</Button></div>
    </form>
  )
}

function PremierMotDePasse() {
  const { c, recharger, quitter } = useApp()
  return (
    <AuthPage titre="Votre mot de passe" description="Choisissez votre propre mot de passe. Ne le donnez à personne.">
      <FormulaireMotDePasse bloc onFait={recharger} />
      <Button variant="ghost" className="btn-block" onClick={quitter}>Se déconnecter</Button>
    </AuthPage>
  )
}

// ---------------------------------------------------------------- accueil
function Photo({ c, className = '' }) {
  return c.photo ? <img src={c.photo} alt="" className={`ec-photo ${className}`} /> : <span className={`ec-photo vide ${className}`}><Icon name="person" size={28} /></span>
}

function Accueil() {
  const { d, c, ref } = useApp()
  const g = d.gains
  return (
    <>
      <div className="ec-bonjour"><Photo c={c} /><div><h1>{nomComplet(c.nom, c.prenom)}</h1><p><b>{c.code}</b> · {ref.TYPES_VEHICULE[c.type]} · {c.agence}</p></div></div>
      {c.statut !== 'actif' && <Info tone="rouge" icon="block">Votre compte est suspendu : vous ne pouvez plus amener de client. Adressez-vous à votre agence.</Info>}
      {g.bloque > 0 && <Info tone="orange" icon="lock">{ariary(g.bloque)} de commissions sont bloqués. Adressez-vous à votre agence.</Info>}
      <Paiement />
      <div className="stats">
        <Stat label="Mes clients" value={d.nb_clients} hint={`${d.nb_visites} visite(s)`} onClick={() => navigate('/espace-conducteur/clients')} />
        <Stat label="En attente de validation" value={ariary(g.a_valider)} hint={`${g.nb_a_valider} commission(s)`} onClick={() => navigate('/espace-conducteur/gains')} />
        <Stat label="Déjà payé" value={ariary(g.paye)} onClick={() => navigate('/espace-conducteur/gains?vue=paiements')} />
      </div>
    </>
  )
}

/** Montant disponible et demande de paiement */
function Paiement() {
  const { d, c, ref, recharger } = useApp()
  const { gains: g, demande, derniere_demande: derniere } = d
  const [confirmer, setConfirmer] = useState(false)
  const [busy, run] = useAction()
  const recevoir = c.mode_paiement === 'mobile_money' ? `${ref.OPERATEURS[c.operateur_mobile]} ${tel(c.numero_mobile_money)}` : ref.MODES_PAIEMENT_CONDUCTEUR.especes
  return (
    <section className="ec-solde" aria-label="Mon paiement">
      <span>Commissions validées à recevoir</span>
      <strong>{ariary(Math.max(0, g.disponible))}</strong>
      {g.regularisations < 0 && <small>Après déduction de {ariary(-g.regularisations)} de régularisation</small>}
      {demande ? (
        <div className="ec-demande">
          <p><Icon name="schedule" /> Demande de {ariary(demande.montant)} envoyée le {dateFr(demande.created_at)}. Votre agence va la traiter.</p>
          <Button variant="ghost" busy={busy === 'a'} onClick={() => run('a', () => del(`${E}/demande`), 'Demande annulée.', recharger)}>Annuler ma demande</Button>
        </div>
      ) : (
        <>
          {derniere?.statut === 'refusee' && <p className="ec-refus"><Icon name="error" /> Demande refusée le {dateFr(derniere.traite_le, false)} : {derniere.motif}</p>}
          {g.disponible > 0
            ? <Button icon="send" onClick={() => setConfirmer(true)}>Demander mon paiement</Button>
            : <small>{g.a_valider > 0 ? 'Vous pourrez demander votre paiement quand votre agence aura validé vos commissions.' : 'Amenez un client en agence pour gagner une commission.'}</small>}
        </>
      )}
      {confirmer && (
        <Modal title="Demander mon paiement" onClose={() => setConfirmer(false)} footer={<><Button variant="ghost" onClick={() => setConfirmer(false)}>Annuler</Button>
          <Button icon="send" busy={busy === 'd'} onClick={() => run('d', () => post(`${E}/demande`), 'Demande envoyée à votre agence.', () => { setConfirmer(false); recharger() })}>Envoyer la demande</Button></>}>
          <DL items={[['Montant', <b key="m">{ariary(g.disponible)}</b>], ['Je serai payé par', recevoir], ['Agence', c.agence]]} />
          <p className="muted">{JOURS[d.jour_paiement] ? `Les paiements se font d’habitude le ${JOURS[d.jour_paiement]}. ` : ''}{c.mode_paiement === 'mobile_money' ? 'Vérifiez bien le numéro ci-dessus.' : 'Vous signerez le reçu à l’agence.'} <Link to="/espace-conducteur/profil">Changer dans mon profil</Link></p>
        </Modal>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- clients et gains
function Liste({ path, page, onPage, vide, children }) {
  const { data, error, loading, reload } = useApi(path)
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading && !data) return <Loading />
  return (
    <>
      <Card pad={false}>{data.rows.length ? <ul className="ec-liste">{data.rows.map(children)}</ul> : <Empty>{vide}</Empty>}</Card>
      <Pagination data={{ ...data, page: data.page || page }} onPage={onPage} />
    </>
  )
}

function Clients() {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  return (
    <>
      <div className="ec-titre"><h1>Mes clients</h1><p>Les clients que vous avez amenés et ce qu’ils vous ont rapporté.</p></div>
      <div className="toolbar"><SearchBox value={q} onChange={x => { setQ(x); setPage(1) }} placeholder="Nom du client" /></div>
      <Liste path={`${E}/clients${qs({ q, page })}`} page={page} onPage={setPage} vide={q ? 'Aucun client avec ce nom.' : 'Aucun client pour le moment. Donnez votre code partenaire à l’accueil quand vous amenez un client.'}>
        {x => (
          <li key={x.id}>
            <div><b>{nomComplet(x.nom, x.prenom)}</b><small>{[x.telephone, x.quartier].filter(Boolean).join(' · ')}</small><small>Amené le {dateFr(x.attribue_le, false)} · {x.visites} visite(s)</small></div>
            <div className="ec-droite"><b>{ariary(x.gagne)}</b>{x.statut && <Badge statut={x.statut} refName="STATUTS_FICHE" />}</div>
          </li>
        )}
      </Liste>
    </>
  )
}

function Gains() {
  const { ref } = useApp()
  const [vue, setVue] = useState(new URLSearchParams(window.location.search).get('vue') === 'paiements' ? 'paiements' : 'commissions')
  const [page, setPage] = useState(1)
  return (
    <>
      <div className="ec-titre"><h1>Mes gains</h1></div>
      <Paiement />
      <Tabs value={vue} onChange={v => { setVue(v); setPage(1) }} tabs={[{ id: 'commissions', label: 'Commissions', icon: 'payments' }, { id: 'paiements', label: 'Paiements reçus', icon: 'receipt' }]} />
      {vue === 'commissions' ? (
        <Liste key="c" path={`${E}/commissions${qs({ page })}`} page={page} onPage={setPage} vide="Aucune commission pour le moment.">
          {x => (
            <li key={x.id}>
              <div><b>{nomComplet(x.nom, x.prenom)}</b><small>{ref.TYPES_COMMISSION[x.type]} · {dateFr(x.created_at, false)}</small>{x.motif && <small>{x.motif}</small>}</div>
              <div className="ec-droite"><b>{ariary(x.montant)}</b><Badge statut={x.statut} refName="STATUTS_COMMISSION" /></div>
            </li>
          )}
        </Liste>
      ) : (
        <Liste key="p" path={`${E}/paiements${qs({ page })}`} page={page} onPage={setPage} vide="Aucun paiement reçu pour le moment.">
          {x => (
            <li key={x.id}>
              <div><b>{dateFr(x.paye_le, false)}</b><small>{ref.MODES_PAIEMENT[x.mode]}{x.reference_transaction ? ` · réf. ${x.reference_transaction}` : ''}</small><small>{x.numero}</small></div>
              <div className="ec-droite"><b>{ariary(x.montant_net)}</b><a href={`/api/${E}/paiements/${x.id}/recu`} target="_blank" rel="noreferrer">Voir le reçu</a></div>
            </li>
          )}
        </Liste>
      )}
    </>
  )
}

// ---------------------------------------------------------------- profil
function Profil() {
  const { c, d, ref, toast, recharger } = useApp()
  const initial = () => ({ nom: c.nom, prenom: c.prenom || '', telephone: tel(c.telephone), immatriculation: c.immatriculation || '', mode_paiement: c.mode_paiement, operateur_mobile: c.operateur_mobile || '', numero_mobile_money: c.numero_mobile_money ? tel(c.numero_mobile_money) : '' })
  const [v, setV] = useState(initial)
  const [mdp, setMdp] = useState('')
  const [error, setError] = useState(null)
  const [busy, run] = useAction()
  const [envoi, setEnvoi] = useState(false)
  const set = k => x => setV(o => ({ ...o, [k]: x }))
  const o = initial()
  const serre = x => String(x || '').replace(/\s/g, '')
  const sensible = serre(v.telephone) !== serre(o.telephone) || v.mode_paiement !== o.mode_paiement
    || (v.mode_paiement === 'mobile_money' && (v.operateur_mobile !== o.operateur_mobile || serre(v.numero_mobile_money) !== serre(o.numero_mobile_money)))
  const change = sensible || ['nom', 'prenom', 'immatriculation'].some(k => v[k] !== o[k])
  const choisirPhoto = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) await run('photo', async () => put(`${E}/photo`, { photo: await lireImage(file) }), 'Photo changée.', recharger)
  }
  const enregistrer = async e => {
    e.preventDefault()
    setEnvoi(true)
    setError(null)
    try { await put(`${E}/profil`, { ...v, motDePasse: mdp }); setMdp(''); await recharger(); toast('Vos informations sont à jour.') } catch (err) { setError(err) } finally { setEnvoi(false) }
  }
  return (
    <>
      <div className="ec-titre"><h1>Mon profil</h1></div>
      <Card>
        <div className="ec-profil">
          <Photo c={c} className="grande" />
          <div>
            <DL items={[['Code partenaire', <b key="c">{c.code}</b>], c.identifiant && ['Identifiant de connexion', c.identifiant], ['Agence', `${c.agence}${c.agence_telephone ? ` — ${tel(c.agence_telephone)}` : ''}`], ['Véhicule', ref.TYPES_VEHICULE[c.type]], ['N° CIN', c.cin], ['Inscrit le', dateFr(c.created_at, false)]]} />
            <div className="ec-boutons">
              {!d.champs?.photo?.masque && <label className={`btn btn-primary${busy === 'photo' ? ' occupe' : ''}`}>{busy === 'photo' ? <span className="spin" /> : <Icon name="edit" />}<span>Changer ma photo</span><input type="file" accept="image/*" className="invisible" onChange={choisirPhoto} disabled={busy === 'photo'} /></label>}
              <a className="btn btn-ghost" href={`/api/${E}/carte`} target="_blank" rel="noreferrer"><Icon name="badge" /> Ma carte</a>
              <a className="btn btn-ghost" href={`/api/${E}/charte`} target="_blank" rel="noreferrer"><Icon name="description" /> La charte</a>
            </div>
          </div>
        </div>
      </Card>
      <Card title="Mes informations">
        <form onSubmit={enregistrer}>
          <ErrorBox error={error} />
          <div className="form-grid">
            <Field champ="conducteurs.nom" label="Nom" required><Input value={v.nom} onChange={set('nom')} maxLength={100} required /></Field>
            <Field champ="conducteurs.prenom" label="Prénom"><Input value={v.prenom} onChange={set('prenom')} maxLength={100} /></Field>
            <Field champ="conducteurs.telephone" label="Téléphone" required><Input value={v.telephone} onChange={set('telephone')} inputMode="tel" required /></Field>
            <Field champ="conducteurs.immatriculation" label="Immatriculation" required={c.type === 'tuktuk'}><Input value={v.immatriculation} onChange={set('immatriculation')} maxLength={30} required={c.type === 'tuktuk'} /></Field>
            <Field champ="conducteurs.mode_paiement" label="Mode de paiement" required><Select value={v.mode_paiement} onChange={set('mode_paiement')} options={ref.MODES_PAIEMENT_CONDUCTEUR} /></Field>
            {v.mode_paiement === 'mobile_money' && <>
              <Field champ="conducteurs.operateur_mobile" label="Opérateur" required><Select value={v.operateur_mobile} onChange={set('operateur_mobile')} options={ref.OPERATEURS} placeholder="Choisir…" required /></Field>
              <Field champ="conducteurs.numero_mobile_money" label="Numéro Mobile Money" required><Input value={v.numero_mobile_money} onChange={set('numero_mobile_money')} inputMode="tel" required /></Field>
            </>}
            {sensible && <Field label="Votre mot de passe" required className="span-2" hint="Demandé pour changer le téléphone ou le paiement."><MotDePasse value={mdp} onChange={setMdp} autoComplete="current-password" required /></Field>}
          </div>
          <div className="form-actions"><Button type="submit" icon="save" busy={envoi} disabled={!change}>Enregistrer</Button></div>
        </form>
        <p className="muted small">Pour corriger votre CIN, votre véhicule ou votre agence, adressez-vous à votre agence.</p>
      </Card>
      <Card title="Changer mon mot de passe"><FormulaireMotDePasse onFait={() => toast('Mot de passe changé. Vos autres appareils sont déconnectés.')} /></Card>
    </>
  )
}
