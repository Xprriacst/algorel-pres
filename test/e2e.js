const { chromium, devices } = require('playwright');
const BASE = 'http://localhost:3100';
const KEY = 'test';
const OUT = __dirname + '/../captures/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
(async () => {
  const browser = await chromium.launch();
  const watch = (page, label) => { page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label} console: ${m.text()}`); }); };

  // Animateur : nouvelle séance
  const adminCtx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  const admin = await adminCtx.newPage(); watch(admin, 'admin');
  const { code } = await (await fetch(`${BASE}/api/admin/sessions`, { method: 'POST', headers: { 'X-Admin-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Diagnostic IA des adhérents' }) })).json();
  console.log('code', code);
  await admin.goto(`${BASE}/admin?s=${code}&key=${KEY}`);
  await admin.waitForSelector('#phase-actions button');

  // Grand écran
  const screenCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const screen = await screenCtx.newPage(); watch(screen, 'screen');
  await screen.goto(`${BASE}/ecran/${code}?key=${KEY}`);
  await screen.waitForSelector('#qr[src]');
  await wait(800);
  await screen.screenshot({ path: OUT + '01-ecran-accueil-vide.png' });

  // 3 téléphones
  const phones = [];
  const people = [['Paul', 0], ['Sophie', 1], ['Marc', 2]];
  for (const [name, prof] of people) {
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    const p = await ctx.newPage(); watch(p, name);
    await p.goto(`${BASE}/${code}`);
    await p.waitForSelector('#join:not([hidden])');
    if (name === 'Paul') await p.screenshot({ path: OUT + '02-tel-inscription.png' });
    await p.fill('#join-name', name);
    await p.locator('#join-profiles .profile-tile').nth(prof).click();
    await p.click('#join-btn');
    await p.waitForSelector('#main:not([hidden])');
    phones.push({ name, p, ctx });
  }
  await wait(1500);
  await screen.screenshot({ path: OUT + '03-ecran-accueil-3.png' });
  await phones[0].p.screenshot({ path: OUT + '04-tel-attente.png' });

  // Proposition d'un participant
  await phones[1].p.click('#propose-btn');
  await phones[1].p.fill('#pr-title', 'Relance des devis');
  await phones[1].p.fill('#pr-desc', "L'IA relance les devis non signés et prévient le commercial.");
  await phones[1].p.click('#propose-form button[type=submit]');
  await wait(1200);
  const seen = await phones[0].p.locator('.case', { hasText: 'Relance des devis' }).count();
  console.log('proposition visible chez Paul:', seen === 1);

  // Ouvrir le vote
  await admin.click('[data-phase="voting"]');
  await phones[0].p.waitForSelector('#top3:not([hidden])');
  await wait(800);
  await screen.screenshot({ path: OUT + '05-ecran-vote-0.png' });

  // Paul vote 3 cas puis réordonne
  const P = phones[0].p;
  for (const t of ['Devis assisté', 'Assistant Excel', 'Lecture de CCTP']) await P.locator('.case', { hasText: t }).click();
  await wait(300);
  await P.locator('.slot.filled').nth(2).locator('[data-act=up]').click();
  await wait(900);
  const pBallot = await P.locator('.slot.filled .slot-title').allTextContents();
  console.log('Paul top3 affiché:', pBallot);
  await P.evaluate(() => window.scrollTo(0, 0));
  await P.screenshot({ path: OUT + '06-tel-vote.png' });
  // Tentative 4e choix -> refus
  await P.locator('.case', { hasText: 'Photo de chantier' }).click();
  await wait(400);
  console.log('toast 4e choix:', await P.locator('.toast.show').textContent());

  // Sophie : coupure réseau pendant le vote, puis retour
  const So = phones[1].p;
  await phones[1].ctx.setOffline(true);
  for (const t of ['Devis assisté', 'Relance des devis', 'Réponses aux clients']) await So.locator('.case', { hasText: t }).click();
  await wait(800);
  console.log('Sophie hors ligne, statut:', await So.locator('#progress .save').textContent());
  await phones[1].ctx.setOffline(false);
  await wait(4500);
  console.log('Sophie retour réseau, statut:', await So.locator('#progress .save').textContent());

  // Sophie recharge la page (téléphone en veille / onglet tué) : vote conservé
  await So.reload();
  await So.waitForSelector('#top3:not([hidden])');
  await wait(800);
  console.log('Sophie après rechargement:', await So.locator('.slot.filled .slot-title').allTextContents());

  // Marc n'y arrive pas : l'animateur saisit pour « Jean » (5e personne), Marc vote 2 cas seulement
  const M = phones[2].p;
  for (const t of ['Prévisionnel', 'Devis assisté']) await M.locator('.case', { hasText: t }).click();
  await admin.click('.tabs [data-tab=people]');
  await admin.fill('#px-name', 'Jean');
  await admin.selectOption('#px-profile', { index: 3 });
  const opts = await admin.locator('#px-1 option').allTextContents();
  await admin.selectOption('#px-1', { label: 'Prévisionnel d\'appros' });
  await admin.selectOption('#px-2', { label: 'Devis assisté' });
  await admin.selectOption('#px-3', { label: 'Alerte attrition client' });
  await admin.click('#proxy-form button');
  await wait(1200);
  await screen.screenshot({ path: OUT + '07-ecran-vote-en-cours.png' });
  await admin.screenshot({ path: OUT + '08-admin-participants.png', fullPage: true });

  // Fusion : la proposition « Relance des devis » est fusionnée dans « Devis assisté »? -> non, on la qualifie N3
  await admin.click('.tabs [data-tab=pilot]');
  await admin.selectOption('.prop select[data-act=level]', '3');
  await wait(800);
  await M.locator('.case', { hasText: 'Alerte attrition' }).click();
  await wait(1200);
  await admin.screenshot({ path: OUT + '09-admin-pilotage.png', fullPage: true });

  // Clore le vote (tout le monde a voté)
  admin.once('dialog', (d) => d.accept());
  await admin.click('[data-phase="reveal"]');
  await wait(2200);
  await screen.screenshot({ path: OUT + '10-reveal-intro.png' });
  await P.screenshot({ path: OUT + '11-tel-clos.png' });

  // Étapes avec le clavier du grand écran
  const state = await (await fetch(`${BASE}/api/s/${code}/state`)).json();
  console.log('étapes:', state.steps.map((s) => s.kind).join(' > '));
  for (let i = 1; i < state.steps.length; i += 1) {
    await screen.keyboard.press('ArrowRight');
    await wait(i === state.steps.length - 2 ? 7000 : 2600);
    await screen.screenshot({ path: OUT + `12-reveal-${i}-${state.steps[i].kind}.png` });
  }
  await wait(500);
  await P.screenshot({ path: OUT + '13-tel-final.png', fullPage: true });

  const final = await (await fetch(`${BASE}/api/s/${code}/state`)).json();
  console.log('classement:', final.results.ranking.map((r) => `${r.rank}. ${r.title} (${r.points}) ${r.consensus ? '[consensus]' : ''}`).join(' | '));

  // Export
  const csv = await (await fetch(`${BASE}/api/admin/s/${code}/export-synthese.csv?key=${KEY}`)).text();
  console.log('CSV synthèse (3 lignes):\n' + csv.split('\n').slice(0, 3).join('\n'));
  console.log('ERREURS JS:', errors.length ? errors : 'aucune');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
