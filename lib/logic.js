'use strict';
// Logique métier pure (sans I/O) : séance, bulletins, résultats.
const crypto = require('node:crypto');

const POINTS = [3, 2, 1]; // 1er choix = 3 points, 2e = 2, 3e = 1
const MAX_CHOICES = 3;

const LEVELS = {
  1: { code: 'N1', label: 'Outil du marché', detail: 'Claude, ChatGPT ou Copilot utilisés tels quels.', delay: 'Immédiat' },
  2: { code: 'N2', label: 'Assistant configuré', detail: "Un assistant nourri des documents et des règles de l'entreprise.", delay: 'Quelques jours' },
  3: { code: 'N3', label: 'Automatisation', detail: "Un flux branché sur l'ERP, la messagerie ou les exports.", delay: '1 à 3 mois' },
  4: { code: 'N4', label: 'Sur-mesure', detail: "Une application ou un modèle développé pour l'entreprise.", delay: '6 à 12 mois' },
};

const DEFAULT_PROFILES = [
  { id: 'p1', label: 'Moins de 10 salariés', short: '< 10' },
  { id: 'p2', label: '10 à 49 salariés', short: '10 – 49' },
  { id: 'p3', label: '50 à 249 salariés', short: '50 – 249' },
  { id: 'p4', label: '250 salariés et plus', short: '250 +' },
];

const DEFAULT_CASES = [
  { title: 'Lecture de CCTP', level: 1, note: 'plus si plans techniques', desc: "L'IA lit le cahier des charges, en extrait les exigences produits et pré-rédige la réponse." },
  { title: 'Devis assisté', level: 3, desc: "Le vendeur décrit le besoin, l'IA prépare le devis à partir de la base produits." },
  { title: 'Alerte attrition client', level: 3, desc: "L'IA repère les clients dont les achats baissent et alerte le commercial." },
  { title: "Prévisionnel d'appros", level: 4, desc: "L'IA anticipe les quantités à commander à partir des ventes et du stock." },
  { title: 'Calcul de quantités', level: 2, desc: "À partir des dimensions du chantier, l'IA calcule carreaux, colle et joints." },
  { title: 'Photo de chantier', level: 4, desc: "L'artisan prend une photo, l'IA identifie les produits à commander." },
  { title: 'Réponses aux clients', level: 2, desc: "L'IA prépare la réponse aux demandes courantes, le collaborateur valide." },
  { title: 'Assistant Excel', level: 1, desc: 'Le collaborateur interroge ses tableaux en langage courant, sans formule.' },
];

const id = (n = 8) => crypto.randomBytes(n).toString('base64url').slice(0, n);
const now = () => Date.now();
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function makeCase(c, source = 'prep') {
  const level = [1, 2, 3, 4].includes(Number(c.level)) ? Number(c.level) : null;
  return {
    id: c.id || id(6),
    title: clean(c.title, 80),
    desc: clean(c.desc, 220),
    level,
    note: clean(c.note, 60),
    source,
    authorId: c.authorId || null,
    authorName: c.authorName || null,
    createdAt: c.createdAt || now(),
    merged: c.merged || 1, // nombre de post-it regroupés dans celui-ci
  };
}

function newSession({ code, name, cases, profiles }) {
  return {
    code,
    name: clean(name, 80) || 'Atelier',
    createdAt: now(),
    phase: 'lobby', // lobby | ideas | voting | reveal
    revealStep: 0,
    profiles: (profiles || DEFAULT_PROFILES).map((p) => ({ ...p })),
    cases: (cases || DEFAULT_CASES).map((c) => makeCase({ ...c, id: undefined }, 'prep')),
    participants: [],
    version: 1,
  };
}

// Les cas préparés (source « prep ») ne sont que des exemples : on ne vote que sur les post-it des participants.
const isPostit = (c) => c.source !== 'prep';
const votable = (s) => s.cases.filter(isPostit);

function sanitizeBallot(s, ballot) {
  const valid = new Set(votable(s).map((c) => c.id));
  const out = [];
  for (const cid of Array.isArray(ballot) ? ballot : []) {
    if (typeof cid === 'string' && valid.has(cid) && !out.includes(cid)) out.push(cid);
    if (out.length === MAX_CHOICES) break;
  }
  return out;
}

const requiredChoices = (s) => Math.min(MAX_CHOICES, votable(s).length);
const hasVoted = (s, p) => p.ballot.length > 0 && p.ballot.length >= requiredChoices(s);

function addParticipant(s, { name, profile, fake = false, byAdmin = false }) {
  const p = {
    id: id(8),
    token: id(24),
    name: clean(name, 30) || 'Participant',
    profile: s.profiles.some((x) => x.id === profile) ? profile : s.profiles[0].id,
    ballot: [],
    joinedAt: now(),
    votedAt: null,
    fake,
    byAdmin,
  };
  s.participants.push(p);
  return p;
}

function setBallot(s, p, ballot) {
  p.ballot = sanitizeBallot(s, ballot);
  p.votedAt = hasVoted(s, p) ? now() : null;
}

// Fusionne le cas `fromId` dans `intoId` : les choix sont reportés, sans doublon.
function mergeCases(s, fromId, intoId) {
  if (fromId === intoId) return false;
  const from = s.cases.find((c) => c.id === fromId);
  const into = s.cases.find((c) => c.id === intoId);
  if (!from || !into) return false;
  for (const p of s.participants) {
    p.ballot = p.ballot.map((cid) => (cid === fromId ? intoId : cid));
  }
  // Un post-it fusionné dans un exemple fait entrer cet exemple dans le vote.
  if (!isPostit(into)) into.source = 'validated';
  into.merged = (into.merged || 1) + (from.merged || 1);
  s.cases = s.cases.filter((c) => c.id !== fromId);
  for (const p of s.participants) p.ballot = sanitizeBallot(s, p.ballot);
  for (const p of s.participants) setBallotKeepTime(s, p);
  return true;
}

function removeCase(s, caseId) {
  const before = s.cases.length;
  s.cases = s.cases.filter((c) => c.id !== caseId);
  for (const p of s.participants) {
    p.ballot = p.ballot.filter((cid) => cid !== caseId);
    setBallotKeepTime(s, p);
  }
  return s.cases.length !== before;
}

function setBallotKeepTime(s, p) {
  if (!hasVoted(s, p)) p.votedAt = null;
  else if (!p.votedAt) p.votedAt = now();
}

// ---------- Résultats ----------
// Rang « compétition » (1, 2, 2, 4) sur (points, nombre de 1ers choix).
function rankList(items, key) {
  const sorted = [...items].sort((a, b) => key(b)[0] - key(a)[0] || key(b)[1] - key(a)[1]);
  let rank = 0;
  let prev = null;
  sorted.forEach((it, i) => {
    const k = key(it);
    if (!prev || k[0] !== prev[0] || k[1] !== prev[1]) rank = i + 1;
    it._rank = rank;
    prev = k;
  });
  return sorted;
}

function computeResults(s) {
  const voters = s.participants.filter((p) => p.ballot.length > 0);
  const activeProfiles = s.profiles
    .map((pr) => ({ ...pr, voters: voters.filter((p) => p.profile === pr.id).length }))
    .filter((pr) => pr.voters > 0);

  const rows = votable(s).map((c) => ({
    id: c.id,
    title: c.title,
    level: c.level,
    source: c.source,
    points: 0,
    firsts: 0,
    pickedBy: 0,
    perProfile: Object.fromEntries(activeProfiles.map((pr) => [pr.id, { points: 0, firsts: 0, pickedBy: 0, rank: null }])),
  }));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

  for (const p of voters) {
    p.ballot.forEach((cid, i) => {
      const r = byId[cid];
      if (!r) return;
      const pts = POINTS[i] || 0;
      r.points += pts;
      r.pickedBy += 1;
      if (i === 0) r.firsts += 1;
      const pp = r.perProfile[p.profile];
      if (pp) {
        pp.points += pts;
        pp.pickedBy += 1;
        if (i === 0) pp.firsts += 1;
      }
    });
  }

  for (const pr of activeProfiles) {
    const scored = rows.filter((r) => r.perProfile[pr.id].points > 0);
    rankList(scored, (r) => [r.perProfile[pr.id].points, r.perProfile[pr.id].firsts]).forEach((r) => {
      r.perProfile[pr.id].rank = r._rank;
      delete r._rank;
    });
  }

  const scored = rankList(rows.filter((r) => r.points > 0), (r) => [r.points, r.firsts]);
  scored.forEach((r) => {
    r.rank = r._rank;
    delete r._rank;
  });
  const unscored = rows.filter((r) => r.points === 0).map((r) => ({ ...r, rank: null }));

  for (const r of [...scored, ...unscored]) {
    r.topIn = activeProfiles.filter((pr) => r.perProfile[pr.id] && r.perProfile[pr.id].rank && r.perProfile[pr.id].rank <= 3).map((pr) => pr.id);
    r.consensus = activeProfiles.length >= 2 && r.topIn.length >= 2;
  }

  return {
    voters: voters.length,
    choices: voters.reduce((n, p) => n + p.ballot.length, 0),
    maxPoints: scored.length ? scored[0].points : 0,
    profiles: activeProfiles,
    ranking: scored,
    unscored,
    consensus: scored.filter((r) => r.consensus).map((r) => r.id),
  };
}

// Étapes de la révélation : 0 = intro, 1..k = un profil chacun, k+1 = classement, k+2 = consensus.
function revealSteps(results) {
  const steps = [{ kind: 'intro' }];
  results.profiles.forEach((pr, i) => steps.push({ kind: 'profile', index: i, profileId: pr.id }));
  steps.push({ kind: 'ranking' });
  steps.push({ kind: 'consensus' });
  return steps;
}

function publicState(s, { light = false } = {}) {
  const out = {
    code: s.code,
    name: s.name,
    phase: s.phase,
    revealStep: s.revealStep,
    version: s.version,
    profiles: s.profiles,
    levels: LEVELS,
    requiredChoices: requiredChoices(s),
    cases: s.cases.map(({ id: cid, title, desc, level, note, source, authorId, authorName, createdAt, merged }) => ({ id: cid, title, desc, level, note, source, authorId, authorName, createdAt, merged: merged || 1 })),
    postitCount: votable(s).length,
    participantCount: s.participants.length,
    participants: light ? undefined : s.participants.map((p) => ({ id: p.id, name: p.name, profile: p.profile, joinedAt: p.joinedAt, voted: hasVoted(s, p), started: p.ballot.length > 0 })),
  };
  if (s.phase === 'reveal') {
    out.results = computeResults(s);
    out.steps = revealSteps(out.results);
  }
  return out;
}

function adminState(s) {
  const pub = publicState(s);
  pub.results = computeResults(s);
  pub.steps = revealSteps(pub.results);
  pub.participants = s.participants.map((p) => ({
    id: p.id, name: p.name, profile: p.profile, ballot: p.ballot, joinedAt: p.joinedAt, votedAt: p.votedAt,
    voted: hasVoted(s, p), fake: p.fake, byAdmin: p.byAdmin,
  }));
  return pub;
}

module.exports = {
  POINTS, MAX_CHOICES, LEVELS, DEFAULT_CASES, DEFAULT_PROFILES,
  id, clean, makeCase, newSession, sanitizeBallot, hasVoted, addParticipant, setBallot,
  mergeCases, removeCase, isPostit, votable, computeResults, revealSteps, publicState, adminState, requiredChoices,
};
