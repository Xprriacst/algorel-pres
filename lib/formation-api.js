'use strict';
// Routes de la formation : /api/formateur/… (clé animateur) et /api/f/CODE/… (apprenants).
const F = require('./formation');
const ia = require('./ia');

module.exports = function formationApi(ctx) {
  const { sessions, commit, broadcastSoon, send, fail, newCode, baseUrl, isAdmin, qrSvg, openStream, removeSession, schedule, cancelTimers, fakeNames, csvRows } = ctx;

  // ---------- Présence : nombre d'écrans ouverts par apprenant ----------
  const presence = new Map(); // `${code}:${id}` -> nombre de flux
  const isOnline = (s) => (pid) => (presence.get(`${s.code}:${pid}`) || 0) > 0;
  function track(s, pid, delta) {
    const k = `${s.code}:${pid}`;
    presence.set(k, Math.max(0, (presence.get(k) || 0) + delta));
    // Petite attente au départ : un rechargement de page ne doit pas faire clignoter l'écran projeté.
    setTimeout(() => ping(s), delta > 0 ? 0 : 2500);
  }
  function ping(s) { s.version += 1; broadcastSoon(s.code); }

  // Une analyse interrompue par un redémarrage doit pouvoir être relancée par l'apprenant.
  for (const s of sessions.values()) {
    if (s.kind !== 'formation') continue;
    for (const p of s.participants) for (const w of Object.values(p.work)) for (const t of w.tries || []) if (t.status === 'pending') t.status = 'error';
  }

  function runAnalysis(s, m, attempt) {
    attempt.status = 'pending';
    ia.analyse(m, attempt.text).then(
      (analysis) => { attempt.status = 'done'; attempt.analysis = analysis; },
      (e) => { attempt.status = 'error'; console.error(`Analyse impossible (${s.code}) :`, e.message); },
    ).then(() => { if (sessions.get(s.code) === s) commit(s); });
  }

  // ---------- Simulation (répétition) ----------
  const PACE = Number(process.env.SIM_PACE) || 1; // < 1 : simulés plus rapides (tests)
  function simulate(s, m) {
    if (!m || m.status !== 'open') return;
    const later = (ms, fn) => schedule(s.code, (ss) => { if (ss === s && m.status === 'open' && s.modules.includes(m)) { fn(); commit(s); } }, ms * PACE);
    s.participants.filter((p) => p.fake && !p.work[m.id]).forEach((p) => {
      const skill = 0.45 + Math.random() * 0.5;
      let t = 800 + Math.random() * 4000;
      const alive = (fn) => () => { if (s.participants.includes(p)) fn(); };
      later(t, alive(() => F.start(m, p)));
      if (m.type === 'quiz') {
        m.questions.forEach((q, i) => {
          t += 2500 + Math.random() * 5500;
          later(t, alive(() => {
            const w = p.work[m.id];
            if (!w || w.answers.length !== i) return;
            const good = w.order[i].indexOf(q.correct);
            F.answer(m, p, q.id, Math.random() < skill ? good : (good + 1) % q.options.length);
          }));
        });
      } else {
        later(t + 9000 + Math.random() * 14000, alive(() => {
          const w = p.work[m.id];
          if (!w) return;
          const raw = { criteria: {}, strength: 'La demande est formulée clairement.', advice: 'Précisez le format attendu et la longueur.', improved: 'Exemple simulé pour la répétition : aucune analyse réelle.' };
          for (const c of F.CRITERIA[m.type]) raw.criteria[c.key] = { score: Math.round(20 * Math.min(1, skill * (0.7 + Math.random() * 0.5))), comment: 'Commentaire simulé pour la répétition.' };
          w.tries.push({ text: `Prompt simulé pour la répétition.\n\n${m.brief}`, at: Date.now(), ms: Date.now() - w.startedAt, status: 'done', analysis: ia.normalise(m, raw) });
        }));
      }
    });
  }

  // ---------- Formateur ----------
  async function trainer(req, res, url, parts, body) {
    if (!isAdmin(req, url)) return fail(res, 401, 'Clé animateur invalide');
    const method = req.method;
    if (parts[2] === 'sessions') {
      if (method === 'GET') {
        return send(res, 200, [...sessions.values()].filter((s) => s.kind === 'formation')
          .map((s) => ({ code: s.code, name: s.name, createdAt: s.createdAt, participants: s.participants.length })).sort((a, b) => b.createdAt - a.createdAt));
      }
      if (method === 'POST') {
        const src = sessions.get(body.copyFrom);
        const s = F.newFormation({ code: newCode(), name: body.name, modules: src?.kind === 'formation' ? src.modules : undefined });
        sessions.set(s.code, s);
        commit(s);
        return send(res, 201, { code: s.code });
      }
    }
    const s = sessions.get(parts[3]);
    if (parts[2] !== 's' || s?.kind !== 'formation') return fail(res, 404, 'Formation introuvable');
    const action = parts[4] || '';
    const ok = () => { commit(s); return send(res, 200, { ok: true }); };

    if (method === 'GET') {
      if (!action) return send(res, 200, { ...F.trainerState(s, isOnline(s)), url: `${baseUrl(req)}/${s.code}`, aiReady: ia.ready });
      if (action === 'content') return send(res, 200, s.modules.map((m) => ({ id: m.id, type: m.type, tab: m.tab, title: m.title, intro: m.intro, brief: m.brief, text: m.text, locked: s.participants.some((p) => p.work[m.id]) })));
      if (action === 'export.csv') return send(res, 200, `\uFEFF${csvRows(exportRows(s))}`, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="formation-${s.code}.csv"` });
    }

    if (method === 'DELETE' && !action) { cancelTimers(s.code); removeSession(s.code); return send(res, 200, { ok: true }); }
    if (method === 'DELETE' && action === 'participants') {
      s.participants = s.participants.filter((p) => p.id !== parts[5]);
      return ok();
    }
    if (method === 'POST' && action === 'name') { s.name = F.line(body.name, 80) || s.name; return ok(); }
    if (method === 'POST' && action === 'reset') {
      cancelTimers(s.code);
      if (body.people) s.participants = []; else for (const p of s.participants) p.work = {};
      for (const m of s.modules) Object.assign(m, { status: 'draft', openedAt: null, closedAt: null });
      s.current = null;
      return ok();
    }
    if (method === 'POST' && action === 'simulate') {
      if (body.clear) { s.participants = s.participants.filter((p) => !p.fake); return ok(); }
      const free = fakeNames.filter((n) => !F.byName(s, n)).slice(0, Math.max(1, Math.min(20, Number(body.count) || 8)));
      free.forEach((n, i) => schedule(s.code, (ss) => {
        if (F.byName(ss, n)) return;
        F.addParticipant(ss, n, true);
        commit(ss);
        ss.modules.filter((m) => m.status === 'open').forEach((m) => simulate(ss, m));
      }, (300 + i * 900) * PACE));
      return send(res, 200, { scheduled: free.length });
    }

    if (action === 'modules') {
      const m = F.moduleOf(s, parts[5]);
      if (method === 'POST' && !parts[5]) {
        try { s.modules.push(F.makeModule(body)); } catch (e) { return fail(res, 400, e.message); }
        return ok();
      }
      if (!m) return fail(res, 404, 'Module introuvable');
      const started = s.participants.some((p) => p.work[m.id]);
      if (method === 'DELETE') {
        if (started) return fail(res, 409, 'Ce module contient déjà des réponses.');
        s.modules = s.modules.filter((x) => x !== m);
        if (s.current === m.id) s.current = null;
        return ok();
      }
      const op = parts[6];
      if (method === 'POST' && !op) {
        if (started) return fail(res, 409, 'Ce module contient déjà des réponses : remettez les résultats à zéro pour le modifier.');
        try { s.modules[s.modules.indexOf(m)] = F.makeModule({ ...body, type: m.type }, m); } catch (e) { return fail(res, 400, e.message); }
        return ok();
      }
      if (method === 'POST' && op === 'move') {
        const i = s.modules.indexOf(m);
        const j = i + (body.delta > 0 ? 1 : -1);
        if (s.modules[j]) [s.modules[i], s.modules[j]] = [s.modules[j], s.modules[i]];
        return ok();
      }
      if (method === 'POST' && op === 'open') {
        if (m.type !== 'quiz' && !ia.ready) return fail(res, 409, "L'analyse des prompts n'est pas configurée : ajoutez ANTHROPIC_API_KEY sur le serveur.");
        m.status = 'open';
        m.openedAt = m.openedAt || Date.now();
        s.current = m.id;
        simulate(s, m);
        return ok();
      }
      if (method === 'POST' && op === 'close') { m.status = 'closed'; m.closedAt = Date.now(); return ok(); }
    }
    return fail(res, 404, 'Action inconnue');
  }

  function exportRows(s) {
    const rows = [['Rang', 'Prénom', 'Total', ...s.modules.flatMap((m) => [`${m.tab} – note /100`, `${m.tab} – ${m.type === 'quiz' ? 'bonnes réponses' : 'essais'}`, `${m.tab} – temps (s)`]), 'Simulé']];
    for (const r of F.ranking(s)) {
      const p = s.participants.find((x) => x.id === r.id);
      rows.push([r.rank, p.name, r.score, ...s.modules.flatMap((m) => {
        const x = F.result(m, p);
        return x ? [x.score, m.type === 'quiz' ? x.good : x.tries, Math.round(x.ms / 1000)] : ['', '', ''];
      }), p.fake ? 'oui' : 'non']);
    }
    return rows;
  }

  // ---------- Apprenant ----------
  async function learner(req, res, url, parts, body) {
    const s = sessions.get((parts[2] || '').toUpperCase());
    if (s?.kind !== 'formation') return fail(res, 404, 'Formation introuvable');
    const action = parts[3];
    const method = req.method;

    if (method === 'GET' && action === 'events') {
      const pid = url.searchParams.get('p');
      const known = s.participants.some((p) => p.id === pid);
      openStream(req, res, s, known ? () => track(s, pid, -1) : undefined);
      if (known) track(s, pid, 1);
      return undefined;
    }
    if (method === 'GET' && action === 'qr.svg') return qrSvg(req, res, s);
    if (method === 'GET' && action === 'info') return send(res, 200, { name: s.name });

    if (method === 'POST' && action === 'join') {
      const name = F.line(body.name, 30);
      if (!name) return fail(res, 400, 'Prénom requis');
      const same = F.byName(s, name);
      if (same) {
        if (same.fake || isOnline(s)(same.id)) return fail(res, 409, "Ce prénom est déjà pris : ajoutez l'initiale de votre nom.");
        if (!body.resume) return send(res, 200, { resumable: true });
        return send(res, 200, { id: same.id, token: same.token });
      }
      if (s.participants.length >= 300) return fail(res, 429, 'La session est complète.');
      const p = F.addParticipant(s, name);
      commit(s);
      return send(res, 201, { id: p.id, token: p.token });
    }

    const me = s.participants.find((p) => p.token === req.headers['x-token']);
    if (!me) return fail(res, 401, 'Participant inconnu');
    if (method === 'GET' && action === 'me') return send(res, 200, F.learnerState(s, me));

    if (method === 'POST' && action === 'm') {
      const m = F.moduleOf(s, parts[4]);
      if (!m) return fail(res, 404, 'Module introuvable');
      if (m.status !== 'open') return fail(res, 409, 'Ce module est clos.');
      const reply = () => { commit(s); return send(res, 200, F.learnerState(s, me)); };
      if (parts[5] === 'start') { F.start(m, me); return reply(); }
      if (parts[5] === 'answer' && m.type === 'quiz') { F.answer(m, me, body.question, Number(body.position)); return reply(); }
      if (parts[5] === 'submit' && m.type !== 'quiz') {
        const w = F.start(m, me);
        const last = w.tries[w.tries.length - 1];
        if (last?.status === 'pending') return fail(res, 409, 'Une analyse est déjà en cours.');
        const fields = m.type === 'craft' ? Object.fromEntries(F.CRITERIA.craft.map((c) => [c.key, F.block(body.fields?.[c.key], 1200)])) : undefined;
        const text = fields ? F.CRITERIA.craft.map((c) => `${c.label.toUpperCase()} : ${fields[c.key] || '(vide)'}`).join('\n') : F.block(body.text, 4000);
        if ((fields ? Object.values(fields).join('') : text).length < 10) return fail(res, 400, 'Rédigez votre prompt avant de l’envoyer.');
        // Un essai dont l'analyse a échoué ne compte pas.
        if (last?.status === 'error') w.tries.pop();
        if (w.tries.length >= F.MAX_TRIES) return fail(res, 409, `${F.MAX_TRIES} essais maximum.`);
        const now = Date.now();
        const attempt = { text, fields, at: now, ms: now - w.startedAt, status: 'pending' };
        w.tries.push(attempt);
        runAnalysis(s, m, attempt);
        return reply();
      }
    }
    return fail(res, 404, 'Action inconnue');
  }

  return { trainer, learner };
};
