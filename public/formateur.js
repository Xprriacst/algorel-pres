(() => {
  const { api, live, esc, toast } = App;
  const $ = (s) => document.querySelector(s);
  const qs = new URLSearchParams(location.search);
  if (qs.get('key')) localStorage.setItem('adminKey', qs.get('key'));
  let KEY = localStorage.getItem('adminKey') || '';
  const code = (qs.get('s') || '').toUpperCase();
  let S = null;
  let content = null;       // contenu éditable (chargé dans « Préparer »)
  let tab = sessionStorage.getItem(`tab:${code}`) || 'accueil';
  let sub = 'resultats';    // resultats | correction
  let question = 0;
  let reading = null;       // apprenant dont le prompt est affiché
  let known = null;         // apprenants déjà vus, pour annoncer les arrivées
  let drawn = '';

  const A = (path, opts = {}) => api(`/formateur${path}`, { ...opts, admin: KEY });
  const AS = (path, opts) => A(`/s/${code}${path}`, opts);
  const post = (path, body = {}) => AS(path, { method: 'POST', body });
  const act = async (fn, okMsg) => {
    try { await fn(); if (okMsg) toast(okMsg); if (S) await refresh(); return true; } catch (e) { toast(e.message); return false; }
  };
  const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
  const time = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`; };
  const isQuiz = (m) => m.type === 'quiz';

  // ---------- Entrée ----------
  async function boot() {
    let list;
    try { list = await A('/sessions'); } catch (e) {
      if (e.status === 401) { $('#login').hidden = false; return; }
      toast(e.message); return;
    }
    $('#login').hidden = true;
    if (!list.some((s) => s.code === code)) {
      history.replaceState(null, '', '/formateur');
      $('#home').hidden = false;
      $('#home-list').innerHTML = list.map((s) => `<li><a href="/formateur?s=${s.code}">${esc(s.name)}<small>${s.code} · ${new Date(s.createdAt).toLocaleDateString('fr-FR')} · ${plural(s.participants, 'participant')}</small></a></li>`).join('');
      return;
    }
    history.replaceState(null, '', `/formateur?s=${code}`); // la clé ne reste pas dans la barre d'adresse projetée
    $('#app').hidden = false;
    live(code, refresh, { events: `/api/f/${code}/events`, onStatus: (ok) => $('#conn').classList.toggle('off', !ok) });
  }
  $('#login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    KEY = $('#login-key').value.trim();
    localStorage.setItem('adminKey', KEY);
    await boot();
    if (!$('#login').hidden) $('#login-err').textContent = 'Clé incorrecte.';
  });
  $('#new-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { const r = await A('/sessions', { method: 'POST', body: { name: $('#new-name').value } }); location.href = `/formateur?s=${r.code}`; } catch (e) { toast(e.message); }
  });

  // ---------- Données ----------
  async function refresh() {
    S = await AS('');
    announce();
    render();
  }
  function announce() {
    const now = new Map(S.people.map((p) => [p.id, p]));
    if (known) {
      for (const p of S.people) {
        if (known.has(p.id)) continue;
        const el = document.createElement('div');
        el.textContent = `${p.name} vient de se connecter`;
        $('#arrivals').append(el);
        while ($('#arrivals').children.length > 4) $('#arrivals').firstChild.remove();
        setTimeout(() => el.remove(), 4000);
      }
    }
    known = now;
  }

  // ---------- Rendu ----------
  function go(t) {
    tab = t; sub = 'resultats'; question = 0; reading = null; drawn = '';
    sessionStorage.setItem(`tab:${code}`, t);
    render();
    $('#view').scrollTop = 0;
  }
  function render() {
    const m = S.modules.find((x) => x.id === tab);
    if (!m && !['accueil', 'classement', 'preparer'].includes(tab)) tab = 'accueil';
    document.title = `${S.name} · Formateur`;
    $('#bar-name').textContent = S.name;
    const mark = { draft: '', open: '<span class="st open" title="En cours"></span>', closed: '<span class="st closed" title="Terminé">✓</span>' };
    const tabs = [['accueil', 'Accueil'], ...S.modules.map((x) => [x.id, x.tab, x.status]), ['classement', 'Classement']]
      .map(([id, label, st]) => `<button type="button" data-tab="${id}" class="${id === tab ? 'on' : ''}"${id === tab ? ' aria-current="page"' : ''}>${esc(label)}${mark[st] || ''}</button>`).join('');
    if ($('#tabs').innerHTML !== tabs) $('#tabs').innerHTML = tabs;
    if (tab === 'preparer') { if (drawn !== 'preparer') renderPrep(); else renderPeople(); return; }

    const html = tab === 'accueil' ? lobby() : tab === 'classement' ? final() : m.status === 'draft' ? intro(m) : m.status === 'open' ? progress(m) : results(m);
    // Les animations d'entrée ne jouent qu'au premier affichage de la vue, pas à chaque mise à jour.
    const view = [tab, m?.status, sub, reading].join('|');
    if ($('#view')._html !== html || drawn !== view) {
      const top = $('#view').scrollTop;
      $('#view').innerHTML = html;
      $('#view')._html = html;
      if (drawn === view) $('#view').querySelectorAll('.res').forEach((t) => t.classList.add('still'));
      $('#view').scrollTop = top;
    }
    drawn = view;
    tick();
  }

  function lobby() {
    const url = S.url.replace(/^https?:\/\//, '').replace(/[A-Z]{4}$/, '');
    const online = S.people.filter((p) => p.online).length;
    return `<section class="lobby">
      <div><h1 class="serif">Rejoignez<br>la formation</h1>
        <img class="qr" src="/api/f/${code}/qr.svg" alt="QR code pour rejoindre la formation">
        <p class="join-url">${esc(url)}<b>${code}</b></p></div>
      <div class="lobby-people">
        <p class="head-count"><b>${online}</b>${online > 1 ? 'connectés' : 'connecté'}</p>
        ${S.people.length ? `<ul class="chips">${S.people.map((p) => `<li class="${p.online ? '' : 'off'}" title="${p.online ? 'Connecté' : 'Déconnecté'}"><span class="on-dot"></span>${esc(p.name)}</li>`).join('')}</ul>`
          : '<p class="empty">Scannez le QR code ou saisissez l’adresse dans votre navigateur.<br>Un ordinateur est plus confortable pour rédiger les prompts.</p>'}
      </div></section>`;
  }

  function intro(m) {
    const what = isQuiz(m) ? `${plural(m.count, 'question')} · chacun avance à son rythme, le temps de réponse est mesuré` : m.type === 'craft' ? 'Contexte · Rôle · Action · Format · Ton' : 'Prompt libre, analysé par une IA';
    const n = S.people.filter((p) => p.online).length;
    return `<section class="intro"><h1 class="serif">${esc(m.title)}</h1><p>${esc(m.intro)}</p><p class="meta">${what}</p>
      ${!isQuiz(m) && !S.aiReady ? '<p class="warn">L’analyse des prompts n’est pas configurée sur le serveur (ANTHROPIC_API_KEY).</p>' : ''}
      <button class="btn btn-primary big" data-do="open">${isQuiz(m) ? 'Lancer le quiz' : 'Lancer l’exercice'}</button>
      <p class="meta" style="margin-top:1.2rem">${plural(n, 'apprenant')} ${n > 1 ? 'connectés' : 'connecté'}</p></section>`;
  }

  function progress(m) {
    const ps = S.people.map((p) => ({ ...p, w: m.progress[p.id] }));
    const done = ps.filter((p) => p.w.state === 'done').length;
    const started = ps.filter((p) => p.w.state !== 'idle').length;
    const label = (p) => ({
      idle: p.online ? 'Connecté, pas encore démarré' : 'Déconnecté',
      doing: isQuiz(m) ? `Question ${p.w.step + 1} sur ${p.w.total}` : 'Rédige son prompt',
      analysing: 'Analyse en cours', error: 'Analyse à relancer', done: isQuiz(m) ? 'Terminé' : `Prompt analysé · ${plural(p.w.tries, 'essai')}`,
    }[p.w.state]);
    return `<section><div class="m-head"><div><h1 class="serif">${esc(m.title)}</h1>
        <p>${started} sur ${ps.length} ${started > 1 ? 'ont' : 'a'} démarré, ${done} ${done > 1 ? 'ont' : 'a'} terminé · <span data-since="${m.openedAt}"></span></p></div>
        <div class="m-actions"><button class="btn ${ps.length && done === ps.length ? 'btn-primary' : 'btn-ghost'} big" data-do="close">Terminer et afficher les notes</button></div></div>
      ${m.brief ? `<p class="brief">${esc(m.brief)}</p>` : ''}
      ${ps.length ? '' : '<p class="empty">Aucun apprenant connecté pour le moment.</p>'}
      <ul class="live">${ps.map((p) => `<li class="${p.w.state}${p.online ? '' : ' off'}"><span class="on-dot"></span><span class="ln">${esc(p.name)}</span><span class="lt">${p.w.state === 'done' ? time(p.w.ms) : ''}</span><span class="ls">${label(p)}</span>
        ${isQuiz(m) ? `<span class="seg">${Array.from({ length: m.count }, (_, i) => `<i class="${i < (p.w.step || 0) ? 'f' : ''}"></i>`).join('')}</span>` : ''}</li>`).join('')}</ul></section>`;
  }

  function results(m) {
    if (reading && m.works?.[reading]) return reader(m);
    const views = isQuiz(m) ? `<div class="sub"><button data-sub="resultats" class="${sub === 'resultats' ? 'on' : ''}">Notes</button><button data-sub="correction" class="${sub === 'correction' ? 'on' : ''}">Correction</button></div>` : '';
    const head = `<div class="m-head"><div><h1 class="serif">${esc(m.title)}</h1></div><div class="m-actions">${views}<button class="btn btn-ghost" data-do="open">Rouvrir</button></div></div>`;
    if (sub === 'correction' && m.correction) return `<section>${head}${correction(m)}</section>`;
    const crit = S.criteria[m.type];
    const rows = m.results.map((r, i) => `<tr class="${r.rank === 1 ? 'first' : ''}" style="--d:${m.results.length - i}"><td class="rk">${r.rank}</td>
      <td>${isQuiz(m) ? `<span class="nm">${esc(r.name)}</span>` : `<button class="nm" data-read="${r.id}">${esc(r.name)}</button>`}</td>
      ${isQuiz(m) ? `<td class="num">${r.good}/${r.total}<span class="marks">${r.marks.map((x) => `<i class="${x === null ? '' : x ? 'y' : 'n'}">${x === null ? '–' : x ? '✓' : '✗'}</i>`).join('')}</span></td>` : r.criteria.map((c) => `<td class="num">${c}</td>`).join('')}
      <td class="num">${time(r.ms)}</td><td class="num sc">${r.score}</td></tr>`).join('');
    const absent = S.people.length - m.results.length;
    return `<section>${head}<div class="split"><div>
      <h2>Notes ${isQuiz(m) ? 'du quiz' : 'de l’exercice'}, sur 100</h2>
      ${m.results.length ? `<table class="res"><thead><tr><th></th><th>Prénom</th>${isQuiz(m) ? '<th class="num">Bonnes réponses</th>' : crit.map((c) => `<th class="num" title="${esc(c.label)} /20">${c.letter || esc(c.label)}</th>`).join('')}<th class="num">Temps</th><th class="num">Note</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="empty">Personne n’a répondu à ce module.</p>'}
      ${absent && m.results.length ? `<p class="empty">${plural(absent, 'apprenant')} sans note.</p>` : ''}</div>
      <div><h2>Classement de la session</h2>${table(false)}</div></div></section>`;
  }

  function table(full) {
    const closed = S.modules.filter((m) => m.status === 'closed');
    const move = (r) => (r.move > 0 ? `<span class="move up" title="Gagne ${r.move}">▲ ${r.move}</span>` : r.move < 0 ? `<span class="move down" title="Perd ${-r.move}">▼ ${-r.move}</span>` : '<span class="move"></span>');
    return `<table class="res"><thead><tr><th></th><th>Prénom</th>${full ? closed.map((m) => `<th class="num">${esc(m.tab)}</th>`).join('') : ''}<th></th><th class="num">Points</th></tr></thead><tbody>
      ${S.ranking.map((r, i) => `<tr class="${r.rank === 1 ? 'first' : ''}" style="--d:${S.ranking.length - i}"><td class="rk">${r.rank}</td><td class="nm">${esc(r.name)}</td>${full ? closed.map((m) => `<td class="num">${r.perModule[m.id] ?? '–'}</td>`).join('') : ''}<td class="num">${move(r)}</td><td class="num sc">${r.score}</td></tr>`).join('')}</tbody></table>`;
  }

  function correction(m) {
    const c = m.correction[question];
    return `<div class="corr"><div class="corr-nav">${m.correction.map((_, i) => `<button data-q="${i}" class="${i === question ? 'on' : ''}" aria-label="Question ${i + 1}">${i + 1}</button>`).join('')}</div>
      <h2>${esc(c.q)}</h2><ul>${c.options.map((o, i) => `<li class="${i === c.correct ? 'good' : ''}"><span class="fill" style="width:${c.answered ? (100 * c.counts[i]) / c.answered : 0}%"></span><span>${i === c.correct ? '✓ ' : ''}${esc(o)}</span><span class="c">${plural(c.counts[i], 'réponse')}</span></li>`).join('')}</ul>
      <p class="why">${esc(c.why)}</p></div>`;
  }

  function reader(m) {
    const t = m.works[reading];
    const name = S.people.find((p) => p.id === reading)?.name;
    return `<section><div class="m-head"><div><h1 class="serif">Le prompt de ${esc(name)}</h1></div><div class="m-actions"><button class="btn btn-ghost" data-back>Retour aux notes</button></div></div>
      <div class="reader"><div><h2>Prompt rédigé</h2><p class="prompt-text">${esc(t.text)}</p><h2>Point fort</h2><p>${esc(t.analysis.strength)}</p><h2>À améliorer en priorité</h2><p>${esc(t.analysis.advice)}</p><h2>Version améliorée proposée par l’IA</h2><p class="prompt-text">${esc(t.analysis.improved)}</p></div>
      <div><p class="reader-score">${t.analysis.score}<small> / 100</small></p>${criteria(t.analysis)}</div></div></section>`;
  }
  const criteria = (a) => `<ul class="crit">${a.criteria.map((c) => `<li><span class="cl">${c.letter ? `<b>${c.letter}</b>` : ''}${esc(c.label)}</span><span class="cs">${c.score}<small>/20</small></span><span class="cbar"><i style="width:${c.score * 5}%"></i></span><p>${esc(c.comment)}</p></li>`).join('')}</ul>`;

  function final() {
    const n = S.modules.filter((m) => m.status === 'closed').length;
    if (!n || !S.ranking.length) return '<section class="intro"><h1 class="serif">Classement de la session</h1><p>Il s’affichera dès la fin du premier module.</p></section>';
    const top = S.ranking.slice(0, 3);
    const order = [top[1], top[0], top[2]];
    return `<section class="final"><div class="podium">${order.map((r, i) => { const place = [2, 1, 3][i]; return r ? `<div class="p${place}"><div class="pn">${esc(r.name)}</div><div class="pp">${plural(r.score, 'point')}</div><div class="step">${r.rank}</div></div>` : '<div></div>'; }).join('')}</div>
      <h2>Classement après ${plural(n, 'module')} sur ${S.modules.length}, chacun noté sur 100</h2>${table(true)}</section>`;
  }

  const tick = () => document.querySelectorAll('[data-since]').forEach((el) => { el.textContent = `lancé il y a ${time(Date.now() - Number(el.dataset.since))}`; });
  setInterval(tick, 1000);

  // ---------- Préparer ----------
  async function renderPrep() {
    drawn = 'preparer';
    try { content = await AS('/content'); } catch (e) { toast(e.message); return; }
    if (tab !== 'preparer') return;
    const kinds = { quiz: 'Quiz', prompt: 'Prompt libre', craft: 'Prompt CRAFT' };
    $('#view')._html = null;
    $('#view').innerHTML = `<section class="prep"><h1 class="serif">Préparer la formation</h1>
      <p class="help">Cette page montre les bonnes réponses : ouvrez-la avant la séance, ou hors projection.</p>
      <form id="name-form" class="row"><input style="flex:1" id="f-name" maxlength="80" value="${esc(S.name)}" aria-label="Nom de la formation"><button class="btn btn-ghost">Renommer</button></form>
      <h2>Modules</h2>
      <p class="help">Quiz : une ligne par élément. « ? » pour la question, « * » pour la bonne réponse, « - » pour une mauvaise, « > » pour l’explication. L’ordre des réponses est mélangé pour chaque apprenant.</p>
      ${content.map((m, i) => `<details class="mod" data-id="${m.id}"><summary>${esc(m.tab)}<small>${esc(m.title)} · ${kinds[m.type]}${m.locked ? ' · déjà joué' : ''}</small></summary>
        <form data-type="${m.type}"><div class="two"><label>Onglet<input name="tab" maxlength="18" value="${esc(m.tab)}"></label><label>Titre<input name="title" maxlength="80" value="${esc(m.title)}"></label></div>
        <label>Présentation<input name="intro" maxlength="240" value="${esc(m.intro)}"></label>
        ${m.type === 'quiz' ? `<label>Questions<textarea name="text" rows="16">${esc(m.text)}</textarea></label>` : `<label>Consigne<textarea name="brief" rows="5" maxlength="1200">${esc(m.brief)}</textarea></label>`}
        <div class="row"><button class="btn btn-primary"${m.locked ? ' disabled title="Remettez les résultats à zéro pour modifier"' : ''}>Enregistrer</button>
          <button type="button" class="btn btn-ghost" data-move="-1"${i ? '' : ' disabled'}>Monter</button><button type="button" class="btn btn-ghost" data-move="1"${i < content.length - 1 ? '' : ' disabled'}>Descendre</button>
          <button type="button" class="btn btn-danger" data-del${m.locked ? ' disabled' : ''}>Supprimer</button></div></form></details>`).join('')}
      <div class="row"><button class="btn btn-ghost" data-add="quiz">Ajouter un quiz</button><button class="btn btn-ghost" data-add="prompt">Ajouter un exercice de prompt</button><button class="btn btn-ghost" data-add="craft">Ajouter un exercice CRAFT</button></div>
      <h2>Répéter sans apprenants</h2>
      <p class="help">Des apprenants simulés se connectent, puis jouent chaque module que vous lancez. Leurs prompts ne sont pas réellement analysés.</p>
      <div class="row"><button class="btn btn-ghost" id="sim-add">Faire arriver 8 simulés</button><button class="btn btn-ghost" id="sim-clear">Retirer les simulés</button></div>
      <h2>Apprenants</h2><ul class="plist" id="plist"></ul>
      <h2>Résultats</h2>
      <div class="row"><button class="btn btn-ghost" id="export">Exporter en CSV</button><button class="btn btn-ghost" id="copy">Dupliquer pour un autre groupe</button><button class="btn btn-danger" id="reset">Remettre les résultats à zéro</button><button class="btn btn-danger" id="reset-all">Vider la session</button></div></section>`;
    renderPeople();
  }
  function renderPeople() {
    const el = $('#plist');
    if (el) el.innerHTML = S.people.map((p) => `<li>${esc(p.name)}${p.fake ? ' (simulé)' : ''}<button data-kick="${p.id}" aria-label="Retirer ${esc(p.name)}">Retirer</button></li>`).join('') || '<li>Aucun apprenant.</li>';
  }
  const reprep = async () => { const open = [...document.querySelectorAll('.mod[open]')].map((d) => d.dataset.id); await renderPrep(); for (const id of open) $(`.mod[data-id="${id}"]`)?.setAttribute('open', ''); };

  // ---------- Actions ----------
  $('#tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) go(b.dataset.tab); });
  $('#prep-btn').addEventListener('click', () => go('preparer'));
  $('#view').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.do) { b.disabled = true; sub = 'resultats'; if (!await act(() => post(`/modules/${tab}/${d.do}`))) b.disabled = false; return; }
    if (d.sub) { sub = d.sub; render(); return; }
    if (d.q) { question = Number(d.q); render(); return; }
    if (d.read) { reading = d.read; render(); $('#view').scrollTop = 0; return; }
    if ('back' in d) { reading = null; render(); return; }
    if (d.kick) { if (confirm('Retirer cet apprenant et ses résultats ?')) act(() => AS(`/participants/${d.kick}`, { method: 'DELETE' })); return; }
    const mod = b.closest('.mod')?.dataset.id;
    if (d.move) { if (await act(() => post(`/modules/${mod}/move`, { delta: Number(d.move) }))) reprep(); return; }
    if ('del' in d) { if (confirm('Supprimer ce module ?') && await act(() => AS(`/modules/${mod}`, { method: 'DELETE' }))) reprep(); return; }
    if (d.add) {
      const base = d.add === 'quiz' ? { tab: 'Nouveau quiz', title: 'Nouveau quiz', text: '? Votre question\n* La bonne réponse\n- Une mauvaise réponse\n> L’explication' } : { tab: 'Exercice', title: d.add === 'craft' ? 'Rédiger un prompt CRAFT' : 'Rédiger un prompt', brief: 'Décrivez ici la situation et ce que le prompt doit permettre d’obtenir.' };
      if (await act(() => post('/modules', { type: d.add, ...base }))) { await reprep(); [...document.querySelectorAll('.mod')].pop().setAttribute('open', ''); }
      return;
    }
    if (b.id === 'sim-add') act(() => post('/simulate', { count: 8 }), 'Les simulés arrivent.');
    if (b.id === 'sim-clear') act(() => post('/simulate', { clear: true }), 'Simulés retirés.');
    if (b.id === 'reset' && confirm('Effacer toutes les réponses et les notes ? Les apprenants restent inscrits.')) { if (await act(() => post('/reset'), 'Résultats remis à zéro.')) reprep(); }
    if (b.id === 'reset-all' && confirm('Effacer les apprenants et tous leurs résultats ?')) { if (await act(() => post('/reset', { people: true }), 'Session vidée.')) reprep(); }
    if (b.id === 'copy') {
      const name = prompt('Nom de la nouvelle formation :', S.name);
      if (name) { try { const r = await A('/sessions', { method: 'POST', body: { name, copyFrom: code } }); location.href = `/formateur?s=${r.code}`; } catch (e) { toast(e.message); } }
    }
    if (b.id === 'export') {
      const res = await fetch(`/api/formateur/s/${code}/export.csv`, { headers: { 'X-Admin-Key': KEY } });
      if (!res.ok) { toast('Export impossible.'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = `formation-${code}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  });
  $('#view').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (ev.target.id === 'name-form') { act(() => post('/name', { name: $('#f-name').value }), 'Formation renommée.'); return; }
    const id = ev.target.closest('.mod')?.dataset.id;
    if (id && await act(() => post(`/modules/${id}`, Object.fromEntries(new FormData(ev.target))), 'Module enregistré.')) reprep();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.target.matches('input, textarea') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key.toLowerCase() === 'f') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
  });

  boot();
})();
