// OddMonitor – שרת אחד בלי תלויות (Node 18+).
// מגיש את האתר, מושך פידי RSS של חדשות מוזרות, סופר אירועים, ומפעיל את דף הניהול (/admin).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const TZ = 'Asia/Jerusalem';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const FETCH_MINUTES = Math.max(5, Number(process.env.FETCH_MINUTES) || 15);
const MAX_ITEMS = 400;
const MAX_PER_FEED = 30; // Google News מחזיר עד 100 תוצאות; לא נותנים לפיד אחד להציף את הארכיון
const CF_BEACON_TOKEN = (process.env.CF_BEACON_TOKEN || '').trim();
const setupProblems = [];

const ADMIN_TOKEN_RAW = (process.env.ADMIN_TOKEN || '').trim();
let ADMIN_TOKEN = ADMIN_TOKEN_RAW;
if (!ADMIN_TOKEN_RAW) setupProblems.push('לא הוגדר ADMIN_TOKEN. דף הניהול נעול עד שתגדירו אותו.');
else if (!/^[\x21-\x7E]+$/.test(ADMIN_TOKEN_RAW)) {
  setupProblems.push('ADMIN_TOKEN חייב להיות באנגלית בלבד (בלי עברית ובלי רווחים). דף הניהול נעול עד שתתקנו.');
  ADMIN_TOKEN = '';
}
if (CF_BEACON_TOKEN && !/^[a-f0-9]{32}$/i.test(CF_BEACON_TOKEN)) setupProblems.push('CF_BEACON_TOKEN לא נראה תקין (32 תווים של אותיות a-f וספרות). העתיקו רק את הערך של token מתוך הסקריפט של Cloudflare.');

// ---------- קבצי נתונים ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}
(function checkPersistence() {
  if (!process.env.RENDER) return;
  if (!process.env.DATA_DIR) {
    setupProblems.push('לא הוגדר DATA_DIR, ולכן הנתונים נמחקים בכל עדכון או הפעלה מחדש. הוסיפו דיסק (Disks) עם Mount Path ‏/var/data ומשתנה DATA_DIR=/var/data.');
    return;
  }
  try {
    const mounts = fs.readFileSync('/proc/mounts', 'utf8').split('\n').map((l) => l.split(' ')[1]).filter(Boolean);
    const onMount = mounts.some((m) => m !== '/' && (DATA_DIR === m || DATA_DIR.startsWith(m.replace(/\/$/, '') + '/')));
    if (!onMount) setupProblems.push(`DATA_DIR=${DATA_DIR} לא נמצא על דיסק קבוע, ולכן הנתונים נמחקים בכל עדכון. ב-Render: Disks → Add Disk עם Mount Path זהה בדיוק (${DATA_DIR}).`);
  } catch {}
})();

const NEWS_FILE = path.join(DATA_DIR, 'news.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');

// ---------- הגדרות (נערכות בדף הניהול) ----------
const DEFAULT_SETTINGS = {
  feeds: [
    { id: 'upi', name: 'UPI', url: 'https://rss.upi.com/news/odd_news.rss', enabled: true },
    { id: 'sky', name: 'SKY', url: 'https://feeds.skynews.com/feeds/rss/strange.xml', enabled: true },
    { id: 'metro', name: 'METRO', url: 'https://metro.co.uk/news/weird/feed/', enabled: true },
    { id: 'mirror', name: 'MIRROR', url: 'https://www.mirror.co.uk/news/weird-news/?service=rss', enabled: true },
    { id: 'gn-bizarre', name: 'GN BIZARRE', enabled: false, url: 'https://news.google.com/rss/search?q=%22weird%20news%22%20OR%20%22odd%20news%22%20OR%20%22bizarre%20incident%22%20OR%20%22strange%20discovery%22%20when%3A2d&hl=en-US&gl=US&ceid=US:en' },
    { id: 'gn-records', name: 'GN RECORDS', url: 'https://news.google.com/rss/search?q=%22Guinness%20World%20Record%22%20when%3A2d&hl=en-US&gl=US&ceid=US:en', enabled: true },
    { id: 'gn-loose', name: 'GN ON THE LOOSE', url: 'https://news.google.com/rss/search?q=%22on%20the%20loose%22%20%28animal%20OR%20escaped%29%20when%3A2d&hl=en-US&gl=US&ceid=US:en', enabled: true },
    { id: 'gn-florida', name: 'GN FLORIDA MAN', enabled: false, url: 'https://news.google.com/rss/search?q=%22Florida%20man%22%20when%3A2d&hl=en-US&gl=US&ceid=US:en' },
  ],
  feedsVersion: 4,
  // overrides לפי מזהה ידיעה: { hidden, cat, score, title }
  items: {},
  pinned: null,
  games: [
    { id: 'odd', name: 'Odd or Not?', kind: 'Real or fake headline', by: 'OddMonitor', base: 0, house: true },
    { id: 'geoquest', name: 'GeoQuest', kind: 'Geography · find 7 countries', by: 'geoquest.gg', base: 0, url: 'https://www.alldle.net/game/geoquest', embed: '', blurb: 'A country and its flag appear — click where it lies on the world map. Seven countries a day.' },
    { id: 'worldle', name: 'Worldle', kind: 'Geography · guess the shape', by: 'its creator', base: 0, url: 'https://www.alldle.net/game/worldle', embed: '', blurb: 'Guess the country from its silhouette in six tries.' },
    { id: 'travle', name: 'travle', kind: 'Geography · route between countries', by: 'its creator', base: 0, url: 'https://www.alldle.net/game/travle', embed: '', blurb: 'Find the shortest chain of countries between two others.' },
    { id: 'bandle', name: 'Bandle', kind: 'Music · guess the song', by: 'its creator', base: 0, url: 'https://www.alldle.net/game/bandle', embed: '', blurb: 'Guess the song as instruments are added one by one.' },
    { id: 'bracket', name: 'Bracket City', kind: 'Words · nested clues', by: 'its creator', base: 0, url: 'https://www.alldle.net/game/bracket-city', embed: '', blurb: 'Solve clues inside clues until the whole sentence is revealed.' },
  ],
  fakes: [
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
  ],
  channels: [
    { id: 'sky', name: 'SKY NEWS', yt: 'UCoMdktPbSTixAyNGwb-UYkQ', page: 'https://www.youtube.com/@SkyNews/live', enabled: true },
    { id: 'euro', name: 'EURONEWS', yt: 'UCSrZ3UV4jOidv8ppoVuvW9Q', page: 'https://www.youtube.com/@euronews/live', enabled: true },
    { id: 'f24', name: 'FRANCE 24', yt: 'UCQfwfsi5VrQ8yKZ-UWmAEFg', page: 'https://www.youtube.com/@FRANCE24English/live', enabled: true },
    { id: 'dw', name: 'DW NEWS', yt: 'UCknLrEdhRCp1aegoMqRaCZg', page: 'https://www.youtube.com/@dwnews/live', enabled: true },
    { id: 'aje', name: 'AL JAZEERA ENGLISH', yt: 'UCNye-wNBqNL5ZzHSJj3l8Bg', page: 'https://www.youtube.com/@aljazeeraenglish/live', enabled: true },
    { id: 'abc', name: 'ABC NEWS LIVE', yt: 'UCBi2mrWuNuyYy4gbM6fU18Q', page: 'https://www.youtube.com/@ABCNews/live', enabled: true },
  ],
  radios: [
    { id: 'bbc', name: 'BBC World Service', desc: 'News & documentaries · London', src: 'https://stream.live.vc.bbcmedia.co.uk/bbc_world_service', enabled: true },
    { id: 'npr', name: 'NPR News', desc: 'Public radio · Washington, DC', src: 'https://npr-ice.streamguys1.com/live.mp3', enabled: true },
    { id: 'kexp', name: 'KEXP 90.3', desc: 'Independent music · Seattle', src: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3', enabled: true },
    { id: 'rp', name: 'Radio Paradise', desc: 'Eclectic mix · listener-supported', src: 'https://stream.radioparadise.com/mp3-128', enabled: true },
  ],
};
let settings = { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };
function saveSettings() { writeJson(SETTINGS_FILE, settings); }
// עדכוני מקורות לשרתים קיימים: מוסיפים את חיפושי Google News ומסירים את רדיט (RSS שלו נסגר בנובמבר 2026)
const savedFeedsVersion = fs.existsSync(SETTINGS_FILE) ? (readJson(SETTINGS_FILE, {}).feedsVersion || 1) : 2;
if (savedFeedsVersion < 2) {
  const have = new Set(settings.feeds.map((f) => f.id));
  settings.feeds = settings.feeds.filter((f) => !/reddit\.com/i.test(f.url));
  for (const f of DEFAULT_SETTINGS.feeds) if (f.id.startsWith('gn-') && !have.has(f.id)) settings.feeds.push({ ...f });
  settings.feedsVersion = 2;
}
if ((readJson(SETTINGS_FILE, {}).feedsVersion || savedFeedsVersion) < 3) {
  for (const f of settings.feeds) if (f.id === 'gn-bizarre' && f.url === 'https://news.google.com/rss/search?q=bizarre%20OR%20%22weird%20news%22%20OR%20%22strange%20story%22%20when%3A2d&hl=en-US&gl=US&ceid=US:en') f.url = 'https://news.google.com/rss/search?q=%22weird%20news%22%20OR%20%22odd%20news%22%20OR%20%22bizarre%20incident%22%20OR%20%22strange%20discovery%22%20when%3A2d&hl=en-US&gl=US&ceid=US:en';
  settings.feedsVersion = 3;
}
if ((readJson(SETTINGS_FILE, {}).feedsVersion || savedFeedsVersion) < 4) {
  // "bizarre" ו-"Florida man" מביאים בעיקר פוליטיקה ופשיעה. כבויים כברירת מחדל, אפשר להדליק באדמין.
  for (const f of settings.feeds) if (f.id === 'gn-bizarre' || f.id === 'gn-florida') f.enabled = false;
  settings.feedsVersion = 4;
}
settings.breaking = { active: false, headline: '', sub: '', video: null, startedAt: null, entries: [], rev: 0, ...(settings.breaking || {}) };
saveSettings();

// ---------- ארכיון הידיעות ----------
let news = readJson(NEWS_FILE, { updated: null, feeds: [], items: [] });
function saveNews() { writeJson(NEWS_FILE, news); }

// ---------- סיווג, ציון ומיקום ----------
const CATEGORIES = [
  ['records', /world record|guinness world|record-breaking|breaks? (?:a |the )?record|sets? (?:a |the )?record|longest|largest|fastest|tallest|most ever/],
  ['lottery', /lottery|jackpot|scratch-off|powerball|mega millions|lotto|raffle/],
  ['animals', /\b(?:dog|cat|kitten|puppy|bear|raccoon|alligator|crocodile|snake|python|lizard|monkey|goose|geese|duck|cow|calf|bull|horse|goat|sheep|pig|deer|moose|owl|eagle|parrot|bird|shark|whale|seal|sea lion|octopus|squirrel|bat|fox|wolf|kangaroo|emu|llama|alpaca|tortoise|turtle|frog|rat|mouse|bees?|wasp|spider|animal|zoo|pet|worm)s?\b/],
  ['good', /\bhero\b|returned|rescued|rescue|donat|kindness|good samaritan|reunited|apolog/],
  ['finds', /\bfound\b|discover|unearth|bottle|ancient|auction|treasure|hidden|time capsule|artifact|fossil|meteorite|shipwreck/],
];
const BOOST = /bizarre|strange|mysterious|weird|unusual|baffl|giant|escaped|on the loose|stuck|upside down|haunted|ufo|alien|ghost|naked|accidentally|world record|centur|year-old|creepy/g;
// חיפושים רחבים (Google News) מביאים גם פשיעה אלימה, אסונות וספורט. זה לא מתאים לאתר חדשות מוזרות, אז מסננים.
const DARK_RE = /\b(kill(?:s|ed|ing|er)?|murder\w*|homicide|shoot\w*|shot dead|gun\w*|firearm|stabb\w*|rap(?:e|ed|ist)|sexual|molest\w*|abus\w*|suicide|overdose|dies|died|death|dead|deadly|fatal\w*|corpse|body found|remains found|missing|kidnap\w*|terror\w*|war|massacre|crash(?:es|ed)? kill)\b/i;
const POLITICS_RE = /\b(trump|biden|harris|vance|election|congress\w*|senat\w*|republican|democrat\w*|gop|parliament|kimmel|colbert|klepper|fallon|gas prices?)\b/i;
const SPORTS_RE = /\b(nfl|nba|nhl|mlb|mls|fifa|uefa|premier league|playoffs?|touchdown|quarterback|trade proposal|draft pick|head coach|craft fairs?)\b/i;
{ // ניקוי בכל הפעלה: ידיעות מחיפושי Google News שהמסנן פוסל
  const before = news.items.length;
  news.items = news.items.filter((i) => !(i.feed && i.feed.startsWith('GN') && (DARK_RE.test(i.title) || SPORTS_RE.test(i.title) || POLITICS_RE.test(i.title))));
  if (news.items.length !== before) saveNews();
}
const PLACES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'Ontario', 'Quebec', 'British Columbia', 'Alberta', 'Canada', 'England', 'Scotland', 'Wales', 'Ireland', 'Britain', 'London', 'France', 'Germany', 'Italy', 'Spain', 'Portugal', 'Netherlands', 'Belgium', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Poland', 'Russia', 'Ukraine', 'Turkey', 'Greece', 'Japan', 'China', 'India', 'Thailand', 'Vietnam', 'Indonesia', 'Philippines', 'Australia', 'Queensland', 'New Zealand', 'Brazil', 'Mexico', 'Argentina', 'Chile', 'Peru', 'Colombia', 'South Africa', 'Kenya', 'Nigeria', 'Egypt', 'UAE', 'Dubai', 'Israel', 'Iceland', 'Switzerland', 'Austria', 'Mars'];
const PLACE_ALIASES = { 'N.C.': 'North Carolina', 'N.Y.': 'New York', 'Calif.': 'California', 'Fla.': 'Florida', 'U.K.': 'Britain', 'United Arab Emirates': 'UAE', 'Dubai': 'UAE' };
const PLACE_RE = PLACES.map((p) => [p, new RegExp('\\b' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b')]);

const classify = (t) => { const low = t.toLowerCase(); for (const [c, re] of CATEGORIES) if (re.test(low)) return c; return 'odd'; };
function score(t, key) {
  const n = (t.toLowerCase().match(BOOST) || []).length;
  const jitter = parseInt(crypto.createHash('md5').update(key).digest('hex').slice(0, 2), 16) / 255 * 2.2;
  return Math.round(Math.min(6.2 + 0.6 * n + jitter, 9.8) * 10) / 10;
}
function findPlace(t) {
  for (const [a, name] of Object.entries(PLACE_ALIASES)) if (t.includes(a)) return name;
  for (const [p, re] of PLACE_RE) if (re.test(t)) return p;
  return '';
}

// ---------- קריאת RSS/Atom בלי ספריות ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', pound: '£', euro: '€' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m));
function clean(s, limit) {
  let t = decode(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
  t = decode(t.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (limit && t.length > limit) t = t.slice(0, limit - 1).replace(/\s+\S*$/, '') + '…';
  return t;
}
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };
function parseFeed(xml, feed) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  const out = [];
  for (const b of blocks.slice(0, MAX_PER_FEED)) {
    let title = clean(tag(b, 'title'));
    let link = clean(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? decode(m[1]) : ''; }
    if (!title || !/^https?:\/\//.test(link)) continue;
    const rawBody = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content');
    let summary = clean(rawBody, 240);
    // רדיט: הקישור בפיד מוביל לדיון. לוקחים במקומו את הכתבה המקורית (הקישור "[link]"), ומוותרים על "submitted by"
    if (/(^|\.)reddit\.com\//.test(link.replace(/^https?:\/\//, ''))) {
      const m = decode(decode(rawBody)).match(/<a href="([^"]+)">\s*\[link\]\s*<\/a>/i);
      if (m && !/(^|\.)(reddit\.com|redd\.it)\//.test(m[1].replace(/^https?:\/\//, ''))) link = m[1];
      else if (/(^|\.)(reddit\.com|redd\.it)\//.test(link.replace(/^https?:\/\//, '')) && m) continue; // פוסט טקסט/תמונה בלי כתבה
      summary = '';
    }
    const d = new Date(clean(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date')));
    let source = feed.name, site = '';
    // Google News: הכותרת מגיעה עם " - שם האתר" בסוף, והאתר המקורי נמצא בתגית <source>
    if (/^https?:\/\/news\.google\.com\//.test(link)) {
      const sm = b.match(/<source[^>]*url="([^"]+)"[^>]*>([\s\S]*?)<\/source>/i);
      const pub = sm ? clean(sm[2]) : '';
      if (pub && title.endsWith(' - ' + pub)) title = title.slice(0, -(pub.length + 3)).trim();
      else title = title.replace(/\s+-\s+[^-]{2,60}$/, '').trim();
      if (pub) source = pub.toUpperCase().slice(0, 30);
      if (sm) { try { site = new URL(decode(sm[1])).hostname.replace(/^www\./, ''); } catch {} }
      summary = '';
      if (DARK_RE.test(title) || SPORTS_RE.test(title) || POLITICS_RE.test(title)) continue;
    }
    const key = link.split('?')[0];
    const text = `${title} ${summary}`;
    out.push({
      id: crypto.createHash('sha1').update(key).digest('hex').slice(0, 12),
      title, summary, link, source, ...(site ? { site } : {}), feed: feed.name,
      published: (isNaN(d) ? new Date() : d).toISOString(),
      cat: classify(text), score: score(text, key), place: findPlace(text),
    });
  }
  return out;
}

const STOP = new Set('the a an and or of to in on at for with from by as is are was were be been it its this that after before over into out up down about than then they their his her him she he you your our new says said say just more most very year years old one two three first last could would will can may might how why what when who where which still gets get got set sets world record records guinness official unofficial news man woman men women people police cops sheriff deputies officers escaped rescued rescue arrested arrest found finds find through while during inside outside home town city state county'.split(' '));
for (const p of PLACES) STOP.add(p.toLowerCase());
const titleWords = (t) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((x) => x.length > 2 && !STOP.has(x) && !/^\d+$/.test(x)).map((x) => x.replace(/s$/, '')));
function sameStory(a, b) {
  if (!a.size || !b.size) return false;
  let n = 0; for (const x of a) if (b.has(x)) n++;
  const r = n / Math.min(a.size, b.size);
  return (n >= 3 && r >= 0.5) || (n >= 4 && r >= 0.4);
}

// ---------- Google News: מהקישור המוצפן של גוגל לכתובת האמיתית של הכתבה ----------
// הקישורים בפיד של גוגל הם הפניה דרך news.google.com, שנחסמת לעיתים קרובות לגולשים ("Sorry..." / 401).
// לכן השרת פותר כל קישור פעם אחת, וידיעה שלא נפתרה לא מוצגת באתר.
const GN_LINK_RE = /^https?:\/\/news\.google\.com\/(?:rss\/)?articles\/([A-Za-z0-9_-]+)/;
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function resolveGoogleLink(url) {
  const m = url.match(GN_LINK_RE);
  if (!m) return url;
  const id = m[1];
  let sig = '', ts = '';
  for (const page of [`https://news.google.com/articles/${id}?hl=en-US&gl=US&ceid=US:en`, `https://news.google.com/rss/articles/${id}?hl=en-US&gl=US&ceid=US:en`]) {
    const r = await fetch(page, { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(15000) });
    const html = await r.text();
    const a = html.match(/data-n-a-sg="([^"]+)"/), b = html.match(/data-n-a-ts="([^"]+)"/);
    if (a && b) { sig = a[1]; ts = b[1]; break; }
  }
  if (!sig) throw new Error('no signature');
  const req = ['Fbv4je', `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id}",${ts},"${sig}"]`];
  const r = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': BROWSER_UA },
    body: 'f.req=' + encodeURIComponent(JSON.stringify([[req]])),
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let real = '';
  try {
    const chunk = (text.split('\n\n')[1] || '').split('\n')[0];
    real = JSON.parse(JSON.parse(chunk)[0][2])[1];
  } catch {
    const mm = text.match(/garturlres\\",\\"(https?:[^"\\]+)/);
    if (mm) real = mm[1];
  }
  if (typeof real !== 'string' || !/^https?:\/\//.test(real) || GN_LINK_RE.test(real)) throw new Error('bad decode');
  return real;
}
// ---------- מצב מבזק (Breaking News) ----------
// וידאו: YouTube (סרטון, שידור חי, ערוץ או @handle/live) או Twitch. נשמר רק סוג + מזהה, והאתר בונה את ה-embed בעצמו.
async function parseVideo(input) {
  const url = String(input || '').trim();
  if (!url) return null;
  let m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/))) return { kind: 'youtube', id: m[1], url };
  if ((m = url.match(/youtube\.com\/channel\/(UC[\w-]{22})/)) || (m = url.match(/^(UC[\w-]{22})$/))) return { kind: 'youtube-channel', id: m[1], url };
  if ((m = url.match(/youtube\.com\/(@[\w.-]+)/))) {
    // @handle: מוצאים את השידור החי הנוכחי (או את מזהה הערוץ) מתוך הדף של יוטיוב
    const r = await fetch(`https://www.youtube.com/${m[1]}/live`, { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(10000) });
    const html = await r.text();
    const v = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
    if (v) return { kind: 'youtube', id: v[1], url };
    const c = html.match(/"(?:channelId|externalId)":"(UC[\w-]{22})"/);
    if (c) return { kind: 'youtube-channel', id: c[1], url };
    throw new Error('לא מצאתי שידור חי בערוץ הזה. הדביקו קישור ישיר לסרטון או לשידור');
  }
  if ((m = url.match(/twitch\.tv\/([A-Za-z0-9_]{3,25})(?:[/?#]|$)/))) return { kind: 'twitch', id: m[1].toLowerCase(), url };
  throw new Error('הקישור לא מזוהה כ-YouTube או Twitch');
}
// תצוגה מקדימה של קישור (כמו בוואטסאפ): og:title / og:description / og:image
const PRIVATE_HOST = /^(localhost|0\.|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i;
async function linkPreview(link) {
  let u; try { u = new URL(link); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || PRIVATE_HOST.test(u.hostname)) return null;
  const site = u.hostname.replace(/^www\./, '');
  const tg = link.match(/^https?:\/\/(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{4,64})\/(\d+)/);
  if (tg) return { site: 't.me', telegram: `${tg[1]}/${tg[2]}` };
  try {
    const r = await fetch(link, { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (!(r.headers.get('content-type') || '').includes('html')) return { site };
    const html = (await r.text()).slice(0, 400000);
    const meta = (names) => {
      for (const n of names) {
        const t = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*>`, 'i'));
        const c = t && t[0].match(/content=["']([^"']*)["']/i);
        if (c && c[1].trim()) return clean(c[1]);
      }
      return '';
    };
    let image = meta(['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']);
    try { if (image) image = new URL(image, r.url).href; } catch { image = ''; }
    return {
      site: meta(['og:site_name']) || site,
      title: (meta(['og:title', 'twitter:title']) || clean(tag(html, 'title'))).slice(0, 200),
      desc: meta(['og:description', 'twitter:description', 'description']).slice(0, 280),
      image: /^https:\/\//.test(image) ? image : '',
    };
  } catch { return { site }; }
}
function publicBreaking(withDrafts = false) {
  const b = settings.breaking;
  const entries = b.entries.filter((e) => withDrafts || !e.draft).sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || y.ts.localeCompare(x.ts)).slice(0, 200);
  return { active: b.active, headline: b.headline, sub: b.sub, video: b.video ? { kind: b.video.kind, id: b.video.id } : null, startedAt: b.startedAt, rev: b.rev, entries };
}
const bumpBreaking = () => { settings.breaking.rev++; saveSettings(); };

let gnStats = { ok: 0, failed: 0, lastError: '' };
async function resolvePending(items, limit = 40) {
  let n = 0;
  for (const it of items) {
    if (n >= limit) break;
    if (!GN_LINK_RE.test(it.link)) continue;
    n++;
    try { it.link = await resolveGoogleLink(it.link); gnStats.ok++; }
    catch (e) { gnStats.failed++; gnStats.lastError = String(e.message || e).slice(0, 120); }
    await sleep(400);
  }
}

let fetching = null;
async function fetchAll() {
  if (fetching) return fetching;
  fetching = (async () => {
    const byId = new Map(news.items.map((i) => [i.id, i]));
    const feeds = [];
    for (const f of settings.feeds.filter((x) => x.enabled)) {
      try {
        const r = await fetch(f.url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OddMonitorBot/1.0; +https://oddmonitor-b5yw.onrender.com)', Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const got = parseFeed(await r.text(), f);
        let added = 0;
        for (const it of got) if (!byId.has(it.id)) { byId.set(it.id, it); added++; }
        feeds.push({ id: f.id, name: f.name, ok: got.length > 0, count: got.length, added });
      } catch (e) {
        feeds.push({ id: f.id, name: f.name, ok: false, count: 0, error: String(e.message || e).slice(0, 120) });
      }
    }
    await resolvePending([...byId.values()].sort((a, b) => b.published.localeCompare(a.published)));
    // אותו סיפור מכמה אתרים: משווים את המילים המשמעותיות בכותרת, ומשאירים רק את הגרסה הראשונה שנשמרה
    const kept = [];
    for (const it of [...byId.values()].sort((a, b) => a.published.localeCompare(b.published))) {
      const w = titleWords(it.title), t = new Date(it.published).getTime();
      const dup = !it.manual && kept.some((k) => Math.abs(k.t - t) < 4 * 86400000 && sameStory(k.w, w));
      if (!dup) kept.push({ it, w, t });
    }
    const items = kept.map((k) => k.it).sort((a, b) => b.published.localeCompare(a.published));
    const anyOk = feeds.some((f) => f.ok);
    // ידיעות שהוספו ידנית נשמרות גם אם הן ישנות מהגבול
    const manual = items.filter((i) => i.manual), auto = items.filter((i) => !i.manual).slice(0, Math.max(0, MAX_ITEMS - manual.length));
    news = { updated: anyOk ? new Date().toISOString() : news.updated, feeds, items: [...manual, ...auto].sort((a, b) => b.published.localeCompare(a.published)) };
    saveNews();
    console.log(`📰 ${feeds.map((f) => `${f.name}:${f.ok ? f.count : 'X'}`).join(' ')} → ${news.items.length} stories`);
    return news;
  })().finally(() => { fetching = null; });
  return fetching;
}

// הידיעות כפי שהגולשים רואים אותן: בלי מוסתרות, עם תיקוני העורך
function publicItems() {
  const ov = settings.items || {};
  const off = new Set(settings.feeds.filter((f) => !f.enabled).map((f) => f.name));
  return news.items.filter((i) => !(ov[i.id] && ov[i.id].hidden) && !(i.feed && off.has(i.feed)) && !GN_LINK_RE.test(i.link)).map((i) => {
    const o = ov[i.id];
    return o ? { ...i, ...(o.title ? { title: o.title } : {}), ...(o.cat ? { cat: o.cat } : {}), ...(o.score != null ? { score: o.score } : {}) } : i;
  });
}

// ---------- סטטיסטיקה פנימית ----------
const stats = readJson(STATS_FILE, {});
stats.days = stats.days || {};     // 'YYYY-MM-DD' (שעון ישראל) → מונים
stats.stories = stats.stories || {}; // id → { clicks, expands }
stats.games = stats.games || {};   // id → פתיחות (סה"כ)
stats.radio = stats.radio || {};
stats.tv = stats.tv || {};
let statsDirty = false;
const flushStats = () => { if (statsDirty) { statsDirty = false; try { writeJson(STATS_FILE, stats); } catch {} } };
setInterval(flushStats, 5000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { flushStats(); process.exit(0); });
const dayIL = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
const blankDay = () => ({ opened: 0, visitors: 0, clicks: 0, expands: 0, games: 0, quiz: 0, radio: 0, tv: 0, gamesBy: {}, refs: {}, devices: {} });
// מבקרים ייחודיים בלי עוגיות ובלי לשמור IP: גיבוב של IP + דפדפן עם מלח שמתחלף כל יום. רק הגיבובים של היום נשמרים בזיכרון.
let visitorDay = '', visitorSalt = '', visitorSet = new Set();
function visitorHash(req) {
  const d = dayIL();
  if (d !== visitorDay) { visitorDay = d; visitorSalt = crypto.randomBytes(16).toString('hex'); visitorSet = new Set(); }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  return crypto.createHash('sha256').update(visitorSalt + ip + (req.headers['user-agent'] || '')).digest('hex').slice(0, 16);
}
const BOT_RE = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|curl|wget|python|node-fetch/i;
function deviceOf(ua) {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'mobile';
  return 'desktop';
}
function refHost(r, req) {
  try {
    const h = new URL(String(r)).hostname.replace(/^www\./, '').toLowerCase();
    const self = String(req.headers.host || '').replace(/:\d+$/, '').replace(/^www\./, '').toLowerCase();
    if (!h || h === self) return null;
    if (/(^|\.)google\./.test(h)) return 'google';
    if (/(^|\.)(facebook|fb)\.com$|^l\.facebook\.com$|^lm\.facebook\.com$/.test(h)) return 'facebook';
    if (/(^|\.)(t\.co|twitter\.com|x\.com)$/.test(h)) return 'x / twitter';
    return h.slice(0, 60);
  } catch { return null; }
}
const ID_RE = /^[\w-]{1,40}$/;
function recordStat(b, req) {
  const e = String(b.e || ''), id = String(b.id || '');
  const ua = String(req.headers['user-agent'] || '');
  if (BOT_RE.test(ua)) return false;
  if (!['open', 'click', 'expand', 'game', 'quiz', 'radio', 'tv'].includes(e)) return false;
  if (e !== 'open' && e !== 'quiz' && !ID_RE.test(id)) return false;
  const day = stats.days[dayIL()] = { ...blankDay(), ...(stats.days[dayIL()] || {}) };
  if (e === 'open') {
    day.opened++;
    const h = visitorHash(req);
    if (!visitorSet.has(h)) {
      visitorSet.add(h); day.visitors++;
      const dev = deviceOf(ua); day.devices[dev] = (day.devices[dev] || 0) + 1;
      const ref = b.ref ? refHost(b.ref, req) : null;
      const key = ref || '(ישיר)';
      if (Object.keys(day.refs).length < 200 || day.refs[key]) day.refs[key] = (day.refs[key] || 0) + 1;
    }
  }
  else if (e === 'click' || e === 'expand') {
    if (!news.items.some((i) => i.id === id)) return false;
    const s = stats.stories[id] = stats.stories[id] || { clicks: 0, expands: 0 };
    if (e === 'click') { s.clicks++; day.clicks++; } else { s.expands++; day.expands++; }
  } else if (e === 'game') {
    if (!settings.games.some((g) => g.id === id)) return false;
    stats.games[id] = (stats.games[id] || 0) + 1; day.games++; day.gamesBy[id] = (day.gamesBy[id] || 0) + 1;
  } else if (e === 'quiz') day.quiz++;
  else if (e === 'radio') { stats.radio[id] = (stats.radio[id] || 0) + 1; day.radio++; }
  else if (e === 'tv') { stats.tv[id] = (stats.tv[id] || 0) + 1; day.tv++; }
  statsDirty = true;
  return true;
}
function statsSummary() {
  const days = [];
  for (let i = 29; i >= 0; i--) { const d = dayIL(Date.now() - i * 86400000); days.push({ day: d, ...blankDay(), ...(stats.days[d] || {}) }); }
  const byId = new Map(news.items.map((i) => [i.id, i]));
  const topStories = Object.entries(stats.stories).filter(([id]) => byId.has(id))
    .map(([id, v]) => ({ id, title: byId.get(id).title, source: byId.get(id).source, link: byId.get(id).link, ...v }))
    .sort((a, b) => (b.clicks + b.expands) - (a.clicks + a.expands)).slice(0, 15);
  const name = (list, id) => (list.find((x) => x.id === id) || {}).name || id;
  const sum = (field) => { const o = {}; for (const d of days) for (const [k, v] of Object.entries(d[field] || {})) o[k] = (o[k] || 0) + v; return Object.entries(o).map(([k, n]) => ({ name: k, n })).sort((a, b) => b.n - a.n); };
  return {
    days, topStories, refs: sum('refs').slice(0, 20), devices: sum('devices'), since: Object.keys(stats.days).sort()[0] || null,
    games: Object.entries(stats.games).map(([id, n]) => ({ id, name: name(settings.games, id), n })).sort((a, b) => b.n - a.n),
    radio: Object.entries(stats.radio).map(([id, n]) => ({ id, name: name(settings.radios, id), n })).sort((a, b) => b.n - a.n),
    tv: Object.entries(stats.tv).map(([id, n]) => ({ id, name: name(settings.channels, id), n })).sort((a, b) => b.n - a.n),
  };
}

// ---------- HTTP ----------
function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object';
  res.writeHead(status, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req, maxBytes = 1e6) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > maxBytes) { reject(new Error('הבקשה גדולה מדי')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function isAdmin(req) {
  if (!ADMIN_TOKEN) return false;
  const a = Buffer.from(String(req.headers['x-admin-token'] || '')), b = Buffer.from(ADMIN_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };
// Cloudflare Web Analytics: הטוקן נכנס לתגית meta, וה-app.js טוען את הסקריפט רק אם הגולש לא סימן "לא לספור אותי"
const CF_TAG = /^[a-f0-9]{32}$/i.test(CF_BEACON_TOKEN) ? `<meta name="cf-beacon" content="${CF_BEACON_TOKEN}">` : '';
function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin') pathname = '/admin.html';
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    if (pathname === '/index.html') buf = Buffer.from(buf.toString('utf8').replace('<!--ANALYTICS-->', CF_TAG));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}
const cleanList = (list, fields) => (Array.isArray(list) ? list : []).map((x) => {
  const o = {};
  for (const [k, t] of Object.entries(fields)) {
    if (t === 'b') o[k] = x[k] !== false && x[k] !== 'false';
    else if (t === 'n') o[k] = Math.max(0, Math.round(Number(x[k]) || 0));
    else o[k] = String(x[k] ?? '').trim().slice(0, 500);
  }
  if (!ID_RE.test(o.id)) o.id = (o.name || 'x').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || crypto.randomBytes(3).toString('hex');
  return o;
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/healthz') return send(res, 200, { ok: true, stories: news.items.length, updated: news.updated, problems: setupProblems, googleLinks: gnStats });

    if (p === '/api/news' && req.method === 'GET') {
      const items = publicItems();
      const pinned = settings.pinned && items.find((i) => i.id === settings.pinned) ? settings.pinned : null;
      return send(res, 200, { updated: news.updated, feeds: news.feeds.map(({ name, ok, count }) => ({ name, ok, count })), pinned, items: items.slice(0, 200) }, { 'Cache-Control': 'public, max-age=30' });
    }
    if (p === '/api/breaking' && req.method === 'GET') return send(res, 200, publicBreaking());
    if (p === '/api/config' && req.method === 'GET') {
      const today = stats.days[dayIL()] || blankDay();
      return send(res, 200, {
        games: settings.games.map((g) => ({ ...g, played: (g.base || 0) + ((today.gamesBy || {})[g.id] || 0) })),
        fakes: settings.fakes,
        channels: settings.channels.filter((c) => c.enabled),
        radios: settings.radios.filter((r) => r.enabled),
      }, { 'Cache-Control': 'public, max-age=60' });
    }
    if (p === '/api/stats' && req.method === 'POST') {
      const b = await readBody(req, 2000).catch(() => ({}));
      recordStat(b, req);
      return send(res, 204, '');
    }

    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return send(res, 401, { error: 'unauthorized', setup: ADMIN_TOKEN ? undefined : setupProblems });
      if (p === '/api/admin/overview' && req.method === 'GET') {
        const ov = settings.items || {};
        return send(res, 200, {
          problems: setupProblems, updated: news.updated, feedsStatus: news.feeds, fetchMinutes: FETCH_MINUTES, cloudflare: !!CF_TAG,
          pinned: settings.pinned,
          items: news.items.map((i) => ({ ...i, ov: ov[i.id] || null, clicks: (stats.stories[i.id] || {}).clicks || 0, expands: (stats.stories[i.id] || {}).expands || 0 })),
        });
      }
      const m = p.match(/^\/api\/admin\/items\/([a-f0-9]{12})$/);
      if (m && req.method === 'PATCH') {
        const id = m[1];
        if (!news.items.some((i) => i.id === id)) return send(res, 404, { error: 'הידיעה לא נמצאה' });
        const b = await readBody(req);
        const o = { ...(settings.items[id] || {}) };
        if ('hidden' in b) o.hidden = !!b.hidden;
        if ('cat' in b) o.cat = ['animals', 'records', 'lottery', 'finds', 'good', 'odd'].includes(b.cat) ? b.cat : undefined;
        if ('score' in b) o.score = b.score === null || b.score === '' ? undefined : Math.max(0, Math.min(10, Math.round(Number(b.score) * 10) / 10));
        if ('title' in b) o.title = String(b.title || '').trim().slice(0, 300) || undefined;
        for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === false) delete o[k];
        if (Object.keys(o).length) settings.items[id] = o; else delete settings.items[id];
        if ('pinned' in b) settings.pinned = b.pinned ? id : settings.pinned === id ? null : settings.pinned;
        saveSettings();
        return send(res, 200, { ok: true, ov: settings.items[id] || null, pinned: settings.pinned });
      }
      if (p === '/api/admin/items' && req.method === 'POST') {
        const b = await readBody(req);
        const title = String(b.title || '').trim().slice(0, 300);
        const link = String(b.link || '').trim();
        if (!title) return send(res, 400, { error: 'חסרה כותרת' });
        if (!/^https?:\/\/[^\s]+$/.test(link)) return send(res, 400, { error: 'הקישור חייב להתחיל ב-https://' });
        const id = crypto.createHash('sha1').update(link.split('?')[0]).digest('hex').slice(0, 12);
        if (news.items.some((i) => i.id === id)) return send(res, 409, { error: 'ידיעה עם הקישור הזה כבר קיימת בארכיון' });
        const summary = String(b.summary || '').trim().slice(0, 400);
        const text = `${title} ${summary}`;
        const cat = ['animals', 'records', 'lottery', 'finds', 'good', 'odd'].includes(b.cat) ? b.cat : classify(text);
        const sc = b.score === '' || b.score == null ? score(text, link) : Math.max(0, Math.min(10, Math.round(Number(b.score) * 10) / 10));
        let site = ''; try { site = new URL(link).hostname.replace(/^www\./, ''); } catch {}
        const item = {
          id, title, summary, link, manual: true, feed: 'DESK',
          source: String(b.source || '').trim().toUpperCase().slice(0, 30) || site.split('.')[0].toUpperCase() || 'ODDMONITOR',
          site, published: new Date().toISOString(), cat, score: sc,
          place: String(b.place || '').trim().slice(0, 40) || findPlace(text),
        };
        news.items.unshift(item);
        if (b.pin) settings.pinned = id;
        saveNews(); saveSettings();
        return send(res, 200, { ok: true, item });
      }
      if (p === '/api/admin/refresh' && req.method === 'POST') {
        await fetchAll();
        return send(res, 200, { ok: true, updated: news.updated, feeds: news.feeds, stories: news.items.length });
      }
      if (p === '/api/admin/settings' && req.method === 'GET') {
        const { feeds, games, fakes, channels, radios } = settings;
        return send(res, 200, { feeds, games, fakes, channels, radios });
      }
      if (p === '/api/admin/settings' && req.method === 'PUT') {
        const b = await readBody(req);
        if ('feeds' in b) settings.feeds = cleanList(b.feeds, { id: 's', name: 's', url: 's', enabled: 'b' }).filter((f) => /^https?:\/\//.test(f.url));
        if ('games' in b) settings.games = cleanList(b.games, { id: 's', name: 's', kind: 's', by: 's', url: 's', embed: 's', blurb: 's', base: 'n', house: 'b' }).map((g) => ({ ...g, house: g.id === 'odd' }));
        if ('channels' in b) settings.channels = cleanList(b.channels, { id: 's', name: 's', yt: 's', page: 's', enabled: 'b' });
        if ('radios' in b) settings.radios = cleanList(b.radios, { id: 's', name: 's', desc: 's', src: 's', enabled: 'b' });
        if ('fakes' in b) settings.fakes = (Array.isArray(b.fakes) ? b.fakes : []).map((s) => String(s).trim().slice(0, 200)).filter(Boolean);
        saveSettings();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/stats' && req.method === 'GET') return send(res, 200, statsSummary());
      if (p === '/api/admin/breaking' && req.method === 'GET') return send(res, 200, { ...publicBreaking(true), videoUrl: settings.breaking.video ? settings.breaking.video.url : '' });
      if (p === '/api/admin/breaking' && req.method === 'PUT') {
        const b = await readBody(req), br = settings.breaking;
        if ('headline' in b) br.headline = String(b.headline || '').trim().slice(0, 200);
        if ('sub' in b) br.sub = String(b.sub || '').trim().slice(0, 300);
        if ('videoUrl' in b) {
          try { br.video = await parseVideo(b.videoUrl); } catch (e) { return send(res, 400, { error: e.message }); }
        }
        if (b.start) {
          if (!br.headline) return send(res, 400, { error: 'צריך כותרת לפני שמפעילים מבזק' });
          if (b.clear) br.entries = br.entries.filter((e) => e.draft === true).map((e) => ({ ...e, ts: new Date().toISOString() }));
          for (const e of br.entries) delete e.draft;
          br.active = true; br.startedAt = new Date().toISOString();
        }
        if (b.end) br.active = false;
        bumpBreaking();
        return send(res, 200, { ok: true, breaking: { ...publicBreaking(true), videoUrl: br.video ? br.video.url : '' } });
      }
      if (p === '/api/admin/breaking/entries' && req.method === 'POST') {
        const b = await readBody(req);
        const text = String(b.text || '').trim().slice(0, 1500);
        const link = String(b.link || '').trim();
        if (!text && !link) return send(res, 400, { error: 'צריך טקסט או קישור' });
        if (link && !/^https?:\/\/\S+$/.test(link)) return send(res, 400, { error: 'הקישור חייב להתחיל ב-https://' });
        const entry = { id: crypto.randomBytes(5).toString('hex'), ts: new Date().toISOString(), text, alert: !!b.alert };
        if (!settings.breaking.active) entry.draft = true;
        if (link) { entry.link = link; entry.preview = await linkPreview(link); }
        settings.breaking.entries.push(entry);
        bumpBreaking();
        return send(res, 200, { ok: true, entry });
      }
      const be = p.match(/^\/api\/admin\/breaking\/entries\/([a-f0-9]{10})$/);
      if (be && req.method === 'DELETE') {
        settings.breaking.entries = settings.breaking.entries.filter((e) => e.id !== be[1]);
        bumpBreaking();
        return send(res, 200, { ok: true });
      }
      if (be && req.method === 'PATCH') {
        const b = await readBody(req), e = settings.breaking.entries.find((x) => x.id === be[1]);
        if (!e) return send(res, 404, { error: 'not found' });
        if ('pinned' in b) e.pinned = !!b.pinned;
        if ('alert' in b) e.alert = !!b.alert;
        if ('text' in b) e.text = String(b.text || '').trim().slice(0, 1500);
        bumpBreaking();
        return send(res, 200, { ok: true, entry: e });
      }
      if (p === '/api/admin/restore' && req.method === 'POST') {
        // שחזור מקובץ גיבוי שהורד בכפתור "⬇ גיבוי". לפני ההחלפה נשמר עותק של המצב הנוכחי בתיקיית הנתונים.
        const b = await readBody(req, 25e6).catch(() => null);
        if (!b || typeof b.settings !== 'object' || !Array.isArray(b.settings.feeds) || !b.news || !Array.isArray(b.news.items)) {
          return send(res, 400, { error: 'זה לא נראה כמו קובץ גיבוי של OddMonitor (חסרים הגדרות או ידיעות)' });
        }
        const items = b.news.items.filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string' && /^https?:\/\//.test(i.link || '') && typeof i.published === 'string');
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        flushStats();
        writeJson(path.join(DATA_DIR, `before-restore-${stamp}.json`), { exported: new Date().toISOString(), settings, stats, news });
        const rev = (settings.breaking && settings.breaking.rev) || 0;
        settings = { ...DEFAULT_SETTINGS, ...b.settings };
        settings.breaking = { active: false, headline: '', sub: '', video: null, startedAt: null, entries: [], ...(b.settings.breaking || {}), rev: rev + 1 };
        news = { updated: b.news.updated || null, feeds: Array.isArray(b.news.feeds) ? b.news.feeds : [], items };
        for (const k of Object.keys(stats)) delete stats[k];
        Object.assign(stats, b.stats && typeof b.stats === 'object' ? b.stats : {});
        for (const k of ['days', 'stories', 'games', 'radio', 'tv']) if (!stats[k] || typeof stats[k] !== 'object') stats[k] = {};
        saveSettings(); saveNews(); writeJson(STATS_FILE, stats);
        return send(res, 200, { ok: true, stories: items.length, feeds: settings.feeds.length, statDays: Object.keys(stats.days).length, safetyCopy: `before-restore-${stamp}.json` });
      }
      if (p === '/api/admin/backup' && req.method === 'GET') {
        return send(res, 200, { exported: new Date().toISOString(), settings, stats, news }, { 'Content-Disposition': `attachment; filename="oddmonitor-backup-${dayIL()}.json"` });
      }
      return send(res, 404, { error: 'not found' });
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, p);
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, () => {
  console.log(`🛰️  OddMonitor on http://localhost:${PORT}  (admin: /admin)`);
  for (const pr of setupProblems) console.log('⚠️  ' + pr);
  fetchAll().catch((e) => console.error('fetch failed', e));
  setInterval(() => fetchAll().catch((e) => console.error('fetch failed', e)), FETCH_MINUTES * 60 * 1000).unref();
});
