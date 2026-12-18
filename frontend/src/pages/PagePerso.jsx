import { useState } from 'react'
import { post, put, del, qs, exportUrl } from '../lib/api.js'
import { dateFr } from '../lib/format.js'
import { useApp, useApi, useCan, useFilters, PageHead, Card, DataTable, Pagination, Toolbar, SearchBox, AgenceSelect, Select, Button, ErrorBox, Loading, Modal, Field, DL, Icon, Empty, Link } from '../components/ui.jsx'
import { ChampsAjoutes, useFormulaire } from '../components/perso.jsx'

/** Page créée dans Réglages › Personnalisation : tableau, formulaire et export construits à partir de ses champs */
export default function PagePerso({ params }) {
  const { perso, agences } = useApp()
  const can = useCan()
  const page = perso.pagesPerso.find(p => p.id === Number(params.id))
  const form = useFormulaire(`page:${params.id}`)
  const [f, set] = useFilters({})
  const [edit, setEdit] = useState(null)
  const [vue, setVue] = useState(null)
  const { data, error, loading, reload } = useApi(page ? `pages/${page.id}/enregistrements${qs(f)}` : null)
  if (!page) return <Empty icon="explore_off">Cette page n’existe pas ou ne vous est pas ouverte.</Empty>
  // Aucun champ marqué « dans le tableau » : on montre les trois premiers
  const colonnes = form.colonnes.length ? form.colonnes : form.lignes({}).slice(0, 3).map(([label], i) => ({ key: `a${i}`, label, render: r => form.lignes(r.perso)[i][1] }))
  const peutAjouter = page.ecriture && form.champs.length > 0
  return (
    <>
      <PageHead title={page.titre} subtitle={page.description}>
        {data?.total > 0 && <a className="btn btn-ghost" href={exportUrl(`pages/${page.id}/enregistrements`, f)}><Icon name="download" size={18} /> Export Excel (CSV)</a>}
        {peutAjouter && <Button icon="add" onClick={() => setEdit({ agence_id: String(f.agence || agences[0]?.id || ''), perso: {} })}>Ajouter</Button>}
      </PageHead>
      {!form.champs.length ? (
        <Card><Empty icon="playlist_add">Cette page n’a pas encore de champ.{can('parametres.modifier') && <><br /><Link to="/personnalisation" className="btn btn-primary">Ajouter des champs</Link></>}</Empty></Card>
      ) : (
        <>
          <Toolbar>
            <SearchBox value={f.q} onChange={v => set('q', v)} placeholder="Rechercher dans cette page" />
            <AgenceSelect value={f.agence} onChange={v => set('agence', v)} />
          </Toolbar>
          <ErrorBox error={error} onRetry={reload} />
          <Card pad={false}>
            {loading && !data ? <Loading /> : <DataTable rows={data?.rows} empty={f.q || f.agence ? 'Aucun résultat pour ces filtres.' : 'Rien d’enregistré pour l’instant.'} onRow={setVue} columns={[
              ...colonnes, { label: 'Agence', key: 'agence' }, { label: 'Saisi par', render: r => <>{r.cree_par_nom || '—'}<div className="muted small">{dateFr(r.created_at)}</div></> },
            ]} />}
          </Card>
          <Pagination data={data} onPage={p => set('page', p)} />
        </>
      )}
      {vue && (
        <Modal wide title={page.titre} onClose={() => setVue(null)} footer={page.ecriture && <>
          <Supprimer onConfirm={async () => { await del(`pages/${page.id}/enregistrements/${vue.id}`); setVue(null); reload() }} />
          <Button icon="edit" onClick={() => { setEdit({ id: vue.id, agence_id: String(vue.agence_id), perso: vue.perso }); setVue(null) }}>Modifier</Button></>}>
          <DL items={[...form.lignes(vue.perso), ['Agence', vue.agence], ['Saisi par', `${vue.cree_par_nom || '—'}, le ${dateFr(vue.created_at)}`], vue.updated_at && ['Modifié le', dateFr(vue.updated_at)]]} />
        </Modal>
      )}
      {edit && <Formulaire page={page} valeur={edit} onClose={() => setEdit(null)} onDone={reload} />}
    </>
  )
}

/** Suppression en deux temps, sans quitter la fenêtre */
function Supprimer({ onConfirm }) {
  const { toast } = useApp()
  const [sur, setSur] = useState(false)
  const go = async () => { try { await onConfirm(); toast('Enregistrement supprimé.') } catch (e) { toast(e.message, 'erreur') } }
  return sur ? <Button variant="danger" icon="delete" onClick={go}>Confirmer la suppression</Button> : <Button variant="ghost" icon="delete" onClick={() => setSur(true)}>Supprimer</Button>
}

function Formulaire({ page, valeur, onClose, onDone }) {
  const { agences, toast } = useApp()
  const [v, setV] = useState(valeur)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true); setErr(null)
    try {
      await (v.id ? put(`pages/${page.id}/enregistrements/${v.id}`, v) : post(`pages/${page.id}/enregistrements`, v))
      toast(v.id ? 'Modification enregistrée.' : 'Enregistrement ajouté.'); onDone(); onClose()
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  return (
    <Modal wide title={v.id ? `Modifier — ${page.titre}` : `Ajouter — ${page.titre}`} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button icon="save" busy={busy} onClick={go}>Enregistrer</Button></>}>
      <ErrorBox error={err} />
      <div className="form-grid">
        {(agences.length > 1 || !v.agence_id) && <Field label="Agence" required><Select value={v.agence_id} onChange={x => setV({ ...v, agence_id: x })} options={agences.map(a => ({ value: String(a.id), label: a.nom }))} placeholder="Choisir…" /></Field>}
        <ChampsAjoutes entite={`page:${page.id}`} value={v.perso} onChange={perso => setV({ ...v, perso })} />
      </div>
    </Modal>
  )
}
