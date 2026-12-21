import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { api, post } from './lib/api.js'
import { navigate, useLocation, match } from './lib/router.js'
import { AppContext, Icon, Link, Loading, Button, ThemeToggle, useToasts, PiedPage } from './components/ui.jsx'
import Login, { ChangerMotDePasse } from './pages/Login.jsx'

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'))
const NouveauClient = lazy(() => import('./pages/NouveauClient.jsx'))
const Fiches = lazy(() => import('./pages/Fiches.jsx'))
const Conducteurs = lazy(() => import('./pages/Conducteurs.jsx'))
const Clients = lazy(() => import('./pages/Clients.jsx'))
const Remuneration = lazy(() => import('./pages/Remuneration.jsx'))
const Alertes = lazy(() => import('./pages/Alertes.jsx'))
const Rapports = lazy(() => import('./pages/Rapports.jsx'))
const Journaux = lazy(() => import('./pages/Journaux.jsx'))
const Admin = lazy(() => import('./pages/Admin.jsx'))
const Indicateur = lazy(() => import('./pages/Indicateur.jsx'))
const PagePerso = lazy(() => import('./pages/PagePerso.jsx'))
const AccesConducteurs = lazy(() => import('./pages/AccesConducteurs.jsx'))
const Aide = lazy(() => import('./pages/Aide.jsx'))
const MonEspace = lazy(() => import('./pages/MonEspace.jsx'))
const Connexions = lazy(() => import('./pages/Connexions.jsx'))

// Menu principal : [groupe, [[libellé, icône, [[chemin, droit], …onglets], motifs actifs, [compteur, texte]]]]
const MENU = [
  ['', [
    ['Tableau de bord', 'dashboard', [['/tableau-de-bord', 'tableau_bord.lire']], ['/tableau-de-bord/']],
    ['Nouveau client', 'person_add', [['/fiches/nouvelle', 'fiches.creer']]],
  ]],
  ['Clients et ventes', [
    ['Fiches de suivi', 'assignment', [['/fiches', 'fiches.lire']], ['/fiches/'], ['fiches_a_valider', 'visite(s) à valider']],
    ['Clients', 'groups', [['/clients', 'clients.lire']], ['/clients/']],
    ['Ventes', 'shopping_cart', [['/ventes', 'ventes.lire']], [], ['ventes_a_approuver', 'achat(s) déclaré(s) à valider']],
  ]],
  ['Conducteurs', [
    ['Conducteurs', 'electric_rickshaw', [['/conducteurs', 'conducteurs.lire']], ['/conducteurs/']],
    ['Inscriptions', 'playlist_add', [['/inscriptions', 'inscriptions.valider']], [], ['inscriptions', 'inscription(s) à valider']],
    ['Logins conducteurs', 'lock', [['/acces-conducteurs', 'conducteurs.modifier']]],
  ]],
  ['Argent', [
    ['Commissions', 'paid', [['/commissions', 'commissions.lire']], [], ['commissions_a_valider', 'commission(s) à valider']],
    ['Paiements', 'payments', [['/paiements', 'paiements.lire']], [], ['commissions_a_payer', 'commission(s) à payer']],
  ]],
  ['Suivi', [
    ['Alertes', 'warning', [['/alertes', 'alertes.lire']], [], ['alertes_ouvertes', 'alerte(s) ouverte(s)']],
    ['Rapports', 'bar_chart', [['/rapports', 'rapports.lire']]],
    ['Comptes-rendus', 'description', [['/comptes-rendus', 'comptes_rendus.lire']], ['/comptes-rendus/'], ['comptes_rendus_a_valider', 'compte(s)-rendu(s) à relire']],
    ['Historique', 'history', [['/historique', 'historique.lire'], ['/audit', 'audit.lire'], ['/odoo', 'parametres.lire']]],
  ]],
  ['Réglages', [
    ['Agences', 'shop', [['/agences', 'agences.lire']], ['/agences/']],
    ['Utilisateurs', 'person', [['/utilisateurs', 'utilisateurs.lire']]],
    ['Rôles et droits', 'verified', [['/roles', 'roles.lire']]],
    ['Connexions', 'shield-lock', [['/connexions', 'connexions.lire']]],
    ['Paramètres et barème', 'settings', [['/parametres', 'parametres.lire']]],
    ['Personnalisation', 'sliders', [['/personnalisation', 'parametres.lire']]],
  ]],
]

const ROUTES = [
  ['/tableau-de-bord', Dashboard], ['/tableau-de-bord/detail/:cle', Indicateur],
  ['/fiches/nouvelle', NouveauClient],
  ['/fiches', Fiches], ['/fiches/:id', Fiches],
  ['/conducteurs', Conducteurs], ['/conducteurs/nouveau', Conducteurs], ['/conducteurs/:id', Conducteurs], ['/conducteurs/:id/modifier', Conducteurs],
  ['/clients', Clients], ['/clients/:id', Clients], ['/ventes', Clients],
  ['/commissions', Remuneration], ['/paiements', Remuneration],
  ['/alertes', Alertes],
  ['/rapports', Rapports], ['/comptes-rendus', Rapports], ['/comptes-rendus/:id', Rapports],
  ['/historique', Journaux], ['/audit', Journaux], ['/odoo', Journaux],
  ['/agences', Admin], ['/agences/:id', Admin], ['/utilisateurs', Admin], ['/roles', Admin], ['/parametres', Admin], ['/personnalisation', Admin],
  ['/inscriptions', AccesConducteurs], ['/acces-conducteurs', AccesConducteurs], ['/connexions', Connexions],
  ['/p/:id', PagePerso],
  ['/mon-espace', MonEspace], ['/aide', Aide],
]

/** Menu selon les droits, avec les noms, les pages masquées et les pages ajoutées réglés dans Personnalisation */
function sections(user, perso, odoo) {
  // « Utiliser Odoo » décoché : le journal Odoo disparaît du menu
  const can = d => user.droits.includes(d)
  const reglages = perso?.pages || {}
  const ajoutees = (perso?.pagesPerso || []).map(p => ({ label: p.titre, icon: p.icone, to: `/p/${p.id}`, actifs: [`/p/${p.id}`] }))
  const menu = MENU.map(([titre, entrees]) => [titre, entrees.map(([label, icon, onglets, autres = [], compteur]) => {
    const permis = onglets.filter(([c, d]) => can(d) && (odoo || c !== '/odoo'))
    const visibles = permis.filter(([c]) => !reglages[c]?.masquee)
    if (!visibles.length) return null
    // Une entrée qui regroupe plusieurs onglets garde son nom : chaque onglet porte le sien
    const nom = visibles.length === 1 || onglets.length === 1 ? reglages[visibles[0][0]]?.menu : null
    return { label: nom || label, icon, to: visibles[0][0], actifs: [...permis.map(o => o[0]), ...autres], compteur }
  }).filter(Boolean)])
  if (ajoutees.length) menu.splice(menu.length - 1, 0, ['Vos pages', ajoutees])
  return menu.filter(([, e]) => e.length)
}
const estActif = (e, path) => e.actifs.some(a => (a.endsWith('/') ? path.startsWith(a) && path !== '/fiches/nouvelle' : path === a))

function GlobalSearch() {
  const [q, setQ] = useState('')
  const [res, setRes] = useState([])
  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return undefined }
    const t = setTimeout(() => api(`recherche?q=${encodeURIComponent(q)}`).then(setRes).catch(() => setRes([])), 250)
    return () => clearTimeout(t)
  }, [q])
  return (
    <div className="gsearch">
      <Icon name="search" size={16} />
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Code conducteur, client, téléphone, n° de fiche…" aria-label="Recherche" />
      {res.length > 0 && (
        <div className="gsearch-results">
          {res.map(r => <button type="button" key={r.lien} onClick={() => { setQ(''); navigate(r.lien) }}><span className="badge badge-gris">{r.type}</span> {r.label}</button>)}
        </div>
      )}
    </div>
  )
}

const initiales = nom => String(nom || '').split(' ').filter(Boolean).slice(0, 2).map(m => m[0].toUpperCase()).join('')

/** Travail en attente affiché dans le menu : relu à chaque page, après chaque enregistrement et toutes les deux minutes */
function useAttente(path) {
  const [attente, setAttente] = useState({})
  useEffect(() => {
    let actif = true
    let t
    const lire = () => { if (!document.hidden) api('attente').then(d => { if (actif) setAttente(d) }).catch(() => {}) }
    const bientot = () => { clearTimeout(t); t = setTimeout(lire, 300) }
    lire()
    const minuterie = setInterval(lire, 120000)
    window.addEventListener('tuktuk:modifie', bientot)
    return () => { actif = false; clearTimeout(t); clearInterval(minuterie); window.removeEventListener('tuktuk:modifie', bientot) }
  }, [path])
  return attente
}

const lireFermes = () => { try { return JSON.parse(localStorage.getItem('tuktuk:groupes')) || ['Réglages'] } catch { return ['Réglages'] } }

function Navigation({ menu, path }) {
  const attente = useAttente(path)
  const [fermes, setFermes] = useState(lireFermes)
  const nav = useRef(null)
  const courant = menu.find(([, entrees]) => entrees.some(e => estActif(e, path)))?.[0]
  // Le groupe de la page ouverte se déplie tout seul
  useEffect(() => { setFermes(f => (f.includes(courant) ? f.filter(x => x !== courant) : f)) }, [courant, path])
  const courantFerme = fermes.includes(courant)
  useEffect(() => { nav.current?.querySelector('.nav-item.active')?.scrollIntoView({ block: 'nearest' }) }, [path, courantFerme])
  const basculer = titre => {
    const suite = fermes.includes(titre) ? fermes.filter(x => x !== titre) : [...fermes, titre]
    setFermes(suite)
    try { localStorage.setItem('tuktuk:groupes', JSON.stringify(suite)) } catch { /* stockage indisponible */ }
  }
  const nb = e => (e.compteur && attente[e.compteur[0]]) || 0
  return (
    <nav aria-label="Menu principal" ref={nav}>
      {menu.map(([titre, entrees]) => {
        const ferme = titre !== '' && fermes.includes(titre)
        const total = entrees.reduce((t, e) => t + nb(e), 0)
        return (
          <div key={titre || 'accueil'} className="nav-group">
            {titre && <button type="button" className="nav-title" aria-expanded={!ferme} onClick={() => basculer(titre)}><span>{titre}</span>{ferme && total > 0 && <em className="nav-nb">{total}</em>}<Icon name="chevron_right" size={11} /></button>}
            {!ferme && entrees.map(e => (
              <Link key={e.to} to={e.to} className={`nav-item${estActif(e, path) ? ' active' : ''}`} title={nb(e) ? `${nb(e)} ${e.compteur[1]}` : undefined}>
                <Icon name={e.icon} size={16} /><span>{e.label}</span>{nb(e) > 0 && <em className="nav-nb">{nb(e) > 99 ? '99+' : nb(e)}</em>}
              </Link>
            ))}
          </div>
        )
      })}
    </nav>
  )
}

// Menu de gauche caché sur grand écran : choix gardé sur cet appareil
const lireReplie = () => { try { return localStorage.getItem('tuktuk:menu') === 'cache' } catch { return false } }
const PETIT_ECRAN = '(max-width: 1056px)'

function Shell({ user, children, path, onLogout, menu }) {
  const [ouvert, setOuvert] = useState(false)
  const [replie, setReplie] = useState(lireReplie)
  const [petit, setPetit] = useState(() => window.matchMedia(PETIT_ECRAN).matches)
  const [profil, setProfil] = useState(false)
  useEffect(() => {
    const m = window.matchMedia(PETIT_ECRAN)
    const f = () => { setPetit(m.matches); setOuvert(false) }
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  const menuVisible = petit ? ouvert : !replie
  const basculerMenu = () => {
    if (petit) { setOuvert(o => !o); return }
    setReplie(!replie)
    try { localStorage.setItem('tuktuk:menu', replie ? 'affiche' : 'cache') } catch { /* stockage indisponible */ }
  }
  const can = d => user.droits.includes(d)
  useEffect(() => { setOuvert(false); setProfil(false) }, [path])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') { setOuvert(false); setProfil(false) } }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [])
  return (
    <div className={`shell${ouvert ? ' menu-ouvert' : ''}${replie ? ' menu-cache' : ''}`}>
      <header className="entete-app">
        <button type="button" className="entete-btn burger" onClick={basculerMenu} title={menuVisible ? 'Cacher le menu' : 'Afficher le menu'} aria-label={menuVisible ? 'Cacher le menu' : 'Afficher le menu'} aria-expanded={menuVisible} aria-controls="menu-principal"><Icon name={petit && ouvert ? 'close' : 'menu'} size={20} /></button>
        <GlobalSearch />
        <div className="entete-droite">
          {can('fiches.creer') && path !== '/fiches/nouvelle' && <Link to="/fiches/nouvelle" className="btn btn-primary entete-nouveau" title="Nouveau client"><Icon name="add" size={18} /><span>Nouveau client</span></Link>}
          <Link to="/aide" className="entete-btn" title="Aide"><Icon name="help" size={18} /></Link>
          <ThemeToggle className="entete-btn" />
          {can('alertes.lire') && <Link to="/alertes" className="entete-btn" title="Alertes"><Icon name="notifications" size={18} /></Link>}
          <div className="profil">
            <button type="button" className={`entete-compte${profil ? ' on' : ''}`} onClick={() => setProfil(p => !p)} aria-label="Mon compte" aria-expanded={profil}>
              <span className="avatar">{initiales(user.nom)}</span><span className="compte-nom"><b>{user.nom}</b><small>{user.roleLibelle}</small></span>
            </button>
            {profil && (
              <>
                <div className="profil-fond" onClick={() => setProfil(false)} />
                <div className="profil-menu" role="menu">
                  <div className="profil-tete"><b>{user.nom}</b>{user.email && <small>{user.email}</small>}<small>{user.roleLibelle}</small></div>
                  <Link to="/mon-espace">Mon espace</Link>
                  <button type="button" onClick={onLogout}>Se déconnecter</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      <div className="overlay" onClick={() => setOuvert(false)} />
      <aside className="sidebar" id="menu-principal">
        <Link to="/" className="marque"><img src="/vitafoam-logo.png" alt="Vitafoam" /><span>Suivi Tuk-tuk &amp; Cyclo</span></Link>
        <Navigation menu={menu} path={path} />
        <div className="sidebar-foot"><span>Développé par Gerald</span><span>© Vitafoam MG</span></div>
      </aside>
      <main className="main">
        <div className="content"><div className="page" key={path}>{children}</div><PiedPage /></div>
      </main>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const [refData, setRefData] = useState(null)
  const [toast, toasts] = useToasts()
  const { path, search } = useLocation()

  const chargerRef = useCallback(() => api('ref').then(setRefData).catch(() => {}), [])
  useEffect(() => { api('auth/me').then(d => setUser(d.user)).catch(() => setUser(null)) }, [])
  useEffect(() => { if (user) chargerRef() }, [user, chargerRef])
  useEffect(() => {
    const f = () => setUser(null)
    window.addEventListener('tuktuk:unauthorized', f)
    return () => window.removeEventListener('tuktuk:unauthorized', f)
  }, [])
  useEffect(() => { if (user && path === '/') navigate(user.droits.includes('tableau_bord.lire') ? '/tableau-de-bord' : '/fiches/nouvelle', { replace: true }) }, [user, path])

  const logout = async () => { await post('auth/logout').catch(() => {}); setUser(null); navigate('/') }

  if (user === undefined) return <Loading />
  if (!user) return <Login onLogin={u => { setUser(u); navigate(window.location.pathname === '/' ? '/' : window.location.pathname) }} />
  if (user.motDePasseProvisoire) return <ChangerMotDePasse onDone={() => setUser({ ...user, motDePasseProvisoire: false })} onLogout={logout} />
  if (!refData) return <Loading />

  const odoo = refData.odoo !== false
  const menu = sections(user, refData.perso, odoo)
  const ctx = { user, ref: refData.ref, agences: refData.agences, roles: refData.roles, odoo, odooUrl: odoo ? refData.odooUrl : '', entreprise: refData.entreprise, toast, reloadRef: chargerRef, setUser, perso: refData.perso, path }
  let Page = null
  let params = {}
  for (const [pattern, Comp] of ROUTES) {
    const m = match(pattern, path)
    if (m) { Page = Comp; params = m; break }
  }
  return (
    <AppContext.Provider value={ctx}>
      <Shell user={user} path={path} onLogout={logout} menu={menu}>
        <Suspense fallback={<Loading />}>
          {Page ? <Page key={path} path={path} params={params} search={search} /> : path === '/' ? <Loading /> : (
            <div className="empty"><Icon name="explore_off" size={40} /><p>Page introuvable.</p><Button onClick={() => navigate('/')}>Accueil</Button></div>
          )}
        </Suspense>
      </Shell>
      {toasts}
    </AppContext.Provider>
  )
}
