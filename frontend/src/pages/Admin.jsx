import { useEffect, useState } from 'react'
import { api, post, put, del, exportUrl, telechargerCsv, docUrl, lireImage } from '../lib/api.js'
import { ariary, dateFr, tel, nomComplet } from '../lib/format.js'
import { navigate } from '../lib/router.js'
import {
  useApp, useCan, useApi, useAction, PageHead, Card, DataTable, Badge, Button, ErrorBox, Loading, Modal, Field, Input, Textarea, Select, Check,
  DL, Stat, Icon, Info, Tabs, useDetail, ConfirmModal, useFilters, Toolbar, SearchBox,
} from '../components/ui.jsx'
import { ChampsAjoutes, useFormulaire } from '../components/perso.jsx'
import Personnalisation from './Personnalisation.jsx'
import ImportModal from '../components/Import.jsx'
import SuppressionModal, { estSuperAdmin } from '../components/Suppression.jsx'


export default function Admin({ path, params }) {
  if (params.id) return <FicheAgence id={params.id} />
  if (path === '/utilisateurs') return <Utilisateurs />
  if (path === '/roles') return <Roles />
  if (path === '/parametres') return <Parametres />
  if (path === '/personnalisation') return <Personnalisation />
  return <Agences />
}

// ---------------------------------------------------------------- agences
function Agences() {
  const can = useCan()
  const { odoo, reloadRef } = useApp()
  const [edit, setEdit] = useState(null)
  const [importer, setImporter] = useState(false)
  const { data, error, loading, reload } = useApi('agences')
  return (
    <>
      <PageHead title="Agences" subtitle="Coordonnées, responsables et validateurs des ventes">
        {can('agences.exporter') && <a className="btn btn-ghost" href={exportUrl('agences', {})}><Icon name="download" size={18} /> Exporter (Excel CSV)</a>}
        {can('agences.importer') && <Button variant="ghost" icon="upload" onClick={() => setImporter(true)}>Importer</Button>}
        {can('agences.creer') && <Button icon="add" onClick={() => setEdit({ statut: 'active', responsables: [], validateurs: [] })}>Nouvelle agence</Button>}
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : <DataTable rows={data} empty="Aucune agence : créez la première pour inscrire des conducteurs." onRow={a => navigate(`/agences/${a.id}`)} columns={[
          { label: 'Code', render: a => <b>{a.code}</b> }, { label: 'Agence', key: 'nom' }, { label: 'Ville', render: a => a.ville || '—' },
          { label: 'Responsables', render: a => a.responsable || '—' }, { label: 'Validateurs des ventes', render: a => a.validateur_vente || <span className="muted">Aucun</span> }, { label: 'Conducteurs actifs', key: 'conducteurs_actifs', num: true },
          { label: 'Visites du mois', key: 'visites_mois', num: true }, { label: 'Utilisateurs', key: 'utilisateurs', num: true },
          { label: 'Statut', render: a => <Badge statut={a.statut}>{a.statut === 'active' ? 'Active' : 'Fermée'}</Badge> },
          can('agences.modifier') && { label: '', render: a => <Button variant="ghost" icon="edit" onClick={() => setEdit(a)} /> },
        ].filter(Boolean)} />}
      </Card>
      {edit && <FormAgence agence={edit} onClose={() => setEdit(null)} onDone={reload} />}
      {importer && <ImportModal titre="Importer des agences" url="agences/import" nomModele="modele_agences.csv" onClose={() => setImporter(false)} onDone={() => { reload(); reloadRef() }}
        modele={[['Code', 'Nom', 'Ville', 'Adresse', 'Téléphone', 'Horaires', 'Statut', ...(odoo ? ['Nom dans Odoo'] : []), 'Responsables', 'Validateurs des ventes'],
          ['TNR', 'Agence Antananarivo', 'Antananarivo', 'Analakely', '020 22 123 45', 'Lun-Sam 8h-18h', 'Active', ...(odoo ? [''] : []), 'responsable@vitafoam.mg', 'validateur1@vitafoam.mg, validateur2@vitafoam.mg']]}
        colonnes={[['Code', 'obligatoire, 3 lettres ou chiffres ; un code déjà connu met à jour l’agence, sinon elle est créée'], ['Nom', 'obligatoire pour une nouvelle agence'],
          ['Statut', '« Active » ou « Fermée »'], ['Responsables', 'e-mails d’utilisateurs actifs, séparés par des virgules'], ['Validateurs des ventes', 'e-mails d’utilisateurs actifs, séparés par des virgules'],
          ['Ville, Adresse, Téléphone, Horaires', 'facultatifs']]}
        note="Astuce : exportez la liste, corrigez-la dans Excel, puis réimportez-la. Une colonne absente ou une case vide ne change rien, sauf les cases Responsables et Validateurs : vides, elles retirent toutes les personnes. Les colonnes Conducteurs, Clients et Utilisateurs de l’export sont ignorées."
        resultat={r => `${r.creer} agence(s) créée(s), ${r.modifier} mise(s) à jour.`} />}
    </>
  )
}

/** Choix de plusieurs utilisateurs actifs : pastilles retirables + liste pour en ajouter */
function ChoixPersonnes({ users, value = [], onChange, vide = '— aucun —' }) {
  const actifs = users.filter(u => u.actif)
  const choisis = value.map(id => actifs.find(u => u.id === id) || { id, nom: `#${id}` })
  const restants = actifs.filter(u => !value.includes(u.id))
  return (
    <div className="choix-personnes">
      {choisis.length ? (
        <div className="chips">{choisis.map(u => (
          <span key={u.id} className="chip on chip-retirable">{u.nom}
            <button type="button" aria-label={`Retirer ${u.nom}`} title="Retirer" onClick={() => onChange(value.filter(x => x !== u.id))}><Icon name="close" size={14} /></button>
          </span>))}
        </div>
      ) : <p className="muted small">{vide}</p>}
      {restants.length > 0 && <Select value="" onChange={x => x && onChange([...value, Number(x)])} options={restants.map(u => ({ value: u.id, label: `${u.nom} — ${u.email}` }))} placeholder="+ Ajouter une personne…" />}
    </div>
  )
}

function FormAgence({ agence, onClose, onDone }) {
  const { toast, reloadRef, odoo } = useApp()
  const [v, setV] = useState({ ...agence, telephone: agence.telephone ? tel(agence.telephone) : '',
    responsables: (agence.responsables || []).map(x => x.id), validateurs: (agence.validateurs || []).map(x => x.id) })
  const [users, setUsers] = useState([])
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const can = useCan()
  useEffect(() => { if (can('utilisateurs.lire')) api('utilisateurs').then(setUsers).catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, x) => setV(o => ({ ...o, [k]: x }))
  const go = async () => {
    setBusy(true)
    try {
      if (agence.id) await put(`agences/${agence.id}`, v); else await post('agences', v)
      toast('Agence enregistrée.'); reloadRef(); onDone(); onClose()
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  return (
    <Modal title={agence.id ? `Modifier ${agence.nom}` : 'Nouvelle agence'} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={go}>Enregistrer</Button></>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field champ="agences.nom" label="Nom" required><Input value={v.nom} onChange={x => set('nom', x)} /></Field>
        <Field champ="agences.code" label="Code (3 lettres)" required hint="Utilisé dans les codes partenaires TT-XXX-0001"><Input value={v.code} onChange={x => set('code', x.toUpperCase())} maxLength={3} /></Field>
        <Field champ="agences.ville" label="Ville"><Input value={v.ville} onChange={x => set('ville', x)} /></Field>
        <Field champ="agences.telephone" label="Téléphone"><Input value={v.telephone} onChange={x => set('telephone', x)} /></Field>
        <Field champ="agences.adresse" label="Adresse" className="span-2"><Input value={v.adresse} onChange={x => set('adresse', x)} /></Field>
        <Field champ="agences.horaires" label="Horaires"><Input value={v.horaires} onChange={x => set('horaires', x)} placeholder="Lun-Sam 8h-18h" /></Field>
        <Field champ="agences.responsable_id" label="Responsables" className="span-2" hint="Plusieurs personnes possibles. Elles sont rattachées à l’agence.">
          <ChoixPersonnes users={users} value={v.responsables} onChange={x => set('responsables', x)} vide="Aucun responsable." />
        </Field>
        <Field champ="agences.validateur_vente_id" label={odoo ? 'Validateurs des ventes hors Odoo' : 'Validateurs des ventes'} className="span-2" hint={`Chacune de ces personnes peut valider les achats déclarés${odoo ? ' sans document Odoo' : ''} ; toutes reçoivent l’e-mail. Un super administrateur peut aussi les valider.`}>
          <ChoixPersonnes users={users} value={v.validateurs} onChange={x => set('validateurs', x)} vide="Aucun validateur : les achats ne pourront pas être déclarés." />
        </Field>
        {odoo && <Field champ="agences.odoo_nom" label="Nom dans Odoo" hint="Équipe ou entrepôt, facultatif"><Input value={v.odoo_nom} onChange={x => set('odoo_nom', x)} /></Field>}
        <Field champ="agences.statut" label="Statut"><Select value={v.statut} onChange={x => set('statut', x)} options={{ active: 'Active', fermee: 'Fermée' }} /></Field>
        <ChampsAjoutes entite="agences" value={v.perso} onChange={x => set('perso', x)} />
      </div>
    </Modal>
  )
}

function FicheAgence({ id }) {
  const can = useCan()
  const { odoo, user } = useApp()
  const [edit, setEdit] = useState(false)
  const [suppression, setSuppression] = useState(false)
  const form = useFormulaire('agences')
  const detail = useDetail({ agence: id })
  const { data, error, loading, reload } = useApi(`agences/${id}`)
  if (loading && !data) return <Loading />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const { agence: a, indicateurs: i, utilisateurs, top } = data
  return (
    <>
      <PageHead title={a.nom} subtitle={`Code ${a.code}${a.ville ? ` — ${a.ville}` : ''}`} back="/agences">
        <Badge statut={a.statut}>{a.statut === 'active' ? 'Active' : 'Fermée'}</Badge>
        {can('agences.modifier') && <Button variant="ghost" icon="edit" onClick={() => setEdit(true)}>Modifier</Button>}
        {estSuperAdmin(user) && <Button variant="ghost" className="btn-texte-danger" icon="delete" onClick={() => setSuppression(true)}>Supprimer</Button>}
      </PageHead>
      <div className="stats">
        <Stat label="Conducteurs actifs" onClick={detail('conducteurs')} value={i.conducteurs_actifs} hint={`${i.tuktuk_actifs} tuk-tuk · ${i.cyclo_actifs} cyclo`} />
        <Stat label="Clients orientés (mois)" onClick={detail('orientes')} value={i.clients_orientes} />
        <Stat label="Acheteurs (mois)" onClick={detail('acheteurs')} value={i.clients_acheteurs} hint={`Taux ${i.taux_transformation} %`} />
        <Stat label="CA encaissé (mois)" onClick={detail('ca')} value={ariary(i.ca)} />
      </div>
      <div className="grid-2">
        <Card title="Informations"><DL items={[form.ligne('adresse', 'Adresse', a.adresse), form.ligne('telephone', 'Téléphone', tel(a.telephone)), form.ligne('horaires', 'Horaires', a.horaires), form.ligne('responsable_id', 'Responsables', a.responsable || '—'), form.ligne('validateur_vente_id', odoo ? 'Validateurs des ventes hors Odoo' : 'Validateurs des ventes', a.validateur_vente || 'Non paramétré'), odoo && form.ligne('odoo_nom', 'Nom Odoo', a.odoo_nom), ...form.lignes(a.perso), ['Créée le', dateFr(a.created_at)]]} /></Card>
        <Card title="Utilisateurs rattachés" pad={false}><DataTable rows={utilisateurs} empty="Aucun utilisateur rattaché." columns={[{ label: 'Nom', render: x => <>{x.nom}{!x.actif && <> <Badge tone="gris">Archivé</Badge></>}</> }, { label: 'E-mail', key: 'email' }, { label: 'Rôle', key: 'role' }]} /></Card>
      </div>
      <Card title="Meilleurs conducteurs du mois" pad={false}>
        <DataTable rows={top.map(t => ({ ...t, id: t.conducteur.id }))} onRow={r => navigate(`/conducteurs/${r.id}`)} empty="Aucune visite ce mois-ci." columns={[
          { label: 'Conducteur', render: r => <><b>{r.conducteur.code}</b> {nomComplet(r.conducteur.nom, r.conducteur.prenom)}</> }, { label: 'Orientés', key: 'orientes', num: true },
          { label: 'Acheteurs', key: 'acheteurs', num: true }, { label: 'CA', num: true, render: r => ariary(r.ca) }]} />
      </Card>
      {edit && <FormAgence agence={a} onClose={() => setEdit(false)} onDone={reload} />}
      {suppression && <SuppressionModal type="agence" id={a.id} onClose={() => setSuppression(false)} />}
    </>
  )
}

// ---------------------------------------------------------------- utilisateurs
const ETATS_COMPTE = { actifs: 'Actifs', archives: 'Archivés', tous: 'Tous' }

/** Mots de passe créés par un import : affichés une seule fois, à transmettre à chaque personne */
function MotsDePasseCrees({ liste }) {
  return (
    <>
      <Info tone="orange" icon="key">Mots de passe provisoires créés : notez-les ou téléchargez la liste maintenant, ils ne seront plus affichés. Chaque personne le changera à sa première connexion.</Info>
      <DataTable rowKey="email" rows={liste} columns={[{ label: 'Nom', key: 'nom' }, { label: 'E-mail', key: 'email' }, { label: 'Mot de passe provisoire', render: x => <b className="mdp-provisoire">{x.motDePasse}</b> }]} />
      <div className="form-actions"><Button variant="ghost" icon="download" onClick={() => telechargerCsv('mots_de_passe_provisoires.csv', [['Nom', 'E-mail', 'Mot de passe provisoire'], ...liste.map(x => [x.nom, x.email, x.motDePasse])])}>Télécharger la liste</Button></div>
    </>
  )
}

// ---------------------------------------------------------------- niveaux d'accès par page (à la manière d'Odoo)
/** Niveau d'un module selon les droits cochés : aucun, lecture, complet ou personnalisé */
export function niveauModule(droits, module, actions) {
  const pris = actions.filter(a => droits.includes(`${module}.${a}`))
  if (!pris.length) return 'aucun'
  if (pris.length === actions.length) return 'complet'
  if (pris.length === 1 && pris[0] === 'lire') return 'lecture'
  return 'perso'
}
export const NIVEAUX_ACCES = { aucun: 'Aucun accès', lecture: 'Lecture seule', complet: 'Tous les droits', perso: 'Personnalisé' }
const TON_NIVEAU = { aucun: 'gris', lecture: 'bleu', complet: 'vert', perso: 'orange' }

/** Droits d'un rôle, page par page (lecture seule) : fiche utilisateur */
function ResumeDroits({ droits, superAdmin }) {
  const { ref } = useApp()
  if (superAdmin) return <Info icon="shield-lock">Super administrateur : tous les droits sur toutes les pages et toutes les agences.</Info>
  const lignes = Object.entries(ref.MODULES).map(([m, [libelle, actions]]) => ({ m, libelle, actions, n: niveauModule(droits, m, actions) })).filter(x => x.n !== 'aucun')
  if (!lignes.length) return <Info tone="orange">Ce rôle n’ouvre aucune page.</Info>
  return (
    <div className="chips">{lignes.map(x => (
      <span key={x.m} className={`badge badge-${TON_NIVEAU[x.n]}`} title={x.actions.filter(a => droits.includes(`${x.m}.${a}`)).map(a => ref.ACTIONS[a]).join(', ')}>
        {x.libelle} : {x.n === 'perso' ? x.actions.filter(a => droits.includes(`${x.m}.${a}`)).map(a => ref.ACTIONS[a].toLowerCase()).join(', ') : NIVEAUX_ACCES[x.n].toLowerCase()}
      </span>
    ))}</div>
  )
}

function Utilisateurs() {
  const { roles, agences, user } = useApp()
  const can = useCan()
  const [edit, setEdit] = useState(null)
  const [action, setAction] = useState(null)
  const [importer, setImporter] = useState(false)
  const [f, set] = useFilters({ etat: 'actifs' })
  const { data, error, loading, reload } = useApi('utilisateurs')
  const libRole = Object.fromEntries(roles.map(r => [r.cle, r.libelle]))
  const q = (f.q || '').trim().toLowerCase()
  const lignes = (data || []).filter(u => (f.etat === 'tous' || (f.etat === 'archives' ? !u.actif : u.actif)) && (!f.role || u.role === f.role) && (!q || `${u.nom} ${u.email}`.toLowerCase().includes(q)))
  const nbArchives = (data || []).filter(u => !u.actif).length
  // Ni son propre compte, ni le compte initial ; un super administrateur ne se gère que par un autre super administrateur
  const gerable = u => can('utilisateurs.modifier') && u.id !== user.id && !u.protege && (u.role !== 'super-admin' || user.role === 'super-admin')
  const ACTIONS = {
    archiver: ['Archiver', 'archive', false, u => `${u.nom} ne pourra plus se connecter. Son compte et son historique sont gardés : vous pourrez le réactiver.`],
    activer: ['Réactiver', 'restart_alt', false, u => `${u.nom} pourra de nouveau se connecter avec son e-mail et son mot de passe.`],
    supprimer: ['Supprimer', 'delete', true, u => `Le compte de ${u.nom} (${u.email}) sera supprimé : il disparaît des listes et l’e-mail peut servir à un nouveau compte. Son nom reste dans l’historique (fiches saisies, paiements, validations). Cette action est définitive.`],
  }
  return (
    <>
      <PageHead title="Utilisateurs" subtitle="Personnes qui se connectent à l’application : créer, modifier, archiver, réactiver ou supprimer">
        {can('utilisateurs.exporter') && <a className="btn btn-ghost" href={exportUrl('utilisateurs', {})}><Icon name="download" size={18} /> Exporter (Excel CSV)</a>}
        {can('utilisateurs.importer') && <Button variant="ghost" icon="upload" onClick={() => setImporter(true)}>Importer</Button>}
        {can('utilisateurs.creer') && <Button icon="person_add" onClick={() => setEdit({ role: 'commercial', portee: 'agences', actif: true, agences: [] })}>Nouvel utilisateur</Button>}
      </PageHead>
      <Toolbar>
        <SearchBox value={f.q} onChange={v => set('q', v)} placeholder="Nom ou e-mail" />
        <Select value={f.role} onChange={v => set('role', v)} options={roles.map(r => ({ value: r.cle, label: r.libelle }))} placeholder="Tous les rôles" />
        <div className="segments">{Object.entries(ETATS_COMPTE).map(([k, l]) => <button key={k} type="button" className={f.etat === k ? 'on' : ''} onClick={() => set('etat', k)}>{l}{k === 'archives' && nbArchives ? ` (${nbArchives})` : ''}</button>)}</div>
      </Toolbar>
      <ErrorBox error={error} onRetry={reload} />
      <Card pad={false}>
        {loading && !data ? <Loading /> : <DataTable rows={lignes} empty={f.etat === 'archives' ? 'Aucun compte archivé.' : 'Aucun utilisateur.'} onRow={can('utilisateurs.modifier') ? u => setEdit(u) : null} columns={[
          { label: 'Nom', render: u => <><b>{u.nom}</b><div className="muted small">{u.email}</div></> }, { label: 'Rôle', render: u => libRole[u.role] || u.role },
          { label: 'Agences', render: u => (u.portee === 'toutes' || u.role === 'super-admin' ? 'Toutes' : agences.filter(a => u.agences.includes(a.id)).map(a => a.code).join(', ') || '—') },
          { label: 'Dernière connexion', render: u => dateFr(u.derniereConnexion) },
          { label: 'Statut', render: u => <>{u.actif ? <Badge statut="actif">Actif</Badge> : <Badge tone="gris">Archivé</Badge>}{u.motDePasseProvisoire ? <Badge tone="orange">Mot de passe provisoire</Badge> : null}</> },
          can('utilisateurs.modifier') && { label: '', render: u => (gerable(u) ? (
            <div className="row-actions">
              {u.actif ? <Button variant="ghost" icon="archive" onClick={() => setAction(['archiver', u])}>Archiver</Button>
                : <Button variant="ghost" icon="restart_alt" onClick={() => setAction(['activer', u])}>Réactiver</Button>}
              <Button variant="ghost" icon="delete" title="Supprimer le compte" onClick={() => setAction(['supprimer', u])} />
            </div>
          ) : u.id === user.id ? <span className="muted small">Votre compte</span> : u.protege ? <span className="muted small">Compte initial</span> : null) },
        ].filter(Boolean)} />}
      </Card>
      {edit && <FormUtilisateur u={edit} onClose={() => setEdit(null)} onDone={reload} />}
      {importer && <ImportModal titre="Importer des utilisateurs" url="utilisateurs/import" nomModele="modele_utilisateurs.csv" onClose={() => setImporter(false)} onDone={reload}
        modele={[['Nom', 'E-mail', 'Téléphone', 'Code rôle', 'Agences', 'Portée', 'Statut', 'Mot de passe'], ['Rakoto Jean', 'jean.rakoto@vitafoam.mg', '034 12 345 67', 'commercial', agences.slice(0, 2).map(a => a.code).join(', '), 'Ses agences', 'Actif', '']]}
        colonnes={[['E-mail', 'obligatoire ; un e-mail déjà connu met à jour le compte, sinon le compte est créé'], ['Nom', 'obligatoire pour un nouveau compte'],
          ['Code rôle (ou Rôle)', `${roles.map(r => r.cle).join(', ')}`], ['Agences', 'codes séparés par des virgules (ex. TNR, MJN)'], ['Portée', '« Ses agences » ou « Toutes les agences »'],
          ['Statut', '« Actif » ou « Archivé »'], ['Mot de passe', 'facultatif (10 caractères minimum) ; vide pour un nouveau compte : il est créé automatiquement'], ['Téléphone', 'facultatif']]}
        note="Astuce : exportez la liste, corrigez-la dans Excel, puis réimportez-la. Une colonne absente ou vide ne change rien au compte existant."
        resultat={r => `${r.creer} compte(s) créé(s), ${r.modifier} mis à jour.`}
        apres={r => (r.motsDePasse?.length ? <MotsDePasseCrees liste={r.motsDePasse} /> : null)} />}
      {action && (() => {
        const [cle, u] = action
        const [libelle, icone, danger, texte] = ACTIONS[cle]
        return (
          <ConfirmModal title={`${libelle} ${u.nom} ?`} confirm={libelle} danger={danger} onClose={() => setAction(null)}
            onConfirm={async () => { if (cle === 'supprimer') await del(`utilisateurs/${u.id}`); else await post(`utilisateurs/${u.id}/${cle}`); reload() }}>
            <p><Icon name={icone} /> {texte(u)}</p>
          </ConfirmModal>
        )
      })()}
    </>
  )
}

function FormUtilisateur({ u, onClose, onDone }) {
  const { roles, agences, toast, user } = useApp()
  const [v, setV] = useState({ ...u, telephone: u.telephone ? tel(u.telephone) : '', motDePasse: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k, x) => setV(o => ({ ...o, [k]: x }))
  const genere = () => set('motDePasse', Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 55]).join('') + '7')
  const go = async () => {
    setBusy(true)
    try {
      if (u.id) await put(`utilisateurs/${u.id}`, v); else await post('utilisateurs', v)
      toast(v.motDePasse ? `Compte enregistré. Mot de passe provisoire à transmettre : ${v.motDePasse}` : 'Compte enregistré.')
      onDone(); onClose()
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  const toutes = v.portee === 'toutes' || v.role === 'super-admin'
  return (
    <Modal wide title={u.id ? `Modifier ${u.nom}` : 'Nouvel utilisateur'} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={go}>Enregistrer</Button></>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        <Field label="Nom complet" required><Input value={v.nom} onChange={x => set('nom', x)} /></Field>
        <Field label="E-mail (identifiant de connexion)" required><Input type="email" value={v.email} onChange={x => set('email', x)} /></Field>
        <Field label="Téléphone"><Input value={v.telephone} onChange={x => set('telephone', x)} /></Field>
        <Field label="Rôle" required><Select value={v.role} onChange={x => set('role', x)} options={roles.filter(r => r.cle !== 'super-admin' || user.role === 'super-admin').map(r => ({ value: r.cle, label: r.libelle }))} /></Field>
        <Field label={u.id ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe provisoire'} required={!u.id} hint="10 caractères minimum ; à changer à la première connexion">
          <div className="input-group"><Input value={v.motDePasse} onChange={x => set('motDePasse', x)} /><Button variant="ghost" icon="casino" title="Générer" onClick={genere} /></div>
        </Field>
        <Field label="Portée des données"><Select value={v.portee} onChange={x => set('portee', x)} options={{ agences: 'Ses agences', toutes: 'Toutes les agences' }} /></Field>
        {!toutes && <Field groupe label="Agences" className="span-2"><div className="chips">{agences.map(a => <button type="button" key={a.id} className={`chip${v.agences.includes(a.id) ? ' on' : ''}`} onClick={() => set('agences', v.agences.includes(a.id) ? v.agences.filter(x => x !== a.id) : [...v.agences, a.id])}>{a.nom}</button>)}</div></Field>}
        <Field groupe label="Droits d’accès donnés par le rôle" className="span-2" hint="Les droits se règlent par rôle, dans Réglages › Rôles et droits.">
          <ResumeDroits droits={roles.find(r => r.cle === v.role)?.droits || []} superAdmin={v.role === 'super-admin'} />
        </Field>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- rôles et droits (à la manière d'Odoo)
const slug = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

function Roles() {
  const can = useCan()
  const { toast, reloadRef, ref } = useApp()
  const { data, error, loading, reload } = useApi('roles')
  const [sel, setSel] = useState(null)
  const [droits, setDroits] = useState([])
  const [onglet, setOnglet] = useState('droits')
  const [ouverts, setOuverts] = useState({})
  const [nouveau, setNouveau] = useState(null)
  const [supprimer, setSupprimer] = useState(false)
  const [busy, run] = useAction()
  useEffect(() => { if (data && !sel) { const r = data.roles.find(x => x.cle !== 'super-admin') || data.roles[0]; setSel(r.cle); setDroits(r.droits) } }, [data, sel])
  if (loading && !data) return <Loading />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const role = data.roles.find(r => r.cle === sel)
  if (!role) return <Loading />
  const superAdmin = sel === 'super-admin'
  const modifiable = can('roles.modifier') && !superAdmin
  const tri = l => JSON.stringify([...l].sort())
  const modifie = tri(droits) !== tri(role.droits)
  const choisir = c => { setSel(c); setDroits(data.roles.find(r => r.cle === c).droits); setOuverts({}); setOnglet('droits') }
  const setNiveau = (m, actions, n) => {
    const sans = droits.filter(d => !d.startsWith(`${m}.`))
    if (n === 'perso') { setOuverts(o => ({ ...o, [m]: true })); return }
    setOuverts(o => ({ ...o, [m]: false }))
    setDroits(n === 'aucun' ? sans : n === 'lecture' ? [...sans, `${m}.lire`] : [...sans, ...actions.map(a => `${m}.${a}`)])
  }
  const save = () => run('s', () => put(`roles/${sel}`, { libelle: role.libelle, droits, portee_defaut: role.portee_defaut }), `Droits de « ${role.libelle} » enregistrés.`, () => { reload(); reloadRef() })
  const creer = () => run('n', () => post('roles', { cle: nouveau.cle || slug(nouveau.libelle), libelle: nouveau.libelle, droits: data.roles.find(r => r.cle === nouveau.copie)?.droits || [] }),
    'Rôle créé.', () => { setSel(nouveau.cle || slug(nouveau.libelle)); setDroits(data.roles.find(r => r.cle === nouveau.copie)?.droits || []); setOuverts({}); setOnglet('droits'); setNouveau(null); reloadRef(); reload() })
  return (
    <>
      <PageHead title="Rôles et droits" subtitle="Chaque rôle donne un niveau d’accès page par page. Chaque utilisateur reçoit un rôle et ses agences.">
        {can('roles.modifier') && <Button variant="ghost" icon="add" onClick={() => setNouveau({ cle: '', libelle: '', copie: '' })}>Nouveau rôle</Button>}
      </PageHead>
      <div className="roles-grille">
        <div className="roles-liste" role="tablist">
          {data.roles.map(r => (
            <button key={r.cle} type="button" role="tab" aria-selected={sel === r.cle} className={sel === r.cle ? 'on' : ''} onClick={() => choisir(r.cle)}>
              <span>{r.libelle}</span><Badge tone="gris">{r.membres.length}</Badge>
            </button>
          ))}
        </div>
        <Card title={role.libelle} pad={false} actions={can('roles.modifier') && <div className="row-actions">
          <Button variant="ghost" icon="copy" onClick={() => setNouveau({ cle: '', libelle: `${role.libelle} (copie)`, copie: role.cle })}>Copier</Button>
          {!role.systeme && <Button variant="ghost" icon="delete" title="Supprimer ce rôle" onClick={() => setSupprimer(true)} />}
        </div>}>
          <div className="card-body"><Tabs value={onglet} onChange={setOnglet} tabs={[{ id: 'droits', label: 'Droits d’accès' }, { id: 'membres', label: 'Utilisateurs', count: role.membres.length }]} /></div>
          {onglet === 'droits' && (
            <>
              {superAdmin && <div className="card-body"><Info icon="shield-lock">Le super administrateur a toujours tous les droits, sur toutes les agences.</Info></div>}
              <div className="droits-niveaux">
                {Object.entries(data.modules).map(([m, [libelle, actions]]) => {
                  const d = superAdmin ? actions.map(a => `${m}.${a}`) : droits
                  const n = niveauModule(d, m, actions)
                  const perso = !superAdmin && (n === 'perso' || ouverts[m])
                  return (
                    <div key={m} className="droit-ligne">
                      <div><b>{libelle}</b><div className="droit-detail">{actions.map(a => ref.ACTIONS[a]).join(' · ')}</div></div>
                      <Select value={perso ? 'perso' : n} disabled={!modifiable} onChange={x => setNiveau(m, actions, x)}
                        options={Object.fromEntries(Object.entries(NIVEAUX_ACCES).filter(([k]) => k !== 'lecture' || actions.includes('lire')))} />
                      {perso && <div className="droit-actions">{actions.map(a => {
                        const cle = `${m}.${a}`
                        return <label key={a}><input type="checkbox" disabled={!modifiable} checked={droits.includes(cle)} onChange={e => setDroits(e.target.checked ? [...droits, cle] : droits.filter(x => x !== cle))} />{ref.ACTIONS[a]}</label>
                      })}</div>}
                    </div>
                  )
                })}
              </div>
              {modifiable && <div className="card-body form-actions">
                {modifie && <Button variant="ghost" onClick={() => { setDroits(role.droits); setOuverts({}) }}>Annuler les changements</Button>}
                <Button icon="save" busy={busy === 's'} disabled={!modifie} onClick={save}>Enregistrer les droits de « {role.libelle} »</Button>
              </div>}
            </>
          )}
          {onglet === 'membres' && (
            <DataTable rows={role.membres} empty="Aucun utilisateur n’a ce rôle." onRow={can('utilisateurs.lire') ? m => navigate(`/utilisateurs?q=${encodeURIComponent(m.email)}&etat=tous`) : null} columns={[
              { label: 'Nom', render: m => <><b>{m.nom}</b><div className="muted small">{m.email}</div></> },
              { label: 'Dernière connexion', render: m => dateFr(m.derniere_connexion_le) },
              { label: 'Statut', render: m => (m.actif ? <Badge statut="actif">Actif</Badge> : <Badge tone="gris">Archivé</Badge>) },
            ]} />
          )}
        </Card>
      </div>
      {nouveau && (
        <Modal title="Nouveau rôle" onClose={() => setNouveau(null)} footer={<><Button variant="ghost" onClick={() => setNouveau(null)}>Annuler</Button><Button busy={busy === 'n'} disabled={!nouveau.libelle.trim()} onClick={creer}>Créer</Button></>}>
          <Field label="Nom du rôle" required><Input value={nouveau.libelle} onChange={x => setNouveau({ ...nouveau, libelle: x })} placeholder="ex. Superviseur" /></Field>
          <Field label="Code" hint={`Facultatif : ${slug(nouveau.libelle) || 'superviseur'} par défaut`}><Input value={nouveau.cle} onChange={x => setNouveau({ ...nouveau, cle: slug(x) })} /></Field>
          <Field label="Partir des droits de"><Select value={nouveau.copie} onChange={x => setNouveau({ ...nouveau, copie: x })} options={data.roles.filter(r => r.cle !== 'super-admin').map(r => ({ value: r.cle, label: r.libelle }))} placeholder="— aucun droit —" /></Field>
        </Modal>
      )}
      {supprimer && <ConfirmModal title={`Supprimer le rôle « ${role.libelle} » ?`} confirm="Supprimer" danger onClose={() => setSupprimer(false)}
        onConfirm={async () => { await del(`roles/${role.cle}`); toast('Rôle supprimé.'); reloadRef(); setSel(null); reload() }}>
        <p>{role.membres.length ? `${role.membres.length} utilisateur(s) ont ce rôle : donnez-leur d’abord un autre rôle.` : 'Aucun utilisateur n’a ce rôle. Il sera supprimé.'}</p>
      </ConfirmModal>}
    </>
  )
}

// ---------------------------------------------------------------- paramètres
const GROUPES = { regles: 'Règles de rémunération', alertes: 'Seuils d’alerte', odoo: 'Connexion Odoo', general: 'Général' }

function Parametres() {
  const { ref, toast, reloadRef, odoo } = useApp()
  const can = useCan()
  const modif = can('parametres.modifier')
  const [onglet, setOnglet] = useState(() => new URLSearchParams(window.location.search).get('onglet') || 'regles')
  const [busy, run] = useAction()
  const { data, error, loading, reload } = useApi('parametres')
  const [vals, setVals] = useState({})
  const [baremes, setBaremes] = useState([])
  const [produit, setProduit] = useState(null)
  const [modele, setModele] = useState(null)
  useEffect(() => {
    if (!data) return
    setVals(Object.fromEntries(data.parametres.map(p => [p.cle, p.valeur])))
    setBaremes(data.baremes)
  }, [data])
  if (loading && !data) return <Loading />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const saveParams = groupe => run('p', () => put('parametres', { valeurs: Object.fromEntries(data.parametres.filter(p => p.groupe === groupe).map(p => [p.cle, vals[p.cle]])) }), 'Paramètres enregistrés.', () => { reload(); reloadRef() })
  const champ = p => {
    const v = vals[p.cle]
    const onChange = x => setVals(o => ({ ...o, [p.cle]: x }))
    if (p.type === 'booleen') return <Check key={p.cle} checked={!!v} onChange={onChange} label={p.libelle} />
    return (
      <Field key={p.cle} label={p.libelle} hint={p.type === 'secret' ? (p.defini ? 'Clé enregistrée (chiffrée). Laissez vide pour la conserver.' : 'Aucune clé enregistrée.') : null}>
        <Input type={p.type === 'secret' ? 'password' : ['entier', 'decimal'].includes(p.type) ? 'number' : 'text'} step={p.type === 'decimal' ? '0.1' : undefined} value={v ?? ''} onChange={onChange} disabled={!modif} autoComplete="off" />
      </Field>
    )
  }
  return (
    <>
      <PageHead title="Paramètres et barème" subtitle={`Règles de rémunération, alertes, ${odoo ? 'Odoo' : 'connexion Odoo (désactivée)'} et e-mails`} />
      <Tabs value={onglet} onChange={setOnglet} tabs={[...Object.entries(GROUPES).map(([id, label]) => ({ id, label })), { id: 'bareme', label: 'Barème' }, odoo && { id: 'produits', label: 'Produits' }, { id: 'documents', label: 'Documents' }, { id: 'emails', label: 'E-mails' }].filter(Boolean)} />
      {onglet === 'documents' && <ReglagesDocuments modif={modif} />}
      {GROUPES[onglet] && (
        <Card title={GROUPES[onglet]}>
          <div className="form-grid">{data.parametres.filter(p => p.groupe === onglet && (onglet !== 'odoo' || p.cle === 'odoo_utilise' || vals.odoo_utilise)).map(champ)}</div>
          {onglet === 'odoo' && !vals.odoo_utilise && <Info icon="cloud-slash">Odoo n’est pas utilisé : aucune synchronisation, aucun envoi de client, et les boutons, colonnes et menus Odoo sont cachés. Les achats se déclarent et se valident dans l’application. Les réglages de connexion déjà saisis sont gardés.</Info>}
          {onglet === 'odoo' && vals.odoo_utilise && <Info>L’application crée chaque nouveau client comme contact Odoo (avec code conducteur, type, agence, n° de fiche) et récupère devis, commandes et factures. Utilisez un utilisateur technique Odoo et sa clé API (Préférences › Sécurité du compte › Nouvelle clé API).</Info>}
          {modif && <div className="form-actions">
            {onglet === 'odoo' && odoo && vals.odoo_utilise && <>
              <Button variant="ghost" icon="lan" busy={busy === 't'} onClick={() => run('t', () => post('odoo/tester'), r => `Connexion réussie : Odoo ${r.version}, utilisateur #${r.uid}.`)}>Tester la connexion</Button>
              <Button variant="ghost" icon="playlist_add" busy={busy === 'c'} onClick={() => run('c', () => post('odoo/champs'), r => (r.crees.length ? `Champs créés : ${r.crees.join(', ')}` : 'Champs déjà présents dans Odoo.'))}>Créer les champs dans Odoo</Button>
            </>}
            <Button icon="save" busy={busy === 'p'} onClick={() => saveParams(onglet)}>Enregistrer</Button>
          </div>}
        </Card>
      )}
      {onglet === 'bareme' && (
        <Card title="Barème de rémunération" pad={false}>
          <DataTable rows={baremes.map(b => ({ ...b, id: b.niveau }))} columns={[
            { label: 'Niveau', render: b => ref.NIVEAUX[b.niveau] },
            { label: 'Libellé', render: b => <Input value={b.libelle} disabled={!modif} onChange={x => setBaremes(bs => bs.map(y => (y.niveau === b.niveau ? { ...y, libelle: x } : y)))} /> },
            { label: 'Montant (Ar)', render: b => <Input type="number" value={b.montant} disabled={!modif} onChange={x => setBaremes(bs => bs.map(y => (y.niveau === b.niveau ? { ...y, montant: x } : y)))} /> },
          ]} />
          <div className="card-body">
            <p className="muted small">Une seule rémunération par client et par attribution : le montant déjà accordé est déduit du complément (ex. {ariary(baremes.find(b => b.niveau === 'visite')?.montant)} puis complément jusqu’au barème de l’achat). À l’enregistrement, les commissions pas encore payées sont recalculées selon leur niveau. Celles déjà payées ne changent pas.</p>
            {modif && <div className="form-actions"><Button icon="save" busy={busy === 'b'} onClick={() => run('b', () => put('baremes', { baremes: baremes.map(b => ({ ...b, montant: Number(b.montant) })) }), r => `Barème enregistré. ${r.nb ? `${r.nb} commission(s) recalculée(s) : ${r.ecart > 0 ? '+' : ''}${ariary(r.ecart)}.` : 'Aucune commission à recalculer.'}`, reload)}>Enregistrer le barème</Button></div>}
          </div>
        </Card>
      )}
      {onglet === 'produits' && odoo && (
        <Card title="Produits classés par niveau (correspondance Odoo)" actions={modif && <Button icon="add" onClick={() => setProduit({ niveau: 'entree_gamme', actif: true })}>Ajouter</Button>} pad={false}>
          <DataTable rows={data.produits} empty="Aucun produit classé : toute facture avec produit non reconnu compte comme « entrée de gamme »." onRow={modif ? p => setProduit({ ...p, actif: !!p.actif }) : null} columns={[
            { label: 'Produit', key: 'nom' }, { label: 'Référence Odoo', render: p => p.reference || '—' }, { label: 'Id produit', render: p => p.odoo_produit_id || '—' },
            { label: 'Id catégorie', render: p => p.odoo_categorie_id || '—' }, { label: 'Niveau', render: p => ref.NIVEAUX_PRODUIT[p.niveau] },
            { label: 'Actif', render: p => (p.actif ? 'Oui' : 'Non') },
          ]} />
          <div className="card-body"><p className="muted small">Reconnaissance d’une ligne de facture : par id de produit Odoo, sinon par référence interne, sinon par catégorie. Facture mixte : le niveau le plus élevé l’emporte.</p></div>
        </Card>
      )}
      {onglet === 'emails' && (
        <>
          <Info tone={data.smtp ? 'vert' : 'orange'} icon="mail">{data.smtp ? 'Serveur d’envoi configuré (fichier .env).' : 'Aucun serveur d’envoi configuré : renseignez SMTP_HOST, SMTP_USER, SMTP_PASSWORD et SMTP_FROM dans le fichier .env du serveur, puis redémarrez.'}
            {data.smtp && modif && <> <Button variant="ghost" busy={busy === 'm'} onClick={() => run('m', () => post('mail/test'), 'E-mail de test envoyé à votre adresse.')}>Envoyer un test</Button></>}</Info>
          <Card title="Modèles d’e-mails" pad={false}>
            <DataTable rows={data.modeles.map(m => ({ ...m, id: m.cle }))} onRow={modif ? m => setModele(m) : null} columns={[{ label: 'Modèle', key: 'libelle' }, { label: 'Sujet', key: 'sujet' }, { label: 'Variables', render: m => <span className="muted small">{m.variables}</span> }]} />
          </Card>
        </>
      )}
      {produit && <ModaleProduit p={produit} onClose={() => setProduit(null)} onDone={reload} />}
      {modele && (
        <Modal wide title={modele.libelle} onClose={() => setModele(null)} footer={<><Button variant="ghost" onClick={() => setModele(null)}>Annuler</Button><Button onClick={async () => { try { await put(`modeles-email/${modele.cle}`, modele); toast('Modèle enregistré.'); setModele(null); reload() } catch (e) { toast(e.message, 'erreur') } }}>Enregistrer</Button></>}>
          <Field label="Sujet"><Input value={modele.sujet} onChange={x => setModele({ ...modele, sujet: x })} /></Field>
          <Field label="Texte" hint={`Variables : ${modele.variables}`}><Textarea rows={8} value={modele.corps} onChange={x => setModele({ ...modele, corps: x })} /></Field>
        </Modal>
      )}
    </>
  )
}

// ---------------------------------------------------------------- documents : signatures, pied de page, modèles
function ReglagesDocuments({ modif }) {
  const { data, error, loading, reload } = useApi('documents-modeles')
  const [v, setV] = useState(null)
  const [busy, run] = useAction()
  const [err, setErr] = useState(null)
  useEffect(() => { if (data) setV({ pied: data.pied, docs: data.documents }) }, [data])
  if (loading && !v) return <Loading />
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (!v) return null
  const majDoc = (cle, f) => setV(o => ({ ...o, docs: o.docs.map(d => (d.cle === cle ? { ...d, signatures: f(d.signatures) } : d)) }))
  const setSig = (cle, i, patch) => majDoc(cle, l => l.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const image = async (cle, i, file) => {
    if (!file) return
    try { const url = await lireImage(file, 600); setSig(cle, i, { nouvelle_image: url, apercu: url, image: null }) } catch (e) { setErr(e) }
  }
  const save = () => run('d', () => put('documents-modeles', {
    pied: v.pied,
    signatures: Object.fromEntries(v.docs.filter(d => !d.sansSignature).map(d => [d.cle, d.signatures.map(({ libelle, nom, image: img, nouvelle_image: nv }) => ({ libelle, nom, image: img, nouvelle_image: nv }))])),
  }), 'Documents enregistrés.', reload)
  return (
    <>
      <ErrorBox error={err} />
      <Info icon="printer">Chaque document imprimé (reçus, charte, fiche papier, compte-rendu, carte) reprend ces signatures et ce pied de page. Enregistrez, puis ouvrez l’aperçu pour vérifier.
        {' '}<a className="btn btn-ghost" href={docUrl('modeles/tous')} target="_blank" rel="noreferrer"><Icon name="print" size={18} /> Imprimer tous les modèles</a></Info>
      <Card title="Pied de page de tous les documents">
        <Field label="Texte imprimé en bas de chaque document" hint="ex. adresse du siège, NIF, STAT, téléphone. Laissez vide pour ne rien imprimer.">
          <Textarea rows={3} value={v.pied} disabled={!modif} maxLength={400} onChange={x => setV({ ...v, pied: x })} />
        </Field>
      </Card>
      {v.docs.map(d => (
        <Card key={d.cle} title={d.libelle} actions={<a className="btn btn-ghost" href={docUrl(`modeles/${d.cle}`)} target="_blank" rel="noreferrer"><Icon name="visibility" size={18} /> Aperçu</a>}>
          {d.note && <p className="muted small">{d.note}</p>}
          {!d.sansSignature && (
            <>
              {!d.signatures.length && <p className="muted">Aucune case de signature.</p>}
              {d.signatures.map((x, i) => (
                <div key={i} className="signature-ligne">
                  <Field label="Titre de la case" hint={i === 0 ? '{agence} : nom de l’agence' : null}><Input value={x.libelle} disabled={!modif} maxLength={80} onChange={t => setSig(d.cle, i, { libelle: t })} placeholder="ex. Le caissier" /></Field>
                  <Field label="Nom imprimé sous la case"><Input value={x.nom || ''} disabled={!modif} maxLength={120} onChange={t => setSig(d.cle, i, { nom: t })} placeholder="ex. Jean Rakoto, Responsable" /></Field>
                  {modif && <Button variant="ghost" icon="delete" title="Retirer cette case" onClick={() => majDoc(d.cle, l => l.filter((_, j) => j !== i))} />}
                  <div className="signature-image">
                    {x.apercu ? <img src={x.apercu} alt="" /> : <span className="muted small">Pas d’image : la case reste vide pour signer à la main.</span>}
                    {modif && <label className="btn btn-ghost"><Icon name="file-earmark-arrow-up" size={18} /><span>{x.apercu ? 'Changer l’image' : 'Ajouter une signature ou un cachet'}</span>
                      <input type="file" accept="image/png,image/jpeg" hidden onChange={e => image(d.cle, i, e.target.files?.[0])} /></label>}
                    {modif && x.apercu && <Button variant="ghost" onClick={() => setSig(d.cle, i, { image: null, nouvelle_image: null, apercu: null })}>Retirer l’image</Button>}
                  </div>
                </div>
              ))}
              {modif && d.signatures.length < 4 && <Button variant="ghost" icon="add" onClick={() => majDoc(d.cle, l => [...l, { libelle: '', nom: '' }])}>Ajouter une case de signature</Button>}
            </>
          )}
        </Card>
      ))}
      {modif && <div className="form-actions"><Button icon="save" busy={busy === 'd'} onClick={save}>Enregistrer les documents</Button></div>}
    </>
  )
}

function ModaleProduit({ p, onClose, onDone }) {
  const { ref, toast } = useApp()
  const [v, setV] = useState(p)
  const set = (k, x) => setV(o => ({ ...o, [k]: x }))
  const go = async () => { try { await post('produits', v); toast('Produit enregistré.'); onDone(); onClose() } catch (e) { toast(e.message, 'erreur') } }
  const supprimer = async () => { try { await del(`produits/${p.id}`); toast('Produit supprimé.'); onDone(); onClose() } catch (e) { toast(e.message, 'erreur') } }
  return (
    <Modal title={p.id ? 'Modifier le produit' : 'Nouveau produit'} onClose={onClose} footer={<>{p.id && <Button variant="danger" icon="delete" onClick={supprimer}>Supprimer</Button>}<Button variant="ghost" onClick={onClose}>Annuler</Button><Button onClick={go}>Enregistrer</Button></>}>
      <div className="form-grid">
        <Field label="Nom" required className="span-2"><Input value={v.nom} onChange={x => set('nom', x)} /></Field>
        <Field label="Référence interne Odoo"><Input value={v.reference} onChange={x => set('reference', x)} /></Field>
        <Field label="Niveau" required><Select value={v.niveau} onChange={x => set('niveau', x)} options={ref.NIVEAUX_PRODUIT} /></Field>
        <Field label="Id produit Odoo"><Input type="number" value={v.odoo_produit_id} onChange={x => set('odoo_produit_id', x)} /></Field>
        <Field label="Id catégorie Odoo"><Input type="number" value={v.odoo_categorie_id} onChange={x => set('odoo_categorie_id', x)} /></Field>
        <Check checked={v.actif} onChange={x => set('actif', x)} label="Actif" />
      </div>
    </Modal>
  )
}
