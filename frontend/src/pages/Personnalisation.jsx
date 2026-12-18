import { useEffect, useState } from 'react'
import { post, put, del } from '../lib/api.js'
import { ICONS } from '../lib/icons.js'
import {
  useApp, useCan, useApi, useAction, PageHead, Tabs, Card, DataTable, Badge, Button, ErrorBox, Loading, Modal, Field, Input, Textarea, Select, Check, Icon, Info, Empty,
} from '../components/ui.jsx'

const ICONES = ['description', 'assignment', 'groups', 'person', 'electric_rickshaw', 'pedal_bike', 'shopping_cart', 'receipt_long', 'payments', 'account_balance_wallet', 'badge', 'schedule', 'warning', 'verified', 'bar_chart', 'history', 'mail', 'settings']
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`

/** Adapter l'application sans développement : pages, champs, pages ajoutées, libellés des listes */
export default function Personnalisation() {
  const can = useCan()
  const modif = can('parametres.modifier')
  const { reloadRef } = useApp()
  const [onglet, setOnglet] = useState('champs')
  const { data, error, loading, reload } = useApi('personnalisation')
  const apres = () => { reload(); reloadRef() }
  const p = { data, modif, apres }
  return (
    <>
      <PageHead title="Personnalisation" subtitle="Adapter les pages, les champs et les listes" />
      {!modif && <Info icon="lock">Votre rôle permet de consulter ces réglages, pas de les modifier.</Info>}
      <Tabs value={onglet} onChange={setOnglet} tabs={[
        { id: 'champs', label: 'Champs des formulaires', icon: 'playlist_add' }, { id: 'nouvelles', label: 'Pages ajoutées', icon: 'add' },
        { id: 'pages', label: 'Titres, consignes et boutons', icon: 'edit' }, { id: 'listes', label: 'Libellés des listes', icon: 'menu' },
      ]} />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : data && (
        <>
          {onglet === 'champs' && <Formulaires {...p} />}
          {onglet === 'nouvelles' && <PagesAjoutees {...p} />}
          {onglet === 'pages' && <Pages {...p} />}
          {onglet === 'listes' && <Listes {...p} />}
        </>
      )}
    </>
  )
}

/** Liste à gauche, réglages à droite */
function Volets({ choix, sel, onSel, children }) {
  return (
    <div className="volets">
      <nav className="volets-liste" aria-label="Éléments à régler">
        {choix.map(c => <button type="button" key={c.id} aria-current={c.id === sel} className={c.id === sel ? 'on' : ''} onClick={() => onSel(c.id)}><span>{c.label}</span>{c.info && <small>{c.info}</small>}</button>)}
      </nav>
      <div className="volets-corps">{children}</div>
    </div>
  )
}

// ---------------------------------------------------------------- champs
function Formulaires({ data, modif, apres }) {
  const [sel, setSel] = useState(data.formulaires[0].entite)
  const f = data.formulaires.find(x => x.entite === sel)
  const nb = e => data.ajoutes.filter(c => c.entite === e).length
  return (
    <Volets sel={sel} onSel={setSel} choix={data.formulaires.map(x => ({ id: x.entite, label: x.libelle, info: nb(x.entite) ? pluriel(nb(x.entite), 'champ') + ' ajouté' + (nb(x.entite) > 1 ? 's' : '') : null }))}>
      <ChampsAjoutesAdmin entite={sel} data={data} modif={modif} apres={apres} />
      <ChampsOrigine key={sel} f={f} modif={modif} apres={apres} />
    </Volets>
  )
}

function ChampsOrigine({ f, modif, apres }) {
  const [v, setV] = useState(() => Object.fromEntries(f.champs.map(c => [c.cle, { libelle: c.libelle || '', aide: c.aide || '', masque: !!c.masque, obligatoire: !!c.obligatoire }])))
  const [busy, run] = useAction()
  const set = (cle, k, x) => setV(o => ({ ...o, [cle]: { ...o[cle], [k]: x } }))
  return (
    <Card title="Champs d’origine" pad={false}>
      <DataTable rowKey="cle" rows={f.champs} columns={[
        { label: 'Champ', render: c => <><b>{c.defaut}</b>{c.verrouille && <div className="muted small"><Icon name="lock" /> nécessaire aux calculs</div>}</> },
        { label: 'Nom affiché', render: c => <Input aria-label={`Nom affiché : ${c.defaut}`} value={v[c.cle].libelle} placeholder={c.defaut} maxLength={100} disabled={!modif} onChange={x => set(c.cle, 'libelle', x)} /> },
        { label: 'Texte d’aide', render: c => (c.simple ? '—' : <Input aria-label={`Texte d’aide : ${c.defaut}`} value={v[c.cle].aide} placeholder="Facultatif" maxLength={250} disabled={!modif} onChange={x => set(c.cle, 'aide', x)} />) },
        { label: 'Affiché', render: c => <input type="checkbox" aria-label={`Afficher ${c.defaut}`} checked={!v[c.cle].masque} disabled={!modif || c.verrouille} onChange={e => set(c.cle, 'masque', !e.target.checked)} /> },
        { label: 'Obligatoire', render: c => (c.verrouille || c.simple ? <span className="muted">{c.simple ? '—' : 'Selon les règles'}</span>
          : <input type="checkbox" aria-label={`Rendre obligatoire ${c.defaut}`} checked={v[c.cle].obligatoire && !v[c.cle].masque} disabled={!modif || v[c.cle].masque} onChange={e => set(c.cle, 'obligatoire', e.target.checked)} />) },
      ]} />
      {modif && <div className="card-pied"><span className="muted small">Un champ masqué garde les données déjà saisies.</span><Button icon="save" busy={busy === 's'} onClick={() => run('s', () => put(`personnalisation/formulaires/${f.entite}`, { champs: v }), 'Champs enregistrés.', apres)}>Enregistrer</Button></div>}
    </Card>
  )
}

function ChampsAjoutesAdmin({ entite, data, modif, apres }) {
  const [edit, setEdit] = useState(null)
  const [busy, run] = useAction()
  const champs = data.ajoutes.filter(c => c.entite === entite)
  const deplacer = (i, d) => { const ids = champs.map(c => c.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; run('o', () => put('personnalisation/champs/ordre', { ids }), null, apres) }
  const nouveau = () => setEdit({ entite, type: 'texte', libelle: '', aide: '', options: [], obligatoire: false, dans_liste: false, actif: true })
  return (
    <>
      <Card title="Champs ajoutés" pad={false} actions={modif && champs.length > 0 && <Button icon="add" onClick={nouveau}>Ajouter un champ</Button>}>
        {!champs.length ? (
          <Empty icon="playlist_add">Aucun champ ajouté à ce formulaire.{modif && <><br /><Button icon="add" onClick={nouveau}>Ajouter un champ</Button></>}</Empty>
        ) : (
          <DataTable rows={champs} onRow={modif ? c => setEdit(c) : null} columns={[
            { label: 'Champ', render: c => <><b>{c.libelle}</b>{c.aide && <div className="muted small">{c.aide}</div>}</> }, { label: 'Type', render: c => data.types[c.type] },
            { label: 'Réglages', render: c => <>{!c.actif && <Badge tone="gris">Désactivé</Badge>}{c.obligatoire && <Badge tone="orange">Obligatoire</Badge>}{c.dans_liste && <Badge tone="vert">Dans la liste</Badge>}</> },
            modif && { label: 'Ordre', render: c => { const i = champs.indexOf(c); return <div className="row-actions debut"><Button variant="ghost" icon="arrow_upward" title="Monter" disabled={!i || busy === 'o'} onClick={() => deplacer(i, -1)} /><Button variant="ghost" icon="arrow_downward" title="Descendre" disabled={i === champs.length - 1 || busy === 'o'} onClick={() => deplacer(i, 1)} /></div> } },
          ].filter(Boolean)} />
        )}
      </Card>
      {edit && <ModaleChamp champ={edit} types={data.types} onClose={() => setEdit(null)} onDone={apres} />}
    </>
  )
}

function ModaleChamp({ champ, types, onClose, onDone }) {
  const { toast } = useApp()
  const [v, setV] = useState({ ...champ, choix: champ.options.join('\n') })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmer, setConfirmer] = useState(false)
  const set = (k, x) => setV(o => ({ ...o, [k]: x }))
  const agir = async (fn, message) => { setBusy(true); setErr(null); try { await fn(); toast(message); onDone(); onClose() } catch (e) { setErr(e) } finally { setBusy(false) } }
  const enregistrer = () => { const corps = { ...v, options: v.choix.split('\n') }; return agir(() => (champ.id ? put(`personnalisation/champs/${champ.id}`, corps) : post('personnalisation/champs', corps)), champ.id ? 'Champ modifié.' : `Champ « ${v.libelle} » ajouté au formulaire.`) }
  if (confirmer) {
    return (
      <Modal title={`Supprimer « ${champ.libelle} » ?`} onClose={() => setConfirmer(false)} footer={<><Button variant="ghost" onClick={() => setConfirmer(false)}>Garder le champ</Button><Button variant="danger" icon="delete" busy={busy} onClick={() => agir(() => del(`personnalisation/champs/${champ.id}`), 'Champ supprimé.')}>Supprimer définitivement</Button></>}>
        <ErrorBox error={err} />
        <p>{champ.nb_valeurs ? `Ce champ est rempli sur ${pluriel(champ.nb_valeurs, 'enregistrement')}. Ces informations seront perdues.` : 'Ce champ ne contient aucune donnée.'}</p>
        {champ.nb_valeurs > 0 && <p className="muted">Pour le retirer des formulaires en gardant les données, décochez plutôt « Champ actif ».</p>}
      </Modal>
    )
  }
  return (
    <Modal title={champ.id ? `Modifier « ${champ.libelle} »` : 'Ajouter un champ'} onClose={onClose} footer={<>{champ.id && <Button variant="ghost" icon="delete" onClick={() => setConfirmer(true)}>Supprimer</Button>}<Button icon="save" busy={busy} disabled={!v.libelle.trim()} onClick={enregistrer}>{champ.id ? 'Enregistrer' : 'Ajouter le champ'}</Button></>}>
      <ErrorBox error={err} />
      <Field label="Nom du champ" required><Input value={v.libelle} onChange={x => set('libelle', x)} maxLength={100} autoFocus placeholder="ex. Numéro d’assurance" /></Field>
      <Field label="Type" required hint={champ.nb_valeurs ? 'Le type ne change plus : le champ contient des données.' : null}><Select value={v.type} onChange={x => set('type', x)} options={types} disabled={!!champ.nb_valeurs} /></Field>
      {['liste', 'choix_multiple'].includes(v.type) && <Field label="Choix proposés" required hint="Un choix par ligne"><Textarea rows={5} value={v.choix} onChange={x => set('choix', x)} /></Field>}
      <Field label="Texte d’aide" hint="Affiché sous le champ"><Input value={v.aide} onChange={x => set('aide', x)} maxLength={250} /></Field>
      {v.type !== 'oui_non' && <Check checked={v.obligatoire} onChange={x => set('obligatoire', x)} label="Obligatoire" />}
      <Check checked={v.dans_liste} onChange={x => set('dans_liste', x)} label="Afficher aussi dans le tableau de la page" />
      {champ.id && <Check checked={v.actif} onChange={x => set('actif', x)} label="Champ actif" />}
    </Modal>
  )
}

// ---------------------------------------------------------------- pages ajoutées
function PagesAjoutees({ data, modif, apres }) {
  const { roles } = useApp()
  const [edit, setEdit] = useState(null)
  const [sel, setSel] = useState(null)
  const page = data.pagesPerso.find(p => p.id === sel) || data.pagesPerso[0]
  const creer = () => setEdit({ titre: '', description: '', icone: 'description', roles_lecture: [], roles_ecriture: [], actif: true })
  const noms = l => l.map(r => roles.find(x => x.cle === r)?.libelle).filter(Boolean).join(', ')
  return (
    <>
      {!data.pagesPerso.length ? (
        <Card><Empty icon="description">Créez une page avec son propre formulaire, son tableau et son export Excel : entretien des véhicules, réclamations, prospection…{modif && <><br /><Button icon="add" onClick={creer}>Créer une page</Button></>}</Empty></Card>
      ) : (
        <>
          {modif && <div className="toolbar"><Button icon="add" onClick={creer}>Créer une page</Button></div>}
          <Volets sel={page.id} onSel={setSel} choix={data.pagesPerso.map(p => ({ id: p.id, label: p.titre, info: p.actif ? pluriel(p.nb, 'enregistrement') : 'Désactivée' }))}>
            <Card title={page.titre} actions={modif && <Button variant="ghost" icon="edit" onClick={() => setEdit(page)}>Modifier la page</Button>}>
              {page.description && <p className="sans-marge">{page.description}</p>}
              <p className="muted small">Saisie : {noms(page.roles_ecriture) || 'super administrateur seulement'}. Consultation : {noms(page.roles_lecture) || 'personne d’autre'}.</p>
            </Card>
            <ChampsAjoutesAdmin entite={`page:${page.id}`} data={data} modif={modif} apres={apres} />
          </Volets>
        </>
      )}
      {edit && <ModalePage page={edit} onClose={() => setEdit(null)} onDone={id => { if (id) setSel(id); apres() }} />}
    </>
  )
}

function ChoixIcone({ value, onChange, aucune }) {
  return (
    <div className="icones" role="group">
      {aucune && <button type="button" className={!value ? 'on' : ''} aria-pressed={!value} title="Sans icône" onClick={() => onChange('')}><Icon name="block" /></button>}
      {ICONES.filter(i => ICONS[i]).map(i => <button type="button" key={i} className={value === i ? 'on' : ''} aria-pressed={value === i} aria-label={`Icône ${ICONS[i]}`} onClick={() => onChange(i)}><Icon name={i} /></button>)}
    </div>
  )
}

function ModalePage({ page, onClose, onDone }) {
  const { roles, toast } = useApp()
  const [v, setV] = useState(page)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmer, setConfirmer] = useState(false)
  const set = (k, x) => setV(o => ({ ...o, [k]: x }))
  const bascule = (k, r) => set(k, v[k].includes(r) ? v[k].filter(x => x !== r) : [...v[k], r])
  const agir = async (fn, message) => { setBusy(true); setErr(null); try { const r = await fn(); toast(message); onDone(r?.id); onClose() } catch (e) { setErr(e) } finally { setBusy(false) } }
  if (confirmer) {
    return (
      <Modal title={`Supprimer la page « ${page.titre} » ?`} onClose={() => setConfirmer(false)} footer={<><Button variant="ghost" onClick={() => setConfirmer(false)}>Garder la page</Button><Button variant="danger" icon="delete" busy={busy} onClick={() => agir(() => del(`personnalisation/pages/${page.id}`), 'Page supprimée.')}>Supprimer définitivement</Button></>}>
        <ErrorBox error={err} />
        <p>{page.nb ? `La page, ses champs et ses ${pluriel(page.nb, 'enregistrement')} seront supprimés.` : 'La page et ses champs seront supprimés.'}</p>
        {page.nb > 0 && <p className="muted">Pour la retirer du menu en gardant les données, décochez plutôt « Page active ».</p>}
      </Modal>
    )
  }
  const autres = roles.filter(r => r.cle !== 'super-admin')
  return (
    <Modal wide title={page.id ? `Modifier « ${page.titre} »` : 'Créer une page'} onClose={onClose} footer={<>{page.id && <Button variant="ghost" icon="delete" onClick={() => setConfirmer(true)}>Supprimer</Button>}<Button icon="save" busy={busy} disabled={!v.titre.trim()} onClick={() => agir(() => (page.id ? put(`personnalisation/pages/${page.id}`, v) : post('personnalisation/pages', v)), page.id ? 'Page modifiée.' : 'Page créée. Ajoutez maintenant ses champs.')}>{page.id ? 'Enregistrer' : 'Créer la page'}</Button></>}>
      <ErrorBox error={err} />
      <Field label="Nom de la page" required hint="Affiché dans le menu"><Input value={v.titre} onChange={x => set('titre', x)} maxLength={60} autoFocus placeholder="ex. Entretien des véhicules" /></Field>
      <Field label="Description"><Input value={v.description} onChange={x => set('description', x)} maxLength={200} /></Field>
      <div className="field"><span className="field-label">Icône</span><ChoixIcone value={v.icone} onChange={x => set('icone', x)} /></div>
      <div className="field"><span className="field-label">Qui peut saisir et modifier</span><div className="chips">{autres.map(r => <button type="button" key={r.cle} aria-pressed={v.roles_ecriture.includes(r.cle)} className={`chip${v.roles_ecriture.includes(r.cle) ? ' on' : ''}`} onClick={() => bascule('roles_ecriture', r.cle)}>{r.libelle}</button>)}</div></div>
      <div className="field"><span className="field-label">Qui peut seulement consulter</span><div className="chips">{autres.filter(r => !v.roles_ecriture.includes(r.cle)).map(r => <button type="button" key={r.cle} aria-pressed={v.roles_lecture.includes(r.cle)} className={`chip${v.roles_lecture.includes(r.cle) ? ' on' : ''}`} onClick={() => bascule('roles_lecture', r.cle)}>{r.libelle}</button>)}</div>
        <span className="field-hint">Le super administrateur a toujours accès. Chacun ne voit que les agences auxquelles il est rattaché.</span></div>
      {page.id && <Check checked={v.actif} onChange={x => set('actif', x)} label="Page active" />}
    </Modal>
  )
}

// ---------------------------------------------------------------- titres, consignes, boutons
function Pages({ data, modif, apres }) {
  const [sel, setSel] = useState(data.pages[0].chemin)
  const p = data.pages.find(x => x.chemin === sel)
  const regle = x => x.titre || x.menu || x.sous_titre || x.note || x.masquee || x.boutons?.length
  return (
    <Volets sel={sel} onSel={setSel} choix={data.pages.map(x => ({ id: x.chemin, label: x.nom, info: x.masquee ? 'Masquée du menu' : regle(x) ? 'Modifiée' : null }))}>
      <ReglagePage key={sel} p={p} modif={modif} apres={apres} liens={[...data.pages.map(x => ({ value: x.chemin, label: x.nom })), ...data.pagesPerso.filter(x => x.actif).map(x => ({ value: `/p/${x.id}`, label: x.titre }))]} />
    </Volets>
  )
}

function ReglagePage({ p, modif, apres, liens }) {
  const [v, setV] = useState({ menu: p.menu || '', titre: p.titre || '', sous_titre: p.sous_titre || '', note: p.note || '', masquee: !!p.masquee, boutons: p.boutons || [] })
  const [busy, run] = useAction()
  const set = (k, x) => setV(o => ({ ...o, [k]: x }))
  const bouton = (i, patch) => set('boutons', v.boutons.map((b, j) => (j === i ? { ...b, ...patch } : b)))
  const dansMenu = !['/conducteurs/nouveau', '/mon-espace'].includes(p.chemin)
  return (
    <Card title={p.nom}>
      <fieldset disabled={!modif} className="nu">
        <div className="form-grid">
          <Field label="Titre de la page" hint="Vide : titre d’origine"><Input value={v.titre} onChange={x => set('titre', x)} maxLength={80} /></Field>
          {dansMenu && <Field label="Nom dans le menu" hint="Vide : nom d’origine"><Input value={v.menu} onChange={x => set('menu', x)} placeholder={p.nom} maxLength={40} /></Field>}
          <Field label="Sous-titre" className="span-2"><Input value={v.sous_titre} onChange={x => set('sous_titre', x)} maxLength={200} /></Field>
          <Field label="Consigne affichée en haut de la page" className="span-2" hint="ex. « Vérifiez le numéro de téléphone avec le client avant d’enregistrer. »"><Textarea value={v.note} onChange={x => set('note', x)} maxLength={600} /></Field>
        </div>
        {dansMenu && !p.fixe && <Check checked={!v.masquee} onChange={x => set('masquee', !x)} label="Afficher cette page dans le menu" />}
        {v.masquee && <p className="muted small">La page reste accessible par son adresse. Pour en interdire l’accès, retirez le droit dans « Rôles et droits ».</p>}
        <h3 className="sous-titre">Boutons ajoutés</h3>
        {v.boutons.map((b, i) => {
          const interne = b.lien.startsWith('/') || b.lien === ''
          return (
            <div className="bouton-regle" key={i}>
              <Field label="Texte du bouton" required><Input value={b.libelle} onChange={x => bouton(i, { libelle: x })} maxLength={40} /></Field>
              <Field label="Ouvre" required><Select value={interne ? b.lien : 'web'} onChange={x => bouton(i, { lien: x === 'web' ? 'https://' : x })} options={[...liens, { value: 'web', label: 'Un site web…' }]} placeholder="Choisir une page" /></Field>
              {!interne && <Field label="Adresse du site" required><Input type="url" value={b.lien} onChange={x => bouton(i, { lien: x || 'https://' })} maxLength={500} /></Field>}
              <div className="field"><span className="field-label">Icône</span><ChoixIcone aucune value={b.icone} onChange={x => bouton(i, { icone: x })} /></div>
              <Button variant="ghost" icon="delete" onClick={() => set('boutons', v.boutons.filter((_, j) => j !== i))}>Retirer ce bouton</Button>
            </div>
          )
        })}
        {modif && v.boutons.length < 6 && <Button variant="ghost" icon="add" onClick={() => set('boutons', [...v.boutons, { libelle: '', lien: '', icone: '' }])}>Ajouter un bouton</Button>}
      </fieldset>
      {modif && <div className="form-actions"><Button icon="save" busy={busy === 's'} onClick={() => run('s', () => put('personnalisation/page', { chemin: p.chemin, ...v }), 'Page enregistrée.', apres)}>Enregistrer</Button></div>}
    </Card>
  )
}

// ---------------------------------------------------------------- listes
function Listes({ data, modif, apres }) {
  const [sel, setSel] = useState(data.listes[0].nom)
  const l = data.listes.find(x => x.nom === sel)
  return (
    <Volets sel={sel} onSel={setSel} choix={data.listes.map(x => ({ id: x.nom, label: x.libelle, info: x.valeurs.some(v => v.libelle) ? 'Modifiée' : null }))}>
      <ReglageListe key={sel} l={l} modif={modif} apres={apres} />
    </Volets>
  )
}
function ReglageListe({ l, modif, apres }) {
  const [v, setV] = useState({})
  const [busy, run] = useAction()
  useEffect(() => setV(Object.fromEntries(l.valeurs.map(x => [x.cle, x.libelle]))), [l])
  return (
    <Card title={l.libelle}>
      <div className="form-grid">{l.valeurs.map(x => <Field key={x.cle} label={x.defaut}><Input value={v[x.cle]} placeholder={x.defaut} maxLength={60} disabled={!modif} onChange={t => setV({ ...v, [x.cle]: t })} /></Field>)}</div>
      <p className="muted small">Seul le nom affiché change, dans les écrans, les exports et les reçus. Les règles de calcul restent les mêmes. Les montants se règlent dans Paramètres › Barème.</p>
      {modif && <div className="form-actions"><Button icon="save" busy={busy === 's'} onClick={() => run('s', () => put(`personnalisation/listes/${l.nom}`, { valeurs: v }), 'Libellés enregistrés.', apres)}>Enregistrer</Button></div>}
    </Card>
  )
}
