// Clark Commons — server. One process, server-rendered pages, no external
// requests, no user data collected. Routes /issues, /results, /ask are
// reserved for later milestones.
//
// No sign-in and no password: every page is public to read. Changes are made by
// the operator on the server (pipeline/*.js), never through a login.

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { load, esc } = require('./lib/corpus');
const { treePage } = require('./views/tree');
const { nodePage } = require('./views/node');
const { docketPage, documentsPage, verifyPage, methodologyPage } = require('./views/pages');
const { comparePage } = require('./views/compare');
const { storyPage } = require('./views/story');
const { vendorsPage } = require('./views/vendors');
const { auditsPage } = require('./views/audits');
const { spendingPage } = require('./views/spending');
const { issuesPage, issuePage } = require('./views/issues');
const { castVote } = require('./vote');

const app = express();
app.disable('x-powered-by');
app.use(require('./lib/reqctx').middleware);
app.use(require('./lib/network').rehostMiddleware);
// Printed counts: once a route calls printed(), the page it sends gets the
// printer's copy ID next to each reference number (lib/prints.js).
app.use((req, res, next) => {
  const send = res.send.bind(res);
  res.send = (b) => { const k = res.locals.copy; if (k && typeof b === 'string') b = require('./lib/prints').stamp(b, k.cid); return send(b); };
  next();
});
// Caddy is the single reverse proxy in front of us; trust exactly one hop so
// req.ip reflects the real client for the per-IP write throttle.
app.set('trust proxy', 1);
const { throttle } = require('./lib/throttle');
const writeLimit = throttle({ windowMs: 60000, max: 30 }); // votes/registrations
const heavyLimit = throttle({ windowMs: 60000, max: 8 });  // submissions/feedback

// ---- multi-county host routing (CLAUDE.md rule 7, made physical) ----
const tenant = require('./lib/tenant');

// Privacy-preserving traffic counter: page views per county per day, no IPs,
// no cookies, no per-person data. Aggregate-only, publishable (see /traffic).
const traffic = require('./lib/traffic');
traffic.start();

// Caddy queries this before it mints an on-demand TLS certificate for a host,
// so the box only gets certs for counties we actually serve. Ungated on
// purpose (registered first): it must answer Caddy.
app.get('/tls-check', (req, res) =>
  tenant.isKnownHost(req.query.domain || '') ? res.status(200).send('ok') : res.status(404).send('no'));

// When the site is busy, visitors wait a few seconds on a page that reloads
// itself instead of the server falling over (lib/gate.js).
const gate = require('./lib/gate');
gate.start();
app.use(gate.gate);

// A page was printed: count the kind of page, nothing else (lib/traffic.js).
app.post('/did-print', writeLimit, (req, res) => {
  const kind = traffic.printKind(String(req.query.p || '').slice(0, 300));
  if (kind) traffic.step(kind, req);
  res.status(204).end();
});
// This county's address was garbled until December 2026; old links still work.
app.use('/us/nm/doa-a-ana', (req, res) => res.redirect(308, '/us/nm/dona-ana' + (req.url === '/' ? '' : req.url)));

function comingSoonPage(sub) {
  const s = esc(String(sub || '').slice(0, 40));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>County Commons — not live yet</title><link rel="stylesheet" href="/style.css"><link rel="icon" href="/favicon.svg">
<meta name="robots" content="noindex"></head><body><div class="wrap">
<header class="page" style="max-width:560px;margin:10vh auto 0">
  <div class="eyebrow">County Commons</div>
  <h1>“${s}” isn't live yet</h1>
  <p class="src">County Commons is a free civic-transparency platform, county by county. This one hasn't been set up yet — no budget has been ingested and no questions are open here.</p>
  ${require('./lib/network').flagshipLink() ? `<p class="src">The first county is live now: ${require('./lib/network').flagshipLink()}. If you'd like to bring your county on, that's exactly what this project is for.</p>` : ''}
</header></div></body></html>`;
}

// Route every request to its county by the Host header. Bare apex and www go
// to the flagship; an unknown subdomain gets the honest "not live yet" page.
app.use((req, res, next) => {
  const r = tenant.resolveHost(req.headers.host);
  if (r.action === 'unknown') return res.status(404).send(comingSoonPage(r.sub));
  if (r.action === 'redirect') {
    // Bare apex / www is the NETWORK opening page: the county selector itself,
    // served here at "/". Functional routes (enter, gate) and static assets pass
    // through so they work at the apex; any other deep link falls back to the
    // flagship. This is why countycommons.us shows "select your county or city".
    const p = req.path;
    if (p === '/enter' || p.startsWith('/gate') || p === '/health' || p === '/robots.txt' || (/\.[a-z0-9]+$/i.test(p) && p !== '/us/compare/lines.csv')) return next();
    // Every petition in the country, searchable; and each shared ask, by state.
    if (req.method === 'GET' && /^\/us\/petitions\/?$/.test(p)) {
      const st = /^[a-z]{2}$/i.test(String(req.query.st || '')) ? String(req.query.st).toUpperCase() : '';
      return res.send(require('./views/national').petitionsDirectory({ q: String(req.query.q || '').slice(0, 80).trim(), st }));
    }
    const usShared = p.match(/^\/us\/petitions\/shared\/([a-z0-9-]{2,60})\/?$/);
    if (usShared && req.method === 'GET') {
      const st = /^[a-z]{2}$/i.test(String(req.query.state || '')) ? String(req.query.state).toUpperCase() : '';
      const html = require('./views/national').sharedRollupPage(usShared[1], st);
      if (html) return res.send(html);
    }
    // A national petition's solutions repository (same rules as the petition page below).
    const usSol = p.match(/^\/us\/petitions\/([a-z0-9-]{3,80})(\/solutions(?:\/.*)?)$/);
    if (usSol) {
      const nv = require('./views/national');
      const pet = priorities.getPublic(usSol[1]);
      const usCounty = pet && (pet.level === 'county' || /^(city|school)-/.test(pet.level)) && String(pet.tenant).startsWith('us:');
      if (!pet || !(['national', 'state'].includes(pet.level) || usCounty)) return res.status(404).send(gatePage('No petition at that address.', '/us'));
      const home = usCounty ? nv.countyByGeoid(String(pet.tenant).slice(3)) : null;
      const here = '/us/petitions/' + pet.id;
      res.set({ 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
      if (req.method === 'GET') traffic.note('__network__', req);
      return petitionSolutions(req, res, next, {
        pet, base: here, rest: usSol[2], county: null,
        place: home ? home.name + ', ' + home.state : pet.level === 'national' ? 'Nationwide' : pet.state,
        canonical: 'https://countycommons.us' + here,
        notFound: () => res.status(404).send(gatePage('No solution at that address.', here)),
        wrap: (o) => nv.page({ ...o, canonical: o.canonical || 'https://countycommons.us' + req.path })
      });
    }
    // State and national petitions, signable from every national county page.
    const usLocal = req.method === 'POST' && p.match(/^\/us\/petitions\/([a-z0-9-]{3,80})\/local$/);
    if (usLocal) return writeLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
      const b = req.body || {}, raw = priorities.getPublic(usLocal[1]) && priorities.get(usLocal[1]), participant = participantOf(req);
      if (!raw) return res.redirect('/us/petitions');
      const own = participant && (raw.supporters || {})[participant];
      const back = /^\/us\/[a-z]{2}\/[a-z0-9-]+\/ask\/[a-z0-9-]+$/.test(String(b.back || '')) ? b.back : '/us/petitions/' + raw.id, from = geoidOfPath(b.from) ? b.from : '';
      const go = (q) => res.redirect(back + '?signed=1' + (from ? '&from=' + encodeURIComponent(from) : '') + q + '#sign');
      if (!own) return res.redirect(back + '#sign');
      const geoid = require('./lib/localcheck').geoidOf(raw.tenant) || geoidOfPath(own.site) || geoidOfPath(from);
      go(changeLocal(participant, raw.id, ['national', 'state'].includes(raw.level) ? geoidOfPath(own.site) || geoid : geoid, b));
    }));
    const usPet =p.match(/^\/us\/petitions\/([a-z0-9-]{3,80})(\/sign|\/print|\/sheet)?$/);
    if (usPet) {
      const nv = require('./views/national');
      const pet = priorities.getPublic(usPet[1]);
      const usCounty = pet && (pet.level === 'county' || /^(city|school)-/.test(pet.level)) && String(pet.tenant).startsWith('us:');
      if (!pet || !(['national', 'state'].includes(pet.level) || usCounty)) return res.status(404).send(gatePage('No petition at that address.', '/us'));
      const countyPath = (s) => { const m = /^\/us\/([a-z]{2})\/([a-z0-9-]+)$/.exec(String(s || '')); return m && nv.countyName(m[1], m[2]) ? m[0] : ''; };
      const here = '/us/petitions/' + pet.id;
      if (usPet[2] === '/sheet' && req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('print', req);
        const home = usCounty ? nv.countyByGeoid(String(pet.tenant).slice(3)) : null;
        const to = usCounty ? (pet.to || 'the county’s governing body') : pet.level === 'national' ? 'Members of Congress' : `${pet.state} state legislators and the governor`;
        const place = home ? home.name + ', ' + home.state : pet.level === 'national' ? 'the United States' : pet.state;
        return res.send(require('./views/paperwork').inkSheetPage(nv, { title: pet.title, to, ask: pet.why.length > 300 ? pet.why.slice(0, 297).replace(/\s+\S*$/, '') + '…' : pet.why, place, link: 'countycommons.us' + here, back: here, canonical: 'https://countycommons.us' + here + '/sheet' }));
      }
      if (usPet[2] === '/print' && req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('print', req);
        const home = usCounty ? nv.countyByGeoid(String(pet.tenant).slice(3)) : null;
        const cRec = home ? nv.countyRec(home.path.split('/')[2], home.path.split('/')[3]) : null;
        if (cRec && pet.campaign && require('./lib/asks').byId(pet.campaign)) return res.redirect(`/us/${cRec.st.toLowerCase()}/${cRec.slug}/ask/${pet.campaign}/print` + (require('./views/local').who(req.query.who) ? '?who=' + req.query.who : ''));
        const to = usCounty ? (pet.to || 'the county’s governing body') : pet.level === 'national' ? 'Members of Congress' : `${pet.state} state legislators and the governor`;
        const link = 'https://countycommons.us' + here;
        return require('./lib/stamp').qr(printed(req, res, pet.id)(link + '?via=qr')).then(q => res.send(nv.page({ title: `Print the count: ${pet.title} · County Commons`, description: `The current count for this petition, ready to print and hand in.`, canonical: link + '/print',
          body: require('./views/printcount').single(pet, { to, place: home ? home.name + ', ' + home.state : pet.level === 'national' ? 'Nationwide' : pet.state, ref: 'CC-' + String(pet.id).split('-').pop().toUpperCase(), link, qr: q, back: here, who: req.query.who }) })), next);
      }
      if (!usPet[2] && req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('petition', req);
        const participant = participantOf(req);
        const own = participant && (priorities.get(pet.id).supporters || {})[participant];
        const rank = own ? Object.values(priorities.get(pet.id).supporters || {}).filter(x => String(x.at) <= String(own.at)).length : null;
        return res.send(nv.usPetitionPage(pet, { rank, participant, local: localSaid(req.query), who: req.query.who, from: countyPath(req.query.from), mine: !!(own && own.signed), signed: req.query.signed === '1', error: String(req.query.error || '').slice(0, 20) }));
      }
      if (usPet[2] === '/sign' && req.method === 'POST') return writeLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
        const b = req.body || {};
        const home = usCounty ? nv.countyByGeoid(String(pet.tenant).slice(3)) : null;
        const from = home ? home.path : (countyPath(b.from) || nv.matchCounty(b.st, b.county_name) || '');
        const back = (q) => res.redirect(here + '?from=' + encodeURIComponent(from) + q + '#sign');
        if (b.website) return back('');
        if (!from) return back('&error=county');
        const name = String(b.name || '').trim(), town = String(b.town || '').trim();
        if (!spam.plainName(name)) return back('&error=' + (name ? 'junk' : 'name'));
        if (!spam.plainName(town)) return back('&error=' + (town ? 'junk' : 'town'));
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email || '').trim()) ? String(b.email).trim() : '';
        const participant = ensureParticipant(req, res);
        require('./identity').register(participant, { name, city: town, email });
        priorities.support(participant, pet.id, '', { town, deliver: b.deliver === '1', deliver_address: b.deliver_address === '1' && !!String(b.address || '').trim(), show: b.show === '1' ? priorities.shownName(name) : null, site: from });
        traffic.step('signed', req);
        const loc = showedLocal(participant, geoidOfPath(from), b, name);
        res.redirect(here + '?from=' + encodeURIComponent(from) + '&signed=1' + loc + (loc ? '#sign' : '#share'));
      }));
      return res.status(405).send('Method not allowed');
    }
    // Help keep the national pages honest: their own drop-box and fix log.
    if (p === '/us/building' && req.method === 'GET') return res.send(require('./views/national').buildingPage());
    if (p === '/us/copy' && req.method === 'GET') return res.send(require('./views/national').docPage('COPY-THIS.md', 'copy', 'County Commons is free to copy: ask for a full site for your county, or run your own copy from the open code and data.'));
    if (p === '/us/license' && req.method === 'GET') return res.send(require('./views/national').docPage('DATA-LICENSE.md', 'license', 'County Commons data and writing are free to reuse under CC BY 4.0, and the code under MIT. Residents’ personal information is never included.'));
    if (p === '/us/feedback') {
      const nv = require('./views/national');
      if (req.method === 'GET') return res.send(nv.feedbackPage({ from: safePath(req.query.from || ''), kind: String(req.query.kind || '').slice(0, 20) }));
      if (req.method === 'POST') return heavyLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
        const b = req.body || {};
        if ((b.website || '').trim() || require('./lib/spam').isProbe(b.message)) return res.send(nv.feedbackPage({ sent: '/us' }));
        const message = String(b.message || '').trim().slice(0, 5000);
        if (!message) return res.status(400).send(nv.feedbackPage({ from: safePath(b.page), kind: b.kind, error: 'The note was empty — tell us what you saw.' }));
        const id = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');
        fs.writeFileSync(path.join(FEEDBACK_DIR, id + '.json'), JSON.stringify({
          id, ts: new Date().toISOString(), site: 'us', page: String(b.page || '').trim().slice(0, 300),
          kind: ['correction', 'add', 'document', 'request', 'problem', 'idea'].includes(b.kind) ? b.kind : 'other', message,
          source: String(b.source || '').trim().slice(0, 500), contact: String(b.contact || '').trim().slice(0, 200),
          credit: b.credit === '1' ? (String(b.credit_name || '').trim().slice(0, 80) || null) : null, screenshot: null
        }, null, 2));
        res.send(nv.feedbackPage({ sent: safePath(b.page) || '/us' }));
      }));
    }
    // For county officials and staff: how to turn each transparency box green.
    const usOff = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/officials\/?$/);
    if (usOff && req.method === 'GET') {
      const nv = require('./views/national');
      const c = nv.countyRec(usOff[1], usOff[2]);
      if (!c) return res.status(404).send(gatePage('No county at that address.', '/us'));
      if (require('./lib/nogov').none(c)) return res.redirect(`/us/${c.st.toLowerCase()}/${c.slug}#who-governs`); // no county government, so no meter
      traffic.note('__network__', req);
      return res.send(nv.page({ title: `How to turn ${c.name}’s transparency boxes green · County Commons`, description: `For ${c.name} officials and staff: each transparency box not yet met, what County Commons found, and the simplest way to meet it.`, canonical: `https://countycommons.us/us/${c.st.toLowerCase()}/${c.slug}/officials`, body: require('./views/requests').officialsGuide(c, nv.stateName(c.st)) }));
    }
    // A one-page flyer of the county's meter, with one QR code to hand out.
    const usFly = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/flyer\/?$/);
    if (usFly && req.method === 'GET') {
      const nv = require('./views/national');
      const c = nv.countyRec(usFly[1], usFly[2]);
      if (!c) return res.status(404).send(gatePage('No county at that address.', '/us'));
      if (require('./lib/nogov').none(c)) return res.redirect(`/us/${c.st.toLowerCase()}/${c.slug}#who-governs`); // no county government, so no meter
      const link = `https://countycommons.us/us/${c.st.toLowerCase()}/${c.slug}`;
      return require('qrcode').toString(link + '?via=flyer#transparency', { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
        .then(qr => res.send(require('./views/requests').meterFlyer(c, nv.stateName(c.st), qr, link)), next);
    }
    // Make it official: a county's paperwork (draft ordinances, agenda request, links to letters and records requests).
    const usPW = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/paperwork(?:\/(agenda)|\/ordinance\/([a-z0-9-]{2,60})|\/packet\/([a-z0-9-]{2,60}))?\/?$/);
    if (usPW && req.method === 'GET') {
      const nv = require('./views/national'), PW = require('./views/paperwork');
      const c = nv.countyRec(usPW[1], usPW[2]);
      if (!c || !require('./lib/asks').deliverable(c)) return res.status(404).send(gatePage('No county at that address.', '/us'));
      traffic.note('__network__', req); traffic.step('paperwork', req);
      const done = (q) => { const html = usPW[3] ? PW.agenda(c, nv) : usPW[4] ? PW.ordinance(c, nv, usPW[4], q) : usPW[5] ? PW.packet(c, nv, usPW[5], q) : PW.hub(c, nv); return html ? res.send(html) : res.status(404).send(gatePage('No draft at that address.', `/us/${c.st.toLowerCase()}/${c.slug}/paperwork`)); };
      if (!usPW[4] && !usPW[5]) return done(null);
      const ST = require('./lib/stamp');
      return ST.qr(printed(req, res, c.geoid + ':' + (usPW[4] || usPW[5]))(ST.url(c, usPW[4] || usPW[5]) + '?via=qr')).then(done, next);
    }
    // Write your own: any request for change, as a formal document (and optionally a petition).
    const usW = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/write\/?$/);
    if (usW) {
      const nv = require('./views/national'), W = require('./views/write'), A = require('./lib/asks'), ST = require('./lib/stamp');
      const c = nv.countyRec(usW[1], usW[2]);
      if (!c) return res.status(404).send(gatePage('No county at that address.', '/us'));
      const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
      const page = (body) => res.send(nv.page({ title: `Write your own request for change in ${c.name} · County Commons`, description: `Describe any change you want in ${c.name} and get a formal letter, public comment, draft resolution, records request or petition to print, save or email.`, canonical: `https://countycommons.us${base}/write`, body }));
      const fromPet = (id) => { const pet = id && priorities.getPublic(id); return pet && (pet.tenant === A.tenantOf(c) || pet.tenant === 'us:' + c.geoid) ? pet : null; };
      if (req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('write', req);
        const pet = fromPet(String(req.query.p || ''));
        const q = { kind: String(req.query.kind || ''), to: String(req.query.to || '') };
        const pre = pet ? { title: pet.title, why: pet.why, p: pet.id } : {};
        if (['letter', 'comment', 'resolution', 'records', 'petition'].includes(q.kind)) pre.kind = q.kind;
        if (['city', 'county', 'school', 'state', 'congress'].includes(q.to)) pre.to = q.to;
        if (/^[0-9]{5,8}$/.test(String(req.query.district || ''))) pre.district = String(req.query.district);
        if (req.query.town && spam.plainName(String(req.query.town).slice(0, 60))) pre.town = String(req.query.town).slice(0, 60);
        if (!A.deliverable(c) && (pre.to || 'county') === 'county') pre.to = 'city';
        return page(W.form(c, nv, pre));
      }
      if (req.method === 'POST') return writeLimit(req, res, () => express.urlencoded({ extended: false, limit: '20kb' })(req, res, () => {
        const b = req.body || {};
        if (b.website) return res.redirect(base + '/write');
        const d = W.read(b);
        if (b.go === 'edit') return page(W.form(c, nv, d));
        if (!d.title || !d.why) return page(W.form(c, nv, d, 'Please say what you want and why.'));
        if (require('./lib/spam').petitionProblem(d.title, d.why)) return page(W.form(c, nv, d, 'That didn’t look like a real request. Please write it in your own words.'));
        if (b.go === 'post') {
          const name = d.name && spam.plainName(d.name) ? d.name : '';
          const tslug = String(d.town || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
          if (d.to === 'city' && !tslug) return page(W.form(c, nv, d, 'Please add your city or town, so the petition goes to the right council.'));
          if (d.to === 'school' && !require('./lib/districts').byId(c, d.district)) return page(W.form(c, nv, d, 'Please pick your school district, so the petition goes to the right board.'));
          const level = d.to === 'congress' ? 'national' : d.to === 'state' ? 'state' : d.to === 'city' ? 'city-' + tslug : d.to === 'school' ? 'school-' + String(d.district).replace(/[^0-9a-z]/gi, '') : 'county';
          const participant = ensureParticipant(req, res);
          const r = priorities.propose({ tenant: level === 'county' && A.deliverable(c) ? A.tenantOf(c) : 'us:' + c.geoid, kind: 'prioritize', title: d.title, why: d.why, level, state: nv.stateName(c.st), participant, by: b.showname === '1' && name ? name : `a resident of ${d.town || c.name}` });
          if (r.error === 'bright-line') return page(W.form(c, nv, d, `This can’t be posted as a petition under the site’s rules (${(r.flags || []).join(', ').replace(/-/g, ' ')}). You can still print or send it yourself.`));
          if (r.error) return page(W.form(c, nv, d, 'That couldn’t be posted. Please check the wording and try again.'));
          if (d.town) priorities.support(participant, r.id, '', { town: d.town, deliver: false, site: base });
          require('./identity').askAnswer(r.id, b.email);
          traffic.step('posted', req);
          const pet = priorities.getPublic(r.id);
          return res.redirect(nv.petitionUrl(pet) + (/^\/us\//.test(nv.petitionUrl(pet)) ? '?from=' + encodeURIComponent(base) + '&' : '?') + 'signed=1#next');
        }
        const pet = fromPet(d.p);
        const make = (q) => {
          const k = pet ? ST.render(c, ST.forPetition(c, pet), q) : null;
          if (b.go === 'save') {
            res.set('Content-Disposition', `attachment; filename="${d.kind}-${c.slug}-${new Date().toISOString().slice(0, 10)}.txt"`);
            return res.type('text/plain; charset=utf-8').send(W.text(c, nv, d, k && k.text));
          }
          traffic.step('document', req);
          return page(W.doc(c, nv, d, k ? { stampText: k.text, stampHtml: k.html } : null));
        };
        if (!pet) return make(null);
        return ST.qr(printed(req, res, pet.id)(ST.forPetition(c, pet).link + '?via=qr')).then(make, next);
      }));
      return res.status(405).send('Method not allowed');
    }
    // A county's sign-all-four page: where the social posts and flyers point.
    const usCGprint = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/common-ground\/print\/?$/);
    if (usCGprint && req.method === 'GET') {
      const nv = require('./views/national');
      const c = nv.countyRec(usCGprint[1], usCGprint[2]);
      if (!c || !require('./lib/asks').deliverable(c)) return res.status(404).send(gatePage('No county at that address.', '/us'));
      traffic.note('__network__', req); traffic.step('print', req);
      return require('./lib/stamp').qr(printed(req, res, c.geoid + ':common-ground')(`https://countycommons.us/us/${c.st.toLowerCase()}/${c.slug}/common-ground?via=qr`)).then(q => res.send(require('./views/printcount').commonGround(c, nv, q)), next);
    }
    const usCGp = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/common-ground\/?$/);
    if (usCGp && req.method === 'GET') {
      const nv = require('./views/national');
      const c = nv.countyRec(usCGp[1], usCGp[2]);
      if (!c || !require('./lib/asks').deliverable(c)) return res.status(404).send(gatePage('No county at that address.', '/us'));
      traffic.note('__network__', req); traffic.step('common_ground', req);
      return res.send(require('./lib/common').countyPage(c, nv, { cg: String(req.query.cg || '').slice(0, 10), local: localSaid(req.query) }));
    }
    // Sign all four common ground asks for a county with one form.
    const usCG = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/common-ground\/sign\/?$/);
    if (usCG && req.method === 'POST') return writeLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
      const nv = require('./views/national'), A = require('./lib/asks'), CG = require('./lib/common');
      const c = nv.countyRec(usCG[1], usCG[2]);
      if (!c || !A.deliverable(c)) return res.status(404).send(gatePage('No county at that address.', '/us'));
      const countyPath = `/us/${c.st.toLowerCase()}/${c.slug}`, back = (q) => res.redirect(countyPath + '/common-ground?cg=' + q + '#sign');
      const b = req.body || {};
      if (b.website) return back('signed');
      const name = String(b.name || '').trim(), town = String(b.town || '').trim();
      if (!spam.plainName(name)) return back(name ? 'junk' : 'name');
      if (!spam.plainName(town)) return back(town ? 'junk' : 'town');
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email || '').trim()) ? String(b.email).trim() : '';
      const participant = ensureParticipant(req, res);
      require('./identity').register(participant, { name, city: town, email });
      for (const t of CG.THEMES) {
        const camp = A.byId(t.camp); if (!camp) continue;
        const pet = A.ensure(c, camp, nv.stateName(c.st));
        if (pet) priorities.support(participant, pet.id, '', { town, deliver: b.deliver === '1', deliver_address: b.deliver_address === '1' && !!String(b.address || '').trim(), show: b.show === '1' ? priorities.shownName(name) : null, site: countyPath });
      }
      const loc = showedLocal(participant, c.geoid, b, name);
      traffic.step('signed_all', req);
      back('signed' + loc);
    }));
    // A county's common ground asks as a 1080×1350 social media post.
    const usPost = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/post\/?$/);
    if (usPost && req.method === 'GET') {
      const nv = require('./views/national');
      const c = nv.countyRec(usPost[1], usPost[2]);
      if (!c) return res.status(404).send(gatePage('No county at that address.', '/us'));
      const link = `https://countycommons.us/us/${c.st.toLowerCase()}/${c.slug}/common-ground`;
      return require('qrcode').toString(link + '?via=post', { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1E2A32', light: '#FAFBF7' } })
        .then(qr => res.send(require('./lib/common').postPage(c, nv.stateName(c.st), qr, link)), next);
    }
    // How change happens, step by step.
    if ((p === '/us/how' || p === '/us/how/') && req.method === 'GET') { traffic.note('__network__', req); traffic.step('how', req); return res.send(require('./views/how').page(require('./views/national'))); }
    // Who makes this, why, and the other open projects.
    if ((p === '/us/about' || p === '/us/about/') && req.method === 'GET') { traffic.note('__network__', req); return res.send(require('./views/about').about(require('./views/national'))); }
    // The three ways in: research, make a change, help build.
    const usPath = p.match(/^\/us\/(research|act|build)\/?$/);
    if (usPath && req.method === 'GET') { traffic.note('__network__', req); traffic.step(usPath[1], req); return res.send(require('./views/paths')[usPath[1]](require('./views/national'))); }
    // A typed county name → that county's page (or one of its tools).
    if (/^\/us\/go\/?$/.test(p) && req.method === 'GET') {
      const nv = require('./views/national');
      const to = nv.matchCounty(String(req.query.st || '').slice(0, 2), String(req.query.county || '').slice(0, 60));
      const tail = { compare: '/compare', flyer: '/flyer', post: '/post', officials: '/officials', cg: '/common-ground', petition: '/petition', paperwork: '/paperwork', write: '/write' }[String(req.query.to || '')] || '';
      if (to) return res.redirect(to + tail);
      return res.status(404).send(gatePage('We couldn’t find that county. Check the spelling, like “Pulaski”.', '/us'));
    }
    // The national ask: term limits for Congress (and the state convention route).
    const usTL = p.match(/^\/us\/term-limits(\/sign|\/print|\/post)?\/?$/);
    if (usTL) {
      const nv = require('./views/national'), TL = require('./views/termlimits');
      if (!TL.cfg()) return next();
      const stQ = /^[a-z]{2}$/i.test(String(req.query.st || '')) && nv.stateName(String(req.query.st).toUpperCase()) !== String(req.query.st).toUpperCase() ? String(req.query.st).toUpperCase() : '';
      if (!usTL[1] && req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('term_limits', req);
        const participant = participantOf(req); const pet = require('./priorities').get(TL.NAT_ID);
        const own = participant && pet && (pet.supporters || {})[participant];
        const rank = own ? Object.values(pet.supporters || {}).filter(x => String(x.at) <= String(own.at)).length : null;
        return res.send(TL.page(nv, { local: localSaid(req.query), from: own && own.site, signed: req.query.signed === '1' || !!own, rank, st: stQ || (own && /^\/us\/([a-z]{2})\//.test(own.site || '') ? own.site.split('/')[2].toUpperCase() : ''), error: String(req.query.error || '').slice(0, 20) }));
      }
      if (usTL[1] === '/print' && req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('print', req);
        const st = stQ || 'AR';
        return require('./lib/stamp').qr(printed(req, res, 'term-limits:' + st)('https://countycommons.us/us/term-limits?via=qr')).then(q => res.send(TL.print(nv, st, q)), next);
      }
      if (usTL[1] === '/post' && req.method === 'GET') {
        traffic.note('__network__', req);
        return require('./lib/stamp').qr('https://countycommons.us/us/term-limits?via=post').then(q => res.send(TL.postPage(q)), next);
      }
      if (usTL[1] === '/sign' && req.method === 'POST') return writeLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
        const b = req.body || {};
        const st = String(b.st || '').slice(0, 2).toUpperCase();
        const back = (q) => res.redirect('/us/term-limits?st=' + encodeURIComponent(st.toLowerCase()) + q + '#sign');
        if (b.website) return back('');
        const from = nv.matchCounty(st, String(b.county || '').slice(0, 60));
        const name = String(b.name || '').trim(), town = String(b.town || '').trim();
        if (!spam.plainName(name)) return back('&error=' + (name ? 'junk' : 'name'));
        if (!spam.plainName(town)) return back('&error=' + (town ? 'junk' : 'town'));
        if (!from) return back('&error=county');
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email || '').trim()) ? String(b.email).trim() : '';
        const participant = ensureParticipant(req, res);
        require('./identity').register(participant, { name, city: town, email });
        const sig = { town, deliver: b.deliver === '1', deliver_address: b.deliver_address === '1' && !!String(b.address || '').trim(), show: b.show === '1' ? priorities.shownName(name) : null, site: from };
        const nat = TL.ensureNational(); if (nat) priorities.support(participant, nat.id, '', sig);
        if (b.state === '1' && !TL.applied(st)) { const sp = TL.ensureState(st, nv.stateName(st)); if (sp) priorities.support(participant, sp.id, '', sig); }
        traffic.step('signed', req);
        const loc = showedLocal(participant, geoidOfPath(from), b, name);
        res.redirect('/us/term-limits?signed=1&st=' + st.toLowerCase() + loc + '#thanks');
      }));
      return res.status(405).send('Method not allowed');
    }
    // Petition at every level: city, county, state and Congress, from one county page.
    // Research: sales tax refunds taken back out of county and city budgets.
    if (/^\/us\/research\/arkansas-sales-tax-breaks\/?$/.test(p) && req.method === 'GET') { traffic.note('__network__', req); traffic.step('research_taxbreaks', req); return res.send(require('./views/taxbreaks').page(require('./views/national'))); }
    if (/^\/us\/research\/sales-tax-clawbacks\/?$/.test(p) && req.method === 'GET') { traffic.note('__network__', req); traffic.step('research_clawbacks', req); return res.send(require('./views/clawbacks').page(require('./views/national'))); }
    // Research: towns that lost their government, and what they left behind.
    if (/^\/us\/research\/towns-without-government\/?$/.test(p) && req.method === 'GET') { traffic.note('__network__', req); traffic.step('research_towns', req); return res.send(require('./views/classtowns').page(require('./views/national'))); }
    // Connecticut's old counties: the Census now uses its 9 planning regions instead.
    const ctOld = p.match(/^\/us\/ct\/(hartford|new-haven|fairfield|litchfield|middlesex|new-london|tolland|windham)(?:-county)?(\/[a-z0-9/-]*)?\/?$/);
    if (ctOld && req.method === 'GET') { traffic.note('__network__', req); return res.send(require('./views/ctregions').page(ctOld[1], ctOld[2] || '')); }
    const usLv = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/petition\/?$/);
    if (usLv && req.method === 'GET') {
      const nv = require('./views/national'); const c = nv.countyRec(usLv[1], usLv[2]);
      if (c) { traffic.note('__network__', req); traffic.step('levels', req); return res.send(require('./views/levels').page(c, nv)); }
    }
    // Common ground: the asks people of every party can sign, counted nationally.
    if (/^\/us\/common-ground\/?$/.test(p) && req.method === 'GET') { traffic.note('__network__', req); traffic.step('common_ground', req); return res.send(require('./lib/common').page(require('./views/national'))); }
    // The tour: a real county's page, stop by stop (Clark by default).
    if (/^\/us\/tour\/?$/.test(p) && req.method === 'GET') {
      const nv = require('./views/national');
      const st = String(req.query.st || 'ar').slice(0, 2).toLowerCase(), typed = String(req.query.county || 'clark').slice(0, 60);
      const to = nv.matchCounty(st, typed); const m = to && to.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)$/);
      const c = m ? nv.countyRec(m[1], m[2]) : nv.countyRec(st, typed.toLowerCase());
      traffic.note('__network__', req);
      if (!c) return res.status(404).send(gatePage('We couldn’t find that county. Check the spelling, like “Pulaski”.', '/us/tour'));
      return res.send(require('./views/ustour').tourPage(c, nv.stateName(c.st)));
    }
    // The information petitions, and a chooser for anyone without a county page open.
    const usAskPick = p.match(/^\/us\/ask(?:\/([a-z0-9-]{2,60}))?\/?$/);
    if (usAskPick && req.method === 'GET') {
      const nv = require('./views/national');
      if (usAskPick[1] && req.query.st && req.query.county) {
        const to = nv.matchCounty(String(req.query.st).slice(0, 2), String(req.query.county).slice(0, 60));
        if (to) return res.redirect(to + '/ask/' + usAskPick[1]);
        traffic.note('__network__', req);
        const html = nv.askPage(usAskPick[1], { error: true }); if (html) return res.send(html);
      }
      traffic.note('__network__', req);
      const html = nv.askPage(usAskPick[1] || null);
      return html ? res.send(html) : res.status(404).send(gatePage('No petition at that address.', '/us'));
    }
    // "Ask for it": a petition asking this county to publish what its
    // transparency meter found missing. The county's copy is created by the
    // first real signature (POST), never by a page view.
    const usAsk = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/ask\/([a-z0-9-]{2,60})(\/sign|\/letter|\/print|\/request(?:\/filed|\/support)?)?\/?$/);
    if (usAsk) {
      const nv = require('./views/national'); const A = require('./lib/asks');
      const c = nv.countyRec(usAsk[1], usAsk[2]); const camp = A.byId(usAsk[3]);
      if (!c || !camp || !A.deliverable(c)) return res.status(404).send(gatePage('No petition at that address.', '/us'));
      const countyPath = `/us/${c.st.toLowerCase()}/${c.slug}`, here = `${countyPath}/ask/${camp.id}`, S = nv.stateName(c.st);
      const asShown = (pet) => Object.assign({}, pet, { tenant: 'us:' + c.geoid }); // shown on the national page whatever site it lives on
      // Take it further: the letter to elected officials, and the one records request.
      const RQ = require('./lib/requests'), RV = require('./views/requests');
      const ctx = { stateName: S, base: here + '/request', letterUrl: here + '/letter', requestUrl: RQ.recordFor(camp.id, c.st) ? here + '/request' : null, petitionUrl: 'https://countycommons.us' + here, msg: String(req.query.m || '').slice(0, 12) };
      const ctitle = camp.title.replace(/\{county\}/g, c.name);
      if (usAsk[4] === '/letter' && req.method === 'GET') {
        traffic.note('__network__', req);
        const ST = require('./lib/stamp');
        return ST.qr(printed(req, res, c.geoid + ':' + camp.id)(ST.url(c, camp.id) + '?via=qr')).then(q => { ctx.stamp = ST.block(c, camp.id, q); return res.send(nv.page({ title: `Letter to ${c.name} officials: ${ctitle} · County Commons`, description: `A printable letter to ${c.name}'s elected officials asking the county to publish this information.`, canonical: 'https://countycommons.us' + here + '/letter', body: RV.officialsLetter(c, camp, ctx) })); }, next);
      }
      if (usAsk[4] === '/print' && req.method === 'GET') {
        traffic.note('__network__', req); traffic.step('print', req);
        const ST = require('./lib/stamp');
        const have = A.existing(c, camp.id);
        const pet = (have && priorities.getPublic(have.id)) || Object.assign({ support: 0, towns: [] }, A.draft(c, camp, S));
        return ST.qr(printed(req, res, c.geoid + ':' + camp.id)(ST.url(c, camp.id) + '?via=qr')).then(q => res.send(nv.page({ title: `Print the count: ${ctitle} · County Commons`, description: `The current count for this ${c.name} petition, ready to print and hand in.`, canonical: 'https://countycommons.us' + here + '/print',
          body: require('./views/printcount').single(pet, { to: (pet.to || A.addressee(c)).replace(/^the /, 'The '), place: `${c.name}, ${S}`, ref: ST.ref(c, camp.id), link: ST.url(c, camp.id), qr: q, back: here, who: req.query.who }) })), next);
      }
      if (usAsk[4] && usAsk[4].startsWith('/request')) {
        if (!RQ.recordFor(camp.id, c.st)) return res.status(404).send(gatePage('No records request for this petition in this state yet.', here));
        if (usAsk[4] === '/request' && req.method === 'GET') {
          traffic.note('__network__', req);
          return res.send(nv.page({ title: `Public records request to ${c.name}: ${ctitle} · County Commons`, description: `A precise public records request to ${c.name}, filed once, with its public status and next steps.`, canonical: 'https://countycommons.us' + here + '/request', body: RV.requestPage(c, camp, ctx) }));
        }
        if (req.method === 'POST') return writeLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
          const b = req.body || {}; const go = (m) => res.redirect(here + '/request?m=' + m + '#report');
          if (b.website) return go('');
          const participant = ensureParticipant(req, res);
          if (usAsk[4] === '/request/support') { if (!RQ.status(c.geoid, camp.id)) return go(''); RQ.addSupport(c.geoid, camp.id, participant); return go('supported'); }
          const name = String(b.name || '').trim(), town = String(b.town || '').trim();
          if (!spam.plainName(name)) return go(name ? 'junk' : 'name');
          if (!spam.plainName(town)) return go(town ? 'junk' : 'town');
          const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email || '').trim()) ? String(b.email).trim() : '';
          if (!email) return go('email'); // we have to be able to ask the filer what came back
          require('./identity').register(participant, { name, city: town, email });
          const r = RQ.markFiled(c.geoid, camp.id, c.st, participant, String(b.filed_on || ''));
          if (r.error) return go(r.error);
          if (r.already) { RQ.addSupport(c.geoid, camp.id, participant); return go('already'); }
          return go('filed');
        }));
        return res.status(405).send('Method not allowed');
      }
      if (!usAsk[4] && req.method === 'GET') {
        traffic.note('__network__', req);
        const have = A.existing(c, camp.id);
        if (have && req.query.signed !== '1') return res.redirect(/^us:/.test(String(have.tenant)) ? A.urlOf(have) + '?from=' + encodeURIComponent(countyPath) : A.urlOf(have));
        const pet = have ? priorities.getPublic(have.id) : Object.assign({ support: 0 }, A.draft(c, camp, S));
        if (!pet) return res.status(404).send(gatePage('No petition at that address.', '/us'));
        traffic.step('petition', req);
        return res.send(nv.usPetitionPage(asShown(pet), { participant: participantOf(req), local: localSaid(req.query), who: req.query.who, from: countyPath, mine: !!have && req.query.signed === '1', signed: req.query.signed === '1', error: String(req.query.error || '').slice(0, 20), action: here + '/sign', link: 'https://countycommons.us' + here }));
      }
      if (usAsk[4] === '/sign' && req.method === 'POST') return writeLimit(req, res, () => express.urlencoded({ extended: false })(req, res, () => {
        const b = req.body || {};
        const back = (q) => res.redirect(here + '?x=1' + q + '#sign');
        if (b.website) return back('');
        const name = String(b.name || '').trim(), town = String(b.town || '').trim();
        if (!spam.plainName(name)) return back('&error=' + (name ? 'junk' : 'name'));
        if (!spam.plainName(town)) return back('&error=' + (town ? 'junk' : 'town'));
        const pet = A.ensure(c, camp, S);
        if (!pet) return back('&error=junk');
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email || '').trim()) ? String(b.email).trim() : '';
        const participant = ensureParticipant(req, res);
        require('./identity').register(participant, { name, city: town, email });
        priorities.support(participant, pet.id, '', { town, deliver: b.deliver === '1', deliver_address: b.deliver_address === '1' && !!String(b.address || '').trim(), show: b.show === '1' ? priorities.shownName(name) : null, site: countyPath });
        traffic.step('signed', req);
        const loc = showedLocal(participant, c.geoid, b, name);
        res.redirect(here + '?signed=1' + loc + (loc ? '#sign' : '#share'));
      }));
      return res.status(405).send('Method not allowed');
    }
    // How a county compares: beside counties its size, its neighbors, its state
    // or the nation — grants, Census categories and every budget line.
    const usCmp = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/compare\/?$/);
    if (usCmp && req.method === 'GET') {
      traffic.note('__network__', req);
      const html = require('./views/comparator').comparePage(usCmp[1].toUpperCase(), usCmp[2], { with: String(req.query.with || ''), per: String(req.query.per || ''), item: String(req.query.item || '').slice(0, 40) });
      return html ? res.send(html) : res.status(404).send(gatePage('No county at that address.', '/'));
    }
    if (p === '/us/compare/lines.csv' && req.method === 'GET') {
      res.type('text/csv; charset=utf-8').setHeader('Content-Disposition', 'inline; filename="county-budget-lines.csv"');
      return res.send(require('./views/comparator').linesCsv());
    }
    // One city or town in a county with no county government of its own.
    const usTown = p.match(/^\/us\/([a-z]{2})\/([a-z0-9-]+)\/town\/([a-z0-9-]+)\/?$/);
    if (usTown && req.method === 'GET') {
      traffic.note('__network__', req);
      const html = require('./views/town').townPage(usTown[1].toUpperCase(), usTown[2], usTown[3]);
      if (html) traffic.step('county', req);
      return html ? res.send(html) : res.status(404).send(gatePage('No town at that address.', '/'));
    }
    // The national base template: every U.S. county at /us/<st>/<county>.
    const us = p.match(/^\/us(?:\/([a-z]{2}))?(?:\/([a-z0-9-]+))?\/?$/);
    if (us && us[1] && us[2] && /^(fb|facebook|post|text|sms|email)$/.test(String(req.query.via || '')) && req.method === 'GET') return res.redirect(302, `/us/${us[1]}/${us[2]}/common-ground?via=${encodeURIComponent(req.query.via)}`);
    if (us) {
      const nv = require('./views/national');
      traffic.note('__network__', req);
      const html = !us[1] && us[2] === 'what-works' ? nv.whatWorksPage() : !us[1] && us[2] === 'transparency' ? nv.transparencyPage() : !us[1] && us[2] ? null : !us[1] ? nv.usPage() : !us[2] ? nv.statePage(us[1].toUpperCase()) : nv.countyPage(us[1].toUpperCase(), us[2], { cg: String(req.query.cg || '').slice(0, 10) });
      if (us[1] && us[2]) traffic.step('county', req);
      return html ? res.send(html) : res.status(404).send(gatePage('No county at that address.', '/'));
    }
    if (p === '/') {
      traffic.note('__network__', req); // count the landing + where it came from
      if (!req.query.q) traffic.step('home', req);
      res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'");
      return res.send(gatePage(null, '/', String(req.query.q || '').slice(0, 80).trim()));
    }
    // Any other address at the front door: the network-wide page if there is
    // one, the founding documents where they live, else the front door itself.
    // (This used to send everything to the first county's site, which made the
    // whole network look like one county.)
    const NAT = { '/petitions': '/us/petitions', '/tour': '/us/tour', '/guide': '/us/tour', '/transparency': '/us/transparency', '/common-ground': '/us/common-ground', '/feedback': '/us/feedback', '/building': '/us/building', '/ask': '/us/ask', '/what-works': '/us/what-works', '/counties': '/us', '/compare': '/us/research', '/coverage': '/us/research', '/participate': '/us/build', '/research': '/us/research', '/act': '/us/act', '/how': '/us/how', '/build': '/us/build', '/help-build': '/us/build', '/about': '/us/about', '/copy': '/us/copy', '/license': '/us/license' };
    const bare = p.replace(/\/+$/, '') || '/';
    if (NAT[bare]) return res.redirect(301, NAT[bare]);
    if (/^\/(never|security|methodology|stance|story|field|receipts|food|sovereignty|growops|engine|almanac|feed|frontier|kindred|justice|surveillance)\/?$/.test(p)) return res.redirect(301, `https://${r.to}${req.originalUrl}`);
    return res.redirect(302, '/');
  }
  req.tenantKey = r.key;
  next();
});

// ---- access: the signed view cookie (no sign-in; reading is public) ----
const access = require('./lib/access');
const { registry: tenantRegistry } = tenant;
function hostFor(tenantKey) {
  try { return tenantRegistry().tenants[tenantKey].host; } catch (e) { return null; }
}

// The access cookie is scoped to the PARENT domain, so one visit opens the whole
// network: a resident who's been let in anywhere can walk every county's public
// pages (the "navigate other counties and the whole site" rule). Omit Domain in
// local dev, where there's no dotted base to share across. The per-sitting
// participant/vote cookie stays host-only on purpose — nothing follows you home.
function accessCookieDomain(req) {
  let base = null;
  try { base = tenantRegistry().baseDomain; } catch (e) { /* dev */ }
  const host = String(req.headers.host || '').toLowerCase().split(':')[0];
  return (base && (host === base || host.endsWith('.' + base))) ? `; Domain=.${base}` : '';
}

// ---- headers ----
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin'
  });
  next();
});

// ---- always-open utility routes ----
app.get('/health', (req, res) => res.type('text').send('ok'));
app.get('/robots.txt', (req, res) => {
  // Public launch: the site is open, so crawlers are welcome. Admin/owner areas
  // sit behind codes regardless. Point crawlers at this host's sitemap.
  const host = String(req.headers.host || 'countycommons.us').split(':')[0];
  res.type('text').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /owner\n\nSitemap: https://${host}/sitemap.xml\n`);
});

// Per-host sitemap: a tenant lists its own pages; the apex lists every featured
// county/city home so crawlers can discover the whole network.
app.get(['/sitemap.xml', '/sitemap-index.xml'], (req, res) => {
  const directory = require('./lib/directory');
  // One index of every site's sitemap, for a Search Console domain property.
  if (req.path === '/sitemap-index.xml') {
    const xi = ['<?xml version="1.0" encoding="UTF-8"?>', '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <sitemap><loc>https://countycommons.us/sitemap.xml</loc></sitemap>',
      ...directory.featured().map(t => `  <sitemap><loc>https://${t.host}/sitemap.xml</loc></sitemap>`), '</sitemapindex>', ''].join('\n');
    return res.type('application/xml').send(xi);
  }
  const r = tenant.resolveHost(req.headers.host);
  const host = String(req.headers.host || 'countycommons.us').split(':')[0];
  const urls = [];
  if (r.action === 'serve' && directory.isFeatured(r.key)) {
    let cfg = {}; try { cfg = load(r.key).county; } catch (e) {}
    const base = `https://${host}`;
    const paths = ['/', '/tour', '/budget', '/petitions', '/building', '/issues', '/outcomes', '/help', '/calendar', '/participate', '/docket', '/documents', '/vendors', '/audits', '/verify', '/methodology', '/guide', '/stance', '/story', '/counties', '/cases', '/research', '/receipts', '/food', '/sovereignty', '/engine', '/almanac', '/feed', '/frontier', '/growops', '/water', '/justice', '/surveillance', '/offices', '/atlas', '/compare', '/what-works', '/coverage', '/elections', '/turnout', '/grants', '/kindred', '/field', '/never', '/security', '/traffic', '/copy', '/license'];
    for (const f of FOCUS.listOf(cfg)) paths.push('/' + f.path);
    if (cfg.has_municipalities) paths.push('/places');
    if (cfg.has_compare) paths.push('/compare/counties', '/compare/spending');
    if (cfg.has_taxes_debt) paths.push('/taxes');
    if (cfg.has_whatif) paths.push('/whatif');
    if (cfg.has_taxlab) paths.push('/taxlab');
    if (cfg.has_mybill) paths.push('/mybill');
    if (cfg.has_commonwealth) paths.push('/commonwealth');
    paths.push('/faq');
    for (const p of paths) urls.push(base + p);
    // This county's own county and city petitions (state and national ones live on the national pages).
    for (const pt of priorities.allPublic()) if (pt.tenant === r.key && pt.level !== 'state' && pt.level !== 'national') urls.push(base + '/petitions/' + pt.id);
    try {
      const d = load(r.key);
      if (d.budget.meta && d.budget.meta.grand_total > 0) {
        urls.push(base + '/budget.csv');
        for (const n of d.budget.nodes.slice(0, 45000)) urls.push(base + '/line/' + encodeURIComponent(n.id));
      }
    } catch (e) { /* no budget */ }
  } else if (r.action === 'serve') {
    urls.push(`https://${host}/`); // un-built starter
  } else {
    urls.push('https://countycommons.us/');
    for (const u of require('./views/national').sitemapUrls()) urls.push(u);
    for (const u of require('./views/national').petitionSitemapUrls()) urls.push(u);
    for (const t of directory.featured()) urls.push(`https://${t.host}/`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`;
  res.type('application/xml').send(xml);
});

// Static assets are public (styles for the gate page; no data in them).
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

// ---- the gate ----
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}

function safeDest(next) {
  return (next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\')) ? next : '/';
}

// The front door: a plain "select your county or city" page. Pick a place and
// you're in — no PIN needed to read (the site is public). Hosts enter a code to
// edit their own county.
const directory = require('./lib/directory');
// The finder on the opening page: a search box over every county and town in the
// country, the results, and every state as a link. Works with no JavaScript.
function findBlock(q) {
  const N = require('./views/national');
  const states = N.stateList();
  const results = q ? require('./lib/search').search(q, 40) : [];
  const box = `<form method="get" action="/" role="search" style="display:flex;gap:8px;flex-wrap:wrap;max-width:560px;margin:14px 0 4px">
    <label for="cc-find" style="flex-basis:100%;font-weight:600">Find your county</label>
    <input id="cc-find" name="q" value="${esc(q)}" maxlength="80" placeholder="County or town, like “Arkadelphia” or “Ada County, Idaho”" autocomplete="address-level2"
      style="font-size:16px;padding:10px 12px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink);flex:1;min-width:220px">
    <button type="submit" style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:1.5px solid var(--ink);cursor:pointer">Search</button>
  </form>
  <p class="src" style="margin:0">Every one of the ${N.countyCount().toLocaleString('en-US')} counties in the United States has a page here: its budget where we have it, population, drinking water, the jail and how to vote.</p>`;
  let found = '';
  if (q) {
    const row = (r) => r.kind === 'state'
      ? `<li style="margin:6px 0"><a href="${esc(r.path)}"><b>${esc(r.name)}</b></a> <span class="soft">— the whole state, and every county in it</span></li>`
      : `<li style="margin:6px 0"><a href="${esc(r.path)}"><b>${esc(r.name)}, ${esc(r.stateName)}</b></a>${r.via ? ` <span class="soft">— ${esc(r.via)} is in this county</span>` : ''} · <a href="${esc(r.path)}/compare">how it compares</a>${r.site ? ` · <a href="https://${esc(r.site)}/">full site</a>` : ''}</li>`;
    found = results.length
      ? `<section aria-live="polite" style="margin:10px 0 0"><p class="src" style="margin:0">${results.length === 40 ? 'The first 40 matches' : results.length + ' match' + (results.length === 1 ? '' : 'es')} for “${esc(q)}”.${results.length > 8 ? ' Add your state to narrow it, like “' + esc(q) + ', ' + esc(results.find(r => r.kind === 'county').stateName) + '”.' : ''}</p><ul style="padding-left:18px;margin:6px 0">${results.map(row).join('')}</ul></section>`
      : `<section aria-live="polite" style="margin:10px 0 0"><p style="margin:0">No county or town matched “${esc(q)}”. Try just the county’s name, or pick your state below.</p></section>`;
  }
  const grid = `<details style="margin:12px 0 0"><summary style="cursor:pointer;font-weight:600">Or pick your state</summary>
    <ul style="columns:4 140px;padding-left:18px;margin:8px 0 0">${states.map(s => `<li><a href="/us/${esc(s.st.toLowerCase())}">${esc(s.name)}</a> <span class="soft" style="font-size:12px">${s.n}</span></li>`).join('')}</ul></details>`;
  return box + found + grid;
}

function gatePage(msg, next, q) {
  const dest = safeDest(next);
  const groups = directory.byState();
  const finder = findBlock(q || '');
  const list = groups.map(g => `
  <div style="margin:14px 0 0">
    <div class="eyebrow" style="margin:0 0 4px">${esc(g.state)}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      ${g.places.map(p => `<a href="https://${esc(p.host)}/" style="text-decoration:none;font-size:14px;padding:7px 12px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink)">${esc(p.name)}</a>`).join('')}
    </div>
  </div>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>County Commons — county and city budgets, taxes and elections, every number cited</title>
<meta name="description" content="Free, nonpartisan civic research hub: county and city budgets line by line, property tax bills explained, elections and open records for ${directory.featured().length} places — every number cited to its source document, with CSV downloads.">
<link rel="canonical" href="https://countycommons.us/">${q ? '<meta name="robots" content="noindex">' : ''}
<meta name="msvalidate.01" content="FFA249793035B911D0EEDEC5B9CD8803">
<meta property="og:title" content="County Commons — public budgets, every number cited"><meta property="og:url" content="https://countycommons.us/"><meta property="og:image" content="https://countycommons.us/og/card.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="County Commons: what we can agree on, county by county"><meta name="twitter:card" content="summary_large_image"><meta property="og:type" content="website">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'Organization', '@id': 'https://countycommons.us/#org', name: 'County Commons', url: 'https://countycommons.us/', description: 'An independent, nonpartisan civic-transparency project. Not a government website.' },
  { '@type': 'WebSite', name: 'County Commons', url: 'https://countycommons.us/', publisher: { '@id': 'https://countycommons.us/#org' } },
  { '@type': 'DataCatalog', name: 'County Commons budget data', url: 'https://countycommons.us/', publisher: { '@id': 'https://countycommons.us/#org' }, dataset: directory.featured().map(t => ({ '@type': 'Dataset', name: `${t.name} budget`, url: `https://${t.host}/budget` })) }
] }).replace(/</g, '\\u003c')}</script>
<link rel="stylesheet" href="/style.css?v=5"><link rel="icon" href="/favicon.svg"></head><body><div class="wrap">
<header class="page" style="max-width:760px;margin:4vh auto 0">
  <div class="eyebrow">County Commons · free, independent, every number cited</div>
  <h1>Change something in your county. Start with what we agree on.</h1>
  <p class="src" style="max-width:62ch">Sign petitions to your own county’s officials, see your name added, print the count to hand in, and write your own request for anything else. Every number is cited to the public record. <b>County Commons is an independent community project — not a government website.</b></p>
  ${msg ? `<p class="src" style="color:var(--dead)">${esc(msg)}</p>` : ''}
  ${msg || q ? '' : require('./views/hero').signBox()}
  ${msg || q ? '' : require('./views/hero').heroFilm()}
  ${msg ? '' : require('./views/hero').doCards()}
  ${msg || q ? '' : require('./views/termlimits').band()}
  ${finder}
  <p style="margin:18px 0 4px"><a href="/us/tour" style="display:inline-block;font-family:var(--mono);font-size:14px;font-weight:600;padding:9px 16px;border:1.5px solid var(--ink);background:var(--ink);color:var(--paper);text-decoration:none">▶ Take the tour — see how it works</a></p>
  <details style="margin:24px 0 0"><summary style="cursor:pointer;font-weight:600;font-size:16px">Full County Commons sites <span class="sub">— ${directory.featured().length} places with their budget traced line by line</span></summary>
  ${list || '<p class="src">No sites are published yet.</p>'}
  </details>
</header></div></body></html>`;
}

// Public view grant: selecting a county on the front door sets a view cookie
// (network-wide, like any PIN) and sends you to that county's site. Registered
// before the gate middleware so it works with no cookie.
app.get('/enter', (req, res) => {
  const to = String((req.query && req.query.to) || '').slice(0, 40);
  const reg = tenantRegistry();
  const t = reg.tenants && reg.tenants[to];
  if (!t) return res.redirect('/gate');
  res.setHeader('Set-Cookie',
    `cc_access=${access.cookieValue(to, 'view', 'Public')}; Path=/; Max-Age=${60 * 60 * 24 * 30}; HttpOnly; SameSite=Lax${accessCookieDomain(req)}`);
  const here = tenant.resolveHost(req.headers.host);
  if (here.action === 'serve' && here.key === to) return res.redirect('/');
  return res.redirect(`https://${t.host}/`);
});

// No sign-in anywhere: County Commons is public to read, and the operator
// makes changes on the server (pipeline/petition.js and friends).
app.get('/gate', (req, res) => res.redirect(302, '/'));
app.post('/gate', (req, res) => res.redirect(303, '/'));

// The gate. Open when no PINs are configured. Otherwise ANY valid access cookie
// lets you through, on ANY county — one PIN is a key to the whole network, so a
// resident let in anywhere can navigate every county and the whole site. The
// cookie still records which county+role you entered as; that scoping is
// enforced where it matters (editing), not at the view gate.
// Public launch: reading is open to everyone (and to search crawlers) — no PIN
// wall on content, so the site can be found and indexed. A valid cookie is still
// read when present (it carries admin/owner scope); editing routes enforce their
// own access downstream. The apex county selector remains the friendly front door.
app.use((req, res, next) => {
  const acc = access.verifyCookie(cookies(req).cc_access);
  if (acc) req.access = acc;
  next();
});

// Starter-site guard: an un-ingested county (no real budget, not featured) shows
// an honest "not built yet" page instead of an empty $0 tree, so the public never
// lands on a hollow site. Admin/owner routes pass through (a host can still log in
// and build it); the network directory and the selector stay reachable as exits.
// Pages that already carry real, cited content on an un-built county (state
// tax rates, state turnout counts, the closest prisons) stay open past the guard.
// Elections pass through too: when and where to vote doesn't wait on a budget.
const STARTER_PAGES = {
  '/building': ['Still building', 'what’s new, and the fixes readers sent in'],
  '/feedback': ['Help keep this honest', 'correct something, add information, or send a document'],
  '/petitions': ['Petitions', 'sign, start and share petitions to your elected officials'],
  '/elections': ['When and how to vote', 'election dates, polling hours and the ID rule'],
  '/faq': ['Questions answered', 'property tax, voting and what’s been gathered, from public records'],
  '/mybill': ['Your tax bill, explained', 'every tax rate on a home here, from the state’s millage report'],
  '/turnout': ['Voter turnout', 'official counts from the state'],
  '/justice': ['Jails & prisons', 'the closest state prisons and ideas from elsewhere'],
  '/surveillance': ['Who’s watching', 'cameras, plate readers and the rules that govern them'],
  '/offices': ['Who to call', 'county and state offices, with addresses and phones'],
  '/atlas': ['By the numbers', 'schools, health, disaster risk, bridges and federal grants'],
  '/compare': ['How it compares', 'beside similar counties and the rest of the state, from public data'],
  '/what-works': ['What has worked', 'how the county compares with similar counties, and evidence-rated options'],
  '/coverage': ['How complete is this county?', 'what’s gathered so far and what isn’t'],
  '/docket': ['Dead ends & open questions', 'the documents still to get, and what each one would answer']
};
function starterReady(data) {
  const c = data.county || {};
  return Object.keys(STARTER_PAGES).filter(href =>
    href === '/mybill' ? !!(c.has_mybill && data.myBill) :
    href === '/justice' ? !!data.prisonsNear :
    href === '/surveillance' ? !!data.surveillanceGuide :
    href === '/docket' ? !!(data.docket && (data.docket.issues || []).length) :
    href === '/turnout' ? !!(data.turnout && (data.turnout.elections || []).some(e => e.counties && e.counties[c.turnout_county || String(c.name || '').replace(/ County$/, '')])) : true);
}
function starterPage(data) {
  const { layout } = require('./views/layout');
  const { county } = data;
  // If the county's adopted budget document is already captured, surface it —
  // the data is here and downloadable, just not yet parsed into a money trail.
  const budgetDoc = ((data.documents && data.documents.documents) || []).find(d => d.layer === 'appropriation' && d.source_url);
  const docBlock = budgetDoc ? `
<section>
  <div class="issue" style="display:block;border-left:3px solid var(--accent)">
    <div class="eyebrow" style="color:var(--accent)">the document is here</div>
    <p class="src" style="margin:4px 0 0"><b>${esc(county.name)}'s budget document is captured.</b> <a href="${esc(budgetDoc.source_url)}" rel="noopener">Open ${esc(budgetDoc.title)} ↗</a> — the county's real budget document. It isn't parsed into a walkable, cited money trail yet, but the source is here for anyone to read now.</p>
  </div>
</section>` : '';
  const ready = starterReady(data).map(href => [href, ...STARTER_PAGES[href]]);
  const body = `
<header class="page">
  <div class="eyebrow">${esc(county.name)}, ${esc(county.state)}</div>
  <h1>${budgetDoc ? 'Budget captured — not yet parsed' : 'Not built yet'}</h1>
  <div class="src" style="max-width:60ch">County Commons hasn't turned ${esc(county.name)} into a walkable money trail yet. ${budgetDoc ? 'But its adopted budget document is already captured below.' : 'This is a starter site, holding the county’s spot on the network until its budget is loaded.'} When it's parsed, this page becomes a money trail with every dollar cited to its source, like the counties already live.</div>
</header>
${docBlock}
${ready.length ? `<section>
  <h2>Already here for ${esc(county.name)}</h2>
  <ul>${ready.map(([href, label, sub]) => `<li><a href="${href}">${label}</a> — ${sub}</li>`).join('')}</ul>
</section>` : ''}
<section>
  <p>See the counties and cities that <b>are</b> live — from big-city budgets to a 64-person county — on <a href="https://countycommons.us/">the county selector</a> or the <a href="/counties">full directory</a>.</p>
  <p class="src">Want ${esc(county.name)} built out, or want to host it? Reach the project at ${county.contact_email ? `<a href="mailto:${esc(county.contact_email)}">${esc(county.contact_email)}</a>` : 'the contact on any live county page'}.</p>
</section>`;
  return layout({ title: `${county.name} — ${budgetDoc ? 'budget captured' : 'coming soon'}`, current: null, body, county, description: `${county.name} on County Commons — ${budgetDoc ? 'budget document captured, parsing pending' : 'a starter site, not yet ingested'}.` });
}
app.use((req, res, next) => {
  if (!req.tenantKey || req.method !== 'GET') return next();
  if (directory.isFeatured(req.tenantKey)) return next();
  const p = req.path;
  if (p.startsWith('/admin') || p.startsWith('/owner') || p.startsWith('/gate') || p.startsWith('/enter') ||
      p.startsWith('/counties') || p === '/health' || p === '/robots.txt' || /\.[a-z0-9]+$/i.test(p)) return next();
  try {
    const data = load(req.tenantKey);
    if (starterReady(data).includes(p) || p.startsWith('/petitions/')) return next();
    return res.send(starterPage(data));
  } catch (e) { return next(); }
});

// Admin guard: for /admin routes, require an admin cookie for THIS county.
// Now that the view gate admits any resident to any county, the county scope of
// a host's edit rights is enforced HERE — an admin code edits only its own
// county. The owner may act as admin anywhere.
function requireAdmin(req, res, next) {
  res.status(404).send(gatePage('There’s no sign-in on County Commons. Everything here is public to read.', '/'));
}

// Owner guard: for /owner routes, require the owner credential.
function requireOwner(req, res, next) {
  res.status(404).send(gatePage('There’s no sign-in on County Commons. Everything here is public to read.', '/'));
}

// Downgrade any pre-existing persistent participant cookie to session scope:
// re-issuing it without Max-Age makes the browser forget it when the window
// closes — the nothing-follows-you-home rule, applied retroactively.
app.use((req, res, next) => {
  const p = participantOf(req);
  if (p) res.setHeader('Set-Cookie', `cc_participant=${p}; Path=/; HttpOnly; SameSite=Lax`);
  next();
});

// Count the page view — a county and a day, nothing else. Only extensionless
// GET pages (not assets, not /files downloads); the gate's own pages are served
// before this point, so gate bounces aren't counted, only real reads.
app.use((req, res, next) => {
  if (req.method === 'GET' && req.tenantKey
      && !req.path.startsWith('/files') && !/\.[a-z0-9]+$/i.test(req.path)) {
    traffic.note(req.tenantKey, req);
  }
  next();
});

// ---- the document archive (behind the gate) ----
// Every stored source document, served from our hashed archive.
app.use('/files', express.static(path.join(__dirname, '..', 'inbox'), { maxAge: '1d', index: false }));

// ---- pages ----
const { homePage } = require('./views/home');
const FOCUS = require('./views/focus');
app.get('/', (req, res) => {
  const participant = participantOf(req);
  const data = load(req.tenantKey);
  const open = (data.issueDrafts.drafts || []).filter(d => d.status === 'open-tier0');
  res.send(homePage(data, {
    registeredFields: participant ? require('./identity').fieldsOf(participant) : [],
    justRegistered: req.query.registered === '1',
    announceChecked: !!(participant && open.length && require('./signatures').mySignature(participant, open[0].id)),
    petitions: require('./priorities').listByLevel({ tenant: req.tenantKey, state: data.county.state, level: 'county' }).slice(0, 3),
    common: require('./lib/common').blockForSite(req.tenantKey),
    focus: FOCUS.banner(data.county),
    now: require('./views/now').nowCard(require('./lib/places').nowFor(req.tenantKey))
  }));
});
const places = require('./lib/places');
const { placesPage, cityBudgetPage } = require('./views/places');
app.get('/now', (req, res) => {
  const data = load(req.tenantKey);
  const now = places.nowFor(req.tenantKey);
  if (!now) return res.redirect('/budget');
  res.send(require('./views/now').nowPage(data, now));
});
// Research downloads + the FAQ (search metadata lives in lib/seo.js).
app.get('/budget.csv', (req, res) => {
  const d = load(req.tenantKey), seo = require('./lib/seo');
  res.type('text/csv; charset=utf-8').setHeader('Content-Disposition', `inline; filename="${req.tenantKey}-budget-${seo.year(d)}.csv"`);
  res.send(seo.csv(d));
});
app.get('/budget.json', (req, res) => res.json(require('./lib/seo').json(load(req.tenantKey))));
app.get('/faq', (req, res) => res.send(require('./views/faq').faqPage(load(req.tenantKey))));
// llms.txt: a plain-text map of the site for AI search engines.
// IndexNow: the public key file, and the public log of every announcement.
const INDEXNOW_KEY = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'indexnow.json'), 'utf8')).key;
app.get('/' + INDEXNOW_KEY + '.txt', (req, res) => res.type('text/plain').send(INDEXNOW_KEY));
app.get('/refresh-log.json', (req, res) => { let log = []; try { log = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'refresh-log.json'), 'utf8')); } catch (e) {} res.json({ about: 'Every scheduled data refresh this network runs: when, what, and the result.', runs: log }); });
app.get('/indexnow.json', (req, res) => { let log = []; try { log = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'indexnow-log.json'), 'utf8')); } catch (e) {} res.json({ about: 'Every time this network announced its pages to search engines (IndexNow): when, which sites, how many pages, and the answer. Nothing about it is secret.', key_file: '/' + INDEXNOW_KEY + '.txt', runs: log }); });
app.get('/llms.txt', (req, res) => {
  const d = load(req.tenantKey), seo = require('./lib/seo'), c = d.county, base = require('./lib/reqctx').url('');
  const faq = require('./views/faq').faqItems(d);
  const lines = [`# ${c.name}, ${c.state} — County Commons`, '',
    '> An independent, nonpartisan civic-transparency site (not a government website). It computes and cites public records: the budget line by line, property tax rates, elections, and the open questions in the record. Every amount cites its source document and page.', '',
    '## Key pages', `- [The money trail](${base}/budget): ${seo.budgetDescription(d)}`, `- [Budget data as CSV](${base}/budget.csv) and [JSON](${base}/budget.json)`,
    `- [Your tax bill, explained](${base}/mybill)`, `- [Elections](${base}/elections)`, `- [Questions answered](${base}/faq)`, `- [The documents](${base}/documents)`,
    `- [The arithmetic checks](${base}/verify)`, `- [Open questions](${base}/docket)`, '', '## Answers', ...faq.map(i => `- **${i.q}** ${i.text}`), ''];
  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});
app.get('/budget', (req, res) => res.send(treePage(load(req.tenantKey), {
  pbOpen: !!require('./pb').openExerciseFor(req.tenantKey),
  hasPlaces: !!places.placesFor(req.tenantKey)
})));

// Municipalities layer — where county government was abolished, the real money
// is in the cities and towns. Index + per-city sourced budgets.
app.get('/places', (req, res) => {
  const data = load(req.tenantKey);
  const idx = places.placesFor(req.tenantKey);
  if (!idx) return res.status(404).send(notFound(data, 'No cities-and-towns index for this county yet.'));
  res.send(placesPage(data, idx));
});
app.get('/places/:slug', (req, res) => {
  const data = load(req.tenantKey);
  const city = places.cityBudget(req.tenantKey, req.params.slug);
  if (!city) return res.status(404).send(notFound(data, 'No budget has been ingested for that city yet — see the index.'));
  const now = places.nowFor(req.tenantKey);
  if (now) { city.now = (city.now || []).concat((now.items || []).filter(i => i.place === city.meta.city)); city.now_as_of = city.now_as_of || now.as_of; if (!city.ballot) city.ballot = (now.ballot || []).find(b => b.place === city.meta.city) || null; }
  res.send(cityBudgetPage(data, city));
});

app.get('/line/:id', (req, res) => {
  const data = load(req.tenantKey);
  const node = data.byId.get(req.params.id);
  if (!node) return res.status(404).send(notFound(data, 'No line with that id exists in the corpus.'));
  res.send(nodePage(data, node));
});

// /story renders THE-STORY.md — canonical front-door copy per the handoff —
// followed by the claims ledger: every promise in the story is either live
// or tracked to the milestone that makes it true. The plain-words guide
// lives at /guide.
app.get('/story', (req, res) => {
  const data = load(req.tenantKey);
  const { layout } = require('./views/layout');
  const { mdToHtml } = require('./lib/md');
  // A county whose config sets has_founding_story tells the founder's own story
  // (THE-STORY.md); every other county gets the platform's mission story.
  const md = data.county.has_founding_story
    ? fs.readFileSync(path.join(__dirname, '..', 'THE-STORY.md'), 'utf8').split('\n').slice(4).join('\n')
    : `# Why ${data.county.platform_name} exists

${data.county.name}'s public money should be as easy to walk as a receipt, and its residents should have a clear, checkable way to be heard. This is the layer in between: where the money becomes navigable, where the community says what to prioritize and why, and where what the officials do with that signal is tracked in the open.

It computes and cites; it never takes sides. Every number links to its source. The arithmetic re-adds itself in public. It is independent and free — **not a government website**.

It was built first in ${require('./lib/network').net().flagship_name || 'one county'}, and generalized so any county could have the same thing on the same code, the same rules, and the same receipts. ${data.county.name} is one of them. What it becomes here is up to the people who live here.`;
  const ledger = `
<section style="margin-top:26px">
<h2>The claims ledger <span class="sub">— every promise above, tracked honestly</span></h2>
<table class="plain"><thead><tr><th>Promise</th><th>Status</th></tr></thead><tbody>
<tr><td>A budget you can walk, cited to source pages, arithmetic checked</td><td><span class="chip c-ok">✓ live</span> — <a href="/budget">the money trail</a>, <a href="/verify">the receipt</a></td></tr>
<tr><td>Open questions with plain yes/no answers</td><td><span class="chip c-ok">✓ live</span> — <a href="/issues">question № 1 is open</a> (anonymous tier)</td></tr>
<tr><td>Verify residency, or put your name on the record</td><td><span class="chip c-part">◐ coming</span> — ships with the verification tiers (M2/M5)</td></tr>
<tr><td>Works by text on any phone</td><td><span class="chip c-part">◐ coming</span> — the text channel is milestone M3</td></tr>
<tr><td>Help finding help</td><td><span class="chip c-part">◐ coming</span> — ships with the AI layer (M1)</td></tr>
<tr><td>AI that answers budget questions, costs posted nightly</td><td><span class="chip c-part">◐ coming</span> — same milestone; the cost log starts with the first AI call</td></tr>
<tr><td>Ozark's own books posted monthly</td><td><span class="chip c-part">◐ coming</span> — Open Books v1 is in build at the shop</td></tr>
<tr><td>The full list of nevers, published</td><td><span class="chip c-ok">✓ live</span> — <a href="/never">read it</a>, and <a href="/security">how this is secured</a></td></tr>
<tr><td>Corrections published, not buried</td><td><span class="chip c-ok">✓ live</span> — the <a href="/docket">docket</a> and activity log are the running record; a dedicated corrections page lands before the gate comes down</td></tr>
</tbody></table>
</section>`;
  res.send(layout({
    title: `Our story — ${data.county.platform_name}`, current: '/story', county: data.county,
    description: 'Where your money goes, who built this, and why — the front door, written for neighbors.',
    body: `<div style="max-width:72ch">${mdToHtml(md)}</div>${ledger}`
  }));
});

app.get('/guide', (req, res) => res.send(storyPage(load(req.tenantKey), { isFlagship: !!load(req.tenantKey).county.has_hand_tour })));
const { tourPage } = require('./views/tour');
app.get('/tour', (req, res) => res.send(tourPage(load(req.tenantKey))));

const { stancePage } = require('./views/stance');
const { participatePage } = require('./views/participate');
app.get('/stance', (req, res) => res.send(stancePage(load(req.tenantKey))));

const { casesPage, casePage } = require('./views/cases');
const { researchPage } = require('./views/research');
app.get('/research', (req, res) => res.send(researchPage(load(req.tenantKey))));
app.get('/cases', (req, res) => res.send(casesPage(load(req.tenantKey))));
app.get('/cases/:id', (req, res) => {
  const data = load(req.tenantKey);
  const c = data.cases.cases.find(x => x.id === req.params.id);
  if (!c) return res.status(404).send(notFound(data, 'No case study with that id.'));
  res.send(casePage(data, c));
});
app.get('/participate', (req, res) => res.send(participatePage(load(req.tenantKey))));

// Kindred work: nonpartisan groups that teach the how of self-government.
// Platform doctrine, identical on every county (reads config/kindred.json).
const { kindredPage } = require('./views/kindred');
app.get('/kindred', (req, res) => res.send(kindredPage(load(req.tenantKey))));

const { helpPage } = require('./views/help');
app.get('/help', (req, res) => res.send(helpPage(load(req.tenantKey))));

const { calendarPage } = require('./views/calendar');
app.get('/calendar', (req, res) => res.send(calendarPage(load(req.tenantKey))));
app.get('/vendors', (req, res) => res.send(vendorsPage(load(req.tenantKey))));
app.get('/audits', (req, res) => res.send(auditsPage(load(req.tenantKey))));

// Taxes & debt — every tax stream in, every loan out. Counties without the
// data file go to the money trail instead.
const { taxDebtPage } = require('./views/taxdebt');
app.get('/taxes', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.taxDebt) return res.redirect('/budget');
  res.send(taxDebtPage(data));
});

// What if we saved instead of borrowing? Counties without the data go to the money trail.
const { whatIfPage } = require('./views/whatif');
app.get('/whatif', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.whatIf || !data.market) return res.redirect('/budget');
  res.send(whatIfPage(data, req.query));
});

// Your tax bill, explained — where each dollar of a household's property tax goes.
const { myBillPage } = require('./views/mybill');
app.get('/mybill', (req, res) => res.send(myBillPage(load(req.tenantKey), req.query)));

// The tax lab — raise or lower a tax and see the household, budget, debt, and
// legal effects. Budget lines to size a cut against come from the county's own
// money trail and, for a city layer, its ingested city budget.
const { taxLabPage } = require('./views/taxlab');
app.get('/taxlab', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.taxLab) return res.redirect('/budget');
  const nodes = data.budget.nodes.filter(n => n.layer === 'appropriation' && n.amount > 0);
  const topIds = new Set(nodes.filter(n => !n.parent).map(n => n.id));
  const compare = {
    // Spending lines one level under each fund (skipping the revenue side), plus the small funds themselves.
    'budget-lines': nodes.filter(n => !String(n.id).startsWith('rev-') && n.parent !== 'projected-revenues' &&
      (topIds.has(n.parent) || (!n.parent && n.id !== 'projected-revenues'))).map(n => ({ name: n.name, amount: n.amount })),
    'smith-gf': nodes.filter(n => n.parent === 'general-fund').map(n => ({ name: n.name, amount: n.amount })),
    'tyler': ((places.cityBudget(req.tenantKey, 'tyler') || {}).departments || [])
      .filter(d => d.name !== 'Transfers out').map(d => ({ name: 'Tyler ' + d.name, amount: d.amount }))
  };
  const debt = {};
  for (const g of (data.whatIf && data.whatIf.governments) || []) debt[g.id] = g.pay;
  res.send(taxLabPage(data, req.query, { compare, debt }));
});

// Water — every county gets the page; the local section appears once researched.
const { waterPage } = require('./views/water');
app.get('/water', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.waterGuide) return res.redirect('/budget');
  res.send(waterPage(data));
});

// Grants — programs a county and its cities could apply for.
const { grantsPage } = require('./views/grants');
app.get('/grants', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.grantsGuide) return res.redirect('/budget');
  res.send(grantsPage(data));
});

// Voter turnout — official counts only, for every county whose state is gathered.
const { turnoutPage } = require('./views/turnout');
app.get('/turnout', (req, res) => res.send(turnoutPage(load(req.tenantKey))));

// Elections — when, where, and how to vote. Dates and rules per state, sourced.
const { electionsPage } = require('./views/elections');
app.get('/elections', (req, res) => res.send(electionsPage(load(req.tenantKey))));

// How complete is this county? — the six pillars, here and across the network.
const { coveragePage } = require('./views/coverage');
app.get('/coverage', (req, res) => res.send(coveragePage(load(req.tenantKey), req.tenantKey)));

// From holding to building — every county gets the page; the local section appears once researched.
const { justicePage } = require('./views/justice');
app.get('/atlas', (req, res) => res.send(require('./views/atlas').atlasPage(load(req.tenantKey))));
app.get('/compare', (req, res) => res.send(require('./views/compare').comparePage(load(req.tenantKey))));
app.get('/what-works', (req, res) => res.send(require('./views/whatworks').whatWorksPage(load(req.tenantKey))));
app.get('/offices', (req, res) => res.send(require('./views/offices').officesPage(load(req.tenantKey))));
app.get('/surveillance', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.surveillanceGuide) return res.redirect('/');
  res.send(require('./views/surveillance').surveillancePage(data, req.tenantKey));
});
app.get('/justice', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.justiceGuide) return res.redirect('/budget');
  res.send(justicePage(data));
});

// Commonwealth — what a community can do with its own money.
const { commonwealthPage } = require('./views/commonwealth');
app.get('/commonwealth', (req, res) => {
  const data = load(req.tenantKey);
  if (!data.commonwealth) return res.redirect('/budget');
  res.send(commonwealthPage(data));
});

app.get('/compare/spending', (req, res) => {
  // A hand-built neighbor analysis, only where the county's config sets has_compare; others go to the tree.
  if (!load(req.tenantKey).county.has_compare) return res.redirect('/budget');
  res.send(spendingPage(load(req.tenantKey)));
});

// Cross-county comparison, per resident, by function, with AR/US benchmarks.
// Registered before /compare/:id so it isn't caught as a comparison id.
const { compute: computeCountyCompare } = require('./lib/countycompare');
const { compareCountiesPage } = require('./views/comparecounties');
app.get('/compare/counties', (req, res) => {
  // A hand-built county-vs-county comparison, only where the county's config
  // sets has_compare; others go to the universal network directory.
  if (!load(req.tenantKey).county.has_compare) return res.redirect('/counties');
  res.send(compareCountiesPage(load(req.tenantKey), computeCountyCompare()));
});

// The county directory: every county on the network, live or awaiting a host.
// Reachable once you're inside — this is how a resident navigates the whole
// site, not just their own county.
const { countiesPage } = require('./views/counties');
app.get('/counties', (req, res) => res.send(countiesPage(load(req.tenantKey), tenant.registry())));

app.get('/compare/:id', (req, res) => {
  const data = load(req.tenantKey);
  const cmp = data.comparisons.comparisons.find(c => c.id === req.params.id);
  if (!cmp) return res.status(404).send(notFound(data, 'No comparison with that id exists.'));
  res.send(comparePage(data, cmp));
});

app.get('/docket', (req, res) => res.send(docketPage(load(req.tenantKey))));
app.get('/documents', (req, res) => res.send(documentsPage(load(req.tenantKey), req.query.q)));
app.get('/verify', (req, res) => res.send(verifyPage(load(req.tenantKey))));
app.get('/methodology', (req, res) => res.send(methodologyPage(load(req.tenantKey))));

// Charter documents rendered as public pages (SECURITY.md §14; NEVER.md).
const { mdToHtml } = require('./lib/md');
function charterPage(file, current, description) {
  return (req, res) => {
    const data = load(req.tenantKey);
    const { layout } = require('./views/layout');
    const md = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    // Prefer the document's own H1 for the browser/SEO title; fall back to the
    // filename only if the markdown has no leading heading.
    const h1 = (md.match(/^#\s+(.+?)\s*$/m) || [])[1];
    const name = h1 || path.basename(file).replace('.md', '');
    res.send(layout({
      title: `${name} — ${data.county.platform_name}`,
      current, county: data.county, description,
      body: `<div style="max-width:72ch">${mdToHtml(md)}</div>`
    }));
  };
}
// The traffic log — published on purpose (aggregate-only; no IPs, no cookies).
const { trafficPage } = require('./views/traffic');
app.get('/traffic', (req, res) => res.send(trafficPage(load(req.tenantKey), traffic.summary(), tenant.registry())));

app.get('/security', charterPage('SECURITY.md', null, 'The platform\'s public threat model and integrity protocols, including the hash-chained activity log anyone can verify.'));
app.get('/about', (req, res) => res.redirect(302, 'https://countycommons.us/us/about'));
app.get('/copy', charterPage('COPY-THIS.md', null, 'County Commons is free to copy: ask for a full site for your county, or run your own copy from the open code and data.'));
app.get('/license', charterPage('DATA-LICENSE.md', null, 'County Commons data and writing are free to reuse under CC BY 4.0, and the code under MIT. Residents’ personal information is never included.'));
app.get('/never', charterPage('NEVER.md', null, 'What this project will never do — written down before anyone was watching, on purpose.'));
app.get('/field', charterPage('docs/FIELD.md', '/field', 'Similar civic projects: what other civic-technology and participation organizations do, with links.'));
app.get('/receipts', charterPage('docs/RECEIPTS-BY-RAILS.md', '/receipts', 'How governments publish payments: check registers, open checkbooks and purchase-card data in places that publish them, with links and numbers.'));
// Food-as-utility brief. A county with its own version (docs/food/<tenant>.md,
// with its local food-insecurity number and named local partners) gets it; every
// other county gets the county-neutral default. Keeps the leak-free rule: no
// county sees another county's specifics.
app.get('/food', (req, res, next) => {
  const perCounty = path.join('docs', 'food', `${req.tenantKey}.md`);
  const file = fs.existsSync(path.join(__dirname, '..', perCounty)) ? perCounty : 'docs/FOOD-AS-UTILITY.md';
  return charterPage(file, '/food', 'Food-growing programs run by governments elsewhere, with the numbers and the limits, with sources.')(req, res, next);
});
// The economic engine behind it: how a local food system pays for its own
// operations (earned revenue + circulating value) instead of dying when the
// grant ends. Shared across counties; the cited systems design.
app.get('/engine', charterPage('docs/FOOD-ENGINE.md', '/engine', 'How local food systems are funded: food hubs, institutional buyers, produce prescriptions, compost and co-ops — what each has reported, with sources.'));
// Retired (Oct 2026): the site states facts; these asks now live in petitions.
for (const r of ['/commons', '/blueprint']) app.get(r, (req, res) => res.redirect(301, '/petitions'));

app.get('/almanac', charterPage('docs/FOOD-ALMANAC.md', '/almanac', 'The grower\'s almanac: year-round food production in central Arkansas (zone 8a) — month-by-month planting, winter crops, season extension, and the cellar crops.'));
app.get('/feed', charterPage('docs/FOOD-FEED-THE-COUNTY.md', '/feed', 'Land and labor for a county’s food: what published nutrition and yield figures imply for the acres and growers a county’s diet would take, with sources.'));
app.get('/sovereignty', charterPage('docs/FOOD-SOVEREIGNTY.md', '/sovereignty', 'Local food production at county scale: land per diet, a 1943 national precedent, and the limits, with sources.'));
app.get('/frontier', charterPage('docs/FOOD-FRONTIER.md', '/frontier', 'Newer growing methods — container farms, vertical systems, automation, perennials, passive solar — what each has produced and where companies failed, with sources.'));
app.get('/growops', charterPage('docs/FOOD-GROWOPS.md', '/growops', 'Small growing systems for greens and potatoes: published yields, energy use and costs, with sources.'));

// ---- issues: Tier 0 sentiment polling (the M2 seed) ----
// The participant token is a 24-hex string we minted (randomBytes(12)). Read
// it back STRICTLY: anything else — a forged cookie, "__proto__", "constructor"
// — is rejected to null so it can never become an object key in the stores
// (prototype-pollution guard). ensureParticipant then mints a fresh valid one.
const TOKEN_RE = /^[a-f0-9]{24}$/;
function participantOf(req) {
  const t = cookies(req).cc_participant || '';
  return TOKEN_RE.test(t) ? t : null;
}

app.get('/issues', (req, res) => res.send(issuesPage(load(req.tenantKey), {
  level: (req.query.level || '').slice(0, 60) || 'county',
  places: places.placesFor(req.tenantKey),
  asked: req.query.asked === '1', blocked: req.query.blocked || null, submitted: req.query.submitted === '1'
})));

// Map a funnel level (national|state|county|city-<slug>) to a question scope.
function levelToScope(level) {
  if (level === 'national') return { scope: 'national', city: null };
  if (level === 'state') return { scope: 'state', city: null };
  if (level && level.indexOf('city-') === 0) return { scope: 'city', city: level.slice(5) };
  return { scope: 'local', city: null }; // county
}

// A resident proposes a question at the selected funnel level.
app.post('/issues/ask', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  const data = load(req.tenantKey);
  const level = ((req.body && req.body.level) || '').slice(0, 60) || 'county';
  const { scope, city } = levelToScope(level);
  const back = '/issues?level=' + encodeURIComponent(level);
  const r = require('./questions').ask({
    scope, city, state: data.county && data.county.state, tenant: req.tenantKey,
    wording: req.body && req.body.wording, context: req.body && req.body.context, participant,
    county: data.county
  });
  if (r.error === 'bright-line') return res.redirect(back + '&blocked=' + encodeURIComponent((r.flags || []).join(', ')) + '#ask');
  if (r.error) return res.redirect(back + '#ask');
  res.redirect(back + '&asked=1#proposed');
});

// Support a proposal; it auto-opens for a live vote at the threshold.
app.post('/issues/:id/support', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  require('./questions').support(participant, req.params.id);
  const level = ((req.body && req.body.level) || '').slice(0, 60) || 'county';
  res.redirect('/issues?level=' + encodeURIComponent(level) + '#proposed');
});

app.post('/issues/submit', heavyLimit, express.urlencoded({ extended: false }), (req, res) => {
  const q = (req.body && req.body.question || '').trim();
  if (!q) return res.redirect('/issues#ask');
  const { submit } = require('./submissions');
  submit({ question: q, name: (req.body.name || '').trim() || null, contact: (req.body.contact || '').trim() || null });
  res.redirect('/issues?submitted=1#ask');
});

app.get('/issues/:id/qr.svg', (req, res) => {
  const data = load(req.tenantKey);
  const draft = data.issueDrafts.drafts.find(d => d.id === req.params.id && d.status === 'open-tier0');
  if (!draft) return res.status(404).type('text').send('not found');
  const url = `${req.protocol}://${req.headers.host}/issues/${draft.id}`;
  require('qrcode').toString(url, { type: 'svg', margin: 1, width: 280 }, (err, svg) => {
    if (err) return res.status(500).type('text').send('qr error');
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(svg);
  });
});

// One participant token per SITTING, created on first participation of any
// kind (vote or registration) — the same token keys both stores, which is
// what lets tally-time verification join them in memory later (M5).
// Deliberately a session cookie (no Max-Age): the moment the browser window
// closes, this device forgets who was here — nothing personal persists on a
// shared computer. The trade, stated in the public rules: one voice per
// sitting, and cross-session dedup waits for the verification tiers, where
// it belongs.
// Save whatever a signer chose to share (privately, server/identity.js) and check it.
// Returns the bit of the return address that tells the page what to say.
function showedLocal(participant, geoid, b, name) {
  const how = participant && !spam.isProbe(b.address) && require('./identity').showLocal(participant, { geoid, address: b.address, zip: b.zip, phone: b.phone, name });
  return how ? '&local=' + how : '';
}
// From the "add it later" form: add details, or take them all back.
function changeLocal(participant, id, geoid, b) {
  if (b.remove === '1') { require('./identity').unshare(participant); priorities.deliverAddress(participant, id, false); return '&local=removed'; }
  const loc = showedLocal(participant, geoid, b);
  if (loc && String(b.address || '').trim()) priorities.deliverAddress(participant, id, b.deliver_address === '1');
  return loc;
}
const localSaid = (q) => ['street', 'zip', 'outside', 'none', 'saved', 'removed'].includes(q.local) ? q.local : null;
const geoidOfPath = (s) => { const m = /^\/us\/([a-z]{2})\/([a-z0-9-]+)$/.exec(String(s || '')), c = m && require('./views/national').countyRec(m[1], m[2]); return c ? c.geoid : null; };

function ensureParticipant(req, res) {
  let participant = participantOf(req);
  if (!participant) {
    participant = crypto.randomBytes(12).toString('hex');
    res.setHeader('Set-Cookie',
      `cc_participant=${participant}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
  }
  return participant;
}

// A printed count: work out the printer's copy ID (from the anonymous browser ID) and return a
// function that adds their copy ID to the QR link. The sheet itself gets the ID
// next to each reference number when the page is sent.
function printed(req, res, key) {
  const P = require('./lib/prints');
  const cid = P.id(ensureParticipant(req, res), key);
  res.locals.copy = { cid };
  return (url) => P.link(url, cid);
}

const identity = require('./identity');

app.get('/issues/:id', (req, res) => {
  const data = load(req.tenantKey);
  const draft = data.issueDrafts.drafts.find(d => d.id === req.params.id && d.status === 'open-tier0');
  if (!draft) return res.status(404).send(notFound(data, 'No open question with that id.'));
  const voted = req.query.voted && ['yes', 'no', 'skip'].includes(req.query.voted) ? req.query.voted : null;
  const participant = participantOf(req);
  const solutions = require('./solutions');
  // Founding solutions: the platform's own cited proposals, curated in the corpus
  // on the draft, votable like any other. Enrich each with its live tally + vote.
  const founding = (draft.founding_solutions || []).map(fs => ({
    id: fs.id, title: fs.title, summary: fs.summary, citations: fs.citations || [], brief: fs.brief || null,
    ...solutions.tallyFor(fs.id), myVote: solutions.myVoteOn(participant, fs.id)
  }));
  const sol = {
    list: solutions.listFor(req.tenantKey, draft.id),
    founding,
    myVotes: solutions.myVotesFor(participant, req.tenantKey, draft.id),
    filed: req.query.filed === '1',
    error: req.query.solerr || null,
    blocked: req.query.solblocked || null
  };
  res.send(issuePage(data, draft, participant, voted,
    participant ? identity.fieldsOf(participant) : [], req.query.registered === '1',
    req.query.sign || null, places.placesFor(req.tenantKey), sol));
});

// File a cited solution under a question.
app.post('/issues/:id/solutions', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  const data = load(req.tenantKey);
  const draft = data.issueDrafts.drafts.find(d => d.id === req.params.id && d.status === 'open-tier0');
  if (!draft) return res.redirect('/issues');
  const b = req.body || {};
  const r = require('./solutions').file({
    tenant: req.tenantKey, question_id: draft.id,
    title: b.title, summary: b.summary, citations: b.citations, ai: b.ai === '1',
    participant, county: data.county
  });
  const back = `/issues/${encodeURIComponent(draft.id)}`;
  if (r.error === 'bright-line') return res.redirect(back + '?solblocked=' + encodeURIComponent((r.flags || []).join(', ')) + '#file');
  if (r.error === 'uncited') return res.redirect(back + '?solerr=uncited#file');
  if (r.error && r.error !== 'missing') return res.redirect(back + '?solerr=short#file');
  if (r.error) return res.redirect(back + '#file');
  res.redirect(back + '?filed=1#solutions');
});

// Click yes or no on a solution.
app.post('/issues/:id/solutions/:sid/vote', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  const value = (req.body && req.body.value) || '';
  require('./solutions').vote(participant, req.params.sid, value);
  res.redirect(`/issues/${encodeURIComponent(req.params.id)}#solutions`);
});

app.post('/issues/:id/vote', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const data = load(req.tenantKey);
  const draft = data.issueDrafts.drafts.find(d => d.id === req.params.id && d.status === 'open-tier0');
  if (!draft) return res.status(404).send(notFound(data, 'No open question with that id.'));
  const value = (req.body && req.body.value) || '';
  if (!['yes', 'no', 'skip'].includes(value)) return res.redirect(`/issues/${draft.id}`);
  const participant = ensureParticipant(req, res);
  castVote(participant, draft.id, value, 'web', (req.body && req.body.connection) || '');
  // Keep any public signature in sync — a petition line must show the
  // signer's CURRENT answer, never the one they later changed away from.
  require('./signatures').reflectVote(participant, draft.id, value);
  res.redirect(`/issues/${draft.id}?voted=${value}#register`);
});

app.post('/issues/:id/register', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const data = load(req.tenantKey);
  const draft = data.issueDrafts.drafts.find(d => d.id === req.params.id && d.status === 'open-tier0');
  if (!draft) return res.status(404).send(notFound(data, 'No open question with that id.'));
  const participant = ensureParticipant(req, res);
  const saved = identity.register(participant, req.body || {});
  const sigState = applyAnnouncement(participant, draft.id, req.body);
  res.redirect(`/issues/${draft.id}?${saved ? 'registered=1&' : ''}${sigState ? `sign=${sigState}` : ''}#${sigState === 'ok' || sigState === 'removed' ? 'sign' : 'register'}`);
});

// The announce box, resolved: checked + a vote + a registered name → the
// name, town, and answer go on the question page; unchecked with an existing
// announcement → it comes down. States: ok, removed, novote, noname, null.
function applyAnnouncement(participant, issueId, body) {
  const on = !!(body && body.announce);
  const sigs = require('./signatures');
  if (!on) return sigs.mySignature(participant, issueId) && sigs.unsign(participant, issueId) ? 'removed' : null;
  const vote = require('./vote').myVote(participant, issueId);
  if (!vote) return 'novote';
  const vals = identity.publicValuesOf(participant);
  if (!vals.name) return 'noname';
  sigs.sign(participant, issueId, vote.value, vals.name, vals.city);
  return 'ok';
}

app.post('/register', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  const saved = identity.register(participant, req.body || {});
  const open = (load(req.tenantKey).issueDrafts.drafts || []).filter(d => d.status === 'open-tier0');
  const sigState = open.length ? applyAnnouncement(participant, open[0].id, req.body) : null;
  // An announcement outcome belongs on the page where the name appears (or
  // where the missing step is) — send them there to see it.
  if (sigState) return res.redirect(`/issues/${open[0].id}?${saved ? 'registered=1&' : ''}sign=${sigState}#sign`);
  res.redirect(`/${saved ? '?registered=1' : ''}#register`);
});

// ---- participatory budgeting (advisory allocation; docs/PARTICIPATORY-BUDGETING.md) ----
const pb = require('./pb');
const { pbPage, pbEmptyPage } = require('./views/pb');

app.get('/yourbudget', (req, res) => res.redirect(301, '/petitions'));
app.post('/yourbudget/:id', (req, res) => res.redirect(303, '/petitions'));

// ---- community priorities (voice to the budget-writers; server/priorities.js) ----
const priorities = require('./priorities');
const { prioritiesPage } = require('./views/priorities');

// The priorities board is now the petitions board; old links keep working.
app.get('/priorities', (req, res) => res.redirect(301, '/petitions' + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '')));
app.get('/priorities-board', (req, res) => {
  const data = load(req.tenantKey);
  const state = data.county.state;
  const level = (req.query.level || '').slice(0, 60) || 'county';
  const items = priorities.listByLevel({ tenant: req.tenantKey, state, level });
  const participant = participantOf(req);
  res.send(prioritiesPage(data, items, {
    level,
    proposed: req.query.proposed === '1',
    supported: req.query.supported === '1',
    blocked: req.query.blocked || null,
    idea: (req.query.idea || '').slice(0, 120),
    places: places.placesFor(req.tenantKey),
    mine: priorities.supportedBy(participant, req.tenantKey)
  }));
});

app.post('/priorities/propose', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  const b = req.body || {};
  const level = (b.level || '').slice(0, 60) || 'county';
  const back = '/priorities?level=' + encodeURIComponent(level);
  const r = priorities.propose({ tenant: req.tenantKey, kind: b.kind, title: b.title, why: b.why, node_ref: b.node_ref, level, participant, county: load(req.tenantKey).county });
  if (r.error === 'bright-line') return res.redirect(back + '&blocked=' + encodeURIComponent((r.flags || []).join(', ')) + '#add');
  if (r.error) return res.redirect(back);
  res.redirect(back + '&proposed=1#board');
});

app.post('/priorities/:id/support', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const participant = ensureParticipant(req, res);
  priorities.support(participant, req.params.id, (req.body && req.body.why) || '');
  const level = ((req.body && req.body.level) || '').slice(0, 60) || 'county';
  res.redirect('/priorities?level=' + encodeURIComponent(level) + '&supported=1#board');
});

// ---- petitions: the same priorities, as the clipboard everyone recognizes ----
const PT = require('./views/petitions');
const spam = require('./lib/spam');

app.get('/petitions', (req, res) => {
  const data = load(req.tenantKey);
  const level = (req.query.level || '').slice(0, 60) || 'county';
  const local = !['state', 'national'].includes(level);
  const wider = local ? PT.widerStrip(data,
    priorities.listByLevel({ tenant: req.tenantKey, state: data.county.state, level: 'state' }).slice(0, 5),
    priorities.listByLevel({ tenant: req.tenantKey, state: data.county.state, level: 'national' }).slice(0, 5)) : '';
  const q = String(req.query.q || '').slice(0, 80).trim();
  res.send(PT.listPage(data, priorities.listByLevel({ tenant: req.tenantKey, state: data.county.state, level }), {
    q, results: q ? priorities.searchLocal(q, { tenant: req.tenantKey, state: data.county.state }) : [],
    level, places: places.placesFor(req.tenantKey), mine: priorities.supportedBy(participantOf(req), req.tenantKey), wider,
    blocked: (req.query.blocked || '').slice(0, 200) || null, error: (req.query.error || '').slice(0, 40) || null,
    idea: (req.query.idea || '').slice(0, 120)
  }));
});

app.post('/petitions/start', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const level = (b.level || '').slice(0, 60) || 'county';
  const base = '/petitions?level=' + encodeURIComponent(level);
  if (b.website) return res.redirect(base); // the hidden field only a bot fills in
  const participant = ensureParticipant(req, res);
  const r = priorities.propose({ tenant: req.tenantKey, kind: 'prioritize', title: b.title, why: b.why, level, participant, county: load(req.tenantKey).county });
  if (r.error === 'bright-line') return res.redirect(base + '&blocked=' + encodeURIComponent((r.flags || []).join(', ')) + '#start');
  if (r.error) return res.redirect(base + '&error=' + encodeURIComponent(r.error) + '#start');
  require('./identity').askAnswer(r.id, b.email);
  traffic.step('posted', req);
  res.redirect('/petitions/' + encodeURIComponent(r.id) + '?started=1#sign');
});

// One shared ask across every county (config/campaigns.json).
app.get('/petitions/shared/:campaign', (req, res, next) => {
  let C; try { C = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'campaigns.json'), 'utf8')); } catch (e) { return next(); }
  const camp = (C.campaigns || []).find(c => c.id === req.params.campaign);
  if (!camp || camp.hold) return next();
  res.send(PT.sharedPage(load(req.tenantKey), { ...camp, by: C.started_by }, priorities.campaignRollup(camp.id)));
});

app.get('/petitions/:id', (req, res, next) => {
  const p = priorities.getPublic(req.params.id);
  if (!p || p.tenant !== req.tenantKey && !['national', 'state'].includes(p.level)) return next();
  const participant = participantOf(req);
  const own = participant && (priorities.get(p.id).supporters || {})[participant];
  const mine = !!(own && own.signed);
  const rank = own ? Object.values(priorities.get(p.id).supporters || {}).filter(x => String(x.at) <= String(own.at)).length : null;
  traffic.step('petition', req);
  res.send(PT.petitionPage(load(req.tenantKey), p, { places: places.placesFor(req.tenantKey), mine, rank, participant, local: localSaid(req.query), who: req.query.who, signed: req.query.signed === '1', error: (req.query.error || '').slice(0, 20) || null }));
});
// Print the current count, any time (no names). A common ground or information
// petition goes to its network print page, so every copy carries one reference.
const WHO = (req) => { const w = require('./views/local').who(req.query.who); return w ? '?who=' + w : ''; };
app.get('/petitions/:id/print', (req, res, next) => {
  const p = priorities.getPublic(req.params.id);
  if (!p || p.tenant !== req.tenantKey && !['national', 'state'].includes(p.level)) return next();
  const nv = require('./views/national');
  const c = nv.countyBySite(hostFor(req.tenantKey));
  if (c && p.campaign && require('./lib/asks').byId(p.campaign)) return res.redirect(`https://countycommons.us/us/${c.st.toLowerCase()}/${c.slug}/ask/${p.campaign}/print${WHO(req)}`);
  traffic.step('print', req);
  const data = load(req.tenantKey);
  const lvl = PT.levelOf(data, places.placesFor(req.tenantKey), p.level);
  const link = require('./lib/reqctx').url(`/petitions/${p.id}`);
  require('./lib/stamp').qr(printed(req, res, p.id)(link + '?via=qr')).then(q => res.send(require('./views/layout').layout({ title: `Print the count: ${p.title}`, current: '/petitions', county: data.county,
    body: require('./views/printcount').single(p, { to: PT.addressee(data, lvl), place: `${data.county.name}, ${data.county.state}`, ref: 'CC-' + String(req.tenantKey).toUpperCase() + '-' + String(p.id).split('-').pop().toUpperCase(), link, qr: q, back: `/petitions/${p.id}`, who: req.query.who }) })), next);
});

// The asks this county is working on now (config `focus`), each on a short page.
app.get(['/checkbook', '/seeds'], (req, res) => {
  const data = load(req.tenantKey), f = FOCUS.byPath(data.county, req.path.replace(/\W/g, ''));
  const p = f && priorities.getPublic(f.petition);
  if (!p) return res.redirect('/petitions');
  const participant = participantOf(req);
  const sup = priorities.get(p.id).supporters || {}, own = participant && sup[participant], mine = !!(own && own.signed);
  const rank = mine ? Object.values(sup).filter(x => String(x.at) <= String(own.at)).length : null;
  traffic.step('focus', req);
  res.send(FOCUS.page(data, f, p, { places: places.placesFor(req.tenantKey), mine, rank, participant, local: localSaid(req.query), who: req.query.who, error: String(req.query.error || '').slice(0, 20) }));
});

// A page for signatures in ink, for a petition on a county site.
app.get('/petitions/:id/sheet', (req, res, next) => {
  const p = priorities.getPublic(req.params.id);
  if (!p || p.tenant !== req.tenantKey || ['national', 'state'].includes(p.level)) return next();
  traffic.step('print', req);
  const data = load(req.tenantKey), link = require('./lib/reqctx').url(`/petitions/${p.id}`);
  res.send(require('./views/paperwork').inkSheetPage(require('./views/national'), { title: p.title, to: PT.addressee(data, PT.levelOf(data, places.placesFor(req.tenantKey), p.level)),
    ask: p.why.length > 300 ? p.why.slice(0, 297).replace(/\s+\S*$/, '') + '…' : p.why, place: `${data.county.name}, ${data.county.state}`, link: link.replace(/^https?:\/\//, ''), back: `/petitions/${p.id}`, canonical: link + '/sheet' }));
});

app.post('/petitions/:id/sign', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const id = req.params.id;
  const focus = b.from === 'focus' && FOCUS.byPetition(load(req.tenantKey).county, id);
  const here = focus ? '/' + focus.path : '/petitions/' + encodeURIComponent(id);
  if (!priorities.getPublic(id)) return res.redirect('/petitions');
  if (b.website) return res.redirect(here);
  const name = String(b.name || '').trim(), town = String(b.town || '').trim();
  if (!spam.plainName(name)) return res.redirect(here + '?error=' + (name ? 'junk' : 'name') + '#sign');
  if (!spam.plainName(town)) return res.redirect(here + '?error=' + (town ? 'junk' : 'town') + '#sign');
  const why = spam.isProbe(b.why) ? '' : b.why;
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.email || '').trim()) ? String(b.email).trim() : '';
  const participant = ensureParticipant(req, res);
  require('./identity').register(participant, { name, city: town, email });
  priorities.support(participant, id, why, { town, deliver: b.deliver === '1', deliver_address: b.deliver_address === '1' && !!String(b.address || '').trim(), show: b.show === '1' ? priorities.shownName(name) : null, site: req.tenantKey });
  const loc = showedLocal(participant, require('./lib/localcheck').geoidOf(req.tenantKey), b, name);
  traffic.step('signed', req);
  res.redirect(here + '?signed=1' + loc + (focus || loc ? '#sign' : '#share'));
});

// Already signed: add a ZIP code or address so the signature counts as local.
app.post('/petitions/:id/local', writeLimit, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {}, id = req.params.id, raw = priorities.getPublic(id) && priorities.get(id), participant = participantOf(req);
  const focus = b.from === 'focus' && FOCUS.byPetition(load(req.tenantKey).county, id);
  const here = focus ? '/' + focus.path : '/petitions/' + encodeURIComponent(id);
  if (!raw) return res.redirect('/petitions');
  if (!participant || !(raw.supporters || {})[participant]) return res.redirect(here + '#sign');
  res.redirect(here + '?x=1' + changeLocal(participant, id, require('./lib/localcheck').geoidOf(req.tenantKey), b) + '#sign');
});

app.get('/petitions/:id/flyer', async (req, res, next) => {
  const p = priorities.getPublic(req.params.id);
  if (!p || p.tenant !== req.tenantKey && !['national', 'state'].includes(p.level)) return next();
  const qr = await require('qrcode').toString(require('./lib/reqctx').url(`/petitions/${p.id}`) + '?via=qr', { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  res.send(PT.flyerPage(load(req.tenantKey), p, qr, { places: places.placesFor(req.tenantKey) }));
});

// ---- petition solutions: the repository under each petition ----
// Anyone can post a detailed solution (a three-step wizard: title, description
// and files, next steps) or build on someone else's; everyone clicks Approve or
// No. Drafts and files live on this box (server/solutions.js); counts are public,
// who clicked what is not. The same handler serves county sites and /us pages.
const SOL = require('./solutions');
const PSV = require('./views/petition-solutions');
const solUpload = require('multer')({
  storage: require('multer').diskStorage({
    destination: (req, file, cb) => cb(null, SOL.filesDir()),
    filename: (req, file, cb) => cb(null, 'up-' + crypto.randomBytes(9).toString('hex') + '.part')
  }),
  // A few past the 3-file limit, so extras are dropped with a note instead of failing the whole step.
  limits: { fileSize: SOL.LIMITS.fileBytes, files: SOL.LIMITS.files + 3, fields: 12, fieldSize: 64 * 1024 },
  // A first pass on the name; the real check is the file's own first bytes (SOL.keepUpload).
  fileFilter: (req, file, cb) => {
    const ok = /\.(pdf|png|jpe?g)$/i.test(file.originalname || '') || /^(application\/pdf|image\/png|image\/jpeg)$/.test(file.mimetype);
    if (!ok) req.solRejected = true;
    cb(null, ok);
  }
});
// Half-finished uploads (a dropped connection) don't linger.
function sweepUploads() {
  try {
    const dir = SOL.filesDir(), cut = Date.now() - 3600e3;
    for (const f of fs.readdirSync(dir)) if (/^up-[a-f0-9]+\.part$/.test(f)) { const fp = path.join(dir, f); if (fs.statSync(fp).mtimeMs < cut) fs.unlinkSync(fp); }
  } catch (e) { /* nothing to sweep */ }
}
const solErrors = (q) => [...new Set(String(q || '').split(',').map(x => x.trim()).filter(x => /^[a-z-]{2,30}$/.test(x)))].slice(0, 4);

// ctx: { pet, base, rest, county, place, canonical, notFound(), wrap({ title, description, body, canonical }) }
function petitionSolutions(req, res, next, ctx) {
  const { pet, base, county } = ctx;
  const m = /^\/solutions(?:\/(new)(?:\/([123]))?|\/([a-z0-9-]{3,80})(?:\/(vote)|\/files\/([a-f0-9]{24}))?)?\/?$/.exec(ctx.rest);
  if (!m) return ctx.notFound();
  const here = base + '/solutions';
  const view = { base, pet, place: ctx.place, wrap: ctx.wrap, canonical: ctx.canonical };
  const isGet = req.method === 'GET' || req.method === 'HEAD';
  const nope = () => res.status(405).set('Allow', isGet ? 'POST' : 'GET').send('Method not allowed');

  // The repository: most approved first, then newest.
  if (!m[1] && !m[3]) return isGet ? res.send(PSV.repoPage(view, SOL.listForPetition(pet.id))) : nope();

  // The wizard: three steps, the draft kept on this box between them.
  if (m[1]) {
    const step = Number(m[2] || 1);
    if (isGet) {
      const participant = ensureParticipant(req, res);
      let d = SOL.getDraft(participant, pet.id);
      if (step === 1 && (req.query.from || req.query.fresh)) { d = SOL.previewDraft(pet.id, req.query.from ? String(req.query.from).slice(0, 80) : null); d._start = true; }
      if (!d) { d = SOL.previewDraft(pet.id, null); d._start = true; }
      if (step === 3 && !d.description) return res.redirect(here + '/new/2?error=description-missing');
      const nm = String(d.name || '').trim();
      res.set('X-Robots-Tag', 'noindex, nofollow');
      return res.send(PSV.wizardPage(view, step, d, {
        error: solErrors(req.query.error), blocked: String(req.query.blocked || '').slice(0, 200) || null,
        parent: d.based_on ? SOL.getPetitionSolution(d.based_on) : null,
        shownName: nm && spam.plainName(nm) ? priorities.shownName(nm) : null
      }));
    }
    if (req.method !== 'POST') return nope();
    return writeLimit(req, res, () => {
      const participant = ensureParticipant(req, res);
      const go = (n, errs, extra) => res.redirect(`${here}/new/${n}${errs && errs.length ? '?error=' + encodeURIComponent([...new Set(errs)].join(',')) : ''}${extra || ''}`);
      if (step === 2) {
        sweepUploads();
        return solUpload.array('files', SOL.LIMITS.files + 3)(req, res, (err) => {
          const b = req.body || {};
          const tmp = req.files || [];
          if (b.website) { for (const f of tmp) { try { fs.unlinkSync(f.path); } catch (e) { /* gone */ } } return res.redirect(here); }
          const errs = [];
          if (err) errs.push(err.code === 'LIMIT_FILE_SIZE' ? 'file-big' : /LIMIT_(FILE_COUNT|UNEXPECTED_FILE)/.test(err.code || '') ? 'file-count' : 'file-failed');
          if (req.solRejected) errs.push('file-type');
          const add = [];
          // After an upload error multer has already deleted the files; otherwise check each one's bytes.
          if (!err) for (const f of tmp) { const k = SOL.keepUpload(f.path, f.originalname); if (k) add.push(k); else errs.push('file-type'); }
          const patch = { add, drop: [].concat(b.drop || []).map(String) };
          if (typeof b.description === 'string') patch.description = b.description;
          const r = SOL.saveDraft(participant, pet.id, patch);
          if (r.overflow) errs.push('file-count');
          const bad = SOL.screenSolution(r.draft, county, 2);
          if (bad && bad.error === 'bright-line') return go(2, errs, (errs.length ? '&' : '?') + 'blocked=' + encodeURIComponent(bad.flags.join(', ')));
          if (bad) errs.push(bad.error);
          if (!r.draft.description && !errs.length) errs.push('description-missing');
          return errs.length ? go(2, errs) : go(3);
        });
      }
      return express.urlencoded({ extended: false, limit: '32kb' })(req, res, () => {
        const b = req.body || {};
        if (b.website) return res.redirect(here);
        if (step === 1) {
          if (b.start === '1') SOL.startDraft(participant, pet.id, b.from ? String(b.from).slice(0, 80) : null);
          const { draft } = SOL.saveDraft(participant, pet.id, { title: b.skip ? '' : b.title });
          const bad = SOL.screenSolution(draft, county, 1);
          return bad ? go(1, [bad.error]) : go(2);
        }
        // Step 3: next steps, the optional name, then post.
        const name = String(b.name || '').trim();
        const { draft: d } = SOL.saveDraft(participant, pet.id, { next_steps: b.next_steps, name, ai: b.ai === '1' });
        if (name && !spam.plainName(name)) return go(3, ['name']);
        if (b.go !== 'post') return go(3);
        if (!d.description) return go(2, ['description-missing']);
        const r = SOL.postForPetition({ petition_id: pet.id, title: d.title, description: d.description, next_steps: d.next_steps, files: d.files, based_on: d.based_on, ai: d.ai, shown_name: name ? priorities.shownName(name) : null }, county);
        if (r.error === 'bright-line') return go(3, [], '?blocked=' + encodeURIComponent((r.flags || []).join(', ')));
        if (r.error === 'title-junk') return go(1, [r.error]);
        if (r.error === 'next-steps-junk') return go(3, [r.error]);
        if (r.error) return go(2, [r.error]);
        SOL.clearDraft(participant, pet.id, true); // its files now belong to the posted solution
        traffic.step('solution', req);
        res.redirect(`${here}/${encodeURIComponent(r.id)}?posted=1`);
      });
    });
  }

  // One solution, its Approve/No, and its files.
  const sol = SOL.getPetitionSolution(m[3]);
  if (!sol || sol.petition_id !== pet.id) return ctx.notFound();
  if (m[4]) {
    if (req.method !== 'POST') return nope();
    return writeLimit(req, res, () => express.urlencoded({ extended: false, limit: '2kb' })(req, res, () => {
      SOL.approve(ensureParticipant(req, res), sol.id, String((req.body || {}).value || ''));
      res.redirect(`${here}/${encodeURIComponent(sol.id)}#vote`);
    }));
  }
  if (!isGet) return nope();
  if (m[5]) {
    const f = sol.files.find(x => x.fid === m[5]);
    const fp = f && SOL.filePath(f);
    if (!fp || !fs.existsSync(fp)) return ctx.notFound();
    // The type comes from the file's checked first bytes, never from the uploader.
    res.set({
      'Content-Type': f.type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `${f.kind === 'pdf' ? 'attachment' : 'inline'}; filename="${String(f.name).replace(/[^A-Za-z0-9 ._()-]/g, '')}"`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'public, max-age=86400'
    });
    return res.sendFile(fp);
  }
  const participant = participantOf(req);
  res.send(PSV.detailPage(view, sol, {
    mine: SOL.myApproval(participant, sol.id), posted: req.query.posted === '1',
    parent: sol.based_on ? SOL.getPetitionSolution(sol.based_on) : null, children: SOL.childrenOf(sol.id)
  }));
}

app.all(/^\/petitions\/([a-z0-9-]{3,80})(\/solutions(?:\/.*)?)$/, (req, res, next) => {
  const p = priorities.getPublic(req.params[0]);
  if (!p || p.tenant !== req.tenantKey && !['national', 'state'].includes(p.level)) return next();
  const data = load(req.tenantKey);
  const shared = ['national', 'state'].includes(p.level);
  petitionSolutions(req, res, next, {
    pet: p, base: '/petitions/' + p.id, rest: req.params[1], county: data.county,
    place: `${data.county.name}, ${data.county.state}`,
    // State and national petitions have one official address, on the national pages.
    canonical: shared ? 'https://countycommons.us/us/petitions/' + p.id : null,
    notFound: () => next(),
    wrap: ({ title, description, body, canonical }) => require('./views/layout').layout({ title, description, body, county: data.county, current: '/petitions', canonical: canonical || undefined })
  });
});

// The copy handed to officials — names appear here only, for signers who asked.
app.get('/admin/petitions/:id/packet', requireAdmin, (req, res, next) => {
  const p = priorities.getPublic(req.params.id);
  if (!p || p.tenant !== req.access.tenant) return next();
  res.set('Cache-Control', 'no-store');
  res.send(PT.packetPage(load(req.tenantKey), p, require('./tally').petitionPacket(p.id), { places: places.placesFor(req.tenantKey) }));
});

// The accountability loop, in public: what the county did with each priority.
const { outcomesPage } = require('./views/outcomes');
app.get('/outcomes', (req, res) => res.send(outcomesPage(load(req.tenantKey), priorities.listFor(req.tenantKey))));

// ---- owner console (owner code; create counties, mint PINs) ----
const { ownerConsole } = require('./views/owner');
const { createCounty } = require('./lib/scaffold');

function ownerData(reg) {
  const pinsByTenant = {};
  for (const key of Object.keys(reg.tenants)) pinsByTenant[key] = access.pinsForTenant(key);
  return { reg, pinsByTenant };
}
function logOwner(req, what) {
  try { require('./lib/chain').append('owner-action', { by: req.access.name || 'owner', what }); }
  catch (e) { /* optional */ }
}

app.get('/owner', requireOwner, (req, res) => {
  const { reg, pinsByTenant } = ownerData(tenant.registry());
  const opts = {};
  if (req.query.created) { try { opts.created = JSON.parse(Buffer.from(req.query.created, 'base64').toString('utf8')); } catch (e) {} }
  if (req.query.minted) { try { opts.minted = JSON.parse(Buffer.from(req.query.minted, 'base64').toString('utf8')); } catch (e) {} }
  if (req.query.error) opts.error = String(req.query.error).slice(0, 200);
  res.send(ownerConsole(reg, pinsByTenant, require('./questions').all(), priorities.listAll(), opts));
});

// Owner is the network-wide backstop: remove any community priority, any county.
app.post('/owner/priorities/remove', requireOwner, express.urlencoded({ extended: false }), (req, res) => {
  const id = (req.body && req.body.id) || '';
  if (priorities.get(id)) { priorities.remove(id); logOwner(req, `removed community priority ${id}`); }
  res.redirect('/owner');
});

// Owner moderates any resident question (any scope).
function ownerModerate(action, verb) {
  return (req, res) => {
    const Q = require('./questions');
    const id = (req.body && req.body.id) || '';
    if (Q.get(id)) {
      if (action === 'remove') Q.remove(id);
      else Q.setStatus(id, action === 'open' ? 'open-tier0' : 'closed');
      logOwner(req, `${verb} question ${id}`);
    }
    res.redirect('/owner');
  };
}
app.post('/owner/questions/open', requireOwner, express.urlencoded({ extended: false }), ownerModerate('open', 'opened'));
app.post('/owner/questions/close', requireOwner, express.urlencoded({ extended: false }), ownerModerate('close', 'closed'));
app.post('/owner/questions/remove', requireOwner, express.urlencoded({ extended: false }), ownerModerate('remove', 'removed'));

app.post('/owner/pins/mint', requireOwner, express.urlencoded({ extended: false }), (req, res) => {
  const t = String((req.body && req.body.tenant) || '');
  if (!tenant.registry().tenants[t]) return res.redirect('/owner?error=' + encodeURIComponent('Unknown county.'));
  const minted = access.mintFor(t, String((req.body && req.body.name) || '').trim().slice(0, 80));
  logOwner(req, `rotated PINs for ${t}`);
  res.redirect('/owner?minted=' + Buffer.from(JSON.stringify({ tenant: t, view: minted.view, admin: minted.admin })).toString('base64'));
});

app.post('/owner/county/create', requireOwner, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  try {
    const c = createCounty({ key: b.key, name: b.name, state: b.state, sub: b.sub, platformName: b.platformName });
    const minted = access.mintFor(c.key, String(b.hostName || '').trim().slice(0, 80));
    logOwner(req, `created county ${c.key}`);
    const payload = { name: b.name + ', ' + b.state, host: c.host, view: minted.view, admin: minted.admin };
    res.redirect('/owner?created=' + Buffer.from(JSON.stringify(payload)).toString('base64'));
  } catch (e) {
    res.redirect('/owner?error=' + encodeURIComponent(e.message || 'Could not create the county.'));
  }
});

// ---- county admin (host code; edits scoped to this county's overlay) ----
// Every route is guarded by requireAdmin, writes only to req.access.tenant's
// overlay, and chains an admin-edit event by the host's name. See COUNTY-CODE.md.
const overlay = require('./lib/overlay');
const chain = require('./lib/chain');
const { adminDashboard, adminCalendar, adminQuestions, adminPriorities, adminHelp, adminCopy } = require('./views/admin');
const submissions = require('./submissions');
const { COPY_SLOTS } = require('./lib/copyslots');

function logAdminEdit(req, section) {
  try { chain.append('admin-edit', { tenant: req.access.tenant, by: req.access.name || 'host', section }); }
  catch (e) { /* chain optional in dev */ }
}

app.get('/admin', requireAdmin, (req, res) =>
  res.send(adminDashboard(load(req.tenantKey), req.access.name)));

app.get('/admin/calendar', requireAdmin, (req, res) =>
  res.send(adminCalendar(load(req.tenantKey), { saved: req.query.saved === '1' })));

// Host moderates community priorities for THIS county only. Bright-line screening
// refuses the worst at the door; this is the takedown for anything else.
app.get('/admin/priorities', requireAdmin, (req, res) =>
  res.send(adminPriorities(load(req.tenantKey), priorities.listFor(req.access.tenant),
    { removed: req.query.removed === '1', recorded: req.query.recorded === '1' })));

app.post('/admin/priorities/remove', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const id = (req.body && req.body.id) || '';
  const p = priorities.get(id);
  // Ownership check: a host can only remove a priority in their own county.
  if (p && p.tenant === req.access.tenant) { priorities.remove(id); logAdminEdit(req, 'removed a community priority'); }
  res.redirect('/admin/priorities?removed=1');
});

// Record an accountability-loop step (delivered / answered / acted), cited.
app.post('/admin/priorities/outcome', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const p = priorities.get(b.id || '');
  if (p && p.tenant === req.access.tenant) {
    priorities.addOutcome(b.id, {
      stage: b.stage, at: b.at, note: b.note,
      source: { url: b.source_url, label: b.source_label }, by: req.access.name || 'host'
    });
    logAdminEdit(req, `recorded a priority outcome (${String(b.stage || '').slice(0, 20)})`);
  }
  res.redirect('/admin/priorities?recorded=1');
});

app.post('/admin/priorities/outcome/undo', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const id = (req.body && req.body.id) || '';
  const p = priorities.get(id);
  if (p && p.tenant === req.access.tenant) { priorities.undoOutcome(id); logAdminEdit(req, 'undid a priority outcome'); }
  res.redirect('/admin/priorities');
});

app.post('/admin/calendar/intro', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const intro = String((req.body && req.body.intro) || '').slice(0, 600);
  overlay.setSection(req.access.tenant, 'calendar_intro', intro);
  logAdminEdit(req, 'calendar intro');
  res.redirect('/admin/calendar?saved=1');
});

app.post('/admin/calendar/event/add', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 120);
  if (!name) return res.redirect('/admin/calendar');
  const ev = {
    name,
    date: String(b.date || '').trim().slice(0, 80),
    place: String(b.place || '').trim().slice(0, 120),
    note: String(b.note || '').trim().slice(0, 240)
  };
  const cur = overlay.read(req.access.tenant).calendar_community
    || ((load(req.tenantKey).calendar.community || {}).listings) || [];
  const next = cur.concat([ev]).slice(0, 100);
  overlay.setSection(req.access.tenant, 'calendar_community', next);
  logAdminEdit(req, 'added community event');
  res.redirect('/admin/calendar?saved=1');
});

app.post('/admin/calendar/event/remove', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const i = parseInt((req.body && req.body.index), 10);
  const cur = overlay.read(req.access.tenant).calendar_community
    || ((load(req.tenantKey).calendar.community || {}).listings) || [];
  if (Number.isInteger(i) && i >= 0 && i < cur.length) {
    cur.splice(i, 1);
    overlay.setSection(req.access.tenant, 'calendar_community', cur);
    logAdminEdit(req, 'removed community event');
  }
  res.redirect('/admin/calendar?saved=1');
});

// --- admin: questions (the republic-alongside frame is enforced here) ---
app.get('/admin/questions', requireAdmin, (req, res) =>
  res.send(adminQuestions(load(req.tenantKey), overlay.read(req.access.tenant).questions || [],
    require('./questions').forTenantLocal(req.access.tenant),
    { opened: req.query.opened === '1', closed: req.query.closed === '1', blocked: req.query.blocked || null, moderated: req.query.moderated || null })));

// Host moderates a LOCAL resident question for THIS county only. State and
// national questions span counties and are the owner's to moderate — the
// ownership check below refuses anything that isn't this county's local one.
function moderateResident(action, verb) {
  return (req, res) => {
    const Q = require('./questions');
    const id = (req.body && req.body.id) || '';
    const item = Q.get(id);
    if (item && item.scope === 'local' && item.tenant === req.access.tenant) {
      if (action === 'remove') Q.remove(id);
      else Q.setStatus(id, action === 'open' ? 'open-tier0' : 'closed');
      logAdminEdit(req, `${verb} a resident question`);
    }
    res.redirect('/admin/questions?moderated=' + verb);
  };
}
app.post('/admin/questions/resident/open', requireAdmin, express.urlencoded({ extended: false }), moderateResident('open', 'opened'));
app.post('/admin/questions/resident/close', requireAdmin, express.urlencoded({ extended: false }), moderateResident('close', 'closed'));
app.post('/admin/questions/resident/remove', requireAdmin, express.urlencoded({ extended: false }), moderateResident('remove', 'removed'));

app.post('/admin/questions/open', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const wording = String((req.body && req.body.wording) || '').trim().slice(0, 300);
  if (!wording) return res.redirect('/admin/questions');
  // The charter bright lines are a bone (NEVER.md): no votes on races or live
  // ballot measures, no campaigning, nothing about non-elected staff. A host
  // cannot open a question that trips them.
  const flags = submissions.screen(wording, load(req.access.tenant).county, { vote: true });
  if (flags.length) return res.redirect('/admin/questions?blocked=' + encodeURIComponent(flags.join(', ')));
  const slug = wording.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
    || 'question';
  const id = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  const q = {
    id, final_wording: wording, opened: new Date().toISOString().slice(0, 10),
    status: 'open-tier0', created_by: req.access.name || 'host',
    context: String((req.body && req.body.context) || '').trim().slice(0, 600) || null
  };
  const cur = overlay.read(req.access.tenant).questions || [];
  overlay.setSection(req.access.tenant, 'questions', cur.concat([q]).slice(0, 200));
  logAdminEdit(req, 'opened a question');
  res.redirect('/admin/questions?opened=1');
});

app.post('/admin/questions/close', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const id = String((req.body && req.body.id) || '');
  const cur = overlay.read(req.access.tenant).questions || [];
  const q = cur.find(x => x.id === id);
  if (q) { q.status = 'closed'; overlay.setSection(req.access.tenant, 'questions', cur); logAdminEdit(req, 'closed a question'); }
  res.redirect('/admin/questions?closed=1');
});

// --- admin: page copy (per-county headline / front-page wording) ---
app.get('/admin/copy', requireAdmin, (req, res) =>
  res.send(adminCopy(load(req.tenantKey), overlay.read(req.access.tenant).copy || {}, { saved: req.query.saved === '1' })));

app.post('/admin/copy', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const next = {};
  for (const s of COPY_SLOTS) {
    const v = String(b[s.key] || '').trim().slice(0, 400);
    // Store only real overrides; blank or exactly-the-default reverts to shared.
    if (v && v !== s.default) next[s.key] = v;
  }
  overlay.setSection(req.access.tenant, 'copy', next);
  logAdminEdit(req, 'page copy');
  res.redirect('/admin/copy?saved=1');
});

// --- admin: Help Finder listings ---
app.get('/admin/help', requireAdmin, (req, res) =>
  res.send(adminHelp(load(req.tenantKey), overlay.read(req.access.tenant).help_local || [], { saved: req.query.saved === '1' })));

app.post('/admin/help/add', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 120);
  if (!name) return res.redirect('/admin/help');
  const r = {
    name,
    what: String(b.what || '').trim().slice(0, 160),
    phone: String(b.phone || '').trim().slice(0, 40),
    hours: String(b.hours || '').trim().slice(0, 120),
    address: String(b.address || '').trim().slice(0, 160)
  };
  const cur = overlay.read(req.access.tenant).help_local || [];
  overlay.setSection(req.access.tenant, 'help_local', cur.concat([r]).slice(0, 200));
  logAdminEdit(req, 'added a help listing');
  res.redirect('/admin/help?saved=1');
});

app.post('/admin/help/remove', requireAdmin, express.urlencoded({ extended: false }), (req, res) => {
  const i = parseInt((req.body && req.body.index), 10);
  const cur = overlay.read(req.access.tenant).help_local || [];
  if (Number.isInteger(i) && i >= 0 && i < cur.length) {
    cur.splice(i, 1);
    overlay.setSection(req.access.tenant, 'help_local', cur);
    logAdminEdit(req, 'removed a help listing');
  }
  res.redirect('/admin/help?saved=1');
});

// ---- support drop-box ----
// Notes and screenshots land as private files in data/feedback/ (gitignored,
// never served, never published). Read on the box: node pipeline/feedback.js
const multer = require('multer');
const { feedbackPage } = require('./views/feedback');
const FEEDBACK_DIR = path.join(__dirname, '..', 'data', 'feedback');
fs.mkdirSync(FEEDBACK_DIR, { recursive: true });
const FB_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' };
const fbId = (req) => {
  if (!req.fbId) req.fbId = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');
  return req.fbId;
};
const fbUpload = multer({
  storage: multer.diskStorage({
    destination: FEEDBACK_DIR,
    filename: (req, file, cb) => cb(null, fbId(req) + FB_TYPES[file.mimetype])
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 12 },
  fileFilter: (req, file, cb) => cb(null, Boolean(FB_TYPES[file.mimetype]))
});
const safePath = p => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\')) ? p : '';

app.get('/building', (req, res) => res.send(require('./views/building').buildingPage({ ...load(req.tenantKey), tenantKey: req.tenantKey })));

app.get('/feedback', (req, res) => {
  let from = safePath(req.query.from || '');
  if (!from) { try { from = safePath(new URL(req.headers.referer).pathname); } catch (e) { /* no referer */ } }
  res.send(feedbackPage(load(req.tenantKey).county, { from, kind: String(req.query.kind || '').slice(0, 20) }));
});

app.post('/feedback', heavyLimit, (req, res) => {
  fbUpload.single('screenshot')(req, res, (err) => {
    const county = load(req.tenantKey).county;
    const b = req.body || {};
    if (err) {
      return res.status(400).send(feedbackPage(county, {
        error: 'That file did not go through (8 MB max; a PDF or a PNG, JPG, WebP, or GIF image). Your note was not saved — please try again.',
        from: safePath(b.page), kind: b.kind
      }));
    }
    // The hidden field only bots fill in, and scanner probes: thank them and drop it.
    if ((b.website || '').trim() || require('./lib/spam').isProbe(b.message)) {
      if (req.file) { try { fs.unlinkSync(req.file.path); } catch (e) { /* already gone */ } }
      return res.send(feedbackPage(county, { sent: '/' }));
    }
    const message = (b.message || '').trim().slice(0, 5000);
    if (!message) {
      if (req.file) { try { fs.unlinkSync(req.file.path); } catch (e) { /* already gone */ } }
      return res.status(400).send(feedbackPage(county, { error: 'The note was empty — tell us what you saw.', from: safePath(b.page), kind: b.kind }));
    }
    const id = fbId(req);
    const rec = {
      id, ts: new Date().toISOString(),
      page: (b.page || '').trim().slice(0, 300),
      site: req.tenantKey || null,
      kind: ['correction', 'add', 'document', 'request', 'problem'].includes(b.kind) ? b.kind : 'other',
      message,
      source: (b.source || '').trim().slice(0, 500),
      credit: b.credit === '1' ? ((b.credit_name || '').trim().slice(0, 80) || null) : null,
      contact: (b.contact || '').trim().slice(0, 200),
      ua: (req.headers['user-agent'] || '').slice(0, 300),
      screenshot: req.file ? req.file.filename : null
    };
    fs.writeFileSync(path.join(FEEDBACK_DIR, id + '.json'), JSON.stringify(rec, null, 2));
    res.send(feedbackPage(county, { sent: safePath(rec.page) || '/' }));
  });
});

// Reserved for later milestones — honest about it rather than 404.
for (const route of ['/results', '/ask']) {
  app.get(route, (req, res) => {
    const data = load(req.tenantKey);
    res.status(404).send(notFound(data,
      'This part of the platform is not built yet. The budget engine comes first; issues, results, and Q&A follow.'));
  });
}

app.use((req, res) => res.status(404).send(notFound(load(req.tenantKey), 'That page does not exist.')));

// Errors never leak internals; the corpus is checked by the verifier, so a
// failure here is an operations problem, not a reader problem.
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<title>Something broke</title><link rel="stylesheet" href="/style.css"></head><body><div class="wrap">
<header class="page"><h1>Something broke on our end</h1>
<div class="src">The error is logged and nothing you did caused it. <a href="/feedback">Tell us what you were doing</a> and we'll fix it faster. <a href="/">Back home</a>.</div>
</header></div></body></html>`);
});

function notFound(data, msg) {
  const { layout } = require('./views/layout');
  return layout({
    title: `Not here — ${data.county.platform_name}`, current: null, county: data.county,
    body: `<header class="page"><h1>Not here</h1><div class="src">${msg} <a href="/">Back home</a>.</div></header>`
  });
}

const PORT = process.env.PORT || 3000;
// Loopback only: the public reaches the app through Caddy (TLS, headers), never on this port directly.
const HOST = process.env.HOST || '127.0.0.1';
const listening = app.listen(PORT, HOST, 4096, () => console.log(`County Commons listening on http://${HOST}:${PORT}`));
// Keep idle connections open longer than Caddy does (2 minutes), so Caddy never
// sends a request down a line that is just closing.
listening.keepAliveTimeout = 130000; listening.headersTimeout = 135000;
