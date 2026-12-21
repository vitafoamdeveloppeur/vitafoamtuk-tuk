# Suivi Tuk-tuk & Cyclo — Vitafoam

Application de suivi des conducteurs apporteurs d'affaires (tuk-tuk et cyclo-pousse) : enregistrement des conducteurs, fiches de suivi des clients, contrôle des doublons, commissions et compléments selon les ventes Odoo, paiements, alertes, comptes-rendus hebdomadaires.

**Pile :** React + Vite (interface) · Node.js / Express (API, `backend/server.js`) · MySQL (mysql2).

## Démarrage rapide

```bash
cp .env.example .env        # remplir SESSION_SECRET, DB_*, ADMIN_*
npm ci
npm run build
npm run db:init
npm start                   # http://127.0.0.1:3002
```

Développement : `npm run dev` (Vite sur 5174 + API sur 3002).

## Tester sur ce PC

`npm run local`, puis http://127.0.0.1:3002 (Docker nécessaire). Réglages dans `.env.local`, photos dans `storage-local/` : ne pas les copier sur le serveur. Arrêt : Ctrl+C, puis `docker stop tuktuk-essai-db` (les données sont conservées).

## Arborescence

| Dossier | Contenu |
|---|---|
| `backend/` | serveur Express, API `/api`, règles métier, synchro Odoo, tâches planifiées |
| `frontend/` | interface React (Vite) ; le build va dans `dist/` |
| `database/schema.sql` | tables MySQL (appliquées automatiquement au démarrage) |
| `deploy/` | configurations Nginx pour `tuktuk.vitafoampointage.com` |
| `docs/DEPLOIEMENT-VPS.md` | guide d'installation sur le VPS (PM2, Nginx, certbot) |

## Adapter l'application sans code

Réglages › Personnalisation (droit « Paramètres : modifier ») :

- **Champs des formulaires** : renommer, masquer, rendre obligatoires les champs d'origine ; ajouter des champs (texte, montant, date, liste, choix multiples…). Les champs verrouillés, nécessaires aux calculs, se renomment mais ne se masquent pas.
- **Pages ajoutées** : créer une page avec son formulaire, son tableau, son export et ses droits par rôle.
- **Titres, consignes et boutons** : textes de chaque page, nom dans le menu, boutons vers une page ou un site.
- **Libellés des listes** : statuts, motifs, niveaux, modes de paiement.

Code : `backend/perso.js` (règles), `frontend/src/components/perso.jsx` (champs ajoutés). Pour rendre personnalisable un nouveau champ d'origine, le déclarer dans `FORMULAIRES` et passer `champ="formulaire.cle"` à `<Field>`.

## Inscriptions et logins des conducteurs

- **Conducteurs › Inscriptions** : un conducteur peut s'inscrire depuis `/espace-conducteur`. Sa demande reste à part jusqu'à l'approbation, qui crée sa fiche, son code et son login. Approuvent : les super administrateurs et les utilisateurs désignés sur cette page, pour leurs agences. On peut aussi y fermer les inscriptions. Un refus efface les photos envoyées.
- **Conducteurs › Logins conducteurs** : créer le login d'un conducteur, changer son identifiant ou son mot de passe, fermer l'accès. Le code partenaire et le téléphone restent valables avec un identifiant personnalisé.

Code : `backend/inscriptions.js`, `frontend/src/pages/AccesConducteurs.jsx`.

## Photos de la CIN

La fiche du conducteur montre sa CIN recto verso (clic pour agrandir). Ajout ou remplacement : droit « Conducteurs : modifier ». Les images sont dans `storage/cin/`, visibles du seul personnel de l'agence. Obligatoires ou masquées : Réglages › Personnalisation › Champs des formulaires › Conducteur.

## Navigation

Le menu montre toutes les pages par groupe (Clients et ventes, Conducteurs, Argent, Suivi, Réglages), selon les droits de la personne. Les nombres en jaune sont les éléments à traiter. Un clic sur un groupe le replie, et le bouton ☰ cache tout le menu. La page **Aide** (icône « ? ») explique chaque tâche pas à pas et ne montre que celles permises par le rôle.

## Barème

Réglages › Paramètres et barème › Barème. À l'enregistrement, les commissions pas encore payées sont recalculées selon leur niveau, en gardant leur statut. Les commissions payées gardent leur montant.

## Achats sans Odoo

Sur la fiche du client, **Déclarer un achat (hors Odoo)**, puis **Valider** dans le tableau Ventes (ou dans Clients et ventes › Ventes). Peuvent valider : les validateurs choisis dans Réglages › Agences (plusieurs possibles, tous reçoivent l'e-mail) et les super administrateurs. La validation crédite aussitôt le conducteur rattaché selon le barème (niveau du produit, une seule rémunération par client : ce qui est déjà accordé est déduit). Un conducteur bloqué n'est pas crédité. Les ventes venues d'Odoo gardent la validation de la commission par le Responsable.

## Archiver, réactiver, supprimer les logins

- **Utilisateurs** (droit « Utilisateurs › Modifier ») : *Archiver* bloque la connexion et garde le compte, filtre *Archivés* puis *Réactiver*. *Supprimer* retire le compte des listes, libère l'e-mail et le retire des agences (responsable, validateur) et des validateurs d'inscriptions ; son nom reste dans l'historique. Impossible sur son propre compte et sur le compte administrateur initial.
- **Logins conducteurs** (droit « Conducteurs › Modifier ») : *Archiver* bloque la connexion en gardant identifiant et mot de passe ; *Réactiver* les rend tels quels ; *Supprimer* efface le login et libère l'identifiant. La fiche du conducteur et ses gains ne changent pas.

## Arrêter Odoo

Réglages › Paramètres et barème › Connexion Odoo : décocher **Utiliser Odoo** arrête la synchronisation et l'envoi des clients, et cache les boutons, colonnes, filtres, l'onglet Produits et le journal Odoo. Les achats se déclarent et se valident dans l'application. Les réglages de connexion sont gardés ; recocher la case reprend tout (les clients créés entre-temps partent à la synchronisation suivante).

## Importer et exporter (utilisateurs, clients, ventes)

Fichiers CSV Excel (séparateur point-virgule). Bouton **Exporter** puis **Importer** dans Utilisateurs, Clients et Ventes ; un fichier exporté peut être réimporté tel quel. L'import se fait en deux temps : « Vérifier » (rien n'est écrit), puis « Importer ». Une seule ligne en erreur bloque tout le fichier.

- **Utilisateurs** : reconnus par l'e-mail (création ou mise à jour, archivage par la colonne Statut). Les mots de passe créés s'affichent une seule fois, à la fin de l'import.
- **Clients** : reconnus par le téléphone ; le code agence est obligatoire pour un nouveau client (sauf si la personne n'a qu'une agence).
- **Ventes** : historique seulement (origine « Importée ») : aucune commission, pas compté dans le CA. Une référence déjà présente pour le client est ignorée ; le client doit exister. L'import ne change jamais le conducteur rattaché.

Droits : « Importer » dans Rôles et droits (non donné automatiquement aux rôles existants). Code : `backend/imports.js`, `frontend/src/components/Import.jsx`.

## Journal des connexions

Réglages › Connexions (droit « Journal des connexions »). Chaque connexion du personnel et des conducteurs, réussie ou non : date, personne, adresse IP, appareil (marque, modèle, système, navigateur), fin de session. Onglet des sessions ouvertes avec « Déconnecter ». La position n'est notée que si la personne l'accepte sur son appareil (HTTPS obligatoire) ; la carte vient d'OpenStreetMap (service externe). Aucune localisation par l'adresse IP. Désactiver la position : Paramètres › Général. Les lignes de plus d'un an sont effacées. Code : `backend/connexions.js`, `frontend/src/pages/Connexions.jsx`.

## Documents imprimés

Paramètres et barème › Documents : pied de page de tous les documents, et cases de signature de chaque document (titre, nom, image de signature ou cachet, 4 au maximum). « Aperçu » montre un modèle avec des données d'exemple ; « Imprimer tous les modèles » les met à la suite. Code : `backend/documents.js`.

## Rôles et droits

Liste des rôles avec le nombre d'utilisateurs ; pour chaque page : Aucun accès, Lecture seule, Tous les droits ou Personnalisé (cases). Onglet Utilisateurs : qui a ce rôle. « Copier » crée un rôle à partir d'un autre. Un rôle de l'application, ou qui a encore des utilisateurs, ne peut pas être supprimé.

## Pied de page

« Développé par Gerald · Tous droits réservés à Vitafoam MG » sur toutes les pages (personnel, connexion, espace conducteur) : composant `PiedPage` dans `frontend/src/components/ui.jsx`. Il n'est pas imprimé sur les documents.

## Supprimer un conducteur ou un client

Réservé au rôle **Super administrateur** (bouton « Supprimer définitivement » dans Actions de la fiche du conducteur, « Supprimer » en haut de la fiche du client). La fenêtre montre ce qui sera effacé et demande de taper SUPPRIMER.

- **Conducteur** : ses visites, toutes ses commissions, ses paiements et leurs reçus, ses demandes de paiement, son login et ses photos sont effacés ; ses clients restent, sans conducteur attribué.
- **Client** : ses visites, ses ventes et les commissions liées sont effacées ; les paiements déjà faits restent, avec leur montant (le contact Odoo, lui, reste dans Odoo).
- Le super administrateur peut tout supprimer, même ce qui a déjà été payé : la fenêtre l'annonce en rouge. Exporter les paiements avant, si une trace comptable doit rester.

La suppression est notée dans l'Historique et le Journal d'audit. Code : `backend/suppressions.js`, `frontend/src/components/Suppression.jsx`.

## Agences : responsables, validateurs, export, import, suppression

- **Plusieurs responsables et plusieurs validateurs des ventes** par agence (Modifier l'agence › « + Ajouter une personne… »). Les choix déjà faits avant cette version sont repris automatiquement au démarrage (tables `agence_responsables`, `agence_validateurs`).
- **Exporter / Importer** (droits « Agences : exporter / importer ») : agences reconnues par leur code ; responsables et validateurs par e-mail, séparés par des virgules. Une case vide ne change rien, sauf Responsables et Validateurs (vides : personnes retirées).
- **Supprimer** (super administrateur) : seulement une agence vide (sans conducteurs, clients, visites, ventes, commissions, paiements, comptes-rendus ni inscriptions). Sinon, la fermer. Code : `backend/agences.js`.

## Paiements

Aucune signature du conducteur n'est demandée : espèces, ou Mobile Money avec la référence de la transaction. Les anciens reçus signés gardent leur signature.

## Espace des conducteurs

Adresse : `/espace-conducteur`. L'agence ouvre l'accès depuis la fiche du conducteur (« Ouvrir l'accès à son espace », droit « Conducteurs : modifier ») et lui donne le mot de passe provisoire, à changer à la première connexion. Il se connecte avec son code partenaire ou son téléphone.

- **Il consulte** ses clients, ses commissions, ses paiements et ses reçus. Les ventes (documents, montants) ne lui sont pas montrées.
- **Il modifie** sa photo, son nom, son téléphone, son immatriculation et son mode de paiement. Le mot de passe est redemandé pour le téléphone et le paiement ; chaque changement est inscrit dans l'Historique, et le caissier est averti si le mode ou le numéro de paiement a changé.
- **Il demande son paiement** : tout ce qui est validé et non payé, une demande à la fois. La demande apparaît dans Rémunération › Paiements ; le paiement se fait comme d'habitude et clôt la demande.

Fermer l'espace à tous : Paramètres › Général. Code : `backend/espace-conducteur.js` (session et cookie distincts de ceux du personnel), `backend/demandes.js`, `frontend/src/pages/EspaceConducteur.jsx`.

Le fichier `.env` et le dossier `storage/` (photos, signatures) ne sont jamais versionnés.
