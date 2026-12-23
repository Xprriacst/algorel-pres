'use strict';
// Contrôle après déploiement : analyse un vrai prompt d'essai avec la clé du serveur.
// docker compose exec atelier node lib/verifier-ia.js
const { newFormation } = require('./formation');
const ia = require('./ia');

const exercise = newFormation({ code: 'TEST' }).modules.find((m) => m.type === 'prompt');
const start = Date.now();
ia.analyse(exercise, 'Écris un mail de relance pour un devis').then(
  (a) => console.log(`OK : analyse reçue en ${((Date.now() - start) / 1000).toFixed(1)} s, note ${a.score}/100\n${a.advice}`),
  (e) => { console.error(`ÉCHEC : ${e.message}`); process.exitCode = 1; },
);
