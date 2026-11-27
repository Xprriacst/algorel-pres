const { chromium, devices } = require('playwright');
const BASE = 'http://localhost:3100', KEY = 'test', OUT = __dirname + '/../captures/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
(async () => {
  const browser = await chromium.launch();
  const H = { 'X-Admin-Key': KEY, 'Content-Type': 'application/json' };
  const { code } = await (await fetch(`${BASE}/api/admin/sessions`, { method: 'POST', headers: H, body: '{"name":"Répétition"}' })).json();
  const admin = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
  admin.on('pageerror', (e) => errors.push('admin ' + e.message));
  admin.on('dialog', (d) => d.accept());
  await admin.goto(`${BASE}/admin?s=${code}&key=${KEY}`);
  await admin.waitForSelector('[data-phase]');
  const screen = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  screen.on('pageerror', (e) => errors.push('screen ' + e.message));
  await screen.goto(`${BASE}/ecran/${code}?key=${KEY}`);

  // un vrai téléphone en plus des simulés
  const phone = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  phone.on('pageerror', (e) => errors.push('phone ' + e.message));
  await phone.goto(`${BASE}/${code}`);
  await phone.fill('#join-name', 'Alexandre');
  await phone.locator('.profile-tile').nth(1).click();
  await phone.click('#join-btn');

  await admin.fill('#sim-count', '4');
  await admin.click('[data-sim=join]');
  await wait(9000);
  await screen.screenshot({ path: OUT + 'r1-accueil-simules.png' });
  console.log('participants à l\'écran:', await screen.locator('#people li').count());

  await admin.click('[data-sim=propose]');
  await admin.click('[data-phase=voting]');
  await wait(1200);
  // Alexandre choisit la proposition simulée puis 2 autres, puis glisse le 3e en 1er
  for (const t of ['Relances de devis', 'Assistant Excel', 'Calcul de quantités']) await phone.locator('.case', { hasText: t }).click();
  await wait(600);
  const rows = phone.locator('.slot.filled');
  const b3 = await rows.nth(2).boundingBox(), b1 = await rows.nth(0).boundingBox();
  await phone.mouse.move(b3.x + 120, b3.y + b3.height / 2);
  await phone.mouse.down();
  for (let k = 1; k <= 10; k++) await phone.mouse.move(b3.x + 120, b3.y + b3.height / 2 - (k / 10) * (b3.y - b1.y + 10));
  await phone.mouse.up();
  await wait(1200);
  console.log('après glisser:', await phone.locator('.slot.filled .slot-title').allTextContents());

  await admin.click('[data-sim=vote]');
  await wait(11000);
  // fusion de la proposition dans « Devis assisté » : le vote d'Alexandre doit suivre
  await admin.selectOption('.prop select[data-act=merge]', { label: 'Devis assisté' });
  await wait(1800);
  console.log('Alexandre après fusion:', await phone.locator('.slot.filled .slot-title').allTextContents());
  await phone.screenshot({ path: OUT + 'r2-tel-apres-fusion.png' });
  const st = await (await fetch(`${BASE}/api/admin/s/${code}`, { headers: H })).json();
  console.log('votes complets:', st.participants.filter((p) => p.voted).length, '/', st.participants.length);

  await admin.click('[data-phase=reveal]');
  await wait(1500);
  for (let i = 0; i < 10; i++) { const b = admin.locator('[data-delta="1"]'); if (await b.isDisabled()) break; await b.click(); await wait(1500); }
  await wait(5000);
  await screen.screenshot({ path: OUT + 'r3-consensus.png' });
  await phone.screenshot({ path: OUT + 'r4-tel-final.png', fullPage: true });

  // Réinitialisation
  await admin.click('.tabs [data-tab=export]');
  await admin.click('#reset');
  await wait(1500);
  const after = await (await fetch(`${BASE}/api/admin/s/${code}`, { headers: H })).json();
  console.log('après reset: phase', after.phase, '| participants', after.participants.length, '| cas', after.cases.length);
  console.log('téléphone après reset revient à l\'inscription:', await phone.locator('#join:not([hidden])').count() === 1);
  console.log('ERREURS JS:', errors.length ? errors : 'aucune');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
