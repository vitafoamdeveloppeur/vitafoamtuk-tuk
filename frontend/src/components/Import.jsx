/**
 * Import d'un fichier Excel enregistré en CSV, en deux temps :
 *   1. « Vérifier » : le serveur contrôle chaque ligne sans rien enregistrer ;
 *   2. « Importer » : seulement si aucune ligne n'est en erreur.
 */
import { useState } from 'react'
import { post, lireTexte, telechargerCsv } from '../lib/api.js'
import { Badge, Button, DataTable, ErrorBox, Info, Modal, Icon, useApp } from './ui.jsx'

const ACTIONS = { creer: ['Nouveau', 'vert'], modifier: ['Mise à jour', 'bleu'], ignorer: ['Inchangé', 'gris'] }

/**
 * url : route d'import (ex. utilisateurs/import) ; modele : [titres, ligne d'exemple] ; colonnes : aide sur les colonnes
 * resultat(r) : texte du message final ; apres(r) : contenu affiché après l'import (ex. mots de passe créés)
 */
export default function ImportModal({ titre, url, modele, nomModele, colonnes, note, resultat, apres, onClose, onDone }) {
  const { toast } = useApp()
  const [fichier, setFichier] = useState(null)
  const [texte, setTexte] = useState('')
  const [rapport, setRapport] = useState(null)
  const [fait, setFait] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  const choisir = async f => {
    setRapport(null); setErr(null); setFichier(f)
    if (!f) return
    setBusy(true)
    try {
      const t = await lireTexte(f)
      setTexte(t)
      setRapport(await post(url, { texte: t, appliquer: false }))
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  const importer = async () => {
    setBusy(true); setErr(null)
    try {
      const r = await post(url, { texte, appliquer: true })
      if (!r.applique) { setRapport(r); return }
      setFait(r)
      toast(resultat(r))
      onDone?.()
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }

  if (fait) {
    return (
      <Modal wide title={titre} onClose={onClose} footer={<Button onClick={onClose}>Fermer</Button>}>
        <div className="succes"><Icon name="task_alt" size={48} /><h2>{resultat(fait)}</h2></div>
        {apres?.(fait)}
      </Modal>
    )
  }
  const aFaire = rapport ? rapport.creer + rapport.modifier : 0
  return (
    <Modal wide title={titre} onClose={onClose} footer={<>
      <Button variant="ghost" onClick={onClose}>Annuler</Button>
      <Button icon="upload" busy={busy && !!rapport} disabled={!rapport || rapport.erreurs > 0 || !aFaire} onClick={importer}>
        {rapport && !rapport.erreurs ? `Importer ${aFaire} ligne(s)` : 'Importer'}
      </Button>
    </>}>
      <ErrorBox error={err} />
      <ol className="etapes-import">
        <li>Préparez le fichier dans Excel : une ligne par élément, la première ligne contient les titres des colonnes.
          {' '}<Button variant="ghost" icon="download" onClick={() => telechargerCsv(nomModele, modele)}>Télécharger un modèle</Button></li>
        <li>Enregistrez-le au format <b>CSV (séparateur : point-virgule)</b>.</li>
        <li>Choisissez le fichier : il est vérifié, rien n’est enregistré avant « Importer ».</li>
      </ol>
      {colonnes && <details className="aide-colonnes"><summary>Colonnes reconnues</summary><ul>{colonnes.map(([c, d]) => <li key={c}><b>{c}</b> : {d}</li>)}</ul></details>}
      {note && <Info>{note}</Info>}
      <label className="btn btn-ghost choix-fichier">
        <Icon name="file-earmark-arrow-up" size={18} /><span>{fichier ? fichier.name : 'Choisir le fichier CSV'}</span>
        <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={e => { choisir(e.target.files?.[0] || null); e.target.value = '' }} />
      </label>
      {busy && !rapport && <p className="muted">Vérification du fichier…</p>}
      {rapport && (
        <>
          <div className="row-actions debut import-resume">
            <Badge tone="vert">{rapport.creer} nouveau(x)</Badge><Badge tone="bleu">{rapport.modifier} mise(s) à jour</Badge>
            {rapport.ignorer > 0 && <Badge tone="gris">{rapport.ignorer} inchangé(s)</Badge>}
            {rapport.erreurs > 0 && <Badge tone="rouge">{rapport.erreurs} erreur(s)</Badge>}
          </div>
          {rapport.erreurs > 0
            ? <Info tone="rouge" icon="error">Corrigez les lignes en erreur dans le fichier, enregistrez-le, puis choisissez-le de nouveau. Rien n’a été importé.</Info>
            : !aFaire ? <Info>Rien à importer : tout est déjà à jour.</Info> : null}
          <DataTable rowKey="numero" rows={[...rapport.lignes].sort((a, b) => (!!b.erreur - !!a.erreur) || a.numero - b.numero)} columns={[
            { label: 'Ligne', key: 'numero', num: true },
            { label: 'Résultat', render: l => (l.erreur ? <Badge tone="rouge">Erreur</Badge> : <Badge tone={ACTIONS[l.action]?.[1]}>{ACTIONS[l.action]?.[0]}</Badge>) },
            { label: 'Détail', render: l => (l.erreur ? <span className="texte-erreur">{l.erreur}</span> : l.resume) },
          ]} />
          {rapport.total > rapport.lignes.length && <p className="muted small">Les {rapport.lignes.length} premières lignes sont affichées sur {rapport.total}.</p>}
        </>
      )}
    </Modal>
  )
}
