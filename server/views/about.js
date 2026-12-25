// /us/about — who makes this, why, and the other open projects. Network-wide, one page.
const { esc } = require('../lib/corpus');

const GH = 'https://github.com/TiredofSleep/';
const row = (href, name, text, extra) => `<li style="margin:0 0 14px"><a href="${href}" style="font-weight:600;font-size:17px">${name}</a>${extra || ''}<br><span class="src" style="font-size:15px">${text}</span></li>`;
const list = (rows) => `<ul style="list-style:none;padding:0;margin:8px 0 0">${rows.join('')}</ul>`;
const P = 'style="font-size:17px;max-width:none"';

function about(nv) {
  const n = nv.countyCount().toLocaleString('en-US');
  const repo = require('../lib/network').net().repo || GH + 'countycommons';
  const body = `
<header class="page"><div class="eyebrow">County Commons · about</div>
<h1>One person, trying to change the world one county at a time</h1>
<div class="src" style="font-size:15.5px">County Commons is a solo project. Its goal is to get citizens involved in the government closest to them, by making the public record easy to read and easy to act on.</div></header>

<section><h2>Who makes this</h2>
<p ${P}><b>Brayden Sanders</b>, who owns Ozark Cleaners, a dry cleaner in Arkansas. Brayden builds it alone, and the dry cleaner sponsors it. There is no staff, no political party and no outside money. The server costs $6 a month, so it can be slow when a lot of people show up.</p>
<p ${P}>Much of the reading and coding is done with an AI, Claude. That is how one person can cover ${n} counties. On the county and city website checks, a second AI pass goes looking for mistakes in the first one’s answers. Mistakes still get through, so every fact links to the record it came from, and <a href="/us/feedback?kind=correction&amp;from=/us/about">anyone can send a correction</a>.</p></section>

<section><h2>Why</h2>
<p ${P}>The budget, the jail, the roads, the water and the property tax are decided close to home, often in a room with empty chairs. The records are public, but they can be hard to find and harder to read. When people can see where the money goes, they can ask better questions, and a few neighbors asking together can change something.</p>
<p ${P}>It started with one county: Clark County, Arkansas. Now every county in the United States has a page. The way it changes the world is the way any of this changes: one person, in one county, showing up.</p>
<p><a href="/us/act" style="display:inline-block;font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);text-decoration:none">Change something in your county →</a></p></section>

<section><h2>Brayden’s other projects</h2>
<p class="src" style="max-width:none">All of it is public on GitHub. Some of it works today and some is early research, and each one says which.</p>
${list([
    row(repo, 'County Commons', 'The code behind this site. Free to copy for any county, city or town.'),
    row(GH + 'Custom-POS', 'Custom POS', 'A free cash register you build by answering a few questions, then download and own. It grew out of the one Ozark Cleaners built for its own counter. No subscription.', ' · <a href="https://custompos.org">custompos.org</a>'),
    row(GH + 'earth-house-kit', 'Earth House-Kit', 'Research into houses made from local clay, with small parts that lock together. No house has been built this way yet.'),
    row(GH + 'flock-alternatives', 'Flock alternatives', 'License-plate cameras: the options a town or county has, from changing vendors to owning its own system.'),
    row(GH + 'civic-lightlog', 'Civic Lightlog', 'An early design for city- or county-owned plate cameras that keep a record of every search. A teaching model, not ready to use.'),
    row(GH + 'shape-of-understanding', 'The Shape of Understanding', 'A book that teaches higher math through pictures and shapes, starting with gumdrops and toothpicks.'),
    row(GH + 'trinity-infinity-geometry', 'Trinity Infinity Geometry', 'Math made with AI and listed honestly, failures included. Not reviewed by outside experts.'),
    row(GH + 'ck', 'Coherence Keeper', 'An earlier research program, now retired. The whole trail was kept, wrong turns included.')
  ])}
<p><a href="https://github.com/TiredofSleep">Everything on GitHub →</a></p></section>

<section><h2>What this site won’t do</h2>
<p ${P}>No ads, no selling information, and no taking sides on candidates or ballot measures. Opinions stay in petitions, marked as the view of whoever wrote them. It is not a government website.</p></section>

<section><h2>You can help</h2>
<p ${P}>It is a solo project, but it gets better when people who know their own county pitch in. <a href="/us/build">Fix a fact, send a document or suggest an idea →</a></p></section>`;
  return nv.page({
    title: 'About: one person, one county at a time · County Commons',
    description: 'County Commons is a solo project by Brayden Sanders, who owns a dry cleaner in Arkansas. Its goal is to get citizens involved in local government, one county at a time. See Brayden’s other open projects.',
    canonical: 'https://countycommons.us/us/about', body,
    jsonld: { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About County Commons', url: 'https://countycommons.us/us/about', mainEntity: { '@type': 'Person', name: 'Brayden Sanders', sameAs: ['https://github.com/TiredofSleep'] } }
  });
}
module.exports = { about };
