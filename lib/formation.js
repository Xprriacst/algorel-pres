'use strict';
// Logique métier de la formation (sans I/O) : modules, quiz chronométrés, exercices de prompt, classement.
const crypto = require('node:crypto');
const DEFAULT = require('./formation-defaut');

const TYPES = ['quiz', 'prompt', 'craft'];
const FAST_MS = 5_000;   // réponse en 5 s ou moins : bonus de rapidité entier
const SLOW_MS = 45_000;  // au-delà de 45 s : plus de bonus
const MAX_TRIES = 3;

const CRITERIA = {
  prompt: [
    { key: 'objectif', label: 'Objectif', hint: 'La tâche demandée est claire et unique.' },
    { key: 'contexte', label: 'Contexte', hint: 'La situation et le destinataire sont décrits.' },
    { key: 'precision', label: 'Précision', hint: 'Les informations utiles sont fournies, sans flou.' },
    { key: 'format', label: 'Format', hint: 'Longueur, structure et ton attendus.' },
    { key: 'fiabilite', label: 'Fiabilité', hint: "Garde-fous : ne rien inventer, signaler ce qui manque." },
  ],
  craft: [
    { key: 'contexte', letter: 'C', label: 'Contexte', hint: 'La situation, la cible, les sources' },
    { key: 'role', letter: 'R', label: 'Rôle', hint: "L'expertise que l'IA doit adopter" },
    { key: 'action', letter: 'A', label: 'Action', hint: "Ce que l'IA doit faire, précisément" },
    { key: 'format', letter: 'F', label: 'Format', hint: 'Longueur, structure, contraintes' },
    { key: 'ton', letter: 'T', label: 'Ton', hint: 'Le registre et le style attendus' },
  ],
};

const id = (n = 8) => crypto.randomBytes(n).toString('hex').slice(0, n);
const line = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const block = (s, max) => String(s ?? '').replace(/\r/g, '').trim().slice(0, max);

// ---------- Contenu ----------
function parseQuiz(text) {
  const questions = [];
  let q = null;
  String(text || '').split('\n').forEach((raw, i) => {
    const l = raw.trim();
    if (!l) return;
    const mark = l[0];
    const value = line(l.slice(1), 300);
    if (mark === '?') { q = { id: id(6), q: value, options: [], correct: -1, why: '', line: i + 1 }; questions.push(q); return; }
    if (!q) throw new Error(`Ligne ${i + 1} : commencez par une question (« ? »).`);
    if (mark === '*') {
      if (q.correct !== -1) throw new Error(`Question « ${q.q} » : une seule bonne réponse (« * »).`);
      q.correct = q.options.length;
      q.options.push(value);
    } else if (mark === '-') q.options.push(value);
    else if (mark === '>') q.why = value;
    else throw new Error(`Ligne ${i + 1} : elle doit commencer par « ? », « * », « - » ou « > ».`);
  });
  if (!questions.length) throw new Error('Ajoutez au moins une question.');
  for (const x of questions) {
    if (x.correct === -1) throw new Error(`Question « ${x.q} » : indiquez la bonne réponse avec « * ».`);
    if (x.options.length < 2 || x.options.length > 6) throw new Error(`Question « ${x.q} » : entre 2 et 6 réponses.`);
    if (x.options.some((o) => !o)) throw new Error(`Question « ${x.q} » : une réponse est vide.`);
    delete x.line;
  }
  return questions;
}

function makeModule(m, existing = {}) {
  const type = TYPES.includes(m.type) ? m.type : 'quiz';
  const out = {
    id: existing.id || id(6),
    type,
    tab: line(m.tab, 18) || (type === 'quiz' ? 'Quiz' : 'Exercice'),
    title: line(m.title, 80) || 'Sans titre',
    intro: line(m.intro, 240),
    status: existing.status || 'draft', // draft | open | closed
    openedAt: existing.openedAt || null,
    closedAt: existing.closedAt || null,
  };
  if (type === 'quiz') { out.text = block(m.text, 20000); out.questions = parseQuiz(out.text); }
  else {
    out.brief = block(m.brief, 1200);
    if (!out.brief) throw new Error("Rédigez la consigne de l'exercice.");
  }
  return out;
}

function newFormation({ code, name, modules }) {
  return {
    kind: 'formation', code, name: line(name, 80) || 'Formation IA', createdAt: Date.now(),
    modules: (modules || DEFAULT).map((m) => makeModule(m)),
    current: null, participants: [], version: 1,
  };
}

const moduleOf = (s, mid) => s.modules.find((m) => m.id === mid);
const nameKey = (n) => line(n, 30).toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const byName = (s, name) => s.participants.find((p) => nameKey(p.name) === nameKey(name));

function addParticipant(s, name, fake = false) {
  const p = { id: id(8), token: crypto.randomBytes(18).toString('base64url'), name: line(name, 30), joinedAt: Date.now(), fake, work: {} };
  s.participants.push(p);
  return p;
}

// ---------- Déroulé d'un module ----------
function shuffle(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function start(m, p, now = Date.now()) {
  if (p.work[m.id]) return p.work[m.id];
  const w = { startedAt: now, finishedAt: null };
  if (m.type === 'quiz') Object.assign(w, { order: m.questions.map((q) => shuffle(q.options.length)), askedAt: now, answers: [] });
  else w.tries = [];
  p.work[m.id] = w;
  return w;
}

// `position` = place de la réponse telle qu'affichée à cet apprenant (l'ordre est mélangé pour chacun).
function answer(m, p, questionId, position, now = Date.now()) {
  const w = p.work[m.id];
  const i = w ? w.answers.length : -1;
  const q = m.questions[i];
  if (!q || q.id !== questionId) return false; // double clic ou question déjà traitée
  const choice = w.order[i][position];
  if (choice === undefined) return false;
  w.answers.push({ choice, ok: choice === q.correct, ms: Math.max(0, now - w.askedAt) });
  w.askedAt = now;
  if (w.answers.length === m.questions.length) w.finishedAt = now;
  return true;
}

const speed = (ms) => Math.max(0, Math.min(1, (SLOW_MS - ms) / (SLOW_MS - FAST_MS)));

// Chaque module est noté sur 100. Quiz : 80 % justesse, 20 % rapidité (bonnes réponses seulement).
function result(m, p) {
  const w = p.work[m.id];
  if (!w) return null;
  if (m.type === 'quiz') {
    const good = w.answers.filter((a) => a.ok);
    const share = 100 / m.questions.length;
    return {
      good: good.length, total: m.questions.length, marks: m.questions.map((_, i) => (w.answers[i] ? w.answers[i].ok : null)),
      ms: w.answers.reduce((t, a) => t + a.ms, 0),
      score: Math.round(good.reduce((t, a) => t + share * (0.8 + 0.2 * speed(a.ms)), 0)),
    };
  }
  const best = bestTry(w);
  return best && { score: best.analysis.score, ms: best.ms, criteria: best.analysis.criteria.map((c) => c.score), tries: w.tries.length };
}

function bestTry(w) {
  return (w?.tries || []).filter((t) => t.status === 'done').reduce((b, t) => (!b || t.analysis.score > b.analysis.score ? t : b), null);
}

function status(m, p) {
  const w = p.work[m.id];
  if (!w) return { state: 'idle' };
  if (m.type === 'quiz') return { state: w.finishedAt ? 'done' : 'doing', step: w.answers.length, total: m.questions.length, ms: result(m, p).ms };
  const last = w.tries[w.tries.length - 1];
  if (last?.status === 'pending') return { state: 'analysing' };
  if (bestTry(w)) return { state: 'done', ms: bestTry(w).ms, tries: w.tries.length };
  return { state: last?.status === 'error' ? 'error' : 'doing' };
}

function rank(rows) {
  rows.sort((a, b) => b.score - a.score || a.ms - b.ms);
  rows.forEach((r, i) => { const prev = rows[i - 1]; r.rank = prev && prev.score === r.score && prev.ms === r.ms ? prev.rank : i + 1; });
  return rows;
}

const moduleResults = (s, m) => rank(s.participants.map((p) => ({ id: p.id, name: p.name, ...result(m, p) })).filter((r) => r.score !== undefined));

// Classement de la session : somme des notes des modules clos (ceux en cours restent secrets).
function ranking(s, exceptId = null) {
  const closed = s.modules.filter((m) => m.status === 'closed' && m.id !== exceptId);
  return rank(s.participants.map((p) => {
    const perModule = {};
    let score = 0; let ms = 0;
    for (const m of closed) { const r = result(m, p); perModule[m.id] = r ? r.score : null; if (r) { score += r.score; ms += r.ms; } }
    return { id: p.id, name: p.name, score, ms, perModule };
  }));
}

// Classement affiché après un module, avec l'évolution depuis le précédent.
function rankingWithMoves(s) {
  const now = ranking(s);
  const closed = s.modules.filter((m) => m.status === 'closed').sort((a, b) => b.closedAt - a.closedAt);
  if (closed.length < 2) return now.map((r) => ({ ...r, move: 0 }));
  const before = new Map(ranking(s, closed[0].id).map((r) => [r.id, r.rank]));
  return now.map((r) => ({ ...r, move: before.get(r.id) - r.rank }));
}

// ---------- Vues ----------
const correction = (m, s) => m.questions.map((q, i) => {
  const all = s.participants.map((p) => p.work[m.id]?.answers[i]).filter(Boolean);
  return { q: q.q, options: q.options, correct: q.correct, why: q.why, counts: q.options.map((_, o) => all.filter((a) => a.choice === o).length), answered: all.length };
});

// Écran projeté : aucune note ni bonne réponse tant que le module n'est pas clos.
function trainerState(s, isOnline) {
  return {
    code: s.code, name: s.name, current: s.current, criteria: CRITERIA,
    people: s.participants.map((p) => ({ id: p.id, name: p.name, fake: p.fake, online: p.fake || isOnline(p.id) })),
    modules: s.modules.map((m) => {
      const closed = m.status === 'closed';
      return {
        id: m.id, type: m.type, tab: m.tab, title: m.title, intro: m.intro, brief: m.brief, count: m.questions?.length,
        status: m.status, openedAt: m.openedAt,
        progress: Object.fromEntries(s.participants.map((p) => [p.id, status(m, p)])),
        results: closed ? moduleResults(s, m) : undefined,
        correction: closed && m.type === 'quiz' ? correction(m, s) : undefined,
        works: closed && m.type !== 'quiz' ? Object.fromEntries(s.participants.map((p) => [p.id, bestTry(p.work[m.id])]).filter(([, t]) => t)) : undefined,
      };
    }),
    ranking: rankingWithMoves(s),
  };
}

function learnerState(s, p) {
  const table = ranking(s);
  const mine = table.find((r) => r.id === p.id);
  const anyClosed = s.modules.some((m) => m.status === 'closed');
  return {
    code: s.code, name: s.name, current: s.current, criteria: CRITERIA, maxTries: MAX_TRIES,
    me: { id: p.id, name: p.name, rank: anyClosed ? mine.rank : null, score: mine.score, of: table.length },
    modules: s.modules.map((m) => {
      const w = p.work[m.id];
      const closed = m.status === 'closed';
      const out = { id: m.id, type: m.type, tab: m.tab, title: m.title, intro: m.intro, status: m.status, count: m.questions?.length, state: status(m, p).state };
      if (m.status !== 'draft') out.brief = m.brief;
      if (m.type === 'quiz') {
        const i = w ? w.answers.length : -1;
        const q = m.questions[i];
        if (m.status === 'open' && q) out.question = { id: q.id, index: i, q: q.q, options: w.order[i].map((o) => q.options[o]) };
        if (closed) out.correction = m.questions.map((x, k) => ({ q: x.q, options: x.options, correct: x.correct, why: x.why, choice: w?.answers[k]?.choice ?? null }));
      } else if (w) {
        // La version améliorée n'est montrée qu'à la clôture : sinon il suffirait de la recopier.
        out.tries = w.tries.map((t) => ({ ...t, analysis: t.analysis && { ...t.analysis, improved: closed ? t.analysis.improved : undefined } }));
      }
      if (closed) {
        const rows = moduleResults(s, m);
        const r = rows.find((x) => x.id === p.id);
        out.result = r ? { ...r, of: rows.length } : null;
      }
      return out;
    }),
  };
}

module.exports = { TYPES, CRITERIA, MAX_TRIES, parseQuiz, makeModule, newFormation, moduleOf, byName, addParticipant, start, answer, result, bestTry, status, moduleResults, ranking, rankingWithMoves, trainerState, learnerState, line, block };
