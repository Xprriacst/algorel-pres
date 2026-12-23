(() => {
  const { api, live, esc, levelBadge, toast } = App;
  const $ = (s) => document.querySelector(s);
  const qs = new URLSearchParams(location.search);
  if (qs.get('key')) { localStorage.setItem('adminKey', qs.get('key')); }
  let KEY = localStorage.getItem('adminKey') || '';
  let code = qs.get('s') || localStorage.getItem('adminSession') || '';
  let S = null;
  let editorSig = '';

  const A = (path, opts = {}) => api(`/admin${path}`, { ...opts, admin: KEY });
  const AS = (path, opts) => A(`/s/${code}${path}`, opts);
  const act = async (fn, okMsg) => {
    try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message); return null; }
  };

  // ---------- Connexion ----------
  async function boot() {
    let list;
    try { list = await A('/sessions'); } catch (e) {
      if (e.status === 401) { $('#login').hidden = false; $('#app').hidden = true; return; }
      toast(e.message); return;
    }
    $('#login').hidden = true;
    $('#app').hidden = false;
    history.replaceState(null, '', '/admin' + (code ? `?s=${code}` : ''));
    if (!list.length) { showEmpty(true); return; }
    if (!list.some((s) => s.code === code)) code = list[0].code;
    localStorage.setItem('adminSession', code);
    history.replaceState(null, '', `/admin?s=${code}`);
    $('#session-select').innerHTML = list.map((s) => `<option value="${s.code}"${s.code === code ? ' selected' : ''}>${esc(s.name)} · ${s.code} · ${new Date(s.createdAt).toLocaleDateString('fr-FR')}</option>`).join('');
    showEmpty(false);
    live(code, refresh, { onStatus: (ok) => $('#conn').classList.toggle('off', !ok) });
  }
  function showEmpty(empty) {
    $('#no-session').hidden = !empty;
    $('#tabs').hidden = empty;
    document.querySelectorAll('.tab').forEach((t) => { if (empty) t.hidden = true; });
    if (!empty) selectTab(localStorage.getItem('adminTab') || 'pilot');
  }

  $('#login-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    KEY = $('#login-key').value.trim();
    localStorage.setItem('adminKey', KEY);
    $('#login-err').textContent = '';
    boot().then(() => { if (!$('#login').hidden) $('#login-err').textContent = 'Clé incorrecte.'; });
  });

  $('#session-select').addEventListener('change', (ev) => { localStorage.setItem('adminSession', ev.target.value); location.href = `/admin?s=${ev.target.value}`; });
  async function createSession() {
    const name = prompt('Nom de la séance (affiché au grand écran) :', 'Diagnostic IA des adhérents');
    if (name === null) return;
    const copy = code && confirm('Reprendre les exemples et les profils de la séance actuelle ?\n(« Annuler » = repartir des 8 exemples de départ)');
    const r = await act(() => A('/sessions', { method: 'POST', body: { name, copyFrom: copy ? code : undefined } }));
    if (r) location.href = `/admin?s=${r.code}`;
  }
  $('#new-session').addEventListener('click', createSession);
  $('#first-session').addEventListener('click', createSession);

  // ---------- Onglets ----------
  function selectTab(t) {
    localStorage.setItem('adminTab', t);
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.tab').forEach((s) => { s.hidden = s.id !== `tab-${t}`; });
  }
  $('#tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) selectTab(b.dataset.tab); });

  // ---------- Rendu ----------
  async function refresh() {
    S = await AS('');
    render();
  }

  const profLabel = (id) => S.profiles.find((p) => p.id === id)?.label || '?';
  const caseTitle = (id) => S.cases.find((c) => c.id === id)?.title || '?';
  const postits = () => S.cases.filter((c) => c.source !== 'prep');

  function render() {
    const origin = location.origin;
    $('#a-links').innerHTML = `
      <span class="code-pill">Code <b>${S.code}</b></span>
      <a class="btn btn-primary btn-sm" href="/ecran/${S.code}?key=${encodeURIComponent(KEY)}" target="_blank" rel="noopener">Ouvrir le grand écran ↗</a>
      <a class="btn btn-ghost btn-sm" href="/${S.code}" target="_blank" rel="noopener">Vue participant ↗</a>`;
    $('#a-links').title = `${origin}/${S.code}`;
    renderPilot();
    renderEditor();
    renderPeople();
    renderExport();
  }

  // ----- Pilotage -----
  function renderPilot() {
    const phases = [['lobby', 'Accueil'], ['ideas', 'Post-it'], ['voting', 'Vote'], ['reveal', 'Révélation']];
    const nPost = postits().length;
    const idx = phases.findIndex(([p]) => p === S.phase);
    $('#phase-steps').innerHTML = phases.map(([p, l], i) => `<div class="ps ${i < idx ? 'past' : ''} ${i === idx ? 'now' : ''}"><span>${i + 1}</span>${l}</div>`).join('<div class="ps-line"></div>');

    const voted = S.participants.filter((p) => p.voted).length;
    const total = S.participants.length;
    let actions = '';
    if (S.phase === 'lobby') {
      actions = `<button class="btn btn-primary btn-lg" data-phase="ideas">Lancer les post-it</button>
        <p class="help">Les participants rejoignent la séance et parcourent les exemples. Ils ne peuvent pas encore écrire.</p>`;
    } else if (S.phase === 'ideas') {
      actions = `<button class="btn btn-primary btn-lg" data-phase="voting" ${nPost ? '' : 'disabled'}>Ouvrir le vote</button>
        <button class="btn btn-ghost btn-sm" data-phase="lobby">Revenir à l'accueil</button>
        <p class="help">${nPost} post-it au mur. Chacun écrit ses propres cas d'usage ; les cas préparés ne servent que d'exemples. Avant d'ouvrir le vote, regroupez les doublons ci-dessous : le vote portera sur les post-it restants.</p>`;
    } else if (S.phase === 'voting') {
      actions = `<button class="btn btn-primary btn-lg" data-phase="reveal" data-confirm="${voted < total ? `${total - voted} participant(s) n'ont pas terminé leur vote. Clore quand même ?` : ''}">Clore le vote</button>
        <button class="btn btn-ghost btn-sm" data-phase="ideas">Revenir aux post-it</button>
        <p class="help">${voted} vote(s) complet(s) sur ${total}. Clore le vote fige les choix et affiche l'écran d'introduction des résultats.</p>`;
    } else {
      const last = S.steps.length - 1;
      actions = `<div class="reveal-ctl">
          <button class="btn btn-ghost" data-delta="-1" ${S.revealStep === 0 ? 'disabled' : ''}>◀ Précédent</button>
          <button class="btn btn-primary btn-lg" data-delta="1" ${S.revealStep >= last ? 'disabled' : ''}>Étape suivante ▶</button>
        </div>
        <p class="help">Depuis le grand écran ouvert avec « Ouvrir le grand écran », la flèche droite, la barre d'espace ou une télécommande de présentation font aussi avancer.</p>
        <button class="btn btn-ghost btn-sm" data-phase="voting" data-confirm="Rouvrir le vote ? Les participants pourront à nouveau modifier leurs choix.">Rouvrir le vote</button>`;
    }
    $('#phase-actions').innerHTML = actions;

    if (S.phase === 'reveal') {
      const label = (st) => st.kind === 'intro' ? 'Introduction' : st.kind === 'profile' ? S.results.profiles[st.index]?.label : st.kind === 'ranking' ? 'Classement général' : 'Consensus';
      $('#reveal-steps').innerHTML = `<ol>${S.steps.map((st, i) => `<li><button class="${i === S.revealStep ? 'on' : ''} ${i < S.revealStep ? 'past' : ''}" data-step="${i}">${esc(label(st))}</button></li>`).join('')}</ol>`;
    } else $('#reveal-steps').innerHTML = '';

    $('#stats').innerHTML = `
      <div><b>${total}</b><span>participants</span></div>
      <div><b>${voted}</b><span>votes complets</span></div>
      <div><b>${nPost}</b><span>post-it</span></div>`;
    const nBy = {};
    for (const c of postits()) if (c.authorId) nBy[c.authorId] = (nBy[c.authorId] || 0) + 1;
    $('#mini-people').innerHTML = S.participants.map((p) => `<li class="${p.voted ? 'ok' : p.ballot.length ? 'partial' : ''}">
      <span>${esc(p.name)}${p.fake ? ' <em>simulé</em>' : ''}${p.byAdmin ? ' <em>saisi</em>' : ''}</span><small>${esc(profLabel(p.profile))}</small>
      <i>${S.phase === 'ideas' || S.phase === 'lobby' ? (nBy[p.id] ? `${nBy[p.id]} post-it` : '—') : p.voted ? 'a voté' : p.ballot.length ? `${p.ballot.length}/3` : '—'}</i></li>`).join('') || '<li class="none">Personne pour l\'instant.</li>';

    // Propositions
    const props = postits();
    const exampleOpts = S.cases.filter((c) => c.source === 'prep').map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('');
    const others = (cid) => `<optgroup label="Post-it">${props.filter((c) => c.id !== cid).map((c) => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}</optgroup>${exampleOpts ? `<optgroup label="Exemples (l'exemple entre alors dans le vote)">${exampleOpts}</optgroup>` : ''}`;
    $('#proposals').innerHTML = props.length ? props.map((c) => `
      <div class="prop ${c.source}" data-id="${c.id}">
        <div class="prop-main"><strong>${esc(c.title)}</strong>${c.merged > 1 ? `<span class="tag ok">${c.merged} regroupés</span>` : ''}${c.level ? '<span class="tag ok">qualifié</span>' : ''}
          <p>${esc(c.desc || '')}</p><small>${c.authorName ? `Post-it de ${esc(c.authorName)}` : 'Exemple repris'}</small></div>
        <div class="prop-act">
          <select data-act="level"><option value="">Niveau…</option>${[1, 2, 3, 4].map((n) => `<option value="${n}"${c.level === n ? ' selected' : ''}>N${n} · ${esc(S.levels[n].label)}</option>`).join('')}</select>
          <select data-act="merge"><option value="">Regrouper avec…</option>${others(c.id)}</select>
          <button class="btn btn-ghost btn-xs" data-act="rename">Renommer</button>
          <button class="btn btn-danger btn-xs" data-act="remove">Retirer</button>
        </div>
      </div>`).join('') : '<p class="none">Aucun post-it pour l\'instant.</p>';

    // Aperçu
    const r = S.results;
    $('#preview').innerHTML = r.ranking.length ? `<table class="tbl"><thead><tr><th>#</th><th>Cas</th>${r.profiles.map((p) => `<th title="${esc(p.label)}">${esc(p.short)}</th>`).join('')}<th>Pts</th></tr></thead><tbody>
      ${r.ranking.map((row) => `<tr class="${row.consensus ? 'cons' : ''}"><td>${row.rank}</td><td>${esc(row.title)}${row.consensus ? ' <span class="tag ok">consensus</span>' : ''}</td>
      ${r.profiles.map((p) => `<td>${row.perProfile[p.id]?.rank ?? ''}</td>`).join('')}<td><b>${row.points}</b></td></tr>`).join('')}</tbody></table>`
      : '<p class="none">Aucun vote pour l\'instant.</p>';
  }

  $('#tab-pilot').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.phase) {
      if (b.dataset.confirm && !confirm(b.dataset.confirm)) return;
      await act(() => AS('/phase', { method: 'POST', body: { phase: b.dataset.phase } }));
    } else if (b.dataset.delta) {
      await act(() => AS('/reveal', { method: 'POST', body: { delta: Number(b.dataset.delta) } }));
    } else if (b.dataset.step) {
      await act(() => AS('/reveal', { method: 'POST', body: { step: Number(b.dataset.step) } }));
    } else if (b.dataset.sim) {
      if (b.dataset.sim === 'vote' && S.phase !== 'voting') { toast('Ouvrez d\'abord le vote.'); return; }
      if (b.dataset.sim === 'postits' && S.phase !== 'ideas') { toast('Lancez d\'abord les post-it.'); return; }
      if (b.dataset.sim === 'postits' && !S.participants.some((p) => p.fake)) { toast('Faites d\'abord arriver des participants simulés.'); return; }
      const r = await act(() => AS('/simulate', { method: 'POST', body: { mode: b.dataset.sim, count: Number($('#sim-count').value) } }));
      if (r && r.scheduled !== undefined) toast(b.dataset.sim === 'postits' ? `${r.scheduled} post-it simulé(s) en route.` : `${r.scheduled} participant(s) simulé(s) en route.`);
    } else if (b.dataset.act === 'remove') {
      const id = b.closest('.prop').dataset.id;
      if (confirm('Retirer ce post-it ? Les votes qui le concernent seront supprimés.')) await act(() => AS(`/cases/${id}`, { method: 'DELETE' }));
    } else if (b.dataset.act === 'rename') {
      const c = S.cases.find((x) => x.id === b.closest('.prop').dataset.id);
      const title = c && prompt('Nouveau libellé du post-it (affiché à tous) :', c.title);
      if (title && title.trim()) await act(() => AS('/cases', { method: 'POST', body: { id: c.id, title, desc: c.desc, level: c.level, note: c.note } }));
    }
  });
  $('#tab-pilot').addEventListener('change', async (ev) => {
    const sel = ev.target.closest('select[data-act]');
    if (!sel) return;
    const id = sel.closest('.prop').dataset.id;
    if (sel.dataset.act === 'merge' && sel.value) {
      if (!confirm(`Regrouper « ${caseTitle(id)} » dans « ${caseTitle(sel.value)} » ? Seul le second libellé reste affiché ; les votes sont reportés.`)) { sel.value = ''; return; }
      await act(() => AS('/cases/merge', { method: 'POST', body: { from: id, into: sel.value } }), 'Post-it regroupés.');
    }
    if (sel.dataset.act === 'level') await act(() => AS('/cases/validate', { method: 'POST', body: { id, level: sel.value || null } }), 'Niveau enregistré.');
  });

  // ----- Éditeur de cas -----
  function renderEditor() {
    const box = $('#case-editor');
    const list = S.cases.filter((c) => c.source === 'prep');
    const sig = JSON.stringify(list.map((c) => [c.id, c.title, c.desc, c.level, c.note, c.source]));
    if (sig === editorSig || box.contains(document.activeElement)) return;
    editorSig = sig;
    box.innerHTML = list.map((c, i) => `
      <div class="ce lvl-bar-${c.level || 0}" data-id="${c.id}">
        <div class="ce-order"><button class="ic" data-move="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="ic" data-move="1" ${i === list.length - 1 ? 'disabled' : ''}>↓</button></div>
        <div class="ce-fields">
          <div class="ce-line">
            <input data-f="title" value="${esc(c.title)}" maxlength="80" placeholder="Titre">
            <select data-f="level"><option value="">À qualifier</option>${[1, 2, 3, 4].map((n) => `<option value="${n}"${c.level === n ? ' selected' : ''}>N${n} · ${esc(S.levels[n].label)}</option>`).join('')}</select>
            <input data-f="note" value="${esc(c.note || '')}" maxlength="60" placeholder="Précision (facultatif)" class="ce-note">
          </div>
          <textarea data-f="desc" rows="2" maxlength="220" placeholder="Ce que fait l'IA, en une phrase">${esc(c.desc)}</textarea>
          ${c.source !== 'prep' ? `<small>Proposé par ${esc(c.authorName || '?')}</small>` : ''}
        </div>
        <button class="btn btn-danger btn-xs" data-del>Supprimer</button>
      </div>`).join('');
  }
  async function saveCase(row) {
    const get = (f) => row.querySelector(`[data-f="${f}"]`).value;
    if (!get('title').trim()) { toast('Le titre est obligatoire.'); return; }
    await act(() => AS('/cases', { method: 'POST', body: { id: row.dataset.id, title: get('title'), desc: get('desc'), level: get('level') || null, note: get('note') } }));
  }
  $('#case-editor').addEventListener('change', (ev) => { const row = ev.target.closest('.ce'); if (row) saveCase(row); });
  $('#case-editor').addEventListener('click', async (ev) => {
    const row = ev.target.closest('.ce');
    if (!row) return;
    if (ev.target.closest('[data-del]')) {
      if (confirm(`Supprimer l'exemple « ${caseTitle(row.dataset.id)} » ?`)) { editorSig = ''; await act(() => AS(`/cases/${row.dataset.id}`, { method: 'DELETE' })); }
    }
    const mv = ev.target.closest('[data-move]');
    if (mv) {
      const ids = S.cases.filter((c) => c.source === 'prep').map((c) => c.id);
      const i = ids.indexOf(row.dataset.id);
      const j = i + Number(mv.dataset.move);
      [ids[i], ids[j]] = [ids[j], ids[i]];
      editorSig = '';
      await act(() => AS('/cases/order', { method: 'POST', body: { ids } }));
    }
  });
  $('#add-case').addEventListener('click', async () => {
    editorSig = '';
    await act(() => AS('/cases', { method: 'POST', body: { title: 'Nouvel exemple', desc: '', level: null } }));
    setTimeout(() => { const inputs = document.querySelectorAll('#case-editor [data-f="title"]'); inputs[inputs.length - 1]?.select(); }, 400);
  });
  $('#import-btn').addEventListener('click', async () => {
    const r = await act(() => AS('/cases/import', { method: 'POST', body: { text: $('#import-text').value } }));
    if (r) { toast(`${r.imported} exemple(s) importé(s).`); $('#import-text').value = ''; editorSig = ''; }
  });

  // ----- Participants -----
  function caseOptions(selected) {
    return `<option value="">—</option>${postits().map((c) => `<option value="${c.id}"${c.id === selected ? ' selected' : ''}>${esc(c.title)}</option>`).join('')}`;
  }
  function renderPeople() {
    const focusInside = $('#tab-people').contains(document.activeElement) && document.activeElement.tagName === 'SELECT';
    if (!$('#px-profile').options.length || $('#px-profile').dataset.sig !== S.profiles.map((p) => p.label).join()) {
      $('#px-profile').innerHTML = S.profiles.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('');
      $('#px-profile').dataset.sig = S.profiles.map((p) => p.label).join();
    }
    const casesSig = postits().map((c) => c.id + c.title).join();
    document.querySelectorAll('.px-choice').forEach((sel, i) => {
      if (sel.dataset.sig !== casesSig) { const v = sel.value; sel.innerHTML = caseOptions(v); sel.dataset.sig = casesSig; sel.title = `Choix ${i + 1}`; }
    });
    if (focusInside) return;
    $('#people-table').innerHTML = S.participants.length ? `<table class="tbl people-tbl"><thead><tr><th>Prénom</th><th>Profil</th><th>Choix 1</th><th>Choix 2</th><th>Choix 3</th><th></th></tr></thead><tbody>
      ${S.participants.map((p) => `<tr data-id="${p.id}">
        <td>${esc(p.name)} ${p.fake ? '<span class="tag">simulé</span>' : ''}${p.byAdmin ? '<span class="tag">saisi</span>' : ''}</td>
        <td><select data-pf>${S.profiles.map((pr) => `<option value="${pr.id}"${pr.id === p.profile ? ' selected' : ''}>${esc(pr.label)}</option>`).join('')}</select></td>
        ${[0, 1, 2].map((i) => `<td><select data-b="${i}">${caseOptions(p.ballot[i])}</select></td>`).join('')}
        <td><button class="btn btn-danger btn-xs" data-rm>Retirer</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="none">Aucun participant.</p>';
  }
  $('#people-table').addEventListener('change', async (ev) => {
    const tr = ev.target.closest('tr');
    if (!tr) return;
    const ballot = [0, 1, 2].map((i) => tr.querySelector(`[data-b="${i}"]`).value).filter(Boolean);
    await act(() => AS(`/participants/${tr.dataset.id}/ballot`, { method: 'POST', body: { ballot, profile: tr.querySelector('[data-pf]').value } }), 'Vote mis à jour.');
  });
  $('#people-table').addEventListener('click', async (ev) => {
    if (!ev.target.closest('[data-rm]')) return;
    const tr = ev.target.closest('tr');
    if (confirm('Retirer ce participant et son vote ?')) await act(() => AS(`/participants/${tr.dataset.id}`, { method: 'DELETE' }));
  });
  $('#proxy-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const ballot = ['#px-1', '#px-2', '#px-3'].map((s) => $(s).value).filter(Boolean);
    if (new Set(ballot).size !== ballot.length) { toast('Un même post-it est choisi deux fois.'); return; }
    const r = await act(() => AS('/participants', { method: 'POST', body: { name: $('#px-name').value, profile: $('#px-profile').value, ballot } }), 'Vote enregistré.');
    if (r) { $('#px-name').value = ''; ['#px-1', '#px-2', '#px-3'].forEach((s) => { $(s).value = ''; }); }
  });

  // ----- Export et réglages -----
  function renderExport() {
    const k = encodeURIComponent(KEY);
    $('#export-links').innerHTML = `
      <a class="btn btn-ghost btn-sm" href="/api/admin/s/${S.code}/export-synthese.csv?key=${k}">Synthèse par cas (CSV)</a>
      <a class="btn btn-ghost btn-sm" href="/api/admin/s/${S.code}/export-votes.csv?key=${k}">Votes individuels (CSV)</a>
      <a class="btn btn-ghost btn-sm" href="/api/admin/s/${S.code}/export.json?key=${k}">Tout (JSON)</a>`;
    if (!$('#tab-export').contains(document.activeElement)) {
      $('#set-name').value = S.name;
      $('#set-profiles').innerHTML = S.profiles.map((p) => `<div class="prof-row"><input data-pl value="${esc(p.label)}" maxlength="40" placeholder="Libellé"><input data-ps value="${esc(p.short)}" maxlength="14" placeholder="Abrégé"></div>`).join('');
    }
  }
  $('#save-settings').addEventListener('click', async () => {
    const profiles = [...document.querySelectorAll('.prof-row')].map((r) => ({ label: r.querySelector('[data-pl]').value, short: r.querySelector('[data-ps]').value }));
    await act(() => AS('/settings', { method: 'POST', body: { name: $('#set-name').value, profiles } }), 'Réglages enregistrés.');
  });
  $('#reset').addEventListener('click', async () => {
    if (!confirm('Réinitialiser la séance ? Participants, votes et post-it seront effacés.')) return;
    await act(() => AS('/reset', { method: 'POST', body: { keepProposals: $('#keep-proposals').checked } }), 'Séance réinitialisée.');
  });
  $('#delete-session').addEventListener('click', async () => {
    if (!confirm('Supprimer définitivement cette séance ?')) return;
    const r = await act(() => AS('', { method: 'DELETE' }));
    if (r) { localStorage.removeItem('adminSession'); location.href = '/admin'; }
  });

  boot();
})();
