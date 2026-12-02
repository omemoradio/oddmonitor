/* OddMonitor — Breaking News mode.
   Polls /api/breaking every 10 s. When active, the newsroom feed is replaced by a live video + live blog. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = $('breaking');
  let feedMode = false; // visitor chose to see the regular feed during breaking
  let state = null, rev = -1, seen = new Set(), firstRender = true, videoKey = '', unread = 0, timer = null;
  const baseTitle = document.title;

  // ---------- helpers ----------
  const linkify = (t) => esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');
  const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm ago';
  };
  const clock = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); const p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(t / 3600))}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`; };

  function videoHTML(v) {
    if (!v) return `<div class="bk-novideo"><span class="bk-dot"></span>LIVE COVERAGE · NO VIDEO FEED YET</div>`;
    let src = '';
    if (v.kind === 'youtube') src = `https://www.youtube.com/embed/${v.id}?autoplay=1&mute=1&playsinline=1&enablejsapi=1&rel=0`;
    else if (v.kind === 'youtube-channel') src = `https://www.youtube.com/embed/live_stream?channel=${v.id}&autoplay=1&mute=1&playsinline=1&enablejsapi=1`;
    else if (v.kind === 'twitch') src = `https://player.twitch.tv/?channel=${encodeURIComponent(v.id)}&parent=${encodeURIComponent(location.hostname)}&autoplay=true&muted=true`;
    const yt = v.kind !== 'twitch';
    return `<iframe id="bkPlayer" src="${src}" title="Live video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      <button class="bk-unmute" id="bkUnmute" type="button" data-yt="${yt ? 1 : 0}">🔊 TAP FOR SOUND</button>`;
  }

  function previewHTML(e) {
    const p = e.preview;
    if (!e.link) return '';
    if (p && p.telegram) return `<iframe class="bk-tg" src="https://t.me/${esc(p.telegram)}?embed=1&dark=1" title="Telegram post" loading="lazy"></iframe>`;
    if (!p || (!p.title && !p.image)) return `<a class="bk-card bk-card-min" href="${esc(e.link)}" target="_blank" rel="noopener"><span class="bk-card-site">${esc((p && p.site) || e.link.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])} ↗</span></a>`;
    return `<a class="bk-card" href="${esc(e.link)}" target="_blank" rel="noopener">
      ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      <span class="bk-card-body"><span class="bk-card-site">${esc(p.site || '')}</span><b>${esc(p.title || '')}</b>${p.desc ? `<span class="bk-card-desc">${esc(p.desc)}</span>` : ''}</span></a>`;
  }

  function entryHTML(e, isNew) {
    return `<li class="bk-entry${e.alert ? ' alert' : ''}${e.pinned ? ' pinned' : ''}${isNew && !reduceMotion ? ' bk-new' : ''}" data-id="${esc(e.id)}">
      <div class="bk-entry-meta"><time datetime="${esc(e.ts)}">${hhmm(e.ts)}</time><span class="bk-ago" data-ts="${esc(e.ts)}">${ago(e.ts)}</span>
        ${e.pinned ? '<span class="bk-pill pin">PINNED</span>' : ''}${e.alert ? '<span class="bk-pill alert">ALERT</span>' : ''}${isNew ? '<span class="bk-pill new">JUST IN</span>' : ''}</div>
      ${e.text ? `<div class="bk-entry-text">${linkify(e.text)}</div>` : ''}
      ${previewHTML(e)}
    </li>`;
  }

  // ---------- big moments ----------
  function stinger(headline) {
    if (reduceMotion) return;
    const el = document.createElement('div');
    el.className = 'bk-stinger';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="bk-stripes"></div><div class="bk-sting-inner"><div class="bk-sting-top">● LIVE</div><div class="bk-sting-word">BREAKING NEWS</div><div class="bk-sting-head">${esc(headline)}</div></div>`;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('out'), 2300);
    setTimeout(() => el.remove(), 2900);
  }
  function toast(e) {
    const box = $('bkToasts');
    const t = document.createElement('div');
    t.className = 'bk-toast' + (e.alert ? ' alert' : '');
    t.innerHTML = `<span class="bk-toast-tag">${e.alert ? 'ALERT' : 'NEW UPDATE'}</span><span>${esc((e.text || (e.preview && e.preview.title) || e.link || '').slice(0, 140))}</span>`;
    t.onclick = () => { const li = root.querySelector(`[data-id="${e.id}"]`); if (li) li.scrollIntoView({ behavior: 'smooth', block: 'center' }); t.remove(); };
    box.prepend(t);
    setTimeout(() => t.classList.add('out'), 6500);
    setTimeout(() => t.remove(), 7100);
    while (box.children.length > 3) box.lastChild.remove();
  }

  // ---------- render ----------
  function build(b) {
    root.innerHTML = `
      <div class="bk-banner"><span class="bk-live"><span class="bk-dot"></span>LIVE</span><span class="bk-word">BREAKING NEWS</span><span class="bk-timer mono"><span class="on">ON AIR </span><b id="bkTimer">00:00:00</b></span><button type="button" class="bk-switch" data-bk-mode="feed">VIEW NEWS FEED <span aria-hidden="true">→</span></button></div>
      <div class="bk-head"><h1 id="bkHeadline"></h1><p id="bkSub"></p></div>
      <div class="bk-grid">
        <div class="bk-video" id="bkVideo"></div>
        <aside class="bk-blog" aria-label="Live updates">
          <div class="bk-blog-head"><span><span class="bk-dot"></span>LIVE UPDATES</span><span class="mono" id="bkCount"></span></div>
          <ol class="bk-entries" id="bkEntries" aria-live="polite"></ol>
        </aside>
      </div>`;
  }
  function render(b) {
    const wasActive = state && state.active, prevStart = state && state.startedAt;
    state = b;
    if (!b.active || (wasActive && prevStart !== b.startedAt)) feedMode = false;
    document.body.classList.toggle('is-breaking', !!b.active);
    document.body.classList.toggle('bk-feed', !!b.active && feedMode);
    renderStrip(b);
    window.ODD_BREAKING = !!b.active;
    const tab = document.querySelector('.tabs a[data-view="news"]');
    if (tab) tab.innerHTML = b.active ? '<span class="bk-tabdot"></span>BREAKING' : 'NEWSROOM';
    if (!b.active) {
      root.hidden = true; root.innerHTML = ''; videoKey = ''; seen = new Set(); document.title = baseTitle;
      if (wasActive && window.ODD_RESTORE_TICKER) window.ODD_RESTORE_TICKER();
      clearInterval(timer); timer = null;
      return;
    }
    if (root.hidden || !$('bkEntries')) {
      build(b); root.hidden = false;
      const key = 'oddmonitor.stinger.' + b.startedAt;
      let shown = false; try { shown = sessionStorage.getItem(key) === '1'; sessionStorage.setItem(key, '1'); } catch {}
      if (!shown) stinger(b.headline);
    }
    $('bkHeadline').textContent = b.headline;
    if (!document.hidden) document.title = `BREAKING: ${b.headline}`;
    $('bkSub').textContent = b.sub || '';
    $('bkSub').hidden = !b.sub;
    const vk = feedMode ? 'off' : b.video ? b.video.kind + ':' + b.video.id : '';
    if (vk !== videoKey) { videoKey = vk; $('bkVideo').innerHTML = feedMode ? '' : videoHTML(b.video); }
    const fresh = b.entries.filter((e) => !seen.has(e.id));
    $('bkEntries').innerHTML = b.entries.length
      ? b.entries.map((e) => entryHTML(e, !firstRender && !seen.has(e.id))).join('')
      : '<li class="bk-empty">Updates will appear here as they come in.</li>';
    $('bkCount').textContent = b.entries.length + (b.entries.length === 1 ? ' UPDATE' : ' UPDATES');
    if (!firstRender) {
      fresh.slice(0, 3).reverse().forEach(toast);
      if (fresh.length && document.hidden) { unread += fresh.length; document.title = `(${unread}) BREAKING: ${b.headline}`; }
    }
    b.entries.forEach((e) => seen.add(e.id));
    firstRender = false;
    // the ticker turns red and runs the latest updates
    const tk = $('ticker'), ji = document.querySelector('.justin');
    if (ji) { ji.textContent = 'BREAKING'; ji.classList.add('bk-justin'); }
    if (tk) {
      const items = b.entries.filter((e) => e.text).slice(0, 8).map((e) => `<span>${hhmm(e.ts)} · ${esc(e.text.split('\n')[0].slice(0, 160))}</span>`);
      const line = (items.length ? items : [`<span>${esc(b.headline)}</span>`]).join(' &nbsp;◆&nbsp; ');
      tk.innerHTML = line + ' &nbsp;◆&nbsp; ' + line + ' &nbsp;◆&nbsp; ';
    }
    if (!timer) timer = setInterval(tick, 1000);
    tick();
  }
  function tick() {
    if (!state || !state.active) return;
    const t = $('bkTimer'); if (t) t.textContent = clock(Date.now() - new Date(state.startedAt).getTime());
    root.querySelectorAll('.bk-ago').forEach((el) => { el.textContent = ago(el.dataset.ts); });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state && state.active) { unread = 0; document.title = `BREAKING: ${state.headline}`; } });

  root.addEventListener('click', (e) => {
    const b = e.target.closest('#bkUnmute'); if (!b) return;
    const f = $('bkPlayer');
    if (b.dataset.yt === '1' && f) {
      for (const func of ['unMute', 'playVideo']) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
      b.remove();
    } else { b.textContent = 'Use the player’s volume button'; setTimeout(() => b.remove(), 2500); }
  });

  // slim red strip on top of the regular feed, to get back to the live coverage
  function renderStrip(b) {
    const strip = $('bkStrip');
    if (!b.active || !feedMode) { strip.hidden = true; return; }
    strip.hidden = false;
    strip.innerHTML = `<span class="bk-live"><span class="bk-dot"></span>LIVE</span><span class="bk-strip-text"><b>BREAKING:</b> ${esc(b.headline)}</span><button type="button" class="bk-switch" data-bk-mode="live">BACK TO LIVE COVERAGE <span aria-hidden="true">→</span></button>`;
  }
  function setMode(mode) {
    feedMode = mode === 'feed';
    if (state) render(state);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bk-mode]'); if (b) { setMode(b.dataset.bkMode); return; }
    // the red BREAKING tab always brings the visitor back to the live coverage
    const tab = e.target.closest('.tabs a[data-view="news"]');
    if (tab && state && state.active && feedMode) setMode('live');
  });

  async function poll() {
    try {
      const b = await (await fetch('/api/breaking', { cache: 'no-store' })).json();
      if (b.rev !== rev || (state && state.active !== b.active)) { rev = b.rev; render(b); }
    } catch {}
  }
  poll();
  setInterval(poll, 10000);
})();
