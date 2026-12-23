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
  let mineSig = '';
  let lastPhase = null;
  let slotsSig = '';
  let dragging = false;
  let suppressClick = false; // un glisser-déposer ne doit pas aussi compter comme un toucher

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
    renderMine();
    renderCases();
    renderBallot();
    renderProgress();
    renderReveal();
    $('#bottom-bar').hidden = S.phase !== 'voting';
    if (lastPhase && lastPhase !== S.phase) {
      if (S.phase !== 'ideas') closeSheets();
      if (S.phase === 'voting' || S.phase === 'ideas') window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    lastPhase = S.phase;
  }

  function renderPhaseCard() {
    const el = $('#phase-card');
    let html = '';
    if (S.phase === 'lobby') {
      html = `<div class="pc-dot wait"></div><div><h1 class="serif">Bienvenue, ${esc(me.name)}</h1>
        <p>Dans un instant, vous noterez <strong>vos propres cas d'usage</strong> de l'IA sur des post-it. En attendant, voici quelques exemples pour vous inspirer.</p></div>`;
    } else if (S.phase === 'ideas') {
      html = `<div class="pc-dot live"></div><div><h1 class="serif">À vous de jouer</h1>
        <p>Où l'IA vous aiderait-elle <strong>dans votre entreprise</strong> ? Écrivez un post-it par cas d'usage, autant que vous voulez.</p></div>`;
    } else if (S.phase === 'voting') {
      html = `<div class="pc-dot live"></div><div><h1 class="serif">Le vote est ouvert</h1>
        <p>Parmi les post-it de la salle, choisissez les 3 plus prioritaires <strong>pour une entreprise comme la vôtre</strong>, dans l'ordre.</p></div>`;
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
    // Avant le vote : les cas préparés, à titre d'exemples. Pendant le vote : les post-it de la salle.
    const examples = S.phase === 'lobby' || S.phase === 'ideas';
    const shown = S.cases.filter((c) => (c.source === 'prep') === examples);
    const sig = S.phase + '|' + shown.map((c) => [c.id, c.title, c.desc, c.level, c.note, c.merged].join('~')).join('|');
    const list = $('#cases');
    $('#cases-wrap').hidden = S.phase === 'reveal' || shown.length === 0;
    $('#cases-title').textContent = examples ? 'Quelques exemples pour vous inspirer' : 'Les post-it de la salle';
    const withLevels = shown.some((c) => c.level);
    $('#levels-link').hidden = !withLevels;
    $('#cases-foot').hidden = !withLevels;
    if (sig !== casesSig) {
      casesSig = sig;
      list.innerHTML = shown.map((c) => `
        <button type="button" class="case ${examples ? 'example' : 'postit-card'} lvl-bar-${c.level || 0}" data-id="${c.id}">
          <span class="case-top">${examples ? '<span class="ex-tag">Exemple</span>' : ''}${c.level ? levelBadge(c, S.levels) : ''}${c.note ? `<span class="note">${esc(c.note)}</span>` : ''}<span class="pick" aria-hidden="true"></span></span>
          <span class="case-title">${esc(c.title)}</span>
          ${c.desc ? `<span class="case-desc">${esc(c.desc)}</span>` : ''}
          ${!examples ? `<span class="case-by">${c.merged > 1 ? `${c.merged} post-it regroupés` : c.authorId === me.id ? 'Votre post-it' : c.authorName ? `Post-it de ${esc(c.authorName)}` : ''}</span>` : ''}
          ${examples && S.phase === 'ideas' ? '<span class="case-by">Touchez pour vous en inspirer</span>' : ''}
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
    if (suppressClick) { suppressClick = false; return; }
    const cid = el.dataset.id;
    if (S.phase === 'lobby') { toast('Ce sont des exemples. Vous écrirez vos propres post-it dans un instant.'); return; }
    if (S.phase === 'ideas') { const c = S.cases.find((x) => x.id === cid); if (c) openPostit(c); return; }
    if (S.phase !== 'voting') return;
    if (ballot.includes(cid)) { updateBallot(ballot.filter((x) => x !== cid)); return; }
    if (ballot.length >= S.requiredChoices) {
      toast(`Vos ${S.requiredChoices} choix sont faits. Retirez-en un pour en ajouter un autre.`);
      $('#slots').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 300 });
      return;
    }
    updateBallot([...ballot, cid]);
    if (navigator.vibrate) navigator.vibrate(8);
  });

  // ---------- Mes post-it ----------
  function renderMine() {
    const box = $('#mine');
    box.hidden = S.phase !== 'ideas';
    if (box.hidden) return;
    const mine = S.cases.filter((c) => c.source !== 'prep' && c.authorId === me.id);
    $('#mine-count').textContent = mine.length ? `${mine.length} collé${mine.length > 1 ? 's' : ''}` : '';
    const sig = mine.map((c) => [c.id, c.title, c.desc, c.merged].join('~')).join('|');
    if (sig === mineSig) return;
    mineSig = sig;
    $('#my-postits').innerHTML = mine.length ? mine.map((c, i) => `
      <div class="postit t${i % 3}" data-id="${c.id}">
        <span class="postit-t">${esc(c.title)}</span>
        ${c.desc ? `<span class="postit-d">${esc(c.desc)}</span>` : ''}
        ${c.merged > 1 ? '<span class="postit-m">Regroupé avec d\'autres</span>' : c.source === 'participant' ? '<button type="button" class="postit-x" aria-label="Retirer ce post-it">×</button>' : ''}
      </div>`).join('')
      : '<p class="postit-empty">Aucun post-it pour l\'instant. Écrivez le premier.</p>';
  }
  $('#my-postits').addEventListener('click', async (ev) => {
    const x = ev.target.closest('.postit-x');
    if (!x) return;
    x.disabled = true;
    try {
      await api(`/s/${code}/me/cases/${x.closest('.postit').dataset.id}`, { method: 'DELETE', token: token() });
      await refresh();
    } catch (e) { toast(e.message === 'Failed to fetch' ? 'Connexion impossible, réessayez dans un instant.' : e.message); x.disabled = false; }
  });

  // ---------- Top 3 ----------
  function renderBallot() {
    const box = $('#top3');
    box.hidden = S.phase !== 'voting';
    if (box.hidden) return;
    const n = S.requiredChoices;
    const left = n - ballot.length;
    $('#top3-hint').textContent = ballot.length === 0
      ? (matchMedia('(pointer: coarse)').matches
        ? 'Maintenez un post-it appuyé et glissez-le dans une case, ou touchez-le.'
        : 'Glissez les post-it dans les cases, ou cliquez simplement dessus.')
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
          items.push(`<li class="slot empty" data-key="empty-${i}" data-index="${i}"><span class="slot-n">${i + 1}</span><span class="slot-title">${i === ballot.length ? 'Déposez un post-it ici' : ''}</span></li>`);
        }
      }
      slots.innerHTML = items.join('');
    });
  }

  function renderProgress() {
    const n = S.requiredChoices;
    const dots = Array.from({ length: n }, (_, i) => `<span class="dot${i < ballot.length ? ' on' : ''}"></span>`).join('');
    const label = S.phase !== 'voting' ? ''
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

  // Glisser un post-it de la liste vers une case de priorité.
  // Souris : le glisser démarre dès que l'on bouge. Doigt : après un appui maintenu, pour ne pas gêner le défilement.
  (() => {
    const list = $('#cases');
    let d = null;
    let scrollRaf = 0;

    const slotAt = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      if (!hit) return null;
      const slot = hit.closest('#slots .slot');
      if (slot) return { index: Number(slot.dataset.index), el: slot };
      if (hit.closest('#top3')) return { index: ballot.length, el: null }; // ailleurs dans le bloc : à la suite
      return null;
    };
    const clearTargets = () => document.querySelectorAll('#slots .drop-target').forEach((x) => x.classList.remove('drop-target'));

    function activate() {
      if (!d || d.active) return;
      d.active = true;
      dragging = true;
      const r = d.el.getBoundingClientRect();
      d.dx = d.x0 - r.left;
      d.dy = d.y0 - r.top;
      const g = document.createElement('div');
      g.className = 'drag-ghost';
      g.style.width = `${Math.min(r.width, 300)}px`;
      g.textContent = S.cases.find((c) => c.id === d.cid)?.title || '';
      document.body.appendChild(g);
      d.ghost = g;
      d.el.classList.add('drag-src');
      document.body.classList.add('is-dragging');
      place();
      if (navigator.vibrate) navigator.vibrate(12);
      autoScroll();
    }
    function place() {
      d.ghost.style.transform = `translate(${d.x - Math.min(d.dx, 280)}px, ${d.y - d.dy}px) rotate(-2deg)`;
      clearTargets();
      const t = slotAt(d.x, d.y);
      if (t && t.el) t.el.classList.add('drop-target');
      $('#top3').classList.toggle('drop-over', !!t);
    }
    // Fait défiler la page quand le post-it approche du haut ou du bas de l'écran.
    function autoScroll() {
      cancelAnimationFrame(scrollRaf);
      const step = () => {
        if (!d || !d.active) return;
        const edge = 90;
        const v = d.y < edge ? -(edge - d.y) / 4 : d.y > innerHeight - edge ? (d.y - (innerHeight - edge)) / 4 : 0;
        if (v) { scrollBy(0, v); place(); }
        scrollRaf = requestAnimationFrame(step);
      };
      scrollRaf = requestAnimationFrame(step);
    }
    function finish(drop) {
      if (!d) return;
      clearTimeout(d.timer);
      const was = d;
      d = null;
      cancelAnimationFrame(scrollRaf);
      if (!was.active) return;
      dragging = false;
      was.ghost.remove();
      was.el.classList.remove('drag-src');
      document.body.classList.remove('is-dragging');
      $('#top3').classList.remove('drop-over');
      clearTargets();
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 400);
      if (!drop) { slotsSig = ''; renderBallot(); return; }
      const t = slotAt(was.x, was.y);
      if (!t) { slotsSig = ''; renderBallot(); return; }
      // Le post-it prend la place visée ; les suivants descendent, le dernier sort s'il n'y a plus de place.
      const next = ballot.filter((x) => x !== was.cid);
      next.splice(Math.min(t.index, next.length), 0, was.cid);
      slotsSig = '';
      updateBallot(next.slice(0, S.requiredChoices));
      if (navigator.vibrate) navigator.vibrate(8);
    }

    list.addEventListener('pointerdown', (ev) => {
      if (!S || S.phase !== 'voting' || ev.button > 0) return;
      const el = ev.target.closest('.case.postit-card');
      if (!el) return;
      d = { el, cid: el.dataset.id, x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY, active: false, mouse: ev.pointerType === 'mouse' };
      if (!d.mouse) d.timer = setTimeout(activate, 260);
    });
    addEventListener('pointermove', (ev) => {
      if (!d) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      const dist = Math.hypot(d.x - d.x0, d.y - d.y0);
      if (!d.active) {
        if (d.mouse && dist > 6) activate();
        else if (!d.mouse && dist > 10) finish(false); // le doigt défile : pas de glisser
        return;
      }
      ev.preventDefault();
      place();
    }, { passive: false });
    addEventListener('pointerup', () => finish(true));
    addEventListener('pointercancel', () => finish(false));
    // Empêche la page de défiler pendant qu'on glisse au doigt.
    addEventListener('touchmove', (ev) => { if (d && d.active) ev.preventDefault(); }, { passive: false });
    list.addEventListener('contextmenu', (ev) => { if (S && S.phase === 'voting') ev.preventDefault(); });
    list.addEventListener('dragstart', (ev) => ev.preventDefault());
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

  // Ouvre la feuille de saisie, vide ou pré-remplie à partir d'un exemple (à adapter).
  function openPostit(example) {
    $('#pr-title').value = example ? example.title.slice(0, 60) : '';
    $('#pr-desc').value = example ? (example.desc || '').slice(0, 200) : '';
    openSheet('#sheet-propose');
    setTimeout(() => { $('#pr-title').focus(); if (example) $('#pr-title').select(); }, 320);
  }
  $('#add-postit').addEventListener('click', () => openPostit(null));
  $('#propose-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const title = $('#pr-title').value.trim();
    if (!title) return;
    const btn = $('#pr-submit');
    btn.disabled = true;
    try {
      await api(`/s/${code}/me/cases`, { method: 'POST', token: token(), body: { title, desc: $('#pr-desc').value } });
      $('#pr-title').value = '';
      $('#pr-desc').value = '';
      closeSheets();
      toast('Post-it collé. Il apparaît au grand écran.');
      if (navigator.vibrate) navigator.vibrate(8);
      await refresh();
    } catch (e) {
      toast(e.message === 'Failed to fetch' ? 'Connexion impossible, réessayez dans un instant.' : e.message);
    } finally { btn.disabled = false; }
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
