'use strict';
// Serveur unique : API JSON, flux temps réel (SSE), fichiers statiques, persistance SQLite.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const QRCode = require('qrcode');
const L = require('./lib/logic');
const createFormationApi = require('./lib/formation-api');

const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ADMIN_KEY || 'clareo-dev';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

if (!process.env.ADMIN_KEY) console.warn('⚠ ADMIN_KEY non défini : clé de développement « clareo-dev » utilisée.');

// ---------- Persistance ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'atelier.sqlite'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
db.exec('CREATE TABLE IF NOT EXISTS sessions (code TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)');
const qSave = db.prepare('INSERT INTO sessions (code, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at');
const qDelete = db.prepare('DELETE FROM sessions WHERE code = ?');

const sessions = new Map();
for (const row of db.prepare('SELECT code, data FROM sessions').all()) sessions.set(row.code, JSON.parse(row.data));

function commit(s) {
  s.version += 1;
  qSave.run(s.code, JSON.stringify(s), Date.now());
  broadcastSoon(s.code);
}

// Regroupe les notifications : au plus une toutes les 800 ms par séance (utile en webinaire).
const throttle = new Map(); // code -> { last, timer }
function broadcastSoon(code) {
  const t = throttle.get(code) || { last: 0, timer: null };
  throttle.set(code, t);
  if (t.timer) return;
  const wait = Math.max(0, 800 - (Date.now() - t.last));
  t.timer = setTimeout(() => {
    t.timer = null;
    t.last = Date.now();
    const s = sessions.get(code);
    if (s) broadcast(code, s.version);
  }, wait);
}

// ---------- Temps réel (SSE) ----------
const listeners = new Map(); // code -> Set(res)
function broadcast(code, version) {
  for (const res of listeners.get(code) || []) res.write(`data: ${version}\n\n`);
}
setInterval(() => {
  for (const set of listeners.values()) for (const res of set) res.write(': ping\n\n');
}, 20000).unref();

// ---------- Utilitaires HTTP ----------
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body) || typeof body === 'string';
  res.writeHead(status, {
    'Content-Type': isBuf ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isBuf ? body : JSON.stringify(body));
}
const fail = (res, status, message) => send(res, status, { error: message });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 200_000) reject(new Error('Corps trop volumineux'));
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('JSON invalide')); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function serveFile(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR)) return fail(res, 404, 'Introuvable');
  fs.readFile(full, (err, buf) => {
    if (err) return fail(res, 404, 'Introuvable');
    const ext = path.extname(full);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // Pages, styles et scripts revalidés à chaque chargement (une mise à jour se voit tout de suite) ; polices et images en cache.
      'Cache-Control': ['.html', '.css', '.js'].includes(ext) ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(buf);
  });
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sans I ni O
  let code;
  do code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  while (sessions.has(code));
  return code;
}

function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

const isAdmin = (req, url) => (req.headers['x-admin-key'] || url.searchParams.get('key')) === ADMIN_KEY;
const participantOf = (s, req) => s.participants.find((p) => p.token && p.token === req.headers['x-token']);

// ---------- Simulation de participants ----------
const FAKE_NAMES = ['Philippe', 'Nathalie', 'Laurent', 'Sandrine', 'Thierry', 'Valérie', 'Olivier', 'Isabelle', 'Stéphane', 'Christophe', 'Céline', 'Frédéric', 'Sophie', 'Pascal', 'Hélène', 'Julien', 'Karine', 'Marc', 'Anne', 'Bruno'];
const timers = new Map(); // code -> [timeouts]
function schedule(code, fn, ms) {
  const t = setTimeout(() => {
    const s = sessions.get(code);
    if (s) fn(s);
  }, ms);
  if (!timers.has(code)) timers.set(code, []);
  timers.get(code).push(t);
}
function cancelTimers(code) {
  for (const t of timers.get(code) || []) clearTimeout(t);
  timers.delete(code);
}

// Bulletin plausible : chaque profil a des affinités, pour que des consensus apparaissent.
function fakeBallot(s, p) {
  const idx = s.profiles.findIndex((pr) => pr.id === p.profile);
  const weights = L.votable(s).map((c, i) => {
    let w = 1 + Math.random() * 2;
    if (i % 4 === idx % 4) w += 2;      // chaque profil a ses post-it favoris
    if (i === 0 || i === 1) w += 1.5;   // deux post-it « transverses »
    return { id: c.id, w: w * Math.random() };
  });
  return weights.sort((a, b) => b.w - a.w).slice(0, L.MAX_CHOICES).map((x) => x.id);
}

// Post-it plausibles pour la répétition (avec des quasi-doublons à regrouper).
const FAKE_POSTITS = [
  ['Relance des devis', "L'IA relance les devis non signés après 10 jours."],
  ['Relancer les devis en attente', ''],
  ['Réponse aux appels d\'offres', "L'IA pré-remplit le mémoire technique."],
  ['Tri des mails fournisseurs', ''],
  ['Saisie des commandes reçues par mail', "L'IA lit le mail et prépare la commande dans l'ERP."],
  ['Fiches produits pour le site', "L'IA rédige les fiches à partir des données fournisseur."],
  ['Compte rendu de réunion', ''],
  ['Suivi des impayés', "L'IA prépare les relances clients."],
  ['Planning des livraisons', ''],
  ['Recherche dans les catalogues fournisseurs', "Retrouver une référence en décrivant le produit."],
  ['Commandes par mail', ''],
  ['Formation des nouveaux vendeurs', "Un assistant qui répond aux questions produits."],
];

// ---------- Formation ----------
function openStream(req, res, s, onClose) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`retry: 2000\ndata: ${s.version}\n\n`);
  if (!listeners.has(s.code)) listeners.set(s.code, new Set());
  listeners.get(s.code).add(res);
  req.on('close', () => { listeners.get(s.code)?.delete(res); onClose?.(); });
}
async function qrSvg(req, res, s) {
  const svg = await QRCode.toString(`${baseUrl(req)}/${s.code}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0B3C49', light: '#00000000' } });
  return send(res, 200, svg, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' });
}
function removeSession(code) {
  sessions.delete(code);
  qDelete.run(code);
  broadcast(code, -1);
}
const formation = createFormationApi({
  sessions, commit, broadcastSoon, send, fail, newCode, baseUrl, isAdmin, qrSvg, openStream, removeSession, schedule, cancelTimers, fakeNames: FAKE_NAMES, csvRows: (rows) => csvRows(rows),
});

// ---------- Routes ----------
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;
  const body = ['POST', 'PUT', 'DELETE'].includes(method) ? await readBody(req) : {};

  if (parts[1] === 'formateur') return formation.trainer(req, res, url, parts, body);
  if (parts[1] === 'f') return formation.learner(req, res, url, parts, body);

  // ----- Administration -----
  if (parts[1] === 'admin') {
    if (!isAdmin(req, url)) return fail(res, 401, 'Clé animateur invalide');

    if (parts[2] === 'sessions' && parts.length === 3) {
      if (method === 'GET') {
        const list = [...sessions.values()].filter((s) => s.kind !== 'formation')
          .map((s) => ({ code: s.code, name: s.name, createdAt: s.createdAt, phase: s.phase, participants: s.participants.length }))
          .sort((a, b) => b.createdAt - a.createdAt);
        return send(res, 200, list);
      }
      if (method === 'POST') {
        const found = body.copyFrom && sessions.get(body.copyFrom);
        const src = found && found.kind !== 'formation' ? found : null;
        const s = L.newSession({
          code: newCode(),
          name: body.name,
          cases: src ? src.cases.filter((c) => c.source === 'prep' || body.keepProposals) : undefined,
          profiles: src ? src.profiles : undefined,
        });
        sessions.set(s.code, s);
        commit(s);
        return send(res, 201, { code: s.code });
      }
    }

    const s = sessions.get(parts[3]);
    if (parts[2] !== 's' || !s || s.kind === 'formation') return fail(res, 404, 'Séance introuvable');
    const action = parts.slice(4).join('/');

    if (method === 'GET' && action === '') return send(res, 200, L.adminState(s));

    if (method === 'DELETE' && action === '') {
      cancelTimers(s.code);
      sessions.delete(s.code);
      qDelete.run(s.code);
      broadcast(s.code, -1);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'settings') {
      if (body.name !== undefined) s.name = L.clean(body.name, 80) || s.name;
      if (Array.isArray(body.profiles) && body.profiles.length >= 1 && body.profiles.length <= 6) {
        s.profiles = body.profiles.map((p, i) => ({
          id: s.profiles[i]?.id || `p${i + 1}`,
          label: L.clean(p.label, 40) || `Profil ${i + 1}`,
          short: L.clean(p.short, 14) || L.clean(p.label, 14),
        }));
        const ids = new Set(s.profiles.map((p) => p.id));
        for (const p of s.participants) if (!ids.has(p.profile)) p.profile = s.profiles[0].id;
      }
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'phase') {
      if (!['lobby', 'ideas', 'voting', 'reveal'].includes(body.phase)) return fail(res, 400, 'Phase inconnue');
      if (body.phase === 'voting' && L.votable(s).length === 0) return fail(res, 409, 'Aucun post-it : rien à mettre au vote');
      s.phase = body.phase;
      s.revealStep = 0;
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'reveal') {
      if (s.phase !== 'reveal') return fail(res, 409, "Le vote n'est pas clos");
      const max = L.revealSteps(L.computeResults(s)).length - 1;
      const step = body.delta !== undefined ? s.revealStep + Number(body.delta) : Number(body.step);
      s.revealStep = Math.max(0, Math.min(max, Number.isFinite(step) ? step : 0));
      commit(s);
      return send(res, 200, { revealStep: s.revealStep, max });
    }

    if (method === 'POST' && action === 'cases') {
      // Création ou modification d'un cas
      const existing = body.id && s.cases.find((c) => c.id === body.id);
      if (!L.clean(body.title, 80)) return fail(res, 400, 'Titre requis');
      if (existing) {
        const updated = L.makeCase({ ...existing, ...body, id: existing.id }, existing.source);
        Object.assign(existing, updated);
      } else {
        s.cases.push(L.makeCase(body, 'prep'));
      }
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'cases/import') {
      // Une ligne par cas : « Titre | phrase | N2 »
      const lines = String(body.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
      let n = 0;
      for (const line of lines) {
        const [title, desc, lvl] = line.split('|').map((x) => x.trim());
        if (!title) continue;
        const m = /([1-4])/.exec(lvl || '');
        s.cases.push(L.makeCase({ title, desc, level: m ? Number(m[1]) : null }, 'prep'));
        n += 1;
      }
      commit(s);
      return send(res, 200, { imported: n });
    }

    if (method === 'POST' && action === 'cases/order') {
      const order = Array.isArray(body.ids) ? body.ids : [];
      s.cases.sort((a, b) => (order.indexOf(a.id) + 1 || 1e9) - (order.indexOf(b.id) + 1 || 1e9));
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'cases/merge') {
      if (!L.mergeCases(s, body.from, body.into)) return fail(res, 400, 'Fusion impossible');
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'cases/validate') {
      const c = s.cases.find((x) => x.id === body.id);
      if (!c) return fail(res, 404, 'Cas introuvable');
      if (L.isPostit(c)) c.source = 'validated';
      if (body.level !== undefined) c.level = [1, 2, 3, 4].includes(Number(body.level)) ? Number(body.level) : null;
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'DELETE' && parts[4] === 'cases' && parts[5]) {
      if (!L.removeCase(s, parts[5])) return fail(res, 404, 'Cas introuvable');
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'participants') {
      const p = L.addParticipant(s, { name: body.name, profile: body.profile, byAdmin: true });
      if (body.ballot) L.setBallot(s, p, body.ballot);
      commit(s);
      return send(res, 201, { id: p.id });
    }

    if (method === 'POST' && parts[4] === 'participants' && parts[6] === 'ballot') {
      const p = s.participants.find((x) => x.id === parts[5]);
      if (!p) return fail(res, 404, 'Participant introuvable');
      L.setBallot(s, p, body.ballot);
      if (body.profile) p.profile = s.profiles.some((x) => x.id === body.profile) ? body.profile : p.profile;
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'DELETE' && parts[4] === 'participants' && parts[5]) {
      const before = s.participants.length;
      s.participants = s.participants.filter((p) => p.id !== parts[5]);
      if (s.participants.length === before) return fail(res, 404, 'Participant introuvable');
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'reset') {
      // Rejouer la séance : on garde les cas préparés (et ceux validés si demandé), on efface le reste.
      cancelTimers(s.code);
      s.participants = [];
      s.cases = s.cases.filter((c) => c.source === 'prep' || (body.keepProposals && c.source === 'validated' && c.level));
      s.phase = 'lobby';
      s.revealStep = 0;
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'simulate') {
      const mode = body.mode;
      if (mode === 'join') {
        const count = Math.max(1, Math.min(300, Number(body.count) || 4));
        const gap = count > 30 ? 250 : 1600;
        const used = new Set(s.participants.map((p) => p.name));
        for (let i = 0; i < count; i += 1) {
          schedule(s.code, (ss) => {
            const base = FAKE_NAMES.find((n) => !used.has(n)) || `${FAKE_NAMES[i % FAKE_NAMES.length]} ${i + 1}`;
            used.add(base);
            const profile = ss.profiles[(ss.participants.filter((p) => p.fake).length) % ss.profiles.length].id;
            L.addParticipant(ss, { name: base, profile, fake: true });
            commit(ss);
          }, 400 + i * gap * (0.7 + Math.random() * 0.6));
        }
        return send(res, 200, { scheduled: count });
      }
      if (mode === 'vote') {
        const targets = s.participants.filter((p) => p.fake && !L.hasVoted(s, p));
        const gap = targets.length > 30 ? 200 : 2200;
        targets.forEach((p, i) => {
          schedule(s.code, (ss) => {
            const pp = ss.participants.find((x) => x.id === p.id);
            if (!pp || ss.phase !== 'voting') return;
            L.setBallot(ss, pp, fakeBallot(ss, pp));
            commit(ss);
          }, 600 + i * gap * (0.6 + Math.random() * 0.8));
        });
        return send(res, 200, { scheduled: targets.length });
      }
      if (mode === 'postits') {
        // Chaque simulé colle un ou deux post-it, progressivement.
        const fakes = s.participants.filter((p) => p.fake);
        const gap = fakes.length > 30 ? 150 : 1300;
        let k = L.votable(s).length;
        let n = 0;
        for (const p of fakes) {
          const count = Math.random() < 0.4 ? 2 : 1;
          for (let j = 0; j < count; j += 1) {
            const [title, desc] = FAKE_POSTITS[k % FAKE_POSTITS.length];
            k += 1;
            schedule(s.code, (ss) => {
              const pp = ss.participants.find((x) => x.id === p.id);
              if (!pp || ss.phase !== 'ideas') return;
              ss.cases.push(L.makeCase({ title, desc, authorId: pp.id, authorName: pp.name }, 'participant'));
              commit(ss);
            }, 500 + n * gap * (0.6 + Math.random() * 0.8));
            n += 1;
          }
        }
        return send(res, 200, { scheduled: n });
      }
      if (mode === 'clear') {
        cancelTimers(s.code);
        const fakeIds = new Set(s.participants.filter((p) => p.fake).map((p) => p.id));
        s.participants = s.participants.filter((p) => !p.fake);
        for (const c of s.cases.filter((x) => x.source === 'participant' && fakeIds.has(x.authorId))) L.removeCase(s, c.id);
        commit(s);
        return send(res, 200, { ok: true });
      }
      return fail(res, 400, 'Mode de simulation inconnu');
    }

    if (method === 'GET' && action === 'export.json') {
      return send(res, 200, JSON.stringify(exportData(s), null, 2), {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="atelier-${s.code}.json"`,
      });
    }
    if (method === 'GET' && (action === 'export-votes.csv' || action === 'export-synthese.csv')) {
      const csv = action === 'export-votes.csv' ? csvVotes(s) : csvSynthese(s);
      return send(res, 200, '﻿' + csv, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="atelier-${s.code}-${action.replace('export-', '')}"`,
      });
    }

    return fail(res, 404, 'Action inconnue');
  }

  // ----- Public : participant et grand écran -----
  if (parts[1] === 's' && parts[2]) {
    const s = sessions.get(parts[2].toUpperCase());
    if (!s || s.kind === 'formation') return fail(res, 404, 'Séance introuvable');
    const action = parts.slice(3).join('/');

    if (method === 'GET' && action === 'state') return send(res, 200, L.publicState(s, { light: url.searchParams.get('view') === 'phone' }));

    if (method === 'GET' && action === 'events') return openStream(req, res, s);

    if (method === 'GET' && action === 'qr.svg') return qrSvg(req, res, s);

    if (method === 'GET' && action === 'link') return send(res, 200, { url: `${baseUrl(req)}/${s.code}` });

    if (method === 'POST' && action === 'join') {
      if (!L.clean(body.name, 30)) return fail(res, 400, 'Prénom requis');
      const p = L.addParticipant(s, { name: body.name, profile: body.profile });
      commit(s);
      return send(res, 201, { id: p.id, token: p.token });
    }

    const me = participantOf(s, req);
    if (action.startsWith('me') && !me) return fail(res, 401, 'Participant inconnu');

    if (method === 'GET' && action === 'me') return send(res, 200, { id: me.id, name: me.name, profile: me.profile, ballot: me.ballot, voted: L.hasVoted(s, me) });

    if (method === 'POST' && action === 'me') {
      if (body.name !== undefined) me.name = L.clean(body.name, 30) || me.name;
      if (body.profile && s.profiles.some((x) => x.id === body.profile)) me.profile = body.profile;
      commit(s);
      return send(res, 200, { ok: true });
    }

    if (method === 'POST' && action === 'me/ballot') {
      if (s.phase !== 'voting') return fail(res, 409, 'Le vote est clos');
      L.setBallot(s, me, body.ballot);
      commit(s);
      return send(res, 200, { ballot: me.ballot, voted: L.hasVoted(s, me) });
    }

    if (method === 'POST' && action === 'me/cases') {
      if (s.phase !== 'ideas') return fail(res, 409, s.phase === 'lobby' ? "Les post-it ne sont pas encore ouverts" : 'Les post-it sont clos');
      if (!L.clean(body.title, 80)) return fail(res, 400, 'Texte requis');
      if (s.cases.filter((c) => c.authorId === me.id).length >= 100) return fail(res, 429, 'Trop de post-it');
      const c = L.makeCase({ title: body.title, desc: body.desc, authorId: me.id, authorName: me.name }, 'participant');
      s.cases.push(c);
      commit(s);
      return send(res, 201, { id: c.id });
    }

    // Un participant retire l'un de ses post-it (tant que le vote n'a pas commencé).
    if (method === 'DELETE' && parts[3] === 'me' && parts[4] === 'cases' && parts[5]) {
      if (s.phase !== 'ideas') return fail(res, 409, 'Les post-it sont clos');
      const c = s.cases.find((x) => x.id === parts[5]);
      if (!c || c.authorId !== me.id || c.source !== 'participant' || (c.merged || 1) > 1) return fail(res, 404, 'Post-it introuvable');
      L.removeCase(s, c.id);
      commit(s);
      return send(res, 200, { ok: true });
    }

    return fail(res, 404, 'Action inconnue');
  }

  if (parts[1] === 'health') return send(res, 200, { ok: true, sessions: sessions.size });
  return fail(res, 404, 'Route inconnue');
}

// ---------- Exports ----------
function exportData(s) {
  const r = L.computeResults(s);
  const caseTitle = Object.fromEntries(s.cases.map((c) => [c.id, c.title]));
  const prof = Object.fromEntries(s.profiles.map((p) => [p.id, p.label]));
  return {
    seance: { code: s.code, nom: s.name, creee_le: new Date(s.createdAt).toISOString(), exportee_le: new Date().toISOString() },
    bareme: '1er choix = 3 points, 2e = 2, 3e = 1',
    profils: s.profiles,
    cas: s.cases.map((c) => ({ ...c, niveau: c.level ? L.LEVELS[c.level].code : null })),
    participants: s.participants.map((p) => ({
      prenom: p.name, profil: prof[p.profile], simule: p.fake, saisi_par_animateur: p.byAdmin,
      choix: p.ballot.map((cid, i) => ({ rang: i + 1, cas: caseTitle[cid] })),
    })),
    resultats: r,
  };
}

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvRows = (rows) => rows.map((r) => r.map(csvCell).join(';')).join('\n') + '\n';

function csvVotes(s) {
  const caseOf = Object.fromEntries(s.cases.map((c) => [c.id, c]));
  const prof = Object.fromEntries(s.profiles.map((p) => [p.id, p.label]));
  const rows = [['Prénom', 'Profil', 'Choix 1', 'Choix 2', 'Choix 3', 'Saisi par animateur', 'Simulé']];
  for (const p of s.participants) {
    rows.push([p.name, prof[p.profile], ...[0, 1, 2].map((i) => caseOf[p.ballot[i]]?.title || ''), p.byAdmin ? 'oui' : 'non', p.fake ? 'oui' : 'non']);
  }
  return csvRows(rows);
}

function csvSynthese(s) {
  const r = L.computeResults(s);
  const caseOf = Object.fromEntries(s.cases.map((c) => [c.id, c]));
  const rows = [['Rang général', 'Cas d\'usage', 'Description', 'Niveau', 'Origine', 'Points', '1ers choix', 'Nb de votants l\'ayant retenu',
    ...r.profiles.flatMap((p) => [`Rang – ${p.label}`, `Points – ${p.label}`]), 'Consensus entre profils']];
  for (const row of [...r.ranking, ...r.unscored]) {
    const c = caseOf[row.id];
    rows.push([row.rank ?? '', c.title, c.desc, c.level ? L.LEVELS[c.level].code : 'À qualifier',
      `Post-it de ${c.authorName || 'un participant'}${(c.merged || 1) > 1 ? ` (+ ${c.merged - 1} regroupé(s))` : ''}`,
      row.points, row.firsts, row.pickedBy,
      ...r.profiles.flatMap((p) => [row.perProfile[p.id]?.rank ?? '', row.perProfile[p.id]?.points ?? 0]),
      row.consensus ? 'oui' : 'non']);
  }
  return csvRows(rows);
}

// ---------- Serveur ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET') return fail(res, 405, 'Méthode non autorisée');
    const p = url.pathname;
    if (p === '/' ) return serveFile(res, 'index.html');
    if (p === '/admin' || p === '/admin/') return serveFile(res, 'admin.html');
    if (/^\/ecran\/[A-Za-z]{4}\/?$/.test(p)) return serveFile(res, 'screen.html');
    if (p === '/formateur' || p === '/formateur/') return serveFile(res, 'formateur.html');
    if (/^\/[A-Za-z]{4}\/?$/.test(p)) return serveFile(res, sessions.get(p.slice(1, 5).toUpperCase())?.kind === 'formation' ? 'apprenant.html' : 'phone.html');
    return serveFile(res, p.slice(1));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) fail(res, 500, err.message || 'Erreur serveur');
  }
});

server.listen(PORT, () => console.log(`Atelier prêt sur http://localhost:${PORT}  (animateur : /admin)`));

// Arrêt propre (docker stop, redéploiement) : on coupe les flux SSE puis on ferme la base.
function shutdown() {
  for (const set of listeners.values()) for (const res of set) res.end();
  server.close(() => { db.close(); process.exit(0); });
  server.closeAllConnections();
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = server;
