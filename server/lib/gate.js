// The front gate: when the site is busy, people wait a few seconds on a page
// that reloads itself, so the server never takes on more than it can finish.
// Who waits first: labeled bots, software that doesn't act like a browser, and
// anyone opening pages very fast; then everyone else in turn. Sending a form (signing a petition) never waits
// here; those routes have their own limits in lib/throttle.js.
//
// Privacy: the per-visitor limit needs to tell visitors apart for one minute.
// It keeps a scrambled code made from the address with a key that is thrown
// away on every restart, in memory only. Nothing is written to disk or logged.
const crypto = require('crypto');
const v8 = require('v8');
const { performance } = require('perf_hooks');
const traffic = require('./traffic');

const L = {
  visitor: 120,        // pages a minute from one address
  petition: 360,       // same, for petition pages: a whole school or library can share one address
  light: 20, lightPetition: 60, // up to this many a minute is ordinary reading; past it, you wait before others do
  search: 300,         // pages a minute, search engines and link previews together
  bots: 180,           // pages a minute, all other labeled bots together
  busyHot: 1200,       // ms of working flat out: bots and odd software wait
  fullHot: 2500,       // ms of working flat out: everyone takes turns
  busyRss: 600e6, fullRss: 680e6, // the server has 961 MB in all
  share: 0.6,          // while full, let in only enough pages to fill this much of each second
};
const KEY = crypto.randomBytes(16);
const PETITION = /\/(petition|petitions|ask|common-ground|term-limits|priorities|issues|write|sign)(\/|$|\?)/;
// Bots that bring people here: search engines, the link previews on a shared
// petition, and AI assistants looking something up for a person.
const SEARCH = /Googlebot|bingbot|DuckDuckBot|Applebot|Google-InspectionTool|facebookexternalhit|facebot|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|TelegramBot|Pinterest|Nextdoor|ChatGPT-User|OAI-SearchBot|Claude-User|Perplexity-User/i;
const ASSET = /\.(css|js|svg|png|jpe?g|webp|ico|woff2?|txt|xml|webmanifest)$/i;

let mem = 0, lag = 0, last = Date.now(), hot = 0, cost = 100, pages = 0, tokens = 2, filled = Date.now(), minute = 0, seen = new Map(), search = 0, bots = 0;
const waited = { bot: 0, visitor: 0, busy: 0 };

const code = (req) => {
  let ip = String(req.ip || '');
  if (ip.includes(':') && !ip.includes('.')) ip = ip.split(':').slice(0, 4).join(':'); // one home = one IPv6 block
  return crypto.createHmac('sha1', KEY).update(ip).digest('base64').slice(0, 12);
};

function page(secs, title, text) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="${secs}"><title>One moment · County Commons</title>
<style>body{font:18px/1.5 system-ui,sans-serif;margin:0;background:#faf8f3;color:#222}main{max-width:32em;margin:16vh auto 0;padding:0 20px}h1{font-size:28px;margin:0 0 8px}.b{height:6px;border-radius:3px;background:#ddd;overflow:hidden;margin:20px 0}.b i{display:block;height:100%;background:#2f6b4f;animation:g ${secs}s linear forwards}@keyframes g{from{width:0}to{width:100%}}@media(prefers-color-scheme:dark){body{background:#1b1c1a;color:#eee}.b{background:#444}}@media(prefers-reduced-motion:reduce){.b i{animation:none;width:100%}}</style></head>
<body><main role="status"><h1>${title}</h1><p>${text}</p><p><b>Sorry!</b> Our owner is not funded and refuses to pay more than $6 a month for the server. So it’s slow sometimes.</p><div class="b" aria-hidden="true"><i></i></div><p>This page opens by itself in about ${secs} seconds. You don’t need to do anything.</p></main></body></html>`;
}
function wait(res, status, secs, kind, title, text) {
  waited[kind]++;
  res.set({ 'Retry-After': String(secs), 'Cache-Control': 'no-store' });
  if (kind === 'bot') return res.status(status).type('text').send('Busy. Please try again later.');
  res.append('Set-Cookie', 'cc_wait=1; Path=/; Max-Age=60; HttpOnly; SameSite=Lax');
  return res.status(status).type('html').send(page(secs, title, text));
}

// How busy right now: 0 fine, 1 busy, 2 full. Worked out on every request, since a
// rush can pile up behind one slow page before the timer below gets to run.
function busy() {
  const h = Math.max(hot, Date.now() - last - 250); // flat-out time, counting right now
  return Math.max(mem, h > L.fullHot ? 2 : h > L.busyHot ? 1 : 0);
}

function gate(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (ASSET.test(req.path)) return next();
  const now = Math.floor(Date.now() / 60000);
  if (now !== minute) { minute = now; seen = new Map(); search = 0; bots = 0; }
  const ua = String(req.headers['user-agent'] || ''), level = busy();

  if (!ua || traffic.isBot(ua)) {
    const good = SEARCH.test(ua), over = good ? ++search > L.search : ++bots > L.bots;
    return over || level > (good ? 1 : 0) ? wait(res, over ? 429 : 503, 120, 'bot') : next();
  }

  const k = code(req), n = (seen.get(k) || 0) + 1; seen.set(k, n);
  const pet = PETITION.test(req.path), light = n <= (pet ? L.lightPetition : L.light);
  if (n > (pet ? L.petition : L.visitor)) {
    return wait(res, 429, 20, 'visitor', 'One moment', 'Many pages were opened quickly from your connection, so this one has to wait its turn.');
  }
  const go = () => { pages++; return next(); };
  if (!level) return go();
  const likely = traffic.person(req) || /Mobile|Android|iPhone|iPad/i.test(ua);
  if (level === 1 && likely && light) return go();
  const t = Date.now(); const rate = L.share * 1000 / cost; // pages a second this server can finish
  const top = Math.max(2, rate);
  tokens = Math.min(top, tokens + (t - filled) / 1000 * rate); filled = t;
  // Taking turns: anyone who already waited goes ahead of anyone new.
  const back = /(?:^|;\s*)cc_wait=1/.test(req.headers.cookie || '');
  if (likely && tokens >= (!light ? top * 0.9 : back ? 1 : 1.5)) { tokens--; return go(); }
  return wait(res, 503, 4 + Math.floor(Math.random() * 5), 'busy', 'One moment', 'A lot of people are here right now. People who have already waited go first.');
}

// Four times a second: how far behind is the server, and how full is memory?
let high = 0, said = 0, elu = performance.eventLoopUtilization();
function tick() {
  const now = Date.now(), late = Math.max(0, now - last - 250); last = now;
  lag = late > lag ? late : lag * 0.7 + late * 0.3;
  const e = performance.eventLoopUtilization(), u = performance.eventLoopUtilization(e, elu); elu = e;
  const span = u.active + u.idle;
  // Flat out: the count climbs. Easing off: it drains slowly, so the line doesn't flicker on and off.
  hot = u.utilization > 0.95 ? Math.min(6000, hot + span) : Math.max(0, hot - span * (u.utilization > 0.5 ? 0.5 : 3));
  if (pages) { cost = Math.min(1000, Math.max(20, cost * 0.8 + (u.active / pages) * 0.2)); pages = 0; }
  const rss = process.memoryUsage.rss();
  const heap = v8.getHeapStatistics(), full = heap.used_heap_size / heap.heap_size_limit;
  mem = rss > L.fullRss || full > 0.92 ? 2 : rss > L.busyRss || full > 0.85 ? 1 : 0;
  // Memory stuck high for a minute: restart on purpose, saving first, instead of
  // being killed. Caddy holds visitors on the line while the site comes back.
  high = rss > L.fullRss || full > 0.92 ? high + 1 : 0;
  if (high > 240 && process.uptime() > 600) { console.log('gate: memory stayed high, restarting cleanly'); process.kill(process.pid, 'SIGTERM'); }
  const all = waited.bot + waited.visitor + waited.busy;
  if (all && now - said > 60000) { said = now; console.log(`gate: flat out ${Math.round(hot)} ms, page cost ${Math.round(cost)} ms, memory ${Math.round(rss / 1e6)} MB, waited in the last minute or more: ${waited.busy} busy, ${waited.visitor} heavy visitor, ${waited.bot} bot`); waited.bot = waited.visitor = waited.busy = 0; }
}
function start() { setInterval(tick, 250).unref(); }

module.exports = { gate, start, page, LIMITS: L, state: () => ({ level: busy(), hot, lag, cost }) };
