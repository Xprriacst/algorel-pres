(() => {
  const { api, live, esc, levelBadge, toast, flip, codeFromPath } = App;
  const $ = (s) => document.querySelector(s);
  const code = codeFromPath();
  const KEY = `atelier:${code}`;
  const PENDING = `${KEY}:pending`;

  let S = null;        // état public de la séance
  let me = null;       // { id, name, profile, ballot }
  let ballot = [];     // bulletin local (fait foi tant qu'il n'est pas confirmé)
  let saveState = 'idle'; // idle | saving | saved | offline | closed
  let casesSig = '';
  let lastPhase = null;
  let slotsSig = '';
  let dragging = false;

  const store = {
    get() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } },
    set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} },
    clear() { try { localStorage.removeItem(KEY); localStorage.removeItem(PENDING); } catch {} },
    pending() { try { return JSON.parse(localStorage.getItem(PENDING)); } catch { return null; } },
    setPending(b) { try { b ? localStorage.setItem(PENDING, JSON.stringify(b)) : localStorage.removeItem(PENDING); } catch {} },
  };
  const token = () => store.get()?.token;

  function show(id) {
    for (const v of ['loading', 'notfound', 'join', 'main']) $(`#${v}`).hidden = v !== id;
  }

  // ---------- Synchronisation ----------
  async function refresh() {
    try {
      S = await api(`/s/${code}/state?view=phone`);
    } catch (e) {
      if (e.status === 404) { show('notfound'); return; }
      throw e;
    }
    if (token()) {
      try {
        me = await api(`/s/${code}/me`, { token: token() });
      } catch (e) {
        if (e.status === 401) { store.clear(); me = null; } else throw e;
      }
    }
    const pending = store.pending();
    if (pending && S.phase === 'voting') { ballot = pending; if (saveState !== 'saving') save(); }
    else if (me) { ballot = me.ballot; if (pending) store.setPending(null); }
    render();
  }

  // ---------- Inscription ----------
  function profileTiles(container, selected, onPick) {
    container.innerHTML = S.profiles.map((p) => `
      <button type="button" class="profile-tile${p.id === selected ? ' on' : ''}" data-id="${p.id}">
        <span class="pt-short">${esc(p.short)}</span><span class="pt-label">${esc(p.label)}</span>
      </button>`).join('');
    container.onclick = (ev) => {
      const b = ev.target.closest('.profile-tile');
      if (!b) return;
      container.querySelectorAll('.profile-tile').forEach((x) => x.classList.toggle('on', x === b));
      onPick(b.dataset.id);
    };
  }

  let joinProfile = null;
  function renderJoin() {
    if (!$('#join-profiles').children.length) {
      profileTiles($('#join-profiles'), joinProfile, (id) => { joinProfile = id; checkJoin(); });
    }
    checkJoin();
  }
  const checkJoin = () => { $('#join-btn').disabled = !($('#join-name').value.trim() && joinProfile); };
  $('#join-name').addEventListener('input', checkJoin);
  $('#join-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#join-btn');
    btn.disabled = true;
    try {
      const r = await api(`/s/${code}/join`, { method: 'POST', body: { name: $('#join-name').value, profile: joinProfile } });
      store.set({ token: r.token, id: r.id });
      await refresh();
    } catch (e) {
      toast(e.message === 'Failed to fetch' ? 'Connexion impossible, réessayez dans un instant.' : e.message);
      btn.disabled = false;
    }
  });

  // ---------- Rendu principal ----------
  function render() {
    if (!S) return;
    if (!me) { show('join'); renderJoin(); return; }
    show('main');
    document.body.dataset.phase = S.phase;
    const prof = S.profiles.find((p) => p.id === me.profile);
    $('#me-chip').innerHTML = `<span class="me-name">${esc(me.name)}</span><span class="me-prof">${esc(prof?.short || '')}</span>`;

    renderPhaseCard();
    renderCases();
    renderBallot();
    renderProgress();
    renderReveal();
    $('#propose-btn').hidden = S.phase === 'reveal';
    $('#bottom-bar').hidden = S.phase === 'reveal';
    if (lastPhase && lastPhase !== S.phase && S.phase === 'voting') window.scrollTo({ top: 0, behavior: 'smooth' });
    lastPhase = S.phase;
  }

  function renderPhaseCard() {
    const el = $('#phase-card');
    let html = '';
    if (S.phase === 'lobby') {
      html = `<div class="pc-dot wait"></div><div><h1 class="serif">Bienvenue, ${esc(me.name)}</h1>
        <p>Le vote ouvrira dans un instant. En attendant, parcourez les cas d'usage et proposez les vôtres.</p></div>`;
    } else if (S.phase === 'voting') {
      html = `<div class="pc-dot live"></div><div><h1 class="serif">Le vote est ouvert</h1>
        <p>Choisissez les 3 cas les plus prioritaires <strong>pour une entreprise comme la vôtre</strong>, dans l'ordre.</p></div>`;
    } else {
      html = `<div class="pc-dot done"></div><div><h1 class="serif">Le vote est clos</h1>
        <p>Merci. Les résultats se dévoilent maintenant au grand écran.</p></div>`;
    }
    if (el.dataset.phase !== S.phase || el.dataset.name !== me.name) {
      el.innerHTML = html;
      el.dataset.phase = S.phase;
      el.dataset.name = me.name;
      el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    }
  }

  function renderCases() {
    const sig = S.phase + '|' + S.cases.map((c) => [c.id, c.title, c.desc, c.level, c.note].join('~')).join('|');
    const list = $('#cases');
    $('#cases-wrap').hidden = S.phase === 'reveal';
    if (sig !== casesSig) {
      casesSig = sig;
      list.innerHTML = S.cases.map((c) => `
        <button type="button" class="case lvl-bar-${c.level || 0}" data-id="${c.id}">
          <span class="case-top">${levelBadge(c, S.levels)}${c.note ? `<span class="note">${esc(c.note)}</span>` : ''}<span class="pick" aria-hidden="true"></span></span>
          <span class="case-title">${esc(c.title)}</span>
          ${c.desc ? `<span class="case-desc">${esc(c.desc)}</span>` : ''}
          ${c.source !== 'prep' && c.authorName ? `<span class="case-by">Proposé par ${esc(c.authorName)}</span>` : ''}
        </button>`).join('');
    }
    list.querySelectorAll('.case').forEach((el) => {
      const r = ballot.indexOf(el.dataset.id);
      el.classList.toggle('picked', r >= 0);
      el.querySelector('.pick').textContent = r >= 0 ? r + 1 : '';
      el.setAttribute('aria-pressed', r >= 0);
    });
  }

  $('#cases').addEventListener('click', (ev) => {
    const el = ev.target.closest('.case');
    if (!el) return;
    if (S.phase === 'lobby') { toast("Le vote n'est pas encore ouvert. Encore un instant."); return; }
    if (S.phase !== 'voting') return;
    const cid = el.dataset.id;
    if (ballot.includes(cid)) { updateBallot(ballot.filter((x) => x !== cid)); return; }
    if (ballot.length >= S.requiredChoices) {
      toast('Vos 3 choix sont faits. Retirez-en un pour en ajouter un autre.');
      $('#slots').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 300 });
      return;
    }
    updateBallot([...ballot, cid]);
    if (navigator.vibrate) navigator.vibrate(8);
  });

  // ---------- Top 3 ----------
  function renderBallot() {
    const box = $('#top3');
    box.hidden = S.phase !== 'voting';
    if (box.hidden) return;
    const n = S.requiredChoices;
    const left = n - ballot.length;
    $('#top3-hint').textContent = ballot.length === 0
      ? 'Touchez les cas ci-dessous, du plus prioritaire au moins prioritaire.'
      : left > 0 ? `Encore ${left} choix.` : "C'est enregistré. Vous pouvez modifier votre classement jusqu'à la clôture.";

    const slots = $('#slots');
    const sig = ballot.join() + '|' + n + '|' + ballot.map((cid) => S.cases.find((x) => x.id === cid)?.title).join();
    renderProgress();
    if (dragging || sig === slotsSig) return; // ne pas interrompre un geste en cours
    slotsSig = sig;
    flip(slots, '.slot', () => {
      const items = [];
      for (let i = 0; i < n; i += 1) {
        const cid = ballot[i];
        const c = cid && S.cases.find((x) => x.id === cid);
        if (c) {
          items.push(`<li class="slot filled lvl-bar-${c.level || 0}" data-key="${c.id}" data-index="${i}">
            <span class="slot-n">${i + 1}</span>
            <span class="slot-title">${esc(c.title)}</span>
            <span class="slot-actions">
              <button type="button" class="ic" data-act="up" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="ic" data-act="down" aria-label="Descendre" ${i === ballot.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="ic" data-act="rm" aria-label="Retirer">×</button>
            </span></li>`);
        } else {
          items.push(`<li class="slot empty" data-key="empty-${i}"><span class="slot-n">${i + 1}</span><span class="slot-title">${i === ballot.length ? 'Touchez un cas ci-dessous' : ''}</span></li>`);
        }
      }
      slots.innerHTML = items.join('');
    });
  }

  function renderProgress() {
    const n = S.requiredChoices;
    const dots = Array.from({ length: n }, (_, i) => `<span class="dot${i < ballot.length ? ' on' : ''}"></span>`).join('');
    const label = S.phase !== 'voting' ? (S.phase === 'lobby' ? 'En attente du vote' : '')
      : saveState === 'saving' ? 'Enregistrement…'
      : saveState === 'offline' ? 'Hors connexion : envoi dès le retour du réseau'
      : saveState === 'closed' ? 'Vote clos'
      : ballot.length >= n ? 'Enregistré ✓'
      : `${ballot.length} sur ${n}`;
    $('#progress').innerHTML = `${S.phase === 'voting' ? `<span class="dots">${dots}</span>` : ''}<span class="save ${saveState}">${label}</span>`;
  }

  $('#slots').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    const i = Number(b.closest('.slot').dataset.index);
    const next = [...ballot];
    if (b.dataset.act === 'rm') next.splice(i, 1);
    if (b.dataset.act === 'up' && i > 0) [next[i - 1], next[i]] = [next[i], next[i - 1]];
    if (b.dataset.act === 'down' && i < next.length - 1) [next[i + 1], next[i]] = [next[i], next[i + 1]];
    updateBallot(next);
  });

  // Glisser-déposer au doigt dans le top 3
  (() => {
    const slots = $('#slots');
    let drag = null;
    slots.addEventListener('pointerdown', (ev) => {
      const li = ev.target.closest('.slot.filled');
      if (!li || ev.target.closest('button')) return;
      const rows = [...slots.querySelectorAll('.slot.filled')];
      drag = { li, startY: ev.clientY, index: Number(li.dataset.index), h: li.getBoundingClientRect().height + 8, count: rows.length, moved: false };
      li.setPointerCapture(ev.pointerId);
    });
    slots.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const dy = ev.clientY - drag.startY;
      if (Math.abs(dy) > 4) drag.moved = true;
      if (!drag.moved) return;
      dragging = true;
      drag.li.classList.add('dragging');
      const min = -drag.index * drag.h;
      const max = (drag.count - 1 - drag.index) * drag.h;
      drag.li.style.transform = `translateY(${Math.max(min, Math.min(max, dy))}px)`;
    });
    const end = (ev) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      dragging = false;
      d.li.classList.remove('dragging');
      if (!d.moved) { d.li.style.transform = ''; return; }
      const dy = ev.clientY - d.startY;
      const target = Math.max(0, Math.min(d.count - 1, d.index + Math.round(dy / d.h)));
      d.li.style.transform = '';
      if (target === d.index) return;
      const next = [...ballot];
      const [moved] = next.splice(d.index, 1);
      next.splice(target, 0, moved);
      updateBallot(next);
    };
    slots.addEventListener('pointerup', end);
    slots.addEventListener('pointercancel', end);
  })();

  function updateBallot(next) {
    ballot = next;
    store.setPending(ballot);
    renderCases();
    renderBallot();
    save();
  }

  let saving = false;
  let dirty = false;
  let retryTimer = null;
  async function save() {
    if (saving) { dirty = true; return; }
    saving = true;
    saveState = 'saving';
    renderProgress();
    const sent = [...ballot];
    try {
      const r = await api(`/s/${code}/me/ballot`, { method: 'POST', token: token(), body: { ballot: sent } });
      if (!dirty) {
        store.setPending(null);
        if (r.ballot.join() !== sent.join()) { ballot = r.ballot; renderCases(); renderBallot(); }
        if (me) me.ballot = r.ballot;
      }
      saveState = 'saved';
    } catch (e) {
      if (e.status === 409) { saveState = 'closed'; store.setPending(null); }
      else if (e.status === 401) { store.clear(); me = null; render(); }
      else {
        saveState = 'offline';
        clearTimeout(retryTimer);
        retryTimer = setTimeout(save, 3000);
      }
    } finally {
      saving = false;
      if (S) renderProgress();
      if (dirty) { dirty = false; save(); }
    }
  }

  // ---------- Après le vote ----------
  function renderReveal() {
    const recap = $('#my-recap');
    const final = $('#final');
    recap.hidden = S.phase !== 'reveal';
    if (!recap.hidden) {
      recap.innerHTML = `<h2 class="serif">Votre top 3</h2><ol>${ballot.map((cid, i) => {
        const c = S.cases.find((x) => x.id === cid);
        return c ? `<li class="lvl-bar-${c.level || 0}"><span class="slot-n">${i + 1}</span>${esc(c.title)}</li>` : '';
      }).join('') || '<li class="empty">Aucun choix enregistré.</li>'}</ol>`;
    }
    const lastStep = S.steps ? S.steps.length - 1 : -1;
    final.hidden = !(S.phase === 'reveal' && S.revealStep === lastStep);
    if (!final.hidden) {
      const r = S.results;
      final.innerHTML = `<h2 class="serif">Le classement général</h2>
        <ol class="final-list">${r.ranking.slice(0, 5).map((row) => `
          <li class="${row.consensus ? 'consensus' : ''}"><span class="fr">${row.rank}</span>
          <span class="ft">${esc(row.title)}${row.consensus ? '<em>Consensus entre profils</em>' : ''}</span><span class="fp">${row.points} pts</span></li>`).join('')}</ol>`;
    }
  }

  // ---------- Feuilles ----------
  function openSheet(id) {
    $('#backdrop').hidden = false;
    const sh = $(id);
    sh.hidden = false;
    requestAnimationFrame(() => { $('#backdrop').classList.add('on'); sh.classList.add('on'); });
  }
  function closeSheets() {
    $('#backdrop').classList.remove('on');
    document.querySelectorAll('.sheet').forEach((s) => s.classList.remove('on'));
    setTimeout(() => {
      $('#backdrop').hidden = true;
      document.querySelectorAll('.sheet').forEach((s) => { s.hidden = true; });
    }, 300);
  }
  $('#backdrop').addEventListener('click', closeSheets);
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheets));

  $('#propose-btn').addEventListener('click', () => { openSheet('#sheet-propose'); setTimeout(() => $('#pr-title').focus(), 320); });
  $('#propose-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const title = $('#pr-title').value.trim();
    if (!title) return;
    try {
      await api(`/s/${code}/me/cases`, { method: 'POST', token: token(), body: { title, desc: $('#pr-desc').value } });
      $('#pr-title').value = '';
      $('#pr-desc').value = '';
      closeSheets();
      toast('Merci. Votre cas rejoint la liste commune.');
    } catch (e) {
      toast(e.message === 'Failed to fetch' ? 'Connexion impossible, réessayez dans un instant.' : e.message);
    }
  });

  let meProfile = null;
  $('#me-chip').addEventListener('click', () => {
    $('#me-name').value = me.name;
    meProfile = me.profile;
    profileTiles($('#me-profiles'), me.profile, (id) => { meProfile = id; });
    openSheet('#sheet-me');
  });
  $('#me-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api(`/s/${code}/me`, { method: 'POST', token: token(), body: { name: $('#me-name').value, profile: meProfile } });
      closeSheets();
      await refresh();
    } catch (e) { toast(e.message); }
  });

  $('#levels-link').addEventListener('click', () => {
    $('#levels-list').innerHTML = Object.entries(S.levels).map(([n, l]) => `
      <div class="level-row lvl-bar-${n}"><div><span class="lvl lvl-${n}">${l.code}</span></div>
      <div><strong>${esc(l.label)}</strong><p>${esc(l.detail)}</p><span class="delay">${esc(l.delay)}</span></div></div>`).join('');
    openSheet('#sheet-levels');
  });

  // ---------- Démarrage ----------
  if (!code) { show('notfound'); return; }
  live(code, refresh, { onStatus: (ok) => $('#conn').classList.toggle('off', !ok) });
})();
