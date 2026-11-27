const http = require('node:http');
const BASE = 'http://localhost:3100';
const H = { 'Content-Type': 'application/json', 'X-Admin-Key': 'test' };
const j = async (path, opts = {}) => { const r = await fetch(BASE + path, opts); return r.json(); };
(async () => {
  const { code } = await j('/api/admin/sessions', { method: 'POST', headers: H, body: JSON.stringify({ name: 'Webinaire test' }) });
  const N = 300;
  // 300 flux temps réel ouverts
  let events = 0; const reqs = [];
  for (let i = 0; i < N; i++) reqs.push(http.get(`${BASE}/api/s/${code}/events`, (res) => res.on('data', () => events++)));
  await new Promise((r) => setTimeout(r, 500));
  let t = Date.now();
  const toks = await Promise.all(Array.from({ length: N }, (_, i) => j(`/api/s/${code}/join`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'P' + i, profile: 'p' + (1 + (i % 4)) }) })));
  console.log(`${N} inscriptions simultanées: ${Date.now() - t} ms`);
  await j(`/api/admin/s/${code}/phase`, { method: 'POST', headers: H, body: '{"phase":"voting"}' });
  const st = await j(`/api/s/${code}/state`);
  const ids = st.cases.map((c) => c.id);
  t = Date.now();
  const res = await Promise.all(toks.map((tk, i) => j(`/api/s/${code}/me/ballot`, { method: 'POST', headers: { ...H, 'X-Token': tk.token }, body: JSON.stringify({ ballot: [ids[i % 8], ids[(i + 1) % 8], ids[(i * 3 + 2) % 8]] }) })));
  console.log(`${N} votes simultanés: ${Date.now() - t} ms, erreurs: ${res.filter((r) => r.error).length}`);
  await j(`/api/admin/s/${code}/phase`, { method: 'POST', headers: H, body: '{"phase":"reveal"}' });
  const fin = await j(`/api/s/${code}/state`);
  console.log('votants:', fin.results.voters, '| taille état public:', JSON.stringify(fin).length, 'octets | notifications reçues:', events);
  reqs.forEach((r) => r.destroy());
  await j(`/api/admin/s/${code}`, { method: 'DELETE', headers: H });
})();
