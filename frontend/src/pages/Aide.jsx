import { useApp, useCan, PageHead, Link, Icon } from '../components/ui.jsx'

/** [question, droit, étapes, lien, libellé du lien] : seules les réponses utiles au rôle de la personne s'affichent */
const AIDE = [
  ['Clients et ventes', [
    ['Enregistrer un client amené par un conducteur', 'fiches.creer', ['Cliquez sur « Nouveau client » en haut de l’écran.', 'Choisissez le conducteur, puis saisissez le téléphone et le nom du client.', 'Confirmez : la fiche de suivi est créée avec son numéro.'], '/fiches/nouvelle', 'Nouveau client'],
    ['Valider la visite d’un client', 'fiches.valider', ['Ouvrez « Fiches de suivi » et choisissez le statut « Enregistrée ».', 'Cliquez sur « Valider ». Cochez plusieurs fiches pour les valider ensemble.', 'La commission de visite du conducteur est calculée.'], '/fiches?statut=enregistree', 'Visites à valider'],
    ['Déclarer une vente sans Odoo', 'fiches.creer', ['Ouvrez la fiche du client. Sa visite doit déjà être validée.', 'Cliquez sur « Déclarer un achat (hors Odoo) », puis indiquez le niveau du produit et le montant.', 'La vente attend ensuite la validation du validateur de l’agence.'], '/clients', 'Clients'],
    ['Importer ou exporter des clients et leurs ventes', 'clients.importer', ['Exporter : bouton « Export Excel (CSV) » dans Clients ou dans Ventes.', 'Importer : bouton « Importer » dans Clients, puis dans Ventes pour leurs ventes. Téléchargez le modèle pour avoir les bonnes colonnes.', 'Le fichier est d’abord vérifié : rien n’est enregistré tant qu’une ligne est en erreur. Les ventes importées sont un historique, sans commission.'], '/clients', 'Clients'],
    ['Valider une vente sans Odoo', 'ventes.lire', ['Ouvrez « Ventes » et choisissez « Hors Odoo à valider ».', 'Cliquez sur « Valider » : le conducteur est crédité aussitôt selon le barème.', 'Si le bouton n’apparaît pas, vous n’êtes pas le validateur de cette agence.'], '/ventes?origine=a_approuver', 'Ventes à valider'],
  ]],
  ['Conducteurs', [
    ['Inscrire un conducteur', 'conducteurs.creer', ['Dans « Conducteurs », cliquez sur « Inscrire un conducteur ».', 'Remplissez la fiche, avec les photos de la CIN si vous les avez.', 'Son code partenaire est créé automatiquement.'], '/conducteurs/nouveau', 'Inscrire un conducteur'],
    ['Accepter une inscription faite par un conducteur', 'inscriptions.valider', ['Ouvrez « Inscriptions ».', 'Vérifiez l’identité et les photos.', 'Approuvez, ou refusez en donnant le motif.'], '/inscriptions', 'Inscriptions'],
    ['Créer ou modifier le login d’un conducteur', 'conducteurs.modifier', ['Ouvrez « Logins conducteurs » et cherchez le conducteur.', 'Cliquez sur « Créer le login » ou « Gérer ».', 'Donnez-lui l’identifiant et le mot de passe : il changera ce mot de passe à sa prochaine connexion.'], '/acces-conducteurs', 'Logins conducteurs'],
    ['Archiver, réactiver ou supprimer le login d’un conducteur', 'conducteurs.modifier', ['Ouvrez « Logins conducteurs » et cliquez sur « Gérer » à côté du conducteur.', 'Archiver : il ne peut plus se connecter, mais rien n’est effacé. « Réactiver » lui rend le même login.', 'Supprimer : le login disparaît. Sa fiche, ses clients et ses gains restent.'], '/acces-conducteurs?etat=archive', 'Logins archivés'],
  ]],
  ['Argent', [
    ['Valider les commissions', 'commissions.valider', ['Ouvrez « Commissions » : celles à valider s’affichent en premier.', 'Cliquez sur « Valider ». Cochez plusieurs lignes pour les valider ensemble.'], '/commissions', 'Commissions'],
    ['Payer un conducteur', 'paiements.payer', ['Ouvrez « Paiements » et cliquez sur « Payer » à côté du conducteur.', 'Choisissez le mode. Mobile Money : saisissez la référence de la transaction. Aucune signature n’est demandée.', 'Le reçu peut être imprimé aussitôt.'], '/paiements', 'Paiements'],
    ['Changer les montants du barème', 'parametres.modifier', ['Ouvrez « Paramètres et barème », onglet « Barème ».', 'Changez les montants et enregistrez.', 'Les commissions pas encore payées sont recalculées. Celles déjà payées ne changent pas.'], '/parametres?onglet=bareme', 'Barème'],
  ]],
  ['Réglages', [
    ['Choisir les personnes qui valident les ventes d’une agence', 'agences.modifier', ['Ouvrez « Agences » et modifiez l’agence.', 'Dans « Validateurs des ventes », ajoutez une ou plusieurs personnes avec « + Ajouter une personne… » ; le × retire une personne.', 'Chacune peut valider les achats de l’agence ; toutes reçoivent l’e-mail. De même, « Responsables » accepte plusieurs personnes.'], '/agences', 'Agences'],
    ['Exporter, importer ou supprimer des agences', 'agences.lire', ['Dans « Agences » : « Exporter (Excel CSV) » donne la liste ; « Importer » crée ou met à jour les agences (reconnues par leur code).', 'Supprimer : ouvrez l’agence, bouton « Supprimer » (super administrateur). Seule une agence vide peut l’être ; sinon fermez-la (Modifier › Statut : Fermée).'], '/agences', 'Agences'],
    ['Ajouter un utilisateur', 'utilisateurs.creer', ['Ouvrez « Utilisateurs » et cliquez sur « Nouvel utilisateur ».', 'Choisissez son rôle et ses agences.'], '/utilisateurs', 'Utilisateurs'],
    ['Archiver, réactiver ou supprimer un utilisateur', 'utilisateurs.modifier', ['Ouvrez « Utilisateurs ».', 'Archiver : la personne ne peut plus se connecter, son compte est gardé. Le filtre « Archivés » permet de la « Réactiver ».', 'Supprimer : le compte disparaît et son e-mail est libéré. Son nom reste dans l’historique.'], '/utilisateurs', 'Utilisateurs'],
    ['Importer ou mettre à jour des utilisateurs', 'utilisateurs.importer', ['Ouvrez « Utilisateurs » et cliquez sur « Exporter » pour avoir la liste.', 'Corrigez ou complétez-la dans Excel et enregistrez en CSV (point-virgule).', 'Cliquez sur « Importer » : les e-mails connus sont mis à jour, les autres créés. Les mots de passe créés s’affichent une seule fois.'], '/utilisateurs', 'Utilisateurs'],
    ['Régler les droits d’un rôle', 'roles.lire', ['Ouvrez « Rôles et droits » et choisissez le rôle à gauche.', 'Pour chaque page, choisissez : Aucun accès, Lecture seule, Tous les droits, ou Personnalisé pour cocher action par action.', 'L’onglet « Utilisateurs » montre qui a ce rôle. Enregistrez.'], '/roles', 'Rôles et droits'],
    ['Voir qui s’est connecté, d’où et avec quel appareil', 'connexions.lire', ['Ouvrez « Connexions » dans Réglages.', 'Chaque ligne montre la personne, le résultat, l’adresse IP, l’appareil et la position sur une carte si elle a été acceptée.', '« Sessions ouvertes » permet de déconnecter un appareil à distance.'], '/connexions', 'Connexions'],
    ['Modifier les signatures et imprimer les modèles de documents', 'parametres.lire', ['Ouvrez « Paramètres et barème », onglet « Documents ».', 'Pour chaque document : titre de chaque case, nom imprimé, image de signature ou cachet. Ajoutez aussi le pied de page.', 'Enregistrez, puis « Aperçu » ou « Imprimer tous les modèles ».'], '/parametres?onglet=documents', 'Documents'],
    ['Arrêter ou reprendre Odoo', 'parametres.modifier', ['Ouvrez « Paramètres et barème », onglet « Connexion Odoo ».', 'Décochez « Utiliser Odoo » et enregistrez : plus de synchronisation, et tous les boutons et menus Odoo sont cachés.', 'Cochez-le de nouveau pour reprendre : les réglages de connexion sont gardés.'], '/parametres?onglet=odoo', 'Connexion Odoo'],
    ['Ajouter un champ ou une page', 'parametres.modifier', ['Ouvrez « Personnalisation ».', 'Choisissez le formulaire à compléter, ou l’onglet « Pages ajoutées ».'], '/personnalisation', 'Personnalisation'],
  ]],
]

// « Utiliser Odoo » décoché : les réponses ne parlent plus d'Odoo
const SANS_ODOO = [[' (hors Odoo)', ''], [' sans Odoo', ''], ['« Hors Odoo à valider »', '« À valider »'], ['des ventes hors Odoo', 'des ventes']]

export default function Aide() {
  const can = useCan()
  const { odoo } = useApp()
  const t = x => (odoo ? x : SANS_ODOO.reduce((s, [a, b]) => s.replaceAll(a, b), x))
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
                  <summary>{t(question)}<Icon name="chevron_right" size={14} /></summary>
                  <div className="aide-corps">
                    <ol>{etapes.map(e => <li key={e}>{t(e)}</li>)}</ol>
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
