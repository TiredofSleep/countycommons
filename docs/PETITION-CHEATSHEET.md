# Petitions: the whole loop, on one page

A quick reference for how a petition on County Commons goes from an idea to an answer. The code is the source of truth; this sheet says where to look.

## The loop a resident sees

Every petition page has a "Where this goes next" list (`trail()` in `server/views/printcount.js`):

1. **Sign it.** Name and town are required. Email is optional. Two boxes, both off by default: "put my name on the copy handed in" and "show my name" (shown as first name, last initial).
2. **See solutions.** The petition's solutions repository (below).
3. **Share it.** Facebook, text, email and copied links. Each carries `?via=…` so `/traffic` can count it.
4. **Print the count, any time.** One page with the current count and no names.
5. **Make it official.** The petition links to one of two things (`officialFor()` in `server/views/paperwork.js`):
   - **Delivery packet**, when the ask has a draft ordinance. That's the common ground asks such as `open-checkbook`.
   - **The county's paperwork page**, for any other county petition.

   Both offer a **page for signatures in ink**.
6. **Deliver it.** Hand it to the governing body at a public meeting or the clerk's office, and get a date stamp. The page shows the state's rules for speaking at meetings, from `config/civic-law.json` via `lib/civiclaw`.
7. **Tell us.** The resident reports delivery at `/us/feedback`. The operator then records it with `outcome`, and it shows on `/outcomes`.

## The legal paperwork ("Make it official")

- **`/us/<st>/<county>/paperwork`** is the hub: petitions, letters, draft ordinances, an agenda request and records requests, in the order they're used.
- **`…/paperwork/ordinance/<campaign>`** is a draft ordinance (or order, resolution or local law, named per state), plus a cover letter asking a member to sponsor it.
- **`…/paperwork/agenda`** is a request for time on the meeting agenda, addressed to whoever sets it. That's the County Judge in Arkansas and Texas.
- **`…/paperwork/packet/<campaign>`** is one print with:
  1. a checklist
  2. the count and opt-in names
  3. a page for signatures in ink
  4. the sponsor letter and the draft
  5. the agenda request
- **`/us/petitions/<id>/sheet`** is the ink page on its own, for any `/us` petition: 15 rows of printed name, signature, street address, town and ZIP, and date. It tells signers to sign once (paper or online) and that papers can become public records.
- **`…/write`** turns any resident's ask into a formal letter, public comment, resolution, records request or petition.
- **`…/ask/<campaign>/request`** is the one open-records request per county for information asks, with a tracker.
- Every draft carries a "starting point, not legal advice" line. The drafts are the founder's asks and are attributed to him.

## Solutions

There are two kinds:

- **"A way forward" box.** One curated, sourced answer, set by the operator.
  - Set it with `node pipeline/petition.js solution <id> <file.json>`. The file is `{ text, src:[{label,url}], by }`.
  - It's stored on the petition as `petition.solution` and shown by `solutionBox()`.
- **Solutions repository**, at `/petitions/<id>/solutions` on county sites and `/us/petitions/<id>/solutions` nationally.
  - **Who posts:** anyone, through a three-step wizard. Step 1 is a short title, optional with a Skip button. Step 2 is a description (required) and up to 3 PDF, PNG or JPG files of 5 MB each. Step 3 is next steps and an optional shown name.
  - **Voting:** Approve or No. Counts are public; who clicked is private. Clicking the same button again clears your vote.
  - **Order:** the most-approved solution (at least 1 approval) is pinned first, then the rest newest first.
  - **Modify:** "Modify this solution" posts a new one marked "Built on" the parent. There's no editing after posting.
  - **Drafts:** saved only when a step is submitted. Crawlers make up most of the traffic, so opening the wizard saves nothing. The wizard pages send `X-Robots-Tag: noindex`.
  - **Code:** `server/solutions.js`, `server/views/petition-solutions.js`, and `petitionSolutions()` in `server/app.js`.

## Operator commands (run on the server, in /opt/countycommons)

```
node pipeline/petition.js find "<words>"
node pipeline/petition.js show <id>
node pipeline/petition.js packet <id> > packet.html      # the only place full names appear
node pipeline/petition.js outcome <id> <delivered|answered|acted> <YYYY-MM-DD> "<what happened>" [url] ["label"]
node pipeline/petition.js undo <id>
node pipeline/petition.js remove <id>                    # spam or a bright-line problem; logged
node pipeline/petition.js solution <id> <file.json|clear>
node pipeline/petition.js seed-solution <id>             # copy the curated box into the repository
node pipeline/petition.js solution-remove <sid>
node pipeline/petition.js founder-sign                   # sign Brayden on every open petition he started
node pipeline/petition.js issue-solution-junk [--apply]  # list, then remove, issue solutions that fail the junk screen
```

There is no sign-in and no web admin. Every change goes in `data/activity-log.jsonl`, the public append-only log.

## Data (on the server, all gitignored)

- `data/priorities.json` holds the petitions. Signatures are in `supporters`, keyed by a private participant token, with `{at, town, show, deliver, site}`. The `by` field names the starter; the founder's say "Brayden Sanders, founder of County Commons".
- `data/identity-registrations.json` holds names, towns and emails, kept apart from votes.
- `data/petition-solutions.json`, `data/solution-drafts.json` and `data/solution-files/` hold the solutions repository.
- `data/traffic.json` holds counts only: no IPs, no cookies. Funnel steps are under `days[date].steps` (petition, print, paperwork, signed, …).
- `data/activity-log.jsonl` is the public chain.

## Rules that always apply

- **Opinions live only in petitions and solutions, attributed.** Everything else is a fact with a source.
- **Charter screens run on every petition and solution:** no campaigning for or against candidates, no votes on races or live ballot measures, nothing naming non-elected staff.
- **50-character minimum** on the main text of every post (petition reason, solution description, issue-solution proposal): `MIN` in `server/lib/spam.js`. Titles can be shorter.
- **AI may post, honestly.** Both kinds of solution have an "An AI wrote this, or helped write it" box; checked, the solution says "written with AI". AI is welcome; hiding it isn't.
- **Junk bots post "1" and SQL probes.** The screens in `server/lib/spam.js` reject them, and `remove` / `solution-remove` clean up anything that gets past.
- **Real-people signal:** count phone views and `signed` steps in `/traffic`, not total hits. Most hits are crawlers.
- **Messages:** Claude drafts and Brayden sends. No AI removes anything on its own.
