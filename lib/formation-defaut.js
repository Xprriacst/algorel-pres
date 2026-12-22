'use strict';
// Programme proposé à la création d'une formation. Tout est modifiable dans l'espace « Préparer ».
// Quiz : « ? » question, « * » bonne réponse, « - » mauvaise réponse, « > » explication.
module.exports = [
  {
    type: 'quiz', tab: 'Quiz 1', title: "Panorama de l'IA générative",
    intro: 'Cinq questions pour poser les repères. La justesse compte d’abord, la rapidité départage.',
    text: `? Que fait un modèle de langage lorsqu'il répond ?
* Il génère la suite la plus probable, mot après mot
- Il recopie la page web la plus pertinente
- Il consulte une base de réponses vérifiées
- Il transmet la question à un expert
> Un LLM prédit la suite la plus probable à partir de votre consigne. Une réponse convaincante n'est donc pas automatiquement vraie.

? Laquelle de ces tâches relève de l'IA générative ?
- Classer un e-mail en spam
- Prévoir les ventes du mois prochain
* Rédiger une synthèse de réunion
- Détecter une pièce défectueuse sur une photo
> L'IA traditionnelle analyse et prédit ; l'IA générative crée un contenu nouveau.

? Qu'appelle-t-on une « hallucination » ?
- Une panne du service
* Une information fausse présentée avec assurance
- Une réponse trop longue
- Une image de mauvaise qualité
> L'IA peut inventer un fait, un chiffre ou une citation. La parade : fournir vos sources et vérifier.

? Quel est le meilleur réflexe pour limiter les erreurs factuelles ?
- Écrire la demande en majuscules
- Demander une réponse plus longue
- Poser deux fois la même question
* Fournir ses propres documents et demander de signaler les manques
> Avec vos sources et la consigne de signaler ce qui manque, l'IA a moins de raisons d'inventer.

? Qu'est-ce qu'un « agent » IA ?
* Un assistant qui enchaîne des actions dans vos outils
- Un commercial spécialisé en IA
- Un robot physique
- Un antivirus de nouvelle génération
> Un agent ne se contente pas de répondre : il exécute des étapes et utilise des outils.`,
  },
  {
    type: 'prompt', tab: 'Exercice 1', title: 'Rédiger un premier prompt',
    intro: 'Rédigez votre prompt librement, comme vous le feriez au bureau. Il est ensuite analysé sur cinq critères.',
    brief: "Un client professionnel vous a demandé un devis il y a dix jours. Il n'a pas donné suite. Rédigez le prompt que vous donneriez à une IA pour obtenir l'e-mail de relance.",
  },
  {
    type: 'quiz', tab: 'Quiz 2', title: 'Prise en main de Claude',
    intro: 'Cinq questions sur les fonctionnalités et le bon choix selon le besoin.',
    text: `? Vous travaillez chaque semaine sur le même sujet, avec les mêmes documents. Que créer dans Claude ?
- Une nouvelle conversation à chaque fois
* Un Project avec documents et consignes
- Un compte par sujet
- Une conversation en mode Incognito
> Un Project regroupe les conversations, les documents de référence et les instructions d'un même sujet.

? À quoi sert un Skill ?
* À enregistrer une méthode pour la réutiliser
- À relier Claude à votre messagerie
- À accélérer les réponses
- À partager une conversation
> Le Skill dit comment travailler ; le connecteur donne accès aux informations.

? Quel modèle choisir comme point de départ pour la plupart des tâches ?
- Haiku
- Opus
* Sonnet
- Peu importe, ils sont identiques
> Sonnet équilibre qualité et rapidité. Opus pour les tâches complexes, Haiku pour le volume.

? Quel élément permet à Claude de retrouver un fichier dans votre Drive ?
- La mémoire
* Un connecteur
- Un Skill
- Un modèle plus puissant
> Le connecteur relie Claude à une application, selon les droits que vous accordez.

? Votre premier résultat est correct, mais trop long. Que faire ?
- Recommencer dans une nouvelle conversation
- Changer de modèle
- Le raccourcir entièrement à la main
* Répondre « Plus court, 100 mots maximum »
> L'itération est souvent le chemin le plus rapide : précisez ce qui doit changer.`,
  },
  {
    type: 'craft', tab: 'Exercice 2', title: 'Rédiger un prompt CRAFT',
    intro: 'Cinq briques à remplir, chacune notée sur 20 : Contexte, Rôle, Action, Format, Ton.',
    brief: "Vous devez annoncer à vos clients un nouveau produit ou service de votre entreprise. Construisez le prompt qui permettra d'obtenir un post LinkedIn publiable après relecture.",
  },
  {
    type: 'quiz', tab: 'Quiz final', title: 'Méthode et usage responsable',
    intro: 'Dernière ligne droite : cinq questions qui comptent pour le classement final.',
    text: `? Dans la méthode CRAFT, que désigne le « F » ?
- Fichier
* Format
- Finalité
- Fréquence
> Contexte, Rôle, Action, Format, Ton. Le format précise la longueur, la structure et les contraintes.

? « Tu es un rédacteur B2B spécialiste de l'industrie. » De quelle brique s'agit-il ?
- Contexte
- Action
- Ton
* Rôle
> Le rôle indique l'expertise que l'IA doit adopter.

? Pouvez-vous coller un fichier clients nominatif dans un outil IA gratuit grand public ?
- Oui, si la conversation est supprimée ensuite
- Oui, si le fichier est petit
* Non : il faut un outil validé par l'entreprise et des données limitées au nécessaire
- Oui, avec un bon prompt
> Des données personnelles exigent un cadre : outil professionnel validé, minimisation, pseudonymisation si possible.

? Qui est responsable d'un contenu généré par l'IA puis publié par votre entreprise ?
* L'entreprise qui le publie
- L'éditeur du modèle
- Personne
- L'IA elle-même
> L'IA prépare, l'humain valide : rien ne part sans relecture.

? Dans quel cas faut-il signaler qu'un visuel a été généré par l'IA ?
- Jamais
* Quand le public pourrait le croire authentique
- Uniquement s'il est imprimé
- Uniquement s'il contient du texte
> La transparence s'impose dès que le public pourrait s'y tromper, par exemple une photo réaliste.`,
  },
];
