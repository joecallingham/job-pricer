# Job Pricer

Joe's freelance quoting tool. Paste a brief, get the deliverables and how many of each, edit them, and send a price range with an itemised breakdown. Runs on each of Joe's Macs, all sharing the same jobs through Google Drive.

## Run it

    npm install
    npm run fonts      # copies Nuckle from the Drive folder below (gitignored: desktop licence)
    npm start          # http://127.0.0.1:4350
    npm test           # the pricing maths, hand-worked cases

"Price the brief" uses the Claude desktop app's own CLI, signed in as Joe: no key or account. If it says Claude is signed out, sign in once from Avg Notch (or `claude auth login`). An `ANTHROPIC_API_KEY` in `.env` is used instead if one is set.

## On every Mac (GitHub for the code, Google Drive for the jobs)

The code comes from this repo; quotes, invoices and settings live in Google Drive at
`My Drive/06_Claude_Work/Job Pricer` (Joe's own Drive, the one with 06_Claude_Work, not a work Drive).
The server finds that folder by itself; set `DATA_DIR` to use another. Without Drive, data stays in this folder.

- On the MacBook, Avg Notch runs the Pricer in its Pricer tab: it pulls this repo and starts the server when the tab opens.
- Another Mac: clone to ~/Projects/job-pricer, `npm install`, `npm run fonts`, then `npm start` or the login item below.
- A Mac that saved quotes locally before copies them into Drive the first time it starts (never over a file already there; the local copies stay).
- Keep a server running at login: `scripts/com.sumojoe.jobpricer.plist` (instructions inside the file).
- After pulling new code on the Mac mini: `launchctl kickstart -k gui/$(id -u)/com.sumojoe.jobpricer`.

Quick quote (`/quick`, `src/rough.js`): the notch's Pricer tab. Describe a job or drop a brief on the notch and
it matches the words to the catalogue (no AI, so no key or credit): each deliverable lists its own `words`, the
longest phrase claims its words first ("animated logo sting" is motion, not a logo), and numbers before or after a
noun are the count ("x3 mens tees, x3 womens tees", "two mesh banners", "board menus x4"). Anything printed brings
print-ready files with it. "Open in Pricer" saves it as a draft and opens the full app on it (`/?quote=<id>#tasks`).

Two Macs editing the same quote at the same moment: the last save wins. The phone isn't supported (Joe, 23 Nov).
The server only listens on the Mac it runs on, so nothing is on the internet.

## Pricing decisions

From the "Job Pricer — Pricing Logic" Claude Doc, with Joe's answers of 7 Nov 2026. All in `src/pricing.js` (`RULES`).

- Day rate £350, half days pro rata (£175). £200 is the minimum for any job.
- High estimate per task = low × 1.3, rounded up to the half day. Joe edits the low figure.
- Included, shown as lines: 2 major amend rounds = 25% of design + production days (Concept and Design stages); 10 minor tweaks, no charge; project management = 10% of task days + amends days; contingency = 10% of the high side only.
- Fixed extras: weekend or evening days +50% of the day rate; extra major rounds £350–700 each (suggested from project size, editable); extra tweaks £50 per 4; extra formats £50 each.
- Percentage uplifts apply to the fee (work + included lines + fixed extras, plus contingency on the high side) at both ends, added not compounded: rush +25%, advertising usage 20/30/40/50%, source files +10%.
- Pass-through costs (stock, fonts, print, travel) at cost +10%, never uplifted.
- Both totals rounded to the nearest £50.

Not decided yet, so set as above: whether discovery counts as design days (it doesn't), whether a single extra tweak still costs £50 (it does: £50 per batch of up to 4), and what counts as a major round versus tweaks (Joe decides; scope watch will flag).

## Products (Joe's own times, 29 Nov 2026)

`data/catalogue.json` (version 2) has one product per deliverable, 109 of them, from Joe's answers on the
"How long things take" page (https://claude.ai/artifact/765fKh2t4SUdKCRA5wPCUM; a copy is in Drive at
`Job Pricer/times-from-joe-2026-11-29.json`). Joe: "It's based entirely on what the deliverables are", so there are no
S/M/L sizes. Each deliverable is either per piece (Joe's time for one × how many: 6 tees at 2 hrs = 1.5 days) or once per job
(a logo suite, 2 days). Where Joe gave a range (a pitch deck, 1–5 days) the top of it is the high side; otherwise the
engine's ×1.3 applies. Times are in 8-hour days and are rounded to the half day per line.

- Joe's times don't include changes (Joe, 29 Nov), so amends, project management and contingency are still added on top.
  His "round of changes", "small tweaks" and "calls and admin" rows are those lines, so they aren't products.
- "Every job" steps (research, moodboard, presenting, print-ready files, proofs, exports, site visit…) are switched on
  per job. The kick-off is added by itself: half a day, a day with three or more kinds of deliverable.
- In-House (House Style, House Rules, Housekeeping) keep the 9 Nov guesses, marked draft: they weren't in Joe's list.
  Monthly support is £325 a day a month, monthly only.
- Agreed price: a quote can carry one (a friend's rate, a deal). It replaces the total; the worked-out range stays
  beside it in the app, and the copied quote lists what's covered without per-line prices.
- `node scripts/catalogue-table.mjs` prints every deliverable priced on its own. The generator that turned Joe's
  answers into the catalogue isn't kept: edit `data/catalogue.json` directly from now on.
- Quotes made before 29 Nov (sizes) still open and price from their saved tasks.

## Brief reading

`src/parse.mjs` asks Claude for the deliverables, how many of each, extra tasks, deliverables, assumptions,
exclusions and add-ons, as structured JSON; the server cleans the numbers before the page sees them. It runs the
Claude CLI bundled with the desktop app (`claudeBin()`: a `claude` on the usual paths, else the newest
`~/Library/Application Support/Claude/claude-code/<ver>/<hash>/claude.app/Contents/MacOS/claude`), the same way Avg
Notch's `inbox.py` does: `-p --model opus --tools "" --setting-sources project --strict-mcp-config --no-session-persistence
--output-format json --json-schema …`, in an empty temp folder, with any API key removed from its environment. With
`ANTHROPIC_API_KEY` set it uses the API instead (`claude-opus-5-5`, about 3–4p a brief).

## Briefs inbox

New work written up elsewhere (the meeting recorder, WhatsApp Business, Joe) lands as short briefs in Drive at
`06_Claude_Work/Job Pricer/briefs/`. The Brief tab lists them as "New briefs to quote"; Quote it makes a draft quote,
roughly priced with the quick quote's matching, and moves the file to `briefs/quoted/` with `quote: <id>` added.

The contract for anything that writes a brief:
- One file per piece of work: `.md` or `.txt`, named like `2026-11-29 Boon signage.md` (letters, digits, spaces and . _ ' & ( ) - only).
- Optional header between `---` lines, `key: value` per line: `client` (as it appears in jobs.json), `project`,
  `source` (meeting, whatsapp, email or joe), `date` (YYYY-MM-DD), `deadline` (as said).
- Then the brief: what they want, how many, sizes, deadline and anything that changes the price, in a few short lines.
  No transcripts or raw messages: those stay on the Mac mini (Joe's rule). Only the short derived brief goes to Drive.
- Write the file whole (to a temp name, then rename), so the Pricer never lists half a brief.

## Invoices

Invoice tab, on the open quote. Set the days actually worked per task; the invoice is priced with the same rules as the quote's low side, as one figure (no contingency, no VAT: not VAT registered). Lines are whole pounds and the total is their sum. Monthly figures are billed separately, never on these invoices.

- Full: one invoice for the work. Deposit: a % of the quoted low total (default 50%). Final: the actual total less the deposits already invoiced for that quote.
- "Make the PDF" takes the next number (INV-0001 onwards, never reused), freezes the invoice in `invoices/INV-xxxx.json` and prints `invoices/INV-xxxx.pdf` with headless Chrome from the server's own page (`src/invoice-pdf.mjs`). Only paid/unpaid changes after that; the PDF is re-printed to show Paid.
- Your details (name, trading name, address, email, bank details, days to pay, next number) live in `settings.json`. Both it and `invoices/` are gitignored and exist only on the Mac mini: back them up.

## Stored quote (for scope watch, later)

Each quote is one JSON file: client, project, deadline, brief, deliverables, tasks, assumptions, exclusions, add-ons, `included` (2 major rounds, 10 tweaks), `status` (draft/sent/agreed), `scopeLog` (empty, for scope watch) and a `totals` snapshot.

## Avg Joe hub

`src/pricing.js` is plain JavaScript with no page or network code, so the hub app can import it as is. The page (`public/`) is one view set that can move into the hub as a feature.
