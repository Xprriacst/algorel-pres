// Déroule une formation complète dans le navigateur. Le serveur doit tourner sur BASE avec ADMIN_KEY=test et ANTHROPIC_API_KEY
// (et SIM_PACE=0.25 pour accélérer les simulés).
// Usage : BASE=http://localhost:3100 OUT=dossier-captures node test/formation-e2e.js
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT;
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const watch = (p, who) => { p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/409/.test(m.text())) errors.push(`${who}: ${m.text()}`); }); p.setDefaultTimeout(20000); return p; };
  const shot = (p, name, full) => OUT && p.screenshot({ path: `${OUT}/${name}.png`, fullPage: Boolean(full) });

  const T = watch(await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage(), 'formateur');
  await T.goto(`${BASE}/formateur?key=test`);
  await T.fill('#new-name', 'Formation IA, groupe pilote');
  await T.click('#new-form button');
  await T.waitForSelector('.lobby');
  const code = new URL(T.url()).searchParams.get('s');
  assert.ok(!T.url().includes('key='));

  const people = [['Sophie', devices['iPhone 13']], ['Karim', devices['iPhone 13']], ['Hélène', { viewport: { width: 1280, height: 800 } }]];
  const L = [];
  for (const [name, dev] of people) {
    const p = watch(await (await browser.newContext(dev)).newPage(), name);
    await p.goto(`${BASE}/${code.toLowerCase()}`);
    if (name === 'Sophie') { await p.waitForFunction(() => document.querySelector('#join-title').textContent); await shot(p, 'a1-inscription'); }
    await p.fill('#join-name', name); await p.click('#join-form button'); await p.waitForSelector('#app:not([hidden])');
    L.push(p);
  }
  await T.waitForSelector('text=Hélène vient de se connecter');
  // Prénom déjà pris
  const dup = watch(await browser.newPage(), 'doublon'); await dup.goto(`${BASE}/${code}`); await dup.fill('#join-name', 'sophie'); await dup.click('#join-form button');
  await dup.waitForSelector('text=déjà pris'); await dup.close();

  await T.click('#prep-btn'); await T.click('#sim-add'); await T.waitForFunction(() => document.querySelectorAll('#plist li').length === 11); await wait(300); await shot(T, 'f8-preparer');
  await T.click('text=Accueil'); assert.equal(await T.locator('.chips li').count(), 11); await shot(T, 'f1-accueil');

  // Quiz 1
  const tab = (n) => T.locator('#tabs button').nth(n).click();
  await tab(1); await shot(T, 'f2-lancement'); await T.click('[data-do=open]');
  await L[0].waitForSelector('[data-start]');
  await Promise.all(L.slice(0, 2).map((p) => p.click('[data-start]')));
  await L[0].waitForSelector('.opts'); await shot(L[0], 'a2-question');
  await T.waitForSelector('.live li:has-text("Sophie") >> text=Question 1 sur 5');
  // Rechargement en plein quiz : reprise à la même question
  await L[0].locator('.opts button').first().click(); await L[0].waitForSelector('text=Question 2 sur 5'); await L[0].reload(); await L[0].waitForSelector('text=Question 2 sur 5');
  for (const [k, p] of L.slice(0, 2).entries()) {
    for (let i = k ? 1 : 2; i <= 5; i += 1) { await p.waitForSelector(`text=Question ${i} sur 5`); await wait(300 + 500 * k); await p.locator('.opts button').nth(i % 4).click(); if (i === 3 && k) { await wait(900); await shot(T, 'f3-en-cours'); } }
    await p.waitForSelector('text=Vos réponses sont enregistrées');
  }
  await T.waitForFunction(() => document.querySelectorAll('.live li.done').length >= 10, null, { timeout: 60000 });
  await shot(T, 'f3b-presque-fini');
  await T.click('[data-do=close]'); await T.waitForSelector('.split .res'); await wait(1600); await shot(T, 'f4-notes');
  await T.click('[data-sub=correction]'); await shot(T, 'f5-correction');
  await L[0].waitForSelector('text=Correction'); await shot(L[0], 'a3-resultat', true);

  // Exercice de prompt, analyse réelle
  await tab(2); await T.click('[data-do=open]');
  await Promise.all(L.map((p) => p.click('[data-start]')));
  await L[0].fill('#w-text', 'Écris un mail de relance pour un devis');
  await L[2].fill('#w-text', "Je suis commercial dans un négoce de matériaux. Un artisan carreleur a reçu il y a dix jours un devis de carrelage et n'a pas répondu. Rédige un e-mail de relance de 120 mots maximum avec un objet, ton cordial et professionnel, et propose un appel de dix minutes. N'invente rien : mets entre crochets ce qui manque.");
  await L[1].fill('#w-text', 'brouillon en cours'); await wait(1500);
  assert.equal(await L[1].inputValue('#w-text'), 'brouillon en cours'); // les mises à jour n'effacent pas la saisie
  await Promise.all([L[0], L[2]].map((p) => p.click('#work button')));
  await Promise.all([L[0], L[2]].map((p) => p.waitForSelector('.crit', { timeout: 60000 })));
  await shot(L[0], 'a4-analyse', true); await shot(L[2], 'a4-analyse-ordi');
  await L[0].click('[data-retry]'); await L[0].waitForSelector('#work');
  assert.match(await L[0].inputValue('#w-text'), /relance/);
  await L[0].fill('#w-text', "Un client professionnel a reçu un devis il y a dix jours et n'a pas répondu. Rédige un e-mail de relance courtois de 100 mots, avec un objet."); await L[0].click('#work button'); await L[0].waitForSelector('text=Essai 2 sur 3', { timeout: 60000 });
  await wait(1000); await shot(T, 'f6-prompt-en-cours');
  await T.waitForFunction(() => document.querySelectorAll('.live li.done').length >= 10, null, { timeout: 60000 });
  await T.click('[data-do=close]'); await T.waitForSelector('[data-read]'); await wait(1600); await shot(T, 'f6-prompt-notes');
  await T.click('[data-read]:has-text("Hélène")'); await T.waitForSelector('.reader'); await shot(T, 'f7-lecture');

  // CRAFT
  await tab(4); await T.click('[data-do=open]'); await L[1].click('[data-start]');
  const craft = { contexte: 'PME de négoce, lancement d’un service de livraison sur chantier en 24 h pour les artisans', role: 'Tu es rédacteur B2B spécialiste du bâtiment', action: 'Rédige un post LinkedIn qui annonce le service', format: '150 mots, une accroche, trois bénéfices, un appel à l’action', ton: 'Expert et accessible, sans superlatifs' };
  for (const [k, v] of Object.entries(craft)) await L[1].fill(`#w-${k}`, v);
  await shot(L[1], 'a5-craft', true); await L[1].click('#work button'); await L[1].waitForSelector('.crit', { timeout: 60000 }); await shot(L[1], 'a6-craft-analyse', true);
  await T.waitForFunction(() => document.querySelectorAll('.live li.done').length >= 8, null, { timeout: 60000 });
  await T.click('[data-do=close]'); await T.waitForSelector('.split .res'); await wait(1500); await shot(T, 'f9-craft-notes');
  await T.click('text=Classement'); await T.waitForSelector('.podium'); await wait(1500); await shot(T, 'f10-classement');

  // Déconnexion visible
  await L[1].close(); await T.click('text=Accueil'); await T.waitForSelector('.chips li.off:has-text("Karim")');
  const csv = await (await fetch(`${BASE}/api/formateur/s/${code}/export.csv`, { headers: { 'X-Admin-Key': 'test' } })).text();
  assert.match(csv, /Sophie/);
  // Étanchéité avec l'atelier de priorisation
  assert.equal((await fetch(`${BASE}/api/s/${code}/state`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/formateur/s/${code}`)).status, 401);
  await browser.close();
  console.log(errors.length ? `ERREURS\n${errors.join('\n')}` : 'OK, aucune erreur de page');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); console.error(errors); process.exit(1); });
