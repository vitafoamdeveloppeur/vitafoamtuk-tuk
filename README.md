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

Sur la fiche du client, **Déclarer un achat (hors Odoo)**, puis **Valider** dans le tableau Ventes (ou dans Clients et ventes › Ventes). Peuvent valider : le validateur choisi dans Réglages › Agences et les super administrateurs. La validation crédite aussitôt le conducteur rattaché selon le barème (niveau du produit, une seule rémunération par client : ce qui est déjà accordé est déduit). Un conducteur bloqué n'est pas crédité. Les ventes venues d'Odoo gardent la validation de la commission par le Responsable.

## Espace des conducteurs

Adresse : `/espace-conducteur`. L'agence ouvre l'accès depuis la fiche du conducteur (« Ouvrir l'accès à son espace », droit « Conducteurs : modifier ») et lui donne le mot de passe provisoire, à changer à la première connexion. Il se connecte avec son code partenaire ou son téléphone.

- **Il consulte** ses clients, ses commissions, ses paiements et ses reçus. Les ventes (documents, montants) ne lui sont pas montrées.
- **Il modifie** sa photo, son nom, son téléphone, son immatriculation et son mode de paiement. Le mot de passe est redemandé pour le téléphone et le paiement ; chaque changement est inscrit dans l'Historique, et le caissier est averti si le mode ou le numéro de paiement a changé.
- **Il demande son paiement** : tout ce qui est validé et non payé, une demande à la fois. La demande apparaît dans Rémunération › Paiements ; le paiement se fait comme d'habitude et clôt la demande.

Fermer l'espace à tous : Paramètres › Général. Code : `backend/espace-conducteur.js` (session et cookie distincts de ceux du personnel), `backend/demandes.js`, `frontend/src/pages/EspaceConducteur.jsx`.

Le fichier `.env` et le dossier `storage/` (photos, signatures) ne sont jamais versionnés.
