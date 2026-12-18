/** Champs ajoutés sans développement : saisie, affichage dans les fiches et dans les listes */
import { useApp, Field, Input, Textarea, Select } from './ui.jsx'
import { ariary, dateFr, nombre, tel } from '../lib/format.js'

const AUCUN = []
export function useChampsAjoutes(entite) {
  return useApp().perso?.ajoutes?.[entite] || AUCUN
}

export function afficherValeur(c, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '—'
  switch (c.type) {
    case 'montant': return ariary(v)
    case 'nombre': return nombre(v)
    case 'date': return dateFr(v, false)
    case 'telephone': return tel(v)
    case 'oui_non': return v === '1' ? 'Oui' : 'Non'
    case 'choix_multiple': return v.join(', ')
    case 'texte_long': return <span className="pre">{v}</span>
    default: return v
  }
}

/** Réglages d'un formulaire : lignes pour DL (champ d'origine renommé ou masqué) et champs ajoutés */
export function useFormulaire(entite) {
  const { perso } = useApp()
  const natifs = perso?.champs?.[entite] || {}
  const champs = useChampsAjoutes(entite)
  return {
    /** Ligne [libellé, valeur] d'un champ d'origine, ou null s'il est masqué */
    ligne: (cle, defaut, valeur) => (natifs[cle]?.masque ? null : [natifs[cle]?.libelle || defaut, valeur]),
    libelle: (cle, defaut) => natifs[cle]?.libelle || defaut,
    visible: cle => !natifs[cle]?.masque,
    lignes: valeurs => champs.map(c => [c.libelle, afficherValeur(c, valeurs?.[c.id])]),
    colonnes: champs.filter(c => c.dans_liste).map(c => ({ key: `p${c.id}`, label: c.libelle, num: ['nombre', 'montant'].includes(c.type), render: r => afficherValeur(c, r.perso?.[c.id]) })),
    champs,
  }
}

function Saisie({ c, v, onChange }) {
  switch (c.type) {
    case 'texte_long': return <Textarea value={v} onChange={onChange} maxLength={2000} />
    case 'nombre': return <Input type="number" step="any" value={v} onChange={onChange} />
    case 'montant': return <Input inputMode="numeric" value={v} onChange={x => onChange(x.replace(/[^\d\s-]/g, ''))} placeholder="0" />
    case 'date': return <Input type="date" value={v} onChange={onChange} />
    case 'telephone': return <Input inputMode="tel" value={v} onChange={onChange} placeholder="034 12 345 67" maxLength={30} />
    case 'liste': return <Select value={v} onChange={onChange} options={c.options.map(o => ({ value: o, label: o }))} placeholder="Choisir…" />
    case 'oui_non': return <Select value={v} onChange={onChange} options={{ 1: 'Oui', 0: 'Non' }} placeholder="Choisir…" />
    case 'choix_multiple': {
      const l = Array.isArray(v) ? v : []
      return <div className="chips">{c.options.map(o => <button type="button" key={o} aria-pressed={l.includes(o)} className={`chip${l.includes(o) ? ' on' : ''}`} onClick={() => onChange(l.includes(o) ? l.filter(x => x !== o) : [...l, o])}>{o}</button>)}</div>
    }
    default: return <Input value={v} onChange={onChange} maxLength={250} />
  }
}

/** Champs ajoutés d'un formulaire, à placer dans une « form-grid ». value : { idChamp: valeur } */
export function ChampsAjoutes({ entite, value, onChange }) {
  const champs = useChampsAjoutes(entite)
  return champs.map(c => (
    <Field key={c.id} groupe={c.type === 'choix_multiple'} label={c.libelle} hint={c.aide} required={c.obligatoire} className={['texte_long', 'choix_multiple'].includes(c.type) ? 'span-2' : ''}>
      <Saisie c={c} v={value?.[c.id] ?? ''} onChange={x => onChange({ ...value, [c.id]: x })} />
    </Field>
  ))
}
