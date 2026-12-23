# Animer une formation ou un atelier en direct

Deux outils sur le même serveur :
- **Formation** (`/formateur`) : quiz, exercices de prompt et classement, dans une seule interface à onglets.
- **Priorisation** (`/admin`) : vote sur les cas d'usage, décrit plus bas.

## Formation

| Écran | Adresse | Pour qui |
|---|---|---|
| Formateur, projeté | `/formateur` | Nous : les onglets suivent le déroulé |
| Apprenant | `/CODE` (QR code de l'onglet Accueil) | Téléphone ou ordinateur |

1. Créez une formation, puis ouvrez « Préparer » **avant de projeter** : cette page montre les bonnes réponses. Vous pouvez y modifier, ajouter et réordonner les modules, ou faire venir des apprenants simulés pour répéter.
2. Onglet « Accueil » : les prénoms apparaissent à mesure des connexions.
3. Un onglet par module : « Lancer » l'ouvre sur tous les écrans. L'écran projeté montre qui a démarré, où chacun en est et qui a terminé, jamais les notes.
4. « Terminer et afficher les notes » : notes, temps et classement de la session. Pour un quiz, « Correction » détaille chaque question. Pour un exercice, un clic sur un prénom affiche son prompt et l'analyse.
5. Onglet « Classement » : podium et cumul. L'export CSV est dans « Préparer ».

**Notation.** Chaque module compte sur 100 ; le classement additionne les modules terminés.
- Quiz : 80 % pour la justesse, 20 % pour la rapidité, sur les bonnes réponses seulement (bonus entier jusqu'à 5 s, nul après 45 s).
- Prompt libre et prompt CRAFT (Contexte, Rôle, Action, Format, Ton) : cinq critères sur 20, trois essais, la meilleure note est retenue. Le temps départage les ex aequo.

**Analyse des prompts.** Elle demande `ANTHROPIC_API_KEY` dans `.env` (clé créée sur platform.claude.com). Le modèle se change avec `ANTHROPIC_MODEL`. La consigne et le prompt sont transmis à Anthropic, jamais le prénom. Sans clé, les quiz fonctionnent mais les exercices ne peuvent pas être lancés.

Test de bout en bout : `test/formation-e2e.js`.

# Atelier « Diagnostic IA des adhérents » : priorisation en direct

Application de Clareo Solutions pour la séquence de priorisation des ateliers (Algorel, puis autres ateliers et webinaires).

## Trois écrans

| Écran | Adresse | Pour qui |
|---|---|---|
| Téléphone | `https://atelier.srv2103810.hstgr.cloud/CODE` (via le QR code) | Participants |
| Grand écran | `/ecran/CODE` (lien « Ouvrir le grand écran » depuis l'espace animateur) | Projecteur / TV |
| Animateur | `/admin` | Nous deux |

Un serveur Node unique, des données dans un fichier SQLite (`data/atelier.sqlite`), et des mises à jour en temps réel (SSE). Si ce flux est coupé, les écrans interrogent le serveur toutes les 3 s. Deux dépendances (`qrcode`, et `@anthropic-ai/sdk` pour la formation). Les polices sont embarquées : la priorisation n'appelle aucun service externe.

## Déroulé d'une séance

Les participants écrivent **leurs propres cas d'usage** sur des post-it ; le vote porte sur ces post-it. Les cas préparés par l'animateur ne sont que des **exemples** pour inspirer : ils ne sont pas soumis au vote.

1. **Avant** : `/admin`, puis « Nouvelle séance ». Ajustez les exemples dans l'onglet « Exemples » (édition directe ou import ligne à ligne `Titre | phrase | N2`).
2. **Accueil** : ouvrez le grand écran (touche `F` ou double-clic pour le plein écran). Les participants scannent le QR code et parcourent les exemples.
3. **Post-it** : « Lancer les post-it ». Chacun écrit autant de post-it qu'il veut (un cas d'usage par post-it) ; toucher un exemple pré-remplit un post-it à adapter. Le grand écran affiche le mur, coloré par taille d'entreprise. Dans « Post-it des participants », regroupez les doublons (les votes suivent), renommez ou retirez.
4. **Vote** : « Ouvrir le vote ». Chacun choisit ses 3 post-it prioritaires, dans l'ordre. Le grand écran montre qui a voté, jamais les choix. Pour rouvrir l'écriture : « Revenir aux post-it ».
5. **Participant bloqué** : onglet « Participants et votes », puis « Saisir un vote à la place d'un participant ».
6. **Clôture et révélation** : « Clore le vote ». Ensuite, chaque clic (ou flèche droite, espace, télécommande de présentation sur le grand écran) fait avancer d'une étape : introduction, puis un profil après l'autre (le tableau se construit), puis le classement général (du dernier au premier), puis le consensus (les post-it retenus dans le top 3 d'au moins deux profils, à mutualiser dans le réseau).
7. **Après** : onglet « Export et réglages » : CSV de synthèse par post-it, CSV des votes individuels, JSON complet. « Réinitialiser » pour rejouer.

Barème : 1er choix = 3 points, 2e = 2, 3e = 1. Dans une même taille d'entreprise, les points sont additionnés. Rang ex aequo quand les points et le nombre de 1ers choix sont égaux. Au-delà de 12 post-it, le tableau par profil n'affiche que les 12 premiers du classement.

## Répéter la séance

Dans l'onglet « Pilotage », le bloc « Répétition » propose :
- « Faire arriver les participants » : N faux participants arrivent un par un (1 à 300) ;
- « Faire écrire les post-it » (une fois les post-it lancés) : chaque simulé colle un ou deux post-it, avec des quasi-doublons à regrouper ;
- « Faire voter les simulés » (une fois le vote ouvert) : ils votent progressivement ;
- « Retirer les simulés » : ils disparaissent avec leurs post-it.

Vous pouvez mêler de vrais téléphones aux simulés. Pour repartir de zéro : « Réinitialiser la séance ».

## Lancer en local

```bash
npm install
ADMIN_KEY=ma-cle npm start      # http://localhost:3000/admin?key=ma-cle
npm test                        # tests du calcul des résultats
```

## Déploiement (VPS Hostinger, Docker + Nginx)

En ligne sur `https://atelier.srv2103810.hstgr.cloud`.

- Code dans `/docker/atelier` sur le VPS, conteneur `atelier-priorisation`, écoute sur `127.0.0.1:3010`.
- Nginx : `/etc/nginx/sites-available/atelier` (mise en tampon désactivée pour le temps réel), certificat Let's Encrypt renouvelé par certbot.
- Clé animateur et adresse publique : `/docker/atelier/.env` (`ADMIN_KEY`, `PUBLIC_URL`).

Mettre à jour après une modification :

```bash
rsync -az --delete --exclude .git --exclude node_modules --exclude data --exclude captures --exclude .env \
  -e "ssh -i ~/.ssh/id_ed25519_hostinger" ./ root@2.24.51.10:/docker/atelier/
ssh -i ~/.ssh/id_ed25519_hostinger root@2.24.51.10 'cd /docker/atelier && docker compose up -d --build'
```

Vérifier ensuite l'analyse des prompts (appel réel à Claude) :

```bash
ssh -i ~/.ssh/id_ed25519_hostinger root@2.24.51.10 'cd /docker/atelier && docker compose exec -T atelier node lib/verifier-ia.js'
```

Les séances survivent au redémarrage (arrêt propre, base SQLite dans `/docker/atelier/data`).

Sauvegarde : chaque nuit à 3 h 17, `/usr/local/bin/atelier-backup` copie la base dans `/root/backups/atelier` (30 jours conservés). Ces copies restent sur le VPS : après chaque atelier, téléchargez aussi l'export JSON depuis l'espace animateur.
