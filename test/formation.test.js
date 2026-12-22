'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../lib/formation');

const quiz = { type: 'quiz', tab: 'Q', title: 'Quiz', text: '? Un\n* bon\n- non\n? Deux\n- non\n* bon\n> parce que' };
const session = (modules = [quiz]) => F.newFormation({ code: 'TEST', name: 'Test', modules });
const reply = (m, p, good, at) => { const w = p.work[m.id]; const i = w.answers.length; const q = m.questions[i]; const pos = w.order[i].findIndex((o) => (o === q.correct) === good); return F.answer(m, p, q.id, pos, at); };

test('le programme par défaut est valide', () => {
  const s = F.newFormation({ code: 'TEST' });
  assert.deepEqual(s.modules.map((m) => m.type), ['quiz', 'prompt', 'quiz', 'craft', 'quiz']);
  for (const m of s.modules.filter((x) => x.type === 'quiz')) for (const q of m.questions) { assert.equal(q.options.length, 4); assert.ok(q.why); }
});

test('le format des quiz est contrôlé', () => {
  assert.throws(() => F.parseQuiz('? Sans bonne\n- a\n- b'), /bonne réponse/);
  assert.throws(() => F.parseQuiz('? Deux bonnes\n* a\n* b'), /une seule/);
  assert.throws(() => F.parseQuiz('bonjour'), /Ligne 1/);
  assert.throws(() => F.parseQuiz(''), /au moins une/);
});

test('justesse, temps et bonus de rapidité', () => {
  const s = session(); const m = s.modules[0]; const p = F.addParticipant(s, 'Ana');
  F.start(m, p, 0);
  reply(m, p, true, 3000);
  reply(m, p, false, 10000);
  const r = F.result(m, p);
  assert.deepEqual([r.good, r.total, r.ms, r.score], [1, 2, 10000, 50]);
  assert.equal(F.status(m, p).state, 'done');
  const lent = F.addParticipant(s, 'Bob');
  F.start(m, lent, 0); reply(m, lent, true, 60000); reply(m, lent, true, 120000);
  assert.equal(F.result(m, lent).score, 80);
});

test('un double clic ne répond pas à la question suivante', () => {
  const s = session(); const m = s.modules[0]; const p = F.addParticipant(s, 'Ana');
  F.start(m, p);
  const first = m.questions[0].id;
  assert.equal(F.answer(m, p, first, 0), true);
  assert.equal(F.answer(m, p, first, 1), false);
  assert.equal(p.work[m.id].answers.length, 1);
});

test('rien ne fuite avant la clôture', () => {
  const s = session([quiz, { type: 'prompt', brief: 'Consigne' }]); const [m, ex] = s.modules; const p = F.addParticipant(s, 'Ana');
  m.status = 'open'; ex.status = 'open';
  F.start(m, p); reply(m, p, true);
  F.start(ex, p).tries.push({ text: 'x', ms: 1, status: 'done', analysis: { score: 60, criteria: [], improved: 'SECRET' } });
  const mine = JSON.stringify(F.learnerState(s, p));
  assert.ok(!/"correct"|"why"|SECRET|"ok"/.test(mine));
  const screen = F.trainerState(s, () => true);
  assert.equal(screen.modules[0].results, undefined);
  assert.equal(screen.modules[0].correction, undefined);
  assert.equal(screen.ranking[0].score, 0);
  ex.status = 'closed';
  assert.ok(JSON.stringify(F.learnerState(s, p)).includes('SECRET'));
});

test('classement cumulé, évolution et ex aequo', () => {
  const s = session([quiz, quiz]); const [a, b] = s.modules;
  const ana = F.addParticipant(s, 'Ana'); const bob = F.addParticipant(s, 'Bob');
  F.start(a, ana, 0); reply(a, ana, true, 1000); reply(a, ana, true, 2000);
  F.start(a, bob, 0); reply(a, bob, false, 1000); reply(a, bob, true, 2000);
  a.status = 'closed'; a.closedAt = 1;
  assert.deepEqual(F.ranking(s).map((r) => [r.name, r.rank, r.score]), [['Ana', 1, 100], ['Bob', 2, 50]]);
  F.start(b, bob, 0); reply(b, bob, true, 1000); reply(b, bob, true, 2000);
  b.status = 'closed'; b.closedAt = 2;
  assert.deepEqual(F.rankingWithMoves(s).map((r) => [r.name, r.score, r.move]), [['Bob', 150, 1], ['Ana', 100, -1]]);
  const egal = session(); F.addParticipant(egal, 'X'); F.addParticipant(egal, 'Y');
  assert.deepEqual(F.ranking(egal).map((r) => r.rank), [1, 1]);
});
