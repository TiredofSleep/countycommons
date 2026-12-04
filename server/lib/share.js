// One share bar, used everywhere a page is worth passing on: Facebook, X,
// Bluesky, a text message, email, copy the link, and the phone's own share
// sheet (public/app.js shows that button only where the phone supports it).
// Every link carries ?via= so /traffic can count which channel brought people.
const { esc } = require('./corpus');

function bar(url, text, opts) {
  const o = opts || {};
  const u = String(url).replace(/[?#].*$/, '');
  const v = (k) => u + '?via=' + k;
  const t = String(text || '');
  const b = 'font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 12px;border:1.5px solid var(--ink);color:var(--ink);background:var(--card);text-decoration:none;display:inline-block;cursor:pointer;line-height:1.2';
  const links = [
    [`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(v('fb'))}`, 'Facebook', true],
    [`https://twitter.com/intent/tweet?text=${encodeURIComponent(t)}&url=${encodeURIComponent(v('x'))}`, 'X'],
    [`https://bsky.app/intent/compose?text=${encodeURIComponent(t + ' ' + v('bsky'))}`, 'Bluesky'],
    [`sms:?&body=${encodeURIComponent(t + ' ' + v('text'))}`, 'Text it'],
    [`mailto:?subject=${encodeURIComponent(o.subject || t)}&body=${encodeURIComponent(t + '\n\n' + v('email'))}`, 'Email']
  ];
  return `<div class="share-bar" style="margin:${o.margin || '10px 0 0'}"><b style="font-size:15px">${esc(o.label || 'Share it')}</b>
<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${links.map(([href, label, main]) => `<a href="${esc(href)}" rel="noopener" target="_blank" style="${b}${main ? ';background:var(--ink);color:var(--paper)' : ''}">${label}</a>`).join('')}<button type="button" data-copy="${esc(v('copy'))}" style="${b}">Copy link</button><button type="button" data-share-url="${esc(v('share'))}" data-share-title="${esc(t)}" style="${b}">Share…</button>${o.image ? `<a href="${esc(o.image)}" style="${b}">Get the image to post</a>` : ''}</div></div>`;
}

module.exports = { bar };
