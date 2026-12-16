const { esc } = require('../lib/corpus');
const { layout } = require('./layout');
const { nowItem, ballotBox } = require('./places');

// What's happening now in a county and its towns: news and public records,
// newest first, grouped by government. Facts only, each linked to its source.
// Ballot measures get a facts-only box; the site takes no side on them.

const newest = (a, b) => String(b.date).localeCompare(String(a.date));

function nowPage(data, now) {
  const { county } = data;
  const items = (now.items || []).slice();
  const order = [];
  for (const it of items.sort(newest)) if (!order.includes(it.place)) order.push(it.place);
  // The county first, then the towns with the most going on.
  order.sort((a, b) => (b === county.name) - (a === county.name) || items.filter(i => i.place === b).length - items.filter(i => i.place === a).length);
  const group = (place) => {
    const mine = items.filter(i => i.place === place);
    return `<section><h2>${esc(place)} <span class="sub">— ${mine.length} item${mine.length === 1 ? '' : 's'}</span></h2>
<ul style="max-width:75ch;padding-left:0;list-style:none">${mine.map(nowItem).join('')}</ul></section>`;
  };
  const body = `
<header class="page">
  <div class="eyebrow">${esc(county.name)}, ${esc(county.state)} · what’s happening now</div>
  <h1>What’s happening now</h1>
  <div class="src" style="font-size:15px">What the county and its towns are deciding, spending and voting on, as of ${esc(now.as_of || '')}. News stories and public records, newest first, each linked to where it came from. This page reports; it doesn’t take sides. Something missing or wrong? Use the “Help keep this honest” box below.</div>
  <p class="src" style="margin-top:8px">Jump to: ${order.map(p => `<a href="#${esc(p.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}">${esc(p)}</a>`).join(' · ')}${(now.ballot || []).length ? ' · <a href="#ballot">On the ballot</a>' : ''}</p>
</header>
${(now.ballot || []).length ? `<div id="ballot">${now.ballot.map(ballotBox).join('')}</div>` : ''}
${order.map(p => `<div id="${esc(p.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}">${group(p)}</div>`).join('')}
<section><p class="src">Election results marked unofficial are from election night and can change when the county certifies them. Where two sources give different numbers, both are shown.</p></section>`;
  return layout({
    title: `What’s happening now in ${county.name} — ${county.platform_name}`, current: '/now', body, county,
    description: `What ${county.name}, ${county.state} and its towns are deciding, spending and voting on now — budgets, taxes, votes and meetings, each linked to its source.`
  });
}

// The home-page card: the newest few items and a link to the rest.
function nowCard(now) {
  if (!now || !(now.items || []).length) return '';
  const top = now.items.slice().sort(newest).slice(0, 4);
  return `<section style="margin-top:8px"><div class="issue" style="display:block;border-left:3px solid var(--accent)">
<b style="font-size:17px">What’s happening now</b> <span class="src">· as of ${esc(now.as_of || '')}</span>
${(now.ballot || []).length ? `<p style="margin:6px 0 0"><b>On the ballot:</b> ${now.ballot.map(b => `<a href="/now#ballot">${esc(b.title)}</a>${b.election_date ? ' (' + esc(b.election_date) + ')' : ''}`).join(' · ')}</p>` : ''}
<ul style="padding-left:0;list-style:none;margin:6px 0">${top.map(i => nowItem({ ...i, text: (i.place ? i.place + ': ' : '') + i.text })).join('')}</ul>
<a href="/now" style="font-weight:600">All of it, by government →</a></div></section>`;
}

module.exports = { nowPage, nowCard };
