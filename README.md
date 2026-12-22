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

1. **Avant** : `/admin`, puis « Nouvelle séance ». Ajustez les cas d'usage dans l'onglet « Cas d'usage » (édition directe ou import ligne à ligne `Titre | phrase | N2`).
2. **Accueil** : ouvrez le grand écran (touche `F` ou double-clic pour le plein écran). Les participants scannent le QR code.
3. **Vote** : « Ouvrir le vote ». Le grand écran montre qui a voté, jamais les choix. Les propositions des participants apparaissent tout de suite pour tous. Vous pouvez les qualifier (niveau), les fusionner (les votes suivent) ou les retirer.
4. **Participant bloqué** : onglet « Participants et votes », puis « Saisir un vote à la place d'un participant ».
5. **Clôture et révélation** : « Clore le vote ». Ensuite, chaque clic (ou flèche droite, espace, télécommande de présentation sur le grand écran) fait avancer d'une étape : introduction, puis un profil après l'autre (le tableau se construit), puis le classement général (du dernier au premier), puis le consensus (les cas retenus dans le top 3 d'au moins deux profils, à mutualiser dans le réseau).
6. **Après** : onglet « Export et réglages » : CSV de synthèse par cas, CSV des votes individuels, JSON complet. « Réinitialiser » pour rejouer.

Barème : 1er choix = 3 points, 2e = 2, 3e = 1. Dans une même taille d'entreprise, les points sont additionnés. Rang ex aequo quand les points et le nombre de 1ers choix sont égaux.

## Répéter la révélation

Dans l'onglet « Pilotage », le bloc « Répétition » propose :
- « Faire arriver les participants » : N faux participants arrivent un par un (1 à 300) ;
- « Faire voter les simulés » (une fois le vote ouvert) : ils votent progressivement, avec des préférences par taille d'entreprise pour que des consensus apparaissent ;
- « Simuler une proposition », puis « Retirer les simulés ».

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
