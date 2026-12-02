/* OddMonitor — front end. Plain JS, no build step. */
(() => {
  'use strict';

  // ---------- config ----------
  const CATS = {
    animals: { label: 'ANIMALS ON THE LOOSE', short: 'ANIMALS', color: '#C6F432', border: '#2E3A1A' },
    records: { label: 'WORLD RECORDS', short: 'RECORDS', color: '#FF8A3D', border: '#3D2A1C' },
    lottery: { label: 'LOTTERY LUCK', short: 'LOTTERY', color: '#7CC4FF', border: '#1C3043' },
    finds:   { label: 'STRANGE FINDS', short: 'STRANGE FINDS', color: '#E59CFF', border: '#3A2443' },
    good:    { label: 'GOOD SAMARITANS', short: 'SAMARITANS', color: '#FFD45C', border: '#3D3518' },
    odd:     { label: 'PURE ODDITY', short: 'ODDITY', color: '#9FB3C8', border: '#2A3340' },
  };
  const CITIES = [
    ['ny', 'NEW YORK', 'America/New_York'], ['la', 'LOS ANGELES', 'America/Los_Angeles'], ['sp', 'SÃO PAULO', 'America/Sao_Paulo'],
    ['lon', 'LONDON', 'Europe/London'], ['par', 'PARIS', 'Europe/Paris'], ['ber', 'BERLIN', 'Europe/Berlin'],
    ['tlv', 'TEL AVIV', 'Asia/Jerusalem'], ['dxb', 'DUBAI', 'Asia/Dubai'], ['mum', 'MUMBAI', 'Asia/Kolkata'], ['hk', 'HONG KONG', 'Asia/Hong_Kong'],
    ['tyo', 'TOKYO', 'Asia/Tokyo'], ['syd', 'SYDNEY', 'Australia/Sydney'], ['utc', 'UTC', 'UTC'],
  ];
  const RANGES = { '24H': 1, '3D': 3, '7D': 7 };
  const RANGE_WORD = { '24H': 'DAY', '3D': 'LAST 3 DAYS', '7D': 'WEEK' };

  // Games, fake headlines, TV channels and radio stations come from the server (/api/config), edited in /admin.
  let GAMES = [], FAKES = [], CHANNELS = [], RADIOS = [];

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('oddmonitor.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('oddmonitor.' + k, JSON.stringify(v)); } catch {} },
  };
  const ago = (iso) => {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 10) return 'just now';
    if (s < 60) return Math.floor(s) + 's ago';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  };
  const domain = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const prio = (score) => (score >= 8.5 ? 'FLASH' : score >= 7.5 ? 'URGENT' : 'BULLETIN');
  const slugOf = (it) => 'ODD/' + (parseInt(it.id.slice(0, 6), 16) % 9000 + 1000);
  const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const todayKey = () => new Date().toISOString().slice(0, 10);
  let noTrack = false;
  try { noTrack = localStorage.getItem('oddmonitor.noTrack') === '1'; } catch {}
  // Cloudflare Web Analytics (cookieless) – loaded only when the server set a token and this browser isn't opted out
  (() => {
    const m = document.querySelector('meta[name="cf-beacon"]');
    if (!m || noTrack) return;
    const s = document.createElement('script');
    s.defer = true; s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token: m.content }));
    document.head.appendChild(s);
  })();
  function track(e, id) {
    if (noTrack) return;
    try {
      const payload = id ? { e, id } : { e };
      if (e === 'open' && document.referrer) payload.ref = document.referrer;
      const body = JSON.stringify(payload);
      if (!(navigator.sendBeacon && navigator.sendBeacon('/api/stats', new Blob([body], { type: 'application/json' }))))
        fetch('/api/stats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    } catch {}
  }
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- state ----------
  const S = {
    data: null, items: [], seen: new Set(), feed: [], queue: [], landedId: null,
    filter: 'all', range: '24H', view: 'news', open: new Set(), heroId: null, heroSince: 0,
    clocks: store.get('clocks', ['ny', 'lon', 'tyo']),
    game: 'odd', channel: 'sky', radio: null,
    readers: 1800 + Math.floor(Math.random() * 1200), bootAt: Date.now(),
    prevIndex: null,
  };
  if (!Array.isArray(S.clocks) || S.clocks.length !== 3) S.clocks = ['ny', 'lon', 'tyo'];

  // ---------- data ----------
  async function load() {
    try {
      const r = await fetch('/api/news', { cache: 'no-store' });
      const d = await r.json();
      const items = (d.items || []).slice().sort((a, b) => b.published.localeCompare(a.published));
      const first = !S.data;
      S.data = d; S.items = items; S.pinned = d.pinned || null;
      if (first) {
        S.feed = items.slice(5, 15);
        S.queue = items.slice(0, 5).reverse();
        items.forEach((i) => S.seen.add(i.id));
      } else {
        items.filter((i) => !S.seen.has(i.id)).reverse().forEach((i) => { S.seen.add(i.id); S.queue.push(i); });
      }
      renderAllNews();
    } catch (e) {
      $('updated').textContent = 'feed offline — retrying';
    }
  }

  // ---------- header ----------
  function renderClocks() {
    const now = new Date();
    $('clocks').innerHTML = S.clocks.map((key, slot) => {
      const c = CITIES.find((x) => x[0] === key) || CITIES[0];
      const opts = CITIES.map(([k, l]) => `<option value="${k}"${k === c[0] ? ' selected' : ''}>${l}</option>`).join('');
      const t = now.toLocaleTimeString('en-GB', { timeZone: c[2], hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return `<div class="clock"><select aria-label="Clock ${slot + 1} city" data-slot="${slot}">${opts}</select><span>${t}</span></div>`;
    }).join('');
  }
  function tickClocks() {
    const now = new Date();
    document.querySelectorAll('.clock').forEach((el, slot) => {
      const c = CITIES.find((x) => x[0] === S.clocks[slot]) || CITIES[0];
      el.querySelector('span').textContent = now.toLocaleTimeString('en-GB', { timeZone: c[2], hour: '2-digit', minute: '2-digit', second: '2-digit' });
    });
  }
  $('clocks').addEventListener('change', (e) => {
    const slot = +e.target.dataset.slot; S.clocks[slot] = e.target.value; store.set('clocks', S.clocks); tickClocks();
  });

  // ---------- newsroom ----------
  function inRange(it) { return Date.now() - new Date(it.published).getTime() <= RANGES[S.range] * 86400000; }

  function renderChips() {
    const counts = {};
    S.items.forEach((i) => { counts[i.cat] = (counts[i.cat] || 0) + 1; });
    const chip = (k, label, color, border) => `<button class="chip${S.filter === k ? ' on' : ''}" data-filter="${k}" style="color:${color};${S.filter === k ? '' : `border-color:${border}`}">${k === 'all' ? '' : '● '}${label}</button>`;
    $('chips').innerHTML = chip('all', 'ALL', '#E6E8EB', '#3A4352') +
      Object.entries(CATS).filter(([k]) => counts[k]).map(([k, c]) => chip(k, c.label, c.color, c.border)).join('');
    $('ranges').innerHTML = Object.keys(RANGES).map((r) => `<button class="range${S.range === r ? ' on' : ''}" data-range="${r}">${r}</button>`).join('');
    const feeds = S.data?.feeds || [], up = feeds.filter((f) => f.ok).length;
    $('wiresSum').innerHTML = `<span class="dot${up ? ' pulse' : ''}" style="background:${up === feeds.length ? 'var(--accent)' : up ? '#FFD45C' : 'var(--orange)'}"></span>WIRES ${up}/${feeds.length} ONLINE <span class="chev" aria-hidden="true">▾</span>`;
    $('wires').innerHTML = feeds.map((f) =>
      `<div><span class="dot" style="background:${f.ok ? 'var(--accent)' : 'var(--orange)'}"></span>${esc(f.name)}<span class="muted">${f.ok ? f.count + ' stories' : 'not responding'}</span></div>`).join('');
  }
  document.addEventListener('click', (e) => { const box = $('wiresBox'); if (box.open && !box.contains(e.target)) box.open = false; });
  $('chips').addEventListener('click', (e) => { const b = e.target.closest('[data-filter]'); if (!b) return; S.filter = b.dataset.filter; renderChips(); renderFeed(); });
  $('ranges').addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (!b) return; S.range = b.dataset.range; renderChips(); renderHero(); renderIndex(); renderSpots(); });

  function renderHero() {
    const queued = new Set(S.queue.map((i) => i.id));
    const live = S.items.filter((i) => !queued.has(i.id));
    let pool = live.filter(inRange);
    if (!pool.length) pool = live.filter((i) => Date.now() - new Date(i.published).getTime() <= 7 * 86400000);
    if (!pool.length) pool = live;
    const pin = S.pinned && S.items.find((i) => i.id === S.pinned);
    const top = pin || pool.slice().sort((a, b) => b.score - a.score)[0];
    if (!top) return;
    const changed = S.heroId && S.heroId !== top.id;
    if (S.heroId !== top.id) { S.heroId = top.id; S.heroSince = Date.now(); }
    const fresh = changed || Date.now() - S.heroSince < 20000 && S.heroSince > S.bootAt + 5000;
    const c = CATS[top.cat] || CATS.odd;
    const hero = $('hero');
    hero.classList.toggle('takeover', !!changed && !reduceMotion);
    hero.innerHTML = `<div class="txt">
        <div class="mono tiny hero-tags"><span class="tag${fresh || pin ? ' leader' : ''}">${pin ? 'EDITOR’S PICK' : fresh ? 'NEW LEADER' : 'LIVE RANKING'}</span><span class="accent">${pin ? 'THE WEIRDEST STORY RIGHT NOW' : 'CURRENT WEIRDEST OF THE ' + RANGE_WORD[S.range]}</span></div>
        <h1><a href="${esc(top.link)}" target="_blank" rel="noopener" data-track="${esc(top.id)}">${esc(top.title)}</a></h1>
        ${top.summary ? `<p>${esc(top.summary)}</p>` : ''}
        <div class="meta"><span style="color:${c.color}">${c.short}</span>${top.place ? `<span>${esc(top.place)}</span>` : ''}<a class="src" href="${esc(top.link)}" target="_blank" rel="noopener" data-track="${esc(top.id)}">${esc(top.site || domain(top.link) || top.source)} ↗</a><span>${ago(top.published)}</span><span style="color:var(--text)"><span class="dot red pulse"></span><span id="readers">${S.readers.toLocaleString('en-US')}</span> reading now</span></div>
        <div class="mono tiny muted">${pin ? 'Chosen by the OddMonitor desk.' : 'Holds the top spot until a weirder story lands.'}</div>
      </div>
      <div class="gauge" id="gauge"><b>${top.score.toFixed(1)}</b><span>WEIRD SCORE</span></div>`;
    if (changed) setTimeout(() => hero.classList.remove('takeover'), 1800);
    const g = $('gauge');
    requestAnimationFrame(() => requestAnimationFrame(() => g.style.setProperty('--p', top.score * 10)));
  }

  function cardHTML(it, isNew) {
    const c = CATS[it.cat] || CATS.odd;
    const open = S.open.has(it.id);
    const src = it.site || domain(it.link) || it.source;
    return `<article class="card${isNew && !reduceMotion ? ' landing' : ''}${open ? ' open' : ''}" data-id="${esc(it.id)}">
      <button class="card-main" aria-expanded="${open}" aria-controls="more-${esc(it.id)}">
        <span class="top-line"><span style="color:${c.color}">${c.short}${it.place ? ' · ' + esc(it.place.toUpperCase()) : ''}</span><span class="accent">${it.score.toFixed(1)} <span class="chev" aria-hidden="true">▾</span></span></span>
        <h3>${esc(it.title)}</h3>
      </button>
      <div class="card-more" id="more-${esc(it.id)}"${open ? '' : ' hidden'}>
        <p>${it.summary ? esc(it.summary) : 'The wire carried only the headline.'}</p>
        <a class="read" href="${esc(it.link)}" target="_blank" rel="noopener" data-track="${esc(it.id)}">Read the full story at ${esc(src)} ↗</a>
      </div>
      <div class="bottom">${isNew ? '<span class="new-badge">NEW</span>' : ''}<span>${slugOf(it)} · <a class="src" href="${esc(it.link)}" target="_blank" rel="noopener" data-track="${esc(it.id)}">${esc(it.source)} ↗</a></span><span class="ago" data-ts="${esc(it.published)}">${ago(it.published)}</span></div>
    </article>`;
  }
  function renderFeed() {
    const list = S.filter === 'all' ? S.feed : S.items.filter((i) => i.cat === S.filter).slice(0, 10);
    $('feed').innerHTML = list.length ? list.map((it) => cardHTML(it, S.filter === 'all' && it.id === S.landedId)).join('') : '<div class="empty">No stories in this category yet.</div>';
  }

  $('feed').addEventListener('click', (e) => {
    const b = e.target.closest('.card-main'); if (!b) return;
    const card = b.closest('.card'); const id = card.dataset.id;
    const open = !S.open.has(id);
    open ? S.open.add(id) : S.open.delete(id);
    card.classList.toggle('open', open); b.setAttribute('aria-expanded', open);
    card.querySelector('.card-more').hidden = !open;
    if (open) track('expand', id);
  });
  document.addEventListener('click', (e) => { const a = e.target.closest('a[data-track]'); if (a) track('click', a.dataset.track); });

  function renderIndex() {
    const recent = S.feed.length ? S.feed.slice(0, 14).reverse() : S.items.slice(0, 14).reverse();
    if (!recent.length) return;
    const avg = recent.reduce((s, i) => s + i.score, 0) / recent.length;
    const idx = Math.round(Math.min(99, Math.max(1, (avg - 4.5) * 23)));
    const d = S.prevIndex == null ? 0 : idx - S.prevIndex;
    S.prevIndex = idx;
    $('idxVal').textContent = idx;
    $('idxTrend').textContent = (d >= 0 ? '▲ +' : '▼ ') + d + ' last story';
    $('idxLevel').textContent = idx >= 85 ? 'Maximum Bizarre' : idx >= 70 ? 'Elevated Peculiarity' : idx >= 55 ? 'Mildly Quirky' : 'Disturbingly Normal';
    $('bars').innerHTML = recent.map((i) => `<i style="height:${Math.round(Math.max(8, (i.score - 5) * 20))}%" title="${esc(i.title)}"></i>`).join('');
  }

  // Flags from flagcdn.com (images, because emoji flags don't render on Windows). US states get their own state flag.
  const US_STATES = { Alabama: 'al', Alaska: 'ak', Arizona: 'az', Arkansas: 'ar', California: 'ca', Colorado: 'co', Connecticut: 'ct', Delaware: 'de', Florida: 'fl', Georgia: 'ga', Hawaii: 'hi', Idaho: 'id', Illinois: 'il', Indiana: 'in', Iowa: 'ia', Kansas: 'ks', Kentucky: 'ky', Louisiana: 'la', Maine: 'me', Maryland: 'md', Massachusetts: 'ma', Michigan: 'mi', Minnesota: 'mn', Mississippi: 'ms', Missouri: 'mo', Montana: 'mt', Nebraska: 'ne', Nevada: 'nv', 'New Hampshire': 'nh', 'New Jersey': 'nj', 'New Mexico': 'nm', 'New York': 'ny', 'North Carolina': 'nc', 'North Dakota': 'nd', Ohio: 'oh', Oklahoma: 'ok', Oregon: 'or', Pennsylvania: 'pa', 'Rhode Island': 'ri', 'South Carolina': 'sc', 'South Dakota': 'sd', Tennessee: 'tn', Texas: 'tx', Utah: 'ut', Vermont: 'vt', Virginia: 'va', Washington: 'wa', 'West Virginia': 'wv', Wisconsin: 'wi', Wyoming: 'wy' };
  const COUNTRIES = { Ontario: 'ca', Quebec: 'ca', 'British Columbia': 'ca', Alberta: 'ca', Canada: 'ca', England: 'gb-eng', Scotland: 'gb-sct', Wales: 'gb-wls', Britain: 'gb', London: 'gb', Ireland: 'ie', France: 'fr', Germany: 'de', Italy: 'it', Spain: 'es', Portugal: 'pt', Netherlands: 'nl', Belgium: 'be', Sweden: 'se', Norway: 'no', Denmark: 'dk', Finland: 'fi', Poland: 'pl', Russia: 'ru', Ukraine: 'ua', Turkey: 'tr', Greece: 'gr', Japan: 'jp', China: 'cn', India: 'in', Thailand: 'th', Vietnam: 'vn', Indonesia: 'id', Philippines: 'ph', Australia: 'au', Queensland: 'au', 'New Zealand': 'nz', Brazil: 'br', Mexico: 'mx', Argentina: 'ar', Chile: 'cl', Peru: 'pe', Colombia: 'co', 'South Africa': 'za', Kenya: 'ke', Nigeria: 'ng', Egypt: 'eg', UAE: 'ae', Israel: 'il', Iceland: 'is', Switzerland: 'ch', Austria: 'at' };
  const flagCode = (place) => (US_STATES[place] ? 'us-' + US_STATES[place] : COUNTRIES[place] || '');
  const flagHTML = (place) => {
    const c = flagCode(place);
    if (!c) return `<span class="flag flag-none" aria-hidden="true">${place === 'Mars' ? '🪐' : '◌'}</span>`;
    return `<img class="flag" src="https://flagcdn.com/w40/${c}.png" srcset="https://flagcdn.com/w80/${c}.png 2x" width="22" height="16" alt="" aria-hidden="true" loading="lazy" onerror="this.style.visibility='hidden'">`;
  };

  function renderSpots() {
    const counts = {};
    (S.items.filter(inRange).length ? S.items.filter(inRange) : S.items).forEach((i) => { if (i.place) counts[i.place] = (counts[i.place] || 0) + 1; });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    $('spots').innerHTML = top.length ? top.map(([p, n], i) => `<li><span class="rank">0${i + 1}</span>${flagHTML(p)}<span class="name">${esc(p)}</span><span class="num">${n}</span></li>`).join('') : '<li class="muted">Waiting for stories…</li>';
  }

  function renderTicker() {
    if (window.ODD_BREAKING) return; // breaking mode owns the ticker
    const t = S.items.slice(0, 10).map((i) => `<a href="${esc(i.link)}" target="_blank" rel="noopener" data-track="${esc(i.id)}">${esc(i.title)}</a>`).join(' &nbsp;◆&nbsp; ');
    $('ticker').innerHTML = t + ' &nbsp;◆&nbsp; ' + t + ' &nbsp;◆&nbsp; ';
  }

  window.ODD_RESTORE_TICKER = () => { const ji = document.querySelector('.justin'); if (ji) { ji.textContent = 'JUST IN'; ji.classList.remove('bk-justin'); } renderTicker(); };
  function renderAllNews() {
    $('storyCount').textContent = S.items.length.toLocaleString('en-US');
    if (S.data?.updated) $('updated').textContent = 'wires checked ' + ago(S.data.updated);
    renderChips(); renderHero(); renderFeed(); renderIndex(); renderSpots(); renderTicker();
  }

  // ---------- the wire (teletype) ----------
  const wire = $('wireText'), wireStatus = $('wireStatus');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function setStatus(text, color) { wireStatus.innerHTML = `<span class="dot pulse" style="background:${color}"></span>${text}`; wireStatus.style.color = color; }

  async function wireLoop() {
    await sleep(1200);
    for (;;) {
      const it = S.queue.shift();
      if (!it) {
        wire.classList.add('idle');
        const n = (S.data?.feeds || []).filter((f) => f.ok).length;
        wire.innerHTML = esc(`STANDING BY\nMONITORING ${n} WIRES FOR ODDITIES…`) + '<span class="cursor"></span>';
        setStatus('STANDING BY', 'var(--muted)');
        await sleep(4000);
        continue;
      }
      wire.classList.remove('idle');
      setStatus('RECEIVING', 'var(--orange)');
      const text = `${slugOf(it)}  ${prio(it.score)}\n${(it.place || it.source).toUpperCase()} (ODDWIRE) —\n${it.title}.`;
      if (reduceMotion) { wire.innerHTML = esc(text) + '<span class="cursor"></span>'; }
      else {
        for (let i = 2; i <= text.length + 1; i += 2) { wire.innerHTML = esc(text.slice(0, i)) + '<span class="cursor"></span>'; await sleep(38); }
      }
      for (let s = 10; s >= 1; s--) { setStatus(`RECEIVED · FILING IN ${s}s`, 'var(--accent)'); await sleep(1000); }
      S.feed = [it, ...S.feed.filter((f) => f.id !== it.id)].slice(0, 10);
      S.landedId = it.id;
      wire.innerHTML = '<span class="cursor"></span>';
      renderFeed(); renderIndex(); renderHero();
      await sleep(900);
    }
  }

  // ---------- games ----------
  function dailyQuiz() {
    const rnd = seeded(parseInt(todayKey().replace(/-/g, ''), 10));
    const reals = S.items.filter((i) => !i.seed).slice(0, 40).slice().sort(() => rnd() - 0.5).slice(0, 4).map((i) => ({ h: i.title, real: true, link: i.link }));
    const fakes = FAKES.slice().sort(() => rnd() - 0.5).slice(0, 4).map((h) => ({ h, real: false }));
    return [...reals, ...fakes].sort(() => rnd() - 0.5);
  }
  let quiz = null;
  function quizState() {
    let st = store.get('quiz', null);
    if (!st || st.day !== todayKey() || !Array.isArray(st.q) || !st.q.length) {
      st = { day: todayKey(), i: 0, score: 0, answer: null, q: S.items.length ? dailyQuiz() : [] };
      if (st.q.length) store.set('quiz', st);
    }
    quiz = st.q;
    return st;
  }
  function renderGames() {
    const g = GAMES.find((x) => x.id === S.game) || GAMES[0];
    if (!g) return;
    $('gameList').innerHTML = GAMES.map((x, i) => `<button class="list-row${x.id === g.id ? ' on' : ''}" data-game="${x.id}">
      <span class="rank">0${i + 1}</span><span class="main"><b>${esc(x.name)}</b><span>${esc(x.kind)} · ${esc(x.by)}</span></span>
      <span class="num"><span>${(x.played || 0).toLocaleString('en-US')}</span><span>PLAYED TODAY</span></span></button>`).join('');
    $('gameName').textContent = g.name;
    $('gameBy').innerHTML = g.house ? 'An OddMonitor original' : `Created by <a class="inline" href="${esc(g.url)}" target="_blank" rel="noopener">${esc(g.by)}</a>`;
    const link = $('gameLink');
    link.hidden = !!g.house;
    if (!g.house) { link.href = g.url; link.textContent = g.url.replace('https://www.', '') + ' ↗'; }
    $('gameCredit').textContent = g.house ? 'New headlines every day. Real ones link to the original story.' : `${g.name} belongs to its creator (${g.by}). Listed via Alldle — ${g.url}`;
    const body = $('gameBody');
    body.className = 'window-body';
    if (g.house) { renderQuiz(); return; }
    if (g.embed) { body.classList.add('embed'); body.innerHTML = `<iframe src="${esc(g.embed)}" title="${esc(g.name)}" allow="fullscreen" loading="lazy"></iframe>`; return; }
    body.classList.add('grid-bg');
    body.innerHTML = `<div class="q-head">DAILY GAME</div><div class="q-line">${esc(g.name)}</div>
      <div class="soft" style="max-width:460px;line-height:1.5">${esc(g.blurb)}</div>
      <a class="btn-main" href="${esc(g.url)}" target="_blank" rel="noopener" data-game="${esc(g.id)}">PLAY ${esc(g.name.toUpperCase())} ↗</a>`;
  }
  function renderQuiz() {
    const st = quizState();
    const body = $('gameBody');
    if (!quiz.length) { body.innerHTML = '<div class="soft">Loading today’s headlines…</div>'; return; }
    if (st.i >= quiz.length) {
      body.innerHTML = `<div class="q-head">TODAY'S RESULT</div><div class="q-line">${st.score} / ${quiz.length}</div>
        <div class="soft">${st.score >= 7 ? 'Certified Oddity Expert.' : st.score >= 5 ? 'Your weirdness radar works.' : 'Reality is stranger than you think.'} Come back tomorrow for new headlines.</div>`;
      return;
    }
    const q = quiz[st.i];
    let html = `<div class="q-head">HEADLINE ${st.i + 1} OF ${quiz.length} · SCORE ${st.score}</div>
      <div class="q-line">“${esc(q.h)}”</div><div class="soft">Did this really make the news?</div>`;
    if (!st.answer) html += `<div class="btn-row"><button class="btn-main" data-say="real">REAL</button><button class="btn-alt" data-say="fake">FAKE</button></div>`;
    else {
      const right = st.answer === 'right';
      const msg = right ? (q.real ? 'Correct — it’s real!' : 'Correct — we made that one up.') : (q.real ? 'Nope — this actually happened.' : 'Nope — that one is fake.');
      html += `<div class="result" style="color:${right ? 'var(--accent)' : 'var(--orange)'}">${msg}</div>
        ${q.real && q.link ? `<a class="small accent" href="${esc(q.link)}" target="_blank" rel="noopener">Read the story ↗</a>` : ''}
        <button class="btn-alt" data-say="next">NEXT HEADLINE →</button>`;
    }
    body.innerHTML = html;
  }
  $('gameList').addEventListener('click', (e) => { const b = e.target.closest('[data-game]'); if (!b) return; S.game = b.dataset.game; renderGames(); const g = GAMES.find((x) => x.id === S.game); if (g && g.embed) track('game', g.id); });
  $('gameBody').addEventListener('click', (e) => { const a = e.target.closest('a[data-game]'); if (a) track('game', a.dataset.game); });
  $('gameBody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-say]'); if (!b) return;
    const st = quizState(); const q = quiz[st.i];
    if (b.dataset.say === 'next') { st.i++; st.answer = null; }
    else { const right = (b.dataset.say === 'real') === q.real; st.answer = right ? 'right' : 'wrong'; if (right) st.score++; track('quiz'); if (st.i === 0) track('game', 'odd'); }
    store.set('quiz', st); renderQuiz();
  });
  function tickReset() {
    const n = new Date(); const m = new Date(n); m.setUTCHours(24, 0, 0, 0);
    const l = m - n; const p = (v) => String(v).padStart(2, '0');
    $('resetIn').textContent = `${p(Math.floor(l / 3600000))}:${p(Math.floor(l / 60000) % 60)}:${p(Math.floor(l / 1000) % 60)}`;
  }

  // ---------- live ----------
  function renderChannels() {
    const ch = CHANNELS.find((c) => c.id === S.channel) || CHANNELS[0];
    if (!ch) { $('player').innerHTML = ''; return; }
    $('channels').innerHTML = CHANNELS.map((c) => `<button class="${c.id === ch.id ? 'on' : ''}" data-ch="${c.id}">${c.name}</button>`).join('');
    $('player').innerHTML = `<iframe src="https://www.youtube.com/embed/live_stream?channel=${ch.yt}&autoplay=1&mute=1" title="${ch.name} live" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      <a class="yt" href="${ch.page}" target="_blank" rel="noopener">Watch on YouTube ↗</a>`;
  }
  $('channels').addEventListener('click', (e) => { const b = e.target.closest('[data-ch]'); if (!b) return; S.channel = b.dataset.ch; renderChannels(); track('tv', S.channel); });
  const audio = $('radio');
  function renderRadios() {
    $('radios').innerHTML = RADIOS.map((r) => {
      const on = S.radio === r.id;
      return `<div class="list-row${on ? ' on' : ''}">
        <button class="play-btn" data-radio="${r.id}" aria-label="${on ? 'Pause' : 'Play'} ${esc(r.name)}">${on ? '❚❚' : '▶'}</button>
        <span class="main"><b>${esc(r.name)}</b><span id="rs-${r.id}">${esc(r.desc)}</span></span>
        ${on ? '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}</div>`;
    }).join('');
  }
  $('radios').addEventListener('click', (e) => {
    const b = e.target.closest('[data-radio]'); if (!b) return;
    const r = RADIOS.find((x) => x.id === b.dataset.radio);
    if (S.radio === r.id) { audio.pause(); S.radio = null; }
    else {
      S.radio = r.id; audio.src = r.src; track('radio', r.id);
      audio.play().catch(() => { S.radio = null; renderRadios(); const el = $('rs-' + r.id); if (el) el.textContent = 'Stream unavailable right now'; });
    }
    renderRadios();
  });

  // ---------- views ----------
  function setView() {
    const v = (location.hash || '#news').slice(1);
    S.view = ['news', 'games', 'live'].includes(v) ? v : 'news';
    document.querySelectorAll('.view').forEach((el) => { el.hidden = el.id !== 'view-' + S.view; });
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.view === S.view));
    if (S.view === 'games') renderGames();
    if (S.view === 'live' && !$('player').innerHTML) { renderChannels(); if (CHANNELS.length) track('tv', S.channel); }
    if (S.view !== 'live') { $('player').innerHTML = ''; } // stop the video when leaving
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', setView);
  // the logo always goes home: newsroom, all categories, top of the page
  $('homeLink').addEventListener('click', (e) => {
    e.preventDefault();
    if (location.hash !== '#news') history.pushState(null, '', '#news');
    if (S.filter !== 'all') { S.filter = 'all'; renderChips(); renderFeed(); }
    setView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ---------- timers ----------
  setInterval(() => {
    tickClocks();
    if (S.view === 'games') tickReset();
    S.readers = Math.max(600, S.readers + Math.round(Math.random() * 9) - 3);
    const r = $('readers'); if (r) r.textContent = S.readers.toLocaleString('en-US');
  }, 1000);
  setInterval(() => {
    document.querySelectorAll('.ago[data-ts]').forEach((el) => { el.textContent = ago(el.dataset.ts); });
    if (S.data?.updated) $('updated').textContent = 'wires checked ' + ago(S.data.updated);
  }, 15000);
  setInterval(load, 3 * 60 * 1000);

  // ---------- go ----------
  async function loadConfig() {
    try {
      const c = await (await fetch('/api/config', { cache: 'no-store' })).json();
      GAMES = c.games || []; FAKES = c.fakes || []; CHANNELS = c.channels || []; RADIOS = c.radios || [];
      if (CHANNELS.length && !CHANNELS.some((x) => x.id === S.channel)) S.channel = CHANNELS[0].id;
    } catch {}
  }
  renderClocks(); tickReset();
  track('open');
  Promise.all([loadConfig(), load()]).then(() => { renderRadios(); setView(); wireLoop(); });
  setInterval(loadConfig, 5 * 60 * 1000);
})();
