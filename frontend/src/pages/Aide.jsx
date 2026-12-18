import { useCan, PageHead, Link, Icon } from '../components/ui.jsx'

/** [question, droit, étapes, lien, libellé du lien] : seules les réponses utiles au rôle de la personne s'affichent */
const AIDE = [
  ['Clients et ventes', [
    ['Enregistrer un client amené par un conducteur', 'fiches.creer', ['Cliquez sur « Nouveau client » en haut de l’écran.', 'Choisissez le conducteur, puis saisissez le téléphone et le nom du client.', 'Confirmez : la fiche de suivi est créée avec son numéro.'], '/fiches/nouvelle', 'Nouveau client'],
    ['Valider la visite d’un client', 'fiches.valider', ['Ouvrez « Fiches de suivi » et choisissez le statut « Enregistrée ».', 'Cliquez sur « Valider ». Cochez plusieurs fiches pour les valider ensemble.', 'La commission de visite du conducteur est calculée.'], '/fiches?statut=enregistree', 'Visites à valider'],
    ['Déclarer une vente sans Odoo', 'fiches.creer', ['Ouvrez la fiche du client. Sa visite doit déjà être validée.', 'Cliquez sur « Déclarer un achat (hors Odoo) », puis indiquez le niveau du produit et le montant.', 'La vente attend ensuite la validation du validateur de l’agence.'], '/clients', 'Clients'],
    ['Valider une vente sans Odoo', 'ventes.lire', ['Ouvrez « Ventes » et choisissez « Hors Odoo à valider ».', 'Cliquez sur « Valider » : le conducteur est crédité aussitôt selon le barème.', 'Si le bouton n’apparaît pas, vous n’êtes pas le validateur de cette agence.'], '/ventes?origine=a_approuver', 'Ventes à valider'],
  ]],
  ['Conducteurs', [
    ['Inscrire un conducteur', 'conducteurs.creer', ['Dans « Conducteurs », cliquez sur « Inscrire un conducteur ».', 'Remplissez la fiche, avec les photos de la CIN si vous les avez.', 'Son code partenaire est créé automatiquement.'], '/conducteurs/nouveau', 'Inscrire un conducteur'],
    ['Accepter une inscription faite par un conducteur', 'inscriptions.valider', ['Ouvrez « Inscriptions ».', 'Vérifiez l’identité et les photos.', 'Approuvez, ou refusez en donnant le motif.'], '/inscriptions', 'Inscriptions'],
    ['Créer ou modifier le login d’un conducteur', 'conducteurs.modifier', ['Ouvrez « Logins conducteurs » et cherchez le conducteur.', 'Cliquez sur « Créer le login » ou « Modifier ».', 'Donnez-lui l’identifiant et le mot de passe : il changera ce mot de passe à sa prochaine connexion.'], '/acces-conducteurs', 'Logins conducteurs'],
  ]],
  ['Argent', [
    ['Valider les commissions', 'commissions.valider', ['Ouvrez « Commissions » : celles à valider s’affichent en premier.', 'Cliquez sur « Valider ». Cochez plusieurs lignes pour les valider ensemble.'], '/commissions', 'Commissions'],
    ['Payer un conducteur', 'paiements.payer', ['Ouvrez « Paiements » et cliquez sur « Payer » à côté du conducteur.', 'Espèces : faites signer le conducteur à l’écran. Mobile Money : saisissez la référence de la transaction.', 'Le reçu peut être imprimé aussitôt.'], '/paiements', 'Paiements'],
    ['Changer les montants du barème', 'parametres.modifier', ['Ouvrez « Paramètres et barème », onglet « Barème ».', 'Changez les montants et enregistrez.', 'Les commissions pas encore payées sont recalculées. Celles déjà payées ne changent pas.'], '/parametres?onglet=bareme', 'Barème'],
  ]],
  ['Réglages', [
    ['Choisir la personne qui valide les ventes d’une agence', 'agences.modifier', ['Ouvrez « Agences » et modifiez l’agence.', 'Choisissez la personne dans « Validateur des ventes hors Odoo ».'], '/agences', 'Agences'],
    ['Ajouter un utilisateur', 'utilisateurs.creer', ['Ouvrez « Utilisateurs » et cliquez sur « Nouvel utilisateur ».', 'Choisissez son rôle et ses agences.'], '/utilisateurs', 'Utilisateurs'],
    ['Ajouter un champ ou une page', 'parametres.modifier', ['Ouvrez « Personnalisation ».', 'Choisissez le formulaire à compléter, ou l’onglet « Pages ajoutées ».'], '/personnalisation', 'Personnalisation'],
  ]],
]

export default function Aide() {
  const can = useCan()
  return (
    <>
      <PageHead title="Aide" subtitle="Cliquez sur ce que vous voulez faire." />
      <div className="aide">
        {AIDE.map(([titre, sujets]) => [titre, sujets.filter(s => can(s[1]))]).filter(([, s]) => s.length).map(([titre, sujets]) => (
          <section key={titre}>
            <h2>{titre}</h2>
            <div className="aide-liste">
              {sujets.map(([question, , etapes, lien, libelle]) => (
                <details key={question} name="aide">
                  <summary>{question}<Icon name="chevron_right" size={14} /></summary>
                  <div className="aide-corps">
                    <ol>{etapes.map(e => <li key={e}>{e}</li>)}</ol>
                    <Link to={lien} className="btn btn-ghost">Ouvrir « {libelle} »</Link>
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
