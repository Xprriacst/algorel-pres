const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/logic');

function setup() {
  const s = L.newSession({ code: 'TEST', name: 'T' });
  for (const x of s.cases) x.source = 'participant'; // les tests de calcul portent sur des post-it
  const c = Object.fromEntries(s.cases.map((x) => [x.title, x.id]));
  return { s, c };
}

test('barème 3/2/1, rangs par profil et consensus', () => {
  const { s, c } = setup();
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  const b = L.addParticipant(s, { name: 'B', profile: 'p2' });
  const d = L.addParticipant(s, { name: 'D', profile: 'p3' });
  L.setBallot(s, a, [c['Devis assisté'], c['Assistant Excel'], c['Lecture de CCTP']]);
  L.setBallot(s, b, [c['Devis assisté'], c['Calcul de quantités'], c['Assistant Excel']]);
  L.setBallot(s, d, [c['Photo de chantier'], c['Calcul de quantités'], c['Alerte attrition client']]);
  const r = L.computeResults(s);
  const row = (t) => r.ranking.find((x) => x.title === t);
  assert.equal(row('Devis assisté').points, 6);
  assert.equal(row('Devis assisté').rank, 1);
  assert.equal(row('Calcul de quantités').points, 4);
  assert.equal(row('Assistant Excel').points, 3);
  assert.equal(row('Devis assisté').perProfile.p1.rank, 1);
  assert.equal(row('Assistant Excel').perProfile.p2.rank, 3);
  assert.ok(row('Devis assisté').consensus);
  assert.ok(row('Calcul de quantités').consensus);
  assert.ok(row('Assistant Excel').consensus);
  assert.ok(!row('Photo de chantier').consensus);
  assert.equal(r.profiles.length, 3);
  assert.equal(r.unscored.length, 2);
});

test('plusieurs personnes dans un même profil : points additionnés', () => {
  const { s, c } = setup();
  const a = L.addParticipant(s, { name: 'A', profile: 'p3' });
  const b = L.addParticipant(s, { name: 'B', profile: 'p3' });
  L.setBallot(s, a, [c['Devis assisté'], c['Alerte attrition client'], c['Lecture de CCTP']]);
  L.setBallot(s, b, [c['Assistant Excel'], c['Devis assisté'], c['Lecture de CCTP']]);
  const r = L.computeResults(s);
  const pp = (t) => r.ranking.find((x) => x.title === t).perProfile.p3;
  assert.equal(pp('Devis assisté').points, 5);
  assert.equal(pp('Devis assisté').rank, 1);
  assert.equal(pp('Assistant Excel').rank, 2);
  assert.equal(pp('Alerte attrition client').rank, 3);
  assert.equal(r.profiles[0].voters, 2);
  assert.equal(r.consensus.length, 0, 'un seul profil : pas de consensus');
});

test('égalités : même rang, départage par nombre de 1ers choix', () => {
  const { s, c } = setup();
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  const b = L.addParticipant(s, { name: 'B', profile: 'p2' });
  L.setBallot(s, a, [c['Devis assisté'], c['Assistant Excel'], c['Lecture de CCTP']]);
  L.setBallot(s, b, [c['Assistant Excel'], c['Devis assisté'], c['Lecture de CCTP']]);
  const r = L.computeResults(s);
  assert.deepEqual(r.ranking.map((x) => x.rank), [1, 1, 3]);
});

test('bulletin nettoyé : doublons, cas inconnus, plus de 3 choix', () => {
  const { s, c } = setup();
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  L.setBallot(s, a, [c['Devis assisté'], c['Devis assisté'], 'xxx', c['Assistant Excel'], c['Lecture de CCTP'], c['Photo de chantier']]);
  assert.deepEqual(a.ballot, [c['Devis assisté'], c['Assistant Excel'], c['Lecture de CCTP']]);
  assert.ok(L.hasVoted(s, a));
});

test('fusion : les votes suivent, sans doublon', () => {
  const { s, c } = setup();
  const prop = L.makeCase({ title: 'Devis auto', desc: 'x', authorName: 'A' }, 'participant');
  s.cases.push(prop);
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  const b = L.addParticipant(s, { name: 'B', profile: 'p2' });
  L.setBallot(s, a, [prop.id, c['Assistant Excel'], c['Lecture de CCTP']]);
  L.setBallot(s, b, [c['Devis assisté'], prop.id, c['Lecture de CCTP']]);
  assert.ok(L.mergeCases(s, prop.id, c['Devis assisté']));
  assert.deepEqual(a.ballot, [c['Devis assisté'], c['Assistant Excel'], c['Lecture de CCTP']]);
  assert.deepEqual(b.ballot, [c['Devis assisté'], c['Lecture de CCTP']]);
  assert.ok(!L.hasVoted(s, b), 'B doit compléter son 3e choix');
  assert.ok(!s.cases.some((x) => x.id === prop.id));
});

test('suppression d\'un cas : retiré des bulletins', () => {
  const { s, c } = setup();
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  L.setBallot(s, a, [c['Devis assisté'], c['Assistant Excel'], c['Lecture de CCTP']]);
  L.removeCase(s, c['Assistant Excel']);
  assert.deepEqual(a.ballot, [c['Devis assisté'], c['Lecture de CCTP']]);
});

test('les choix restent secrets avant la clôture', () => {
  const { s, c } = setup();
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  L.setBallot(s, a, [c['Devis assisté'], c['Assistant Excel'], c['Lecture de CCTP']]);
  s.phase = 'voting';
  const pub = JSON.stringify(L.publicState(s));
  assert.ok(!pub.includes('ballot'));
  assert.ok(!pub.includes('results'));
  assert.ok(!pub.includes(a.token));
  s.phase = 'reveal';
  assert.ok(L.publicState(s).results);
});

test('les cas préparés sont des exemples : on ne vote que sur les post-it', () => {
  const s = L.newSession({ code: 'TEST', name: 'T' });
  const a = L.addParticipant(s, { name: 'A', profile: 'p1' });
  assert.equal(L.requiredChoices(s), 0);
  L.setBallot(s, a, [s.cases[0].id]);
  assert.deepEqual(a.ballot, [], 'un exemple ne peut pas recevoir de vote');
  const p1 = L.makeCase({ title: 'Relance des devis', authorId: a.id, authorName: 'A' }, 'participant');
  const p2 = L.makeCase({ title: 'Relancer les devis', authorId: a.id, authorName: 'A' }, 'participant');
  s.cases.push(p1, p2);
  assert.equal(L.requiredChoices(s), 2);
  L.setBallot(s, a, [p2.id, s.cases[0].id, p1.id]);
  assert.deepEqual(a.ballot, [p2.id, p1.id]);
  assert.ok(L.hasVoted(s, a));
  const r = L.computeResults(s);
  assert.equal(r.ranking.length + r.unscored.length, 2, 'les exemples sont absents des résultats');
  // Regroupement de deux post-it : les votes suivent, sans doublon.
  assert.ok(L.mergeCases(s, p2.id, p1.id));
  assert.deepEqual(a.ballot, [p1.id]);
  assert.equal(s.cases.find((c) => c.id === p1.id).merged, 2);
  // Regroupement dans un exemple : l'exemple entre dans le vote.
  assert.ok(L.mergeCases(s, p1.id, s.cases[0].id));
  assert.ok(L.isPostit(s.cases[0]));
  assert.deepEqual(a.ballot, [s.cases[0].id]);
});
