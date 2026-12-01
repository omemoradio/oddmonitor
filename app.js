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
    ['dxb', 'DUBAI', 'Asia/Dubai'], ['mum', 'MUMBAI', 'Asia/Kolkata'], ['hk', 'HONG KONG', 'Asia/Hong_Kong'],
    ['tyo', 'TOKYO', 'Asia/Tokyo'], ['syd', 'SYDNEY', 'Australia/Sydney'], ['utc', 'UTC', 'UTC'],
  ];
  const RANGES = { '24H': 1, '7D': 7, '30D': 30 };
  const RANGE_WORD = { '24H': 'DAY', '7D': 'WEEK', '30D': 'MONTH' };

  // Daily games. Set `embed` to a URL only once the game's creator allows embedding;
  // without it the window shows a "Play" button that opens the creator's page.
  const GAMES = [
    { id: 'odd', name: 'Odd or Not?', kind: 'Real or fake headline', by: 'OddMonitor', base: 48210, house: true },
    { id: 'geoquest', name: 'GeoQuest', kind: 'Geography · find 7 countries', by: 'geoquest.gg', base: 21734,
      url: 'https://www.alldle.net/game/geoquest', embed: null,
      blurb: 'A country and its flag appear — click where it lies on the world map. Seven countries a day.' },
    { id: 'worldle', name: 'Worldle', kind: 'Geography · guess the shape', by: 'its creator', base: 17402,
      url: 'https://www.alldle.net/game/worldle', embed: null, blurb: 'Guess the country from its silhouette in six tries.' },
    { id: 'travle', name: 'travle', kind: 'Geography · route between countries', by: 'its creator', base: 9318,
      url: 'https://www.alldle.net/game/travle', embed: null, blurb: 'Find the shortest chain of countries between two others.' },
    { id: 'bandle', name: 'Bandle', kind: 'Music · guess the song', by: 'its creator', base: 12655,
      url: 'https://www.alldle.net/game/bandle', embed: null, blurb: 'Guess the song as instruments are added one by one.' },
    { id: 'bracket', name: 'Bracket City', kind: 'Words · nested clues', by: 'its creator', base: 6044,
      url: 'https://www.alldle.net/game/bracket-city', embed: null, blurb: 'Solve clues inside clues until the whole sentence is revealed.' },
  ];
  const FAKES = [
    'Swiss village bans whistling on Tuesdays after noise complaint',
    'Man builds working submarine out of 400 old bathtubs',
    'Library fines patron $3,000 for book returned three centuries late',
    'Town council votes to give its oldest oak tree a driver’s license',
    'Goldfish completes maze faster than local mayor in charity race',
    'Bakery accidentally bakes wedding ring into 2,000 croissants',
    'Seagull elected class president at coastal elementary school',
    'Man ordered to pay parking fines for a car he only dreamed about',
    'Penguin escapes aquarium, found waiting in line at fish market',
    'Village swaps all its street signs for emojis to attract tourists',
  ];
  const CHANNELS = [
    { id: 'sky', name: 'SKY NEWS', yt: 'UCoMdktPbSTixAyNGwb-UYkQ', page: 'https://www.youtube.com/@SkyNews/live' },
    { id: 'euro', name: 'EURONEWS', yt: 'UCSrZ3UV4jOidv8ppoVuvW9Q', page: 'https://www.youtube.com/@euronews/live' },
    { id: 'f24', name: 'FRANCE 24', yt: 'UCQfwfsi5VrQ8yKZ-UWmAEFg', page: 'https://www.youtube.com/@FRANCE24English/live' },
    { id: 'dw', name: 'DW NEWS', yt: 'UCknLrEdhRCp1aegoMqRaCZg', page: 'https://www.youtube.com/@dwnews/live' },
    { id: 'aje', name: 'AL JAZEERA ENGLISH', yt: 'UCNye-wNBqNL5ZzHSJj3l8Bg', page: 'https://www.youtube.com/@aljazeeraenglish/live' },
    { id: 'abc', name: 'ABC NEWS LIVE', yt: 'UCBi2mrWuNuyYy4gbM6fU18Q', page: 'https://www.youtube.com/@ABCNews/live' },
  ];
  const RADIOS = [
    { id: 'bbc', name: 'BBC World Service', desc: 'News & documentaries · London', src: 'https://stream.live.vc.bbcmedia.co.uk/bbc_world_service' },
    { id: 'npr', name: 'NPR News', desc: 'Public radio · Washington, DC', src: 'https://npr-ice.streamguys1.com/live.mp3' },
    { id: 'kexp', name: 'KEXP 90.3', desc: 'Independent music · Seattle', src: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3' },
    { id: 'rp', name: 'Radio Paradise', desc: 'Eclectic mix · listener-supported', src: 'https://stream.radioparadise.com/mp3-128' },
  ];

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
      const r = await fetch('data/news.json?t=' + Date.now(), { cache: 'no-store' });
      const d = await r.json();
      const items = (d.items || []).slice().sort((a, b) => b.published.localeCompare(a.published));
      const first = !S.data;
      S.data = d; S.items = items;
      if (first) {
        S.feed = items.slice(5, 13);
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
    $('wires').innerHTML = 'WIRES: ' + (S.data?.feeds || []).map((f) =>
      `<span title="${f.ok ? f.count + ' items' : 'not responding'}"><span class="dot${f.ok ? ' pulse' : ''}" style="background:${f.ok ? 'var(--accent)' : 'var(--orange)'}"></span>${esc(f.name)}</span>`).join(' ');
  }
  $('chips').addEventListener('click', (e) => { const b = e.target.closest('[data-filter]'); if (!b) return; S.filter = b.dataset.filter; renderChips(); renderFeed(); });
  $('ranges').addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (!b) return; S.range = b.dataset.range; renderChips(); renderHero(); renderIndex(); renderSpots(); });

  function renderHero() {
    const queued = new Set(S.queue.map((i) => i.id));
    const live = S.items.filter((i) => !queued.has(i.id));
    let pool = live.filter(inRange);
    if (!pool.length) pool = live.filter((i) => Date.now() - new Date(i.published).getTime() <= 7 * 86400000);
    if (!pool.length) pool = live;
    const top = pool.slice().sort((a, b) => b.score - a.score)[0];
    if (!top) return;
    const changed = S.heroId && S.heroId !== top.id;
    if (S.heroId !== top.id) { S.heroId = top.id; S.heroSince = Date.now(); }
    const fresh = changed || Date.now() - S.heroSince < 20000 && S.heroSince > S.bootAt + 5000;
    const c = CATS[top.cat] || CATS.odd;
    const hero = $('hero');
    hero.classList.toggle('takeover', !!changed && !reduceMotion);
    hero.innerHTML = `<div class="txt">
        <div class="mono tiny hero-tags"><span class="tag${fresh ? ' leader' : ''}">${fresh ? 'NEW LEADER' : 'LIVE RANKING'}</span><span class="accent">CURRENT WEIRDEST OF THE ${RANGE_WORD[S.range]}</span></div>
        <h1><a href="${esc(top.link)}" target="_blank" rel="noopener">${esc(top.title)}</a></h1>
        ${top.summary ? `<p>${esc(top.summary)}</p>` : ''}
        <div class="meta"><span style="color:${c.color}">${c.short}</span>${top.place ? `<span>${esc(top.place)}</span>` : ''}<a class="src" href="${esc(top.link)}" target="_blank" rel="noopener">${esc(domain(top.link) || top.source)} ↗</a><span>${ago(top.published)}</span><span style="color:var(--text)"><span class="dot red pulse"></span><span id="readers">${S.readers.toLocaleString('en-US')}</span> reading now</span></div>
        <div class="mono tiny muted">Holds the top spot until a weirder story lands.</div>
      </div>
      <div class="gauge" id="gauge"><b>${top.score.toFixed(1)}</b><span>WEIRD SCORE</span></div>`;
    if (changed) setTimeout(() => hero.classList.remove('takeover'), 1800);
    const g = $('gauge');
    requestAnimationFrame(() => requestAnimationFrame(() => g.style.setProperty('--p', top.score * 10)));
  }

  function cardHTML(it, isNew) {
    const c = CATS[it.cat] || CATS.odd;
    const open = S.open.has(it.id);
    const src = domain(it.link) || it.source;
    return `<article class="card${isNew && !reduceMotion ? ' landing' : ''}${open ? ' open' : ''}" data-id="${esc(it.id)}">
      <button class="card-main" aria-expanded="${open}" aria-controls="more-${esc(it.id)}">
        <span class="top-line"><span style="color:${c.color}">${c.short}${it.place ? ' · ' + esc(it.place.toUpperCase()) : ''}</span><span class="accent">${it.score.toFixed(1)} <span class="chev" aria-hidden="true">▾</span></span></span>
        <h3>${esc(it.title)}</h3>
      </button>
      <div class="card-more" id="more-${esc(it.id)}"${open ? '' : ' hidden'}>
        <p>${it.summary ? esc(it.summary) : 'The wire carried only the headline.'}</p>
        <a class="read" href="${esc(it.link)}" target="_blank" rel="noopener">Read the full story at ${esc(src)} ↗</a>
      </div>
      <div class="bottom">${isNew ? '<span class="new-badge">NEW</span>' : ''}<span>${slugOf(it)} · <a class="src" href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.source)} ↗</a></span><span class="ago" data-ts="${esc(it.published)}">${ago(it.published)}</span></div>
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
  });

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

  function renderSpots() {
    const counts = {};
    (S.items.filter(inRange).length ? S.items.filter(inRange) : S.items).forEach((i) => { if (i.place) counts[i.place] = (counts[i.place] || 0) + 1; });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    $('spots').innerHTML = top.length ? top.map(([p, n], i) => `<li><span>0${i + 1}</span><span>${esc(p)}</span><span>${n}</span></li>`).join('') : '<li class="muted">Waiting for stories…</li>';
  }

  function renderTicker() {
    const t = S.items.slice(0, 10).map((i) => `<a href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.title)}</a>`).join(' &nbsp;◆&nbsp; ');
    $('ticker').innerHTML = t + ' &nbsp;◆&nbsp; ' + t + ' &nbsp;◆&nbsp; ';
  }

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
      for (let s = 5; s >= 1; s--) { setStatus(`RECEIVED · FILING IN ${s}s`, 'var(--accent)'); await sleep(1000); }
      S.feed = [it, ...S.feed.filter((f) => f.id !== it.id)].slice(0, 8);
      S.landedId = it.id;
      wire.innerHTML = '<span class="cursor"></span>';
      renderFeed(); renderIndex(); renderHero();
      await sleep(900);
    }
  }

  // ---------- games ----------
  function dailyQuiz() {
    const rnd = seeded(parseInt(todayKey().replace(/-/g, ''), 10));
    const reals = S.items.slice(0, 40).slice().sort(() => rnd() - 0.5).slice(0, 4).map((i) => ({ h: i.title, real: true, link: i.link }));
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
    const bump = Math.floor(Date.now() / 5000) % 997;
    $('gameList').innerHTML = GAMES.map((x, i) => `<button class="list-row${x.id === g.id ? ' on' : ''}" data-game="${x.id}">
      <span class="rank">0${i + 1}</span><span class="main"><b>${esc(x.name)}</b><span>${esc(x.kind)} · ${esc(x.by)}</span></span>
      <span class="num"><span>${(x.base + bump * (i + 1)).toLocaleString('en-US')}</span><span>PLAYED TODAY</span></span></button>`).join('');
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
      <a class="btn-main" href="${esc(g.url)}" target="_blank" rel="noopener">PLAY ${esc(g.name.toUpperCase())} ↗</a>`;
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
  $('gameList').addEventListener('click', (e) => { const b = e.target.closest('[data-game]'); if (!b) return; S.game = b.dataset.game; renderGames(); });
  $('gameBody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-say]'); if (!b) return;
    const st = quizState(); const q = quiz[st.i];
    if (b.dataset.say === 'next') { st.i++; st.answer = null; }
    else { const right = (b.dataset.say === 'real') === q.real; st.answer = right ? 'right' : 'wrong'; if (right) st.score++; }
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
    $('channels').innerHTML = CHANNELS.map((c) => `<button class="${c.id === ch.id ? 'on' : ''}" data-ch="${c.id}">${c.name}</button>`).join('');
    $('player').innerHTML = `<iframe src="https://www.youtube.com/embed/live_stream?channel=${ch.yt}&autoplay=1&mute=1" title="${ch.name} live" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      <a class="yt" href="${ch.page}" target="_blank" rel="noopener">Watch on YouTube ↗</a>`;
  }
  $('channels').addEventListener('click', (e) => { const b = e.target.closest('[data-ch]'); if (!b) return; S.channel = b.dataset.ch; renderChannels(); });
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
      S.radio = r.id; audio.src = r.src;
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
    if (S.view === 'live' && !$('player').innerHTML) { renderChannels(); }
    if (S.view !== 'live') { $('player').innerHTML = ''; } // stop the video when leaving
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', setView);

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
  renderClocks(); renderRadios(); setView(); tickReset();
  load().then(() => { if (S.view === 'games') renderGames(); wireLoop(); });
})();
