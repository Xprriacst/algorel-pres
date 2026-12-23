// Outils partagés : appels API, connexion temps réel résiliente, petites aides d'affichage.
window.App = (() => {
  async function api(path, { method = 'GET', body, token, admin } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['X-Token'] = token;
    if (admin) headers['X-Admin-Key'] = admin;
    const res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Erreur ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // Appelle `refresh()` à chaque changement côté serveur.
  // Flux SSE en priorité ; si le flux est coupé (veille, réseau), on interroge toutes les 3 s.
  function live(code, refresh, { onStatus, events = `/api/s/${code}/events` } = {}) {
    let es = null;
    let lastVersion = null;
    let lastMessage = 0;
    let running = false;
    let again = false;

    async function run() {
      if (running) { again = true; return; }
      running = true;
      try {
        await refresh();
        onStatus?.(true);
      } catch (e) {
        onStatus?.(false, e);
      } finally {
        running = false;
        if (again) { again = false; run(); }
      }
    }

    function connect() {
      if (es) es.close();
      es = new EventSource(events);
      es.onmessage = (ev) => {
        lastMessage = Date.now();
        const v = Number(ev.data);
        if (v !== lastVersion) { lastVersion = v; run(); }
      };
      es.onopen = () => { lastMessage = Date.now(); onStatus?.(true); };
      es.onerror = () => { onStatus?.(es.readyState === EventSource.OPEN); };
    }

    connect();
    run();
    setInterval(() => {
      const healthy = es && es.readyState === EventSource.OPEN && Date.now() - lastMessage < 45000;
      if (!healthy) run();
      if (es && es.readyState === EventSource.CLOSED) connect();
    }, 3000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { connect(); run(); }
    });
    window.addEventListener('online', () => { connect(); run(); });
    return { refresh: run };
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function levelBadge(c, levels) {
    if (!c.level) return '<span class="lvl lvl-0">À qualifier</span>';
    const l = levels[c.level];
    return `<span class="lvl lvl-${c.level}" title="${esc(l.label)} · ${esc(l.delay)}">${l.code} · ${esc(l.label)}</span>`;
  }

  let toastTimer;
  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  // Animation FLIP : mémorise les positions, puis anime vers les nouvelles après rendu.
  function flip(container, selector, mutate) {
    const before = new Map();
    container.querySelectorAll(selector).forEach((el) => before.set(el.dataset.key, el.getBoundingClientRect()));
    mutate();
    container.querySelectorAll(selector).forEach((el) => {
      const b = before.get(el.dataset.key);
      if (!b) return;
      const a = el.getBoundingClientRect();
      const dx = b.left - a.left;
      const dy = b.top - a.top;
      if (!dx && !dy) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    });
  }

  const codeFromPath = () => (location.pathname.match(/([A-Za-z]{4})\/?$/) || [])[1]?.toUpperCase();

  return { api, live, esc, levelBadge, toast, flip, codeFromPath };
})();
