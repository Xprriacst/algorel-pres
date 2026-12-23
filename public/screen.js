(() => {
  const { api, live, esc, flip, codeFromPath } = App;
  const $ = (s) => document.querySelector(s);
  const code = codeFromPath();
  const params = new URLSearchParams(location.search);
  if (params.get('key')) { sessionStorage.setItem('adminKey', params.get('key')); history.replaceState(null, '', location.pathname); }
  const adminKey = sessionStorage.getItem('adminKey') || localStorage.getItem('adminKey');

  let S = null;
  let shownPeople = new Set();
  let matrixSig = '';
  let currentView = null;
  let lastStepKey = '';

  // Scène fixe 1600 × 900, mise à l'échelle de l'écran (projecteur, TV, portable).
  function fit() {
    const st = $('#stage');
    const k = Math.min(innerWidth / 1600, innerHeight / 900);
    st.style.transform = `translate(-50%, -50%) scale(${k})`;
  }
  addEventListener('resize', fit);
  fit();

  async function refresh() {
    S = await api(`/s/${code}/state`);
    render();
  }

  function setView(name) {
    if (currentView === name) return;
    currentView = name;
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${name}`));
  }

  function render() {
    $('#s-title').textContent = S.name;
    $('#levels').innerHTML = Object.entries(S.levels).map(([n, l]) => `<span class="lg lvl-bar-${n}"><i></i>${l.code} ${esc(l.label)} <em>${esc(l.delay)}</em></span>`).join('');
    document.body.dataset.phase = S.phase;
    if (S.phase === 'lobby') { setView('lobby'); renderLobby(); }
    else if (S.phase === 'ideas') { setView('ideas'); renderIdeas(); }
    else if (S.phase === 'voting') { setView('voting'); renderVoting(); }
    else { setView('reveal'); renderReveal(); }
  }

  // ---------- Accueil ----------
  let qrLoaded = false;
  async function loadQr() {
    if (qrLoaded) return;
    qrLoaded = true;
    $('#qr').src = `/api/s/${code}/qr.svg`;
    $('#qr2').src = `/api/s/${code}/qr.svg`;
    $('#qr3').src = `/api/s/${code}/qr.svg`;
    const { url } = await api(`/s/${code}/link`);
    const pretty = url.replace(/^https?:\/\//, '');
    $('#url').innerHTML = `${esc(pretty.replace(/\/[A-Z]{4}$/, '/'))}<b>${code}</b>`;
    $('#url2').textContent = pretty;
    $('#url3').textContent = pretty;
  }

  function renderLobby() {
    loadQr();
    const list = $('#people');
    const prof = Object.fromEntries(S.profiles.map((p) => [p.id, p]));
    const ids = new Set(S.participants.map((p) => p.id));
    list.querySelectorAll('li').forEach((li) => { if (!ids.has(li.dataset.key)) li.remove(); });
    let delay = 0;
    for (const p of S.participants) {
      let li = list.querySelector(`li[data-key="${p.id}"]`);
      const html = `<span class="pn">${esc(p.name)}</span><span class="pp">${esc(prof[p.profile]?.label || '')}</span>`;
      if (!li) {
        li = document.createElement('li');
        li.dataset.key = p.id;
        if (!shownPeople.has(p.id)) { li.className = 'arrive'; li.style.animationDelay = `${delay}ms`; delay += 180; }
        shownPeople.add(p.id);
        list.appendChild(li);
      }
      if (li.innerHTML !== html) li.innerHTML = html;
    }
    const n = S.participants.length;
    $('#count-n').textContent = n;
    $('#count-l').textContent = n > 1 ? 'participants' : 'participant';
    $('#waiting').hidden = n > 0;
    list.classList.toggle('dense', n > 12);
  }

  // ---------- Mur de post-it ----------
  // La taille des post-it s'adapte à leur nombre pour que le mur tienne toujours à l'écran.
  const TIERS = [
    { max: 10, cols: 5, rows: 2, cls: 'xl' },
    { max: 21, cols: 7, rows: 3, cls: 'lg' },
    { max: 40, cols: 8, rows: 5, cls: 'md' },
    { max: 60, cols: 12, rows: 5, cls: 'sm' },
  ];
  const shownPostits = new Set();
  let wallSig = '';
  const postits = () => S.cases.filter((c) => c.source !== 'prep');
  // Sous-titre d'un post-it dans les résultats : niveau s'il est qualifié, sinon son auteur.
  function postitSub(id, level) {
    if (level) return `${S.levels[level].code} · ${esc(S.levels[level].label)}`;
    const c = S.cases.find((x) => x.id === id);
    if (!c) return '';
    if (c.merged > 1) return `${c.merged} post-it regroupés`;
    return c.authorName ? `Post-it de ${esc(c.authorName)}` : '';
  }

  function renderIdeas() {
    loadQr();
    const all = postits();
    const profIdx = Object.fromEntries(S.participants.map((p) => [p.id, S.profiles.findIndex((x) => x.id === p.profile)]));
    const authors = new Set(all.map((c) => c.authorId).filter(Boolean));
    $('#ideas-n').textContent = all.reduce((n, c) => n + (c.merged || 1), 0);
    $('#ideas-who').textContent = `${authors.size} contributeur${authors.size > 1 ? 's' : ''} sur ${S.participants.length}`;
    $('#ideas-legend').innerHTML = S.profiles.map((p, i) => `<span class="lgd c${i % 6}"><i></i>${esc(p.label)}</span>`).join('');
    $('#wall-empty').hidden = all.length > 0;

    const tier = TIERS.find((t) => all.length <= t.max) || TIERS[TIERS.length - 1];
    // Au-delà de la capacité du mur, on garde les plus récents et une case « + N autres ».
    const shown = all.length > tier.max ? all.slice(-(tier.max - 1)) : all;
    const hiddenCount = all.length - shown.length;
    const wall = $('#wall');
    const sig = tier.cls + '|' + hiddenCount + '|' + shown.map((c) => [c.id, c.title, c.merged, profIdx[c.authorId]].join('~')).join('|');
    if (sig === wallSig) return;
    wallSig = sig;
    wall.className = `wall ${tier.cls}`;
    wall.style.setProperty('--cols', tier.cols);
    wall.style.setProperty('--rows', tier.rows);
    flip(wall, '.pi', () => {
      wall.innerHTML = shown.map((c, i) => {
        const fresh = !shownPostits.has(c.id);
        shownPostits.add(c.id);
        const k = profIdx[c.authorId] >= 0 ? profIdx[c.authorId] % 6 : 0;
        return `<div class="pi c${k} t${i % 5}${fresh ? ' fresh' : ''}" data-key="${c.id}">
          <span class="pi-t">${esc(c.title)}</span>
          ${c.merged > 1 ? `<span class="pi-m">×${c.merged}</span>` : ''}
          <span class="pi-a">${esc(c.authorName || '')}</span>
        </div>`;
      }).join('') + (hiddenCount > 0 ? `<div class="pi more" data-key="more"><span class="pi-t">+ ${hiddenCount} autres</span></div>` : '');
    });
  }

  // ---------- Vote ----------
  function renderVoting() {
    loadQr();
    const list = $('#voters');
    const ids = new Set(S.participants.map((p) => p.id));
    list.querySelectorAll('li').forEach((li) => { if (!ids.has(li.dataset.key)) li.remove(); });
    for (const p of S.participants) {
      let li = list.querySelector(`li[data-key="${p.id}"]`);
      if (!li) {
        li = document.createElement('li');
        li.dataset.key = p.id;
        li.innerHTML = `<span class="vn"></span><span class="vs"><i class="thinking"><b></b><b></b><b></b></i><i class="check">✓</i></span>`;
        li.className = 'arrive';
        list.appendChild(li);
      }
      li.querySelector('.vn').textContent = p.name;
      li.classList.toggle('done', p.voted);
    }
    const voted = S.participants.filter((p) => p.voted).length;
    const total = S.participants.length;
    $('#vote-n').textContent = voted;
    $('#vote-total').textContent = total;
    $('#vote-bar').style.width = total ? `${(voted / total) * 100}%` : '0';
    list.classList.toggle('dense', total > 16);
  }

  // ---------- Révélation ----------
  function showRv(id) {
    document.querySelectorAll('.rv').forEach((el) => el.classList.toggle('on', el.id === id));
  }

  function countUp(el, to, ms = 1400) {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderReveal() {
    const r = S.results;
    const step = S.steps[Math.min(S.revealStep, S.steps.length - 1)];
    const stepKey = `${S.revealStep}|${r.voters}|${r.choices}`;
    const changed = stepKey !== lastStepKey;
    lastStepKey = stepKey;

    if (step.kind === 'intro') {
      showRv('rv-intro');
      if (changed) {
        const nb = r.voters;
        $('#intro-line').innerHTML = `<span class="num" id="n1">0</span> ${nb > 1 ? 'participants' : 'participant'}<span class="sep">·</span><span class="num" id="n2">0</span> choix`;
        countUp($('#n1'), nb);
        countUp($('#n2'), r.choices, 1800);
        $('#intro-sub').textContent = r.profiles.length > 1
          ? `Découvrons d'abord les priorités de chaque taille d'entreprise, puis le classement général.`
          : 'Découvrons le classement.';
      }
      return;
    }
    if (step.kind === 'profile' || step.kind === 'consensus') {
      showRv('rv-matrix');
      renderMatrix(r, step);
      return;
    }
    if (step.kind === 'ranking') {
      showRv('rv-ranking');
      if (changed) renderRanking(r);
    }
  }

  function matrixRows(r) {
    // On affiche tous les cas (pas d'indice sur les absents), sauf si la liste est trop longue.
    const all = [...r.ranking, ...r.unscored];
    const order = Object.fromEntries(S.cases.map((c, i) => [c.id, i]));
    let rows = all.length <= 12 ? all : r.ranking.slice(0, 12);
    rows = [...rows].sort((a, b) => order[a.id] - order[b.id]);
    return rows;
  }

  function renderMatrix(r, step) {
    const box = $('#matrix');
    const rows = matrixRows(r);
    const cols = r.profiles;
    const sig = rows.map((x) => x.id + ':' + x.points).join(',') + '|' + cols.map((c) => c.id + c.voters).join(',');
    const revealedCols = step.kind === 'consensus' ? cols.length : step.index + 1;
    const isConsensus = step.kind === 'consensus';

    if (sig !== matrixSig) {
      matrixSig = sig;
      box.style.setProperty('--cols', cols.length);
      box.innerHTML = `
        <div class="mrow mhead" data-key="head">
          <div class="mc mcase"></div>
          ${cols.map((c, j) => `<div class="mc mcol" data-col="${j}"><span class="ml">${esc(c.label)}</span><span class="mv">${c.voters} ${c.voters > 1 ? 'votants' : 'votant'}</span></div>`).join('')}
          <div class="mc mtot">Points</div>
        </div>
        ${rows.map((row) => `
        <div class="mrow lvl-bar-${row.level || 0}${row.consensus ? ' is-consensus' : ''}" data-key="${row.id}">
          <div class="mc mcase"><span class="mt">${esc(row.title)}</span><span class="mlvl">${postitSub(row.id, row.level)}</span></div>
          ${cols.map((c, j) => {
            const pp = row.perProfile[c.id];
            const rank = pp?.rank;
            const cls = !rank ? 'none' : rank <= 3 ? `top r${rank}` : 'low';
            return `<div class="mc cell ${cls}" data-col="${j}"><span>${rank ? rank : '–'}</span></div>`;
          }).join('')}
          <div class="mc mtot"><span>${row.points || '–'}</span></div>
        </div>`).join('')}`;
    }

    // Ordre des lignes : ordre d'origine pendant le dévoilement, rang général à l'étape consensus.
    const wantOrder = isConsensus
      ? [...rows].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)).map((x) => x.id)
      : rows.map((x) => x.id);
    const current = [...box.querySelectorAll('.mrow:not(.mhead)')].map((el) => el.dataset.key);
    if (current.join() !== wantOrder.join()) {
      flip(box, '.mrow', () => {
        for (const id of wantOrder) box.appendChild(box.querySelector(`.mrow[data-key="${id}"]`));
      });
    }

    box.querySelectorAll('[data-col]').forEach((el) => {
      const j = Number(el.dataset.col);
      const on = j < revealedCols;
      if (on && !el.classList.contains('on')) {
        const rowIdx = [...box.children].indexOf(el.parentElement);
        el.style.transitionDelay = j === revealedCols - 1 && !isConsensus ? `${120 + rowIdx * 90}ms` : '0ms';
      }
      el.classList.toggle('on', on);
      el.classList.toggle('current', j === revealedCols - 1 && !isConsensus);
    });
    box.classList.toggle('consensus-mode', isConsensus);

    const note = $('#consensus-note');
    if (isConsensus) {
      const n = r.consensus.length;
      $('#matrix-eyebrow').textContent = 'Ce qui rassemble';
      $('#matrix-title').textContent = n
        ? `${n} cas d'usage ${n > 1 ? 'font' : 'fait'} consensus entre les tailles d'entreprise`
        : 'Des priorités propres à chaque taille d\'entreprise';
      note.innerHTML = n
        ? `<span class="cn-mark"></span><span>Plébiscités par plusieurs profils : <strong>candidats à une mutualisation au sein du réseau</strong>.</span>`
        : 'Aucun cas ne figure dans le top 3 de plusieurs profils : un signal en soi, à discuter ensemble.';
      note.classList.add('on');
    } else {
      const c = cols[step.index];
      $('#matrix-eyebrow').textContent = `Profil ${step.index + 1} sur ${cols.length}`;
      $('#matrix-title').textContent = c ? `Entreprises de ${c.label.charAt(0).toLowerCase()}${c.label.slice(1)}` : '';
      note.classList.remove('on');
    }
  }

  function renderRanking(r) {
    const list = $('#ranking');
    const rows = r.ranking.slice(0, 10);
    const n = rows.length;
    const max = r.maxPoints || 1;
    list.innerHTML = rows.map((row, i) => {
      // Dévoilement du dernier au premier ; le premier arrive après une courte pause.
      const delay = (n - 1 - i) * 520 + (i === 0 ? 700 : 0) + 300;
      return `<li class="rk lvl-bar-${row.level || 0}${i === 0 ? ' first' : ''}" style="--d:${delay}ms;--w:${(row.points / max) * 100}%">
        <span class="rk-n">${row.rank}</span>
        <span class="rk-t">${esc(row.title)}<em>${postitSub(row.id, row.level)}</em></span>
        <span class="rk-bar"><i></i></span>
        <span class="rk-p"><b>${row.points}</b> ${row.points > 1 ? 'pts' : 'pt'}</span>
      </li>`;
    }).join('');
    list.classList.remove('go');
    void list.offsetWidth;
    list.classList.add('go');
  }

  // ---------- Télécommande (clavier ou présentateur) ----------
  addEventListener('keydown', async (ev) => {
    if (ev.key === 'f' || ev.key === 'F') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); return; }
    if (!adminKey || !S || S.phase !== 'reveal') return;
    const next = ['ArrowRight', ' ', 'PageDown', 'Enter'].includes(ev.key);
    const prev = ['ArrowLeft', 'PageUp', 'Backspace'].includes(ev.key);
    if (!next && !prev) return;
    ev.preventDefault();
    try { await api(`/admin/s/${code}/reveal`, { method: 'POST', admin: adminKey, body: { delta: next ? 1 : -1 } }); } catch {}
  });
  document.addEventListener('dblclick', () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); });

  live(code, refresh, { onStatus: (ok) => $('#conn').classList.toggle('off', !ok) });
})();
