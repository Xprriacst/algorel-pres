(() => {
  const { api, live, esc, toast, codeFromPath } = App;
  const $ = (s) => document.querySelector(s);
  const code = codeFromPath();
  const STORE = `formation:${code}`;
  let auth = null;
  let S = null;
  let tab = null;
  let seenCurrent = null;   // dernier module lancé par le formateur, pour y basculer une seule fois
  let editing = false;      // nouvel essai en cours de rédaction
  let busy = false;
  let liveOn = false;
  let shownAt = 0; let shownQuestion = null;

  try { auth = JSON.parse(localStorage.getItem(STORE)); } catch { /* stockage indisponible */ }
  const save = (a) => { auth = a; try { a ? localStorage.setItem(STORE, JSON.stringify(a)) : localStorage.removeItem(STORE); } catch { /* idem */ } };
  const draftKey = (mid) => `${STORE}:${auth.id}:${mid}`;
  const draft = {
    get(mid) { try { return JSON.parse(localStorage.getItem(draftKey(mid))) || {}; } catch { return {}; } },
    set(mid, v) { try { localStorage.setItem(draftKey(mid), JSON.stringify(v)); } catch { /* idem */ } },
  };
  const F = (path, opts = {}) => api(`/f/${code}${path}`, { ...opts, token: auth?.token });
  const time = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`; };
  const nth = (n) => (n === 1 ? '1er' : `${n}e`);

  // ---------- Connexion ----------
  async function boot() {
    if (auth) {
      try { await refresh(); connect(); return; } catch (e) {
        if (e.status !== 401) { connect(); return; } // réseau : la connexion temps réel réessaiera
        save(null);
      }
    }
    showJoin();
  }
  async function showJoin() {
    $('#app').hidden = true;
    $('#join').hidden = false;
    try { $('#join-title').textContent = (await api(`/f/${code}/info`)).name; } catch (e) { $('#join-title').textContent = e.status === 404 ? 'Formation introuvable' : 'Formation IA'; }
  }
  function connect() {
    if (liveOn) return;
    liveOn = true;
    live(code, async () => {
      try { await refresh(); } catch (e) {
        if (e.status === 401 || e.status === 404) { save(null); location.reload(); }
        throw e;
      }
    }, { events: `/api/f/${code}/events?p=${auth.id}`, onStatus: (ok) => $('#conn').classList.toggle('off', !ok) });
  }
  $('#join-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = $('#join-name').value;
    $('#join-err').textContent = '';
    try {
      let r = await api(`/f/${code}/join`, { method: 'POST', body: { name } });
      if (r.resumable) {
        if (!confirm(`${name.trim()} participe déjà à cette formation. Est-ce bien vous ? Vous retrouverez vos résultats.`)) { $('#join-err').textContent = "Ajoutez l'initiale de votre nom pour vous distinguer."; return; }
        r = await api(`/f/${code}/join`, { method: 'POST', body: { name, resume: true } });
      }
      save({ id: r.id, token: r.token });
      await refresh();
      connect();
    } catch (e) { $('#join-err').textContent = e.message; }
  });

  // ---------- Données ----------
  async function refresh() { apply(await F('/me')); }
  function apply(state) {
    S = state;
    $('#join').hidden = true;
    $('#app').hidden = false;
    if (S.current && S.current !== seenCurrent) { seenCurrent = S.current; tab = S.current; editing = false; window.scrollTo(0, 0); }
    render();
  }
  async function send(path, body) {
    if (busy) return false;
    busy = true;
    try { apply(await F(path, { method: 'POST', body: body || {} })); return true; } catch (e) {
      toast(e.message === 'Failed to fetch' ? 'Connexion interrompue, réessayez.' : e.message);
      $('#view')._html = null;
      refresh().catch(() => {});
      return false;
    } finally { busy = false; }
  }

  // ---------- Rendu ----------
  function render() {
    document.title = S.name;
    $('#who').textContent = S.me.name;
    $('#rank').textContent = S.me.rank ? `${nth(S.me.rank)} sur ${S.me.of} · ${S.me.score} pts` : '';
    const m = S.modules.find((x) => x.id === tab && x.status !== 'draft') || null;
    if (!m) tab = null;
    $('#tabs').innerHTML = S.modules.map((x) => `<button type="button" data-tab="${x.id}" class="${x.id === tab ? 'on' : ''}"${x.status === 'draft' ? ' disabled' : ''}>${esc(x.tab)}${x.status === 'open' && x.state !== 'done' ? '<i title="En cours"></i>' : ''}</button>`).join('');
    const on = $('#tabs .on');
    if (on) $('#tabs').scrollLeft = on.offsetLeft - $('#tabs').offsetLeft - 60;
    const html = !m ? `<h1 class="serif">Bienvenue, ${esc(S.me.name)}</h1><p class="lead">Vous êtes connecté. Le premier module s’ouvrira ici dès que votre formateur le lancera.</p>`
      : m.type === 'quiz' ? quiz(m) : exercise(m);
    // Ne redessine que si le contenu change : la saisie en cours et le focus sont préservés.
    if ($('#view')._html === html) return;
    $('#view')._html = html;
    $('#view').innerHTML = html;
    if (m && $('#work')) fill(m);
    if (m?.question && shownQuestion !== m.question.id) { shownQuestion = m.question.id; shownAt = Date.now(); }
    clock();
  }

  function quiz(m) {
    const title = `<h1 class="serif">${esc(m.title)}</h1>`;
    if (m.status === 'closed') {
      const r = m.result;
      return `${title}${r ? `<div class="card"><p class="note">${r.score}<small> / 100</small></p><p>${r.good} bonne${r.good > 1 ? 's' : ''} réponse${r.good > 1 ? 's' : ''} sur ${r.total} en ${time(r.ms)}, ${nth(r.rank)} sur ${r.of}</p></div>` : '<p class="lead">Ce quiz est terminé. Vous n’y avez pas répondu.</p>'}
        <h2>Correction</h2><ol class="corr">${m.correction.map((c) => `<li><p class="q">${esc(c.q)}</p>${c.choice !== null && c.choice !== c.correct ? `<p class="n">✗ Votre réponse : ${esc(c.options[c.choice])}</p>` : ''}<p class="y">✓ ${esc(c.options[c.correct])}</p><p class="w">${esc(c.why)}</p></li>`).join('')}</ol>`;
    }
    if (m.state === 'done') return `${title}<p class="lead">Vos réponses sont enregistrées. Les notes s’afficheront à l’écran quand votre formateur terminera le quiz.</p>`;
    if (!m.question) return `${title}<p class="lead">${esc(m.intro)}</p><p class="lead">${m.count} questions. Le chronomètre démarre dès la première, et une réponse envoyée ne peut plus être modifiée.</p><button class="btn btn-primary block" data-start>Commencer</button>`;
    const q = m.question;
    return `<div class="seg" aria-hidden="true">${Array.from({ length: m.count }, (_, i) => `<i class="${i <= q.index ? 'f' : ''}"></i>`).join('')}</div>
      <p class="qmeta"><span>Question ${q.index + 1} sur ${m.count}</span><span id="clock"></span></p><h1 class="serif">${esc(q.q)}</h1>
      <div class="opts" data-question="${q.id}">${q.options.map((o, i) => `<button type="button" data-pos="${i}">${esc(o)}</button>`).join('')}</div>`;
  }

  function exercise(m) {
    const tries = m.tries || [];
    const last = tries[tries.length - 1];
    const closed = m.status === 'closed';
    const head = `<h1 class="serif">${esc(m.title)}</h1>`;
    const brief = `<p class="brief">${esc(m.brief)}</p>`;
    if (!closed && !m.tries) return `${head}<p class="lead">${esc(m.intro)}</p>${brief}<button class="btn btn-primary block" data-start>Commencer</button>`;
    if (last?.status === 'pending') return `${head}${brief}<div class="card wait"><span class="spin"></span><p>Analyse de votre prompt en cours, quelques secondes.</p></div>`;
    const done = tries.filter((t) => t.status === 'done');
    const best = done.reduce((b, t) => (!b || t.analysis.score > b.analysis.score ? t : b), null);
    if (closed) {
      if (!best) return `${head}${brief}<p class="lead">Cet exercice est terminé. Vous n’avez pas de prompt analysé.</p>`;
      return `${head}${brief}${analysis(best, m.result ? `Votre meilleur essai, ${nth(m.result.rank)} sur ${m.result.of}` : 'Votre meilleur essai')}<h2>Version améliorée proposée par l’IA</h2><p class="prompt-text">${esc(best.analysis.improved)}</p>`;
    }
    if (last?.status === 'done' && !editing) {
      const left = S.maxTries - tries.length;
      return `${head}${analysis(last, `Essai ${tries.length} sur ${S.maxTries}${done.length > 1 ? `, meilleure note : ${best.analysis.score}` : ''}`)}
        ${left > 0 ? '<button class="btn btn-primary block" data-retry>Améliorer mon prompt</button><p class="fine">Seule votre meilleure note est retenue.</p>' : '<p class="fine">Vous avez utilisé tous vos essais. Votre meilleure note est retenue.</p>'}`;
    }
    const fields = m.type === 'craft'
      ? S.criteria.craft.map((c) => `<div class="fld"><label for="w-${c.key}"><b>${c.letter}</b>${esc(c.label)}<small>${esc(c.hint)}</small></label><textarea id="w-${c.key}" name="${c.key}" rows="2" maxlength="1200"></textarea></div>`).join('')
      : '<div class="fld"><label for="w-text">Votre prompt</label><textarea id="w-text" name="text" rows="10" maxlength="4000"></textarea></div>';
    return `${head}${brief}${last?.status === 'error' ? '<p class="err">L’analyse n’a pas abouti. Votre texte est conservé : renvoyez-le, cet essai ne compte pas.</p>' : ''}
      ${last?.status === 'done' ? `<div class="card"><p><b>Conseil précédent :</b> ${esc(last.analysis.advice)}</p></div>` : ''}
      <form id="work">${fields}<button class="btn btn-primary block">Faire analyser mon prompt</button><p class="fine">Votre prompt est transmis à un service d’IA pour l’analyse. N’y mettez aucune donnée confidentielle ni personnelle.</p></form>`;
  }

  const analysis = (t, legend) => `<div class="card"><p class="note">${t.analysis.score}<small> / 100</small></p><p>${esc(legend)}</p></div>
    <ul class="crit">${t.analysis.criteria.map((c) => `<li><span class="cl">${c.letter ? `<b>${c.letter}</b>` : ''}${esc(c.label)}</span><span class="cs">${c.score}<small>/20</small></span><span class="cbar"><i style="width:${c.score * 5}%"></i></span><p>${esc(c.comment)}</p></li>`).join('')}</ul>
    <h2>Point fort</h2><p>${esc(t.analysis.strength)}</p><h2>À améliorer en priorité</h2><p>${esc(t.analysis.advice)}</p>
    <h2>Votre prompt</h2><p class="prompt-text" style="margin-bottom:22px">${esc(t.text)}</p>`;

  // Reprend le brouillon, ou à défaut le dernier essai (reprise sur un autre appareil).
  function fill(m) {
    const last = m.tries?.[m.tries.length - 1];
    const saved = { ...(last ? last.fields || { text: last.text } : {}), ...draft.get(m.id) };
    for (const el of $('#work').querySelectorAll('textarea')) el.value = saved[el.name] || '';
  }
  const clock = () => { const el = $('#clock'); if (el) el.textContent = time(Date.now() - shownAt); };
  setInterval(clock, 1000);

  // ---------- Actions ----------
  $('#tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b && !b.disabled) { tab = b.dataset.tab; editing = false; render(); window.scrollTo(0, 0); } });
  $('#view').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if ('start' in b.dataset) send(`/m/${tab}/start`);
    if ('retry' in b.dataset) { editing = true; render(); window.scrollTo(0, 0); }
    if (b.dataset.pos && !busy) {
      const box = b.closest('.opts');
      b.classList.add('chosen');
      box.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      send(`/m/${tab}/answer`, { question: box.dataset.question, position: Number(b.dataset.pos) });
    }
  });
  $('#view').addEventListener('input', (ev) => { if (ev.target.form?.id === 'work') draft.set(tab, Object.fromEntries(new FormData(ev.target.form))); });
  $('#view').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(ev.target));
    draft.set(tab, v);
    const was = editing;
    editing = false; // la réponse du serveur affiche l'attente, puis l'analyse
    if (!await send(`/m/${tab}/submit`, 'text' in v ? { text: v.text } : { fields: v })) { editing = was; render(); }
  });

  boot();
})();
