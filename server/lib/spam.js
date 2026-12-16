// Junk filter for resident posts: automated scanners fill forms with "1",
// stray quotes and database-injection strings (Oct 2026: 64 such "priorities"
// and 170 registrations). A real post has words. This refuses junk at the door
// and hides any that got in before — it never judges what a real post says;
// the charter's bright-line screen (submissions.screen) does that.

const PROBE = /\b(select|union|sleep|waitfor|cast|benchmark|extractvalue|updatexml|dbms_\w+|xp_cmdshell|pg_sleep)\s*\(|\b(and|or)\s+\(?\d+\s*=\s*\d+|<\s*script|\$\{|\{\{|\/etc\/passwd|\.\.\/\.\.|'\s*--|--\s*-?\s*$|%2[27]|0x[0-9a-f]{6,}/i;

// The main text of anything a person posts: at least this many characters.
// Bots post "1"; nobody explains a real idea in under 50 characters (Dec 2026).
const MIN = 50;

const words = (s) => (String(s || '').match(/[A-Za-z]{2,}/g) || []).length;

// True when text looks like a scanner, not a person.
function isProbe(s) { return PROBE.test(String(s || '')); }

// A petition needs a real ask and a real reason.
function petitionProblem(title, why) {
  if (isProbe(title) || isProbe(why)) return 'junk';
  if (words(title) < 3 || String(title).trim().length < 12) return 'title-too-short';
  if (words(why) < 5 || String(why).trim().length < MIN) return 'why-too-short';
  return null;
}

// A petition solution: an optional short title, a real description, optional next steps.
function solutionTitleProblem(title) {
  const t = String(title || '').trim();
  if (!t) return null;
  if (isProbe(t) || words(t) < 1 || t.length < 3) return 'title-junk';
  return null;
}
function solutionProblem(title, desc, next) {
  const t = solutionTitleProblem(title); if (t) return t;
  if (isProbe(desc)) return 'junk';
  if (words(desc) < 5 || String(desc || '').trim().length < MIN) return 'description-too-short';
  if (String(next || '').trim() && (isProbe(next) || words(next) < 2)) return 'next-steps-junk';
  return null;
}

// A solution filed under an issue question: a one-line title and a real proposal.
function issueSolutionProblem(title, summary) {
  if (isProbe(title) || isProbe(summary)) return 'junk';
  if (words(title) < 2) return 'title-too-short';
  if (words(summary) < 5 || String(summary || '').trim().length < MIN) return 'too-short';
  return null;
}

// A signer's name and town: letters, spaces and ordinary punctuation only.
function plainName(s) { s = String(s || '').trim(); return /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .,'’-]{1,59}$/.test(s) && !isProbe(s); }

// Old posts from before this filter: shown only if they'd pass it today.
function looksReal(p) { return !!p && !petitionProblem(p.title, p.why); }

module.exports = { MIN, isProbe, petitionProblem, solutionTitleProblem, solutionProblem, issueSolutionProblem, plainName, looksReal };
