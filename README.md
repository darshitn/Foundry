# Foundry · The Lost & Found Detective

Foundry is a campus lost-and-found desk that helps an owner recognize an item and a finder return it to the right person. A photo of a black backpack might match several reports. Foundry shows which details the reports share, asks for a private clue, and records pickup only after the finder redeems the owner's single-use code.

**[Try the two-backpack case](https://foundry-pearl-two.vercel.app/#lab)** · [Open the live desk](https://foundry-pearl-two.vercel.app/) · [Download the 20-second demo](https://github.com/darshitn/Foundry/raw/refs/heads/main/docs/demo/foundry.mp4) · [CI results](https://github.com/darshitn/Foundry/actions/workflows/test.yml)

[![Foundry demo preview. Two similar black backpacks sit side by side. Open the video to see a reviewed photo detail lead to a verified pickup.](docs/demo/preview.jpg)](docs/demo/foundry.mp4)

## Try a recovery in 90 seconds

The **practice case** is private to your browser. It lets you play both roles using the same matching, verification, and pickup logic as the live desk.

1. Open the [practice case](https://foundry-pearl-two.vercel.app/#lab). Two similar bags appear in the shortlist. For bag A, try **black backpack**. A visible description leaves pickup locked.
2. Answer **violet notebook**. Bag A is reserved, the competing match closes, and the owner receives an eight-digit pickup code.
3. Enter that code in the finder's handoff field and select **Confirm pickup**. Refresh the page. The case still shows **Recovered**.
4. Select **Replay with identical clues** and give the same answer. This time both bags fit the evidence. Foundry holds both claims for an in-person check.

## From report to return

[Guided demo](https://foundry-pearl-two.vercel.app/#tour) opens the walkthrough. The guided calculator case files two fictional reports in a separate practice run. Follow My reports and Match inbox, then switch from owner to finder to complete pickup. Use **Restart demo** to clear only that run. Run `node qa/guided-tour.mjs` for browser coverage at 320, 390 and 1440 pixels.

In the local build, **Practice cases** opens a nine-item library at `/#lab`. Start with the calculator to complete a recovery. Try the bottle to see how a reviewed dent changes the match across campus locations, then run the two backpack trials to compare release and review. The keys case starts with an empty inbox, the earbuds exercise the claim-attempt limit, and the textbook lets you test a spent pickup code. Each case has its own private progress and restart control. The wallet, umbrella and glasses add three private marking or contents checks. The practice photographs are synthetic. The bottle observation is pre-reviewed for this demonstration.

### First-time judge rehearsal

Give three people a fresh phone session at the homepage and say only “Try recovering an item.” Record the first action, time to find the demo, first hesitation, and whether they complete the return without help. Ask which evidence suggested a match and which evidence authorized pickup. The target is three people finding the demo within ten seconds, at least two completing pickup within ninety seconds, and all three explaining the evidence distinction. Repeat on the published URL before judging.

Run `node qa/judge-rehearsal.mjs` for the automated rehearsal of calculator → bottle → backpacks on desktop and mobile. Set `FOUNDRY_TEST_ORIGIN` to the published URL to run the same practice-only checks on a deployment. The script uses fresh browser sessions and exercises the real practice service. Use the human rehearsal above to measure unaided comprehension.

| Stage | What happens |
| --- | --- |
| **Report** | The owner and finder file independently with a description, campus area, and observation time. With a photo, Gemini suggests visible attributes that the reporter can correct. Foundry stores the reviewed details and discards the original image. |
| **Match** | Each filing checks eligible opposite-type reports. The matcher combines category, time, location, and normalized text and photo details. For example, “rain brolly with a plaid sleeve” can match “folding umbrella with a tartan cover.” The inbox explains the shared evidence. |
| **Notify** | An open desk checks for changes every 30 seconds. A new match with an identifying detail can alert the owner. A single-case notice opens and focuses the relevant card. Weaker leads remain available in the inbox. |
| **Verify** | The finder chooses a question about contents, a marking, or an accessory. The server compares the owner's normalized answer with a salted scrypt digest. Three wrong answers or the same proof fitting multiple items sends the claim to review. |
| **Recover** | The owner receives a code valid for 30 minutes. The finder confirms pickup in a transaction that records recovery for both parties. Concurrent claims cannot reserve the same item twice, and a spent code cannot be redeemed again. |

For a live run, use two separate browser profiles and keep both open. A private session cookie identifies each participant. Before clearing cookies, use My reports → Manage report access to save a one-time recovery key. The practice answers above belong only to the simulated case.

## Run locally

Install **Node.js 22 or newer** and run these commands from a terminal. The local desk uses Node built-ins and starts without cloud credentials or a database installation.

```sh
git clone https://github.com/darshitn/Foundry.git
cd Foundry
node server.mjs
```

Open [localhost:8080](http://127.0.0.1:8080). Cases persist in the ignored file `.data/cases.json`. With no model credentials, photo review uses a labeled local color estimate. To enable Gemini locally, set `GEMINI_API_KEY` in the server environment before starting Node.

## Deploy on Vercel with PostgreSQL

1. Create a PostgreSQL database or Neon branch. Run [db/postgres.sql](db/postgres.sql) as the schema owner to create the table and indexes. Give the app's runtime role schema usage and permission to select, insert, and update rows in `foundry_records`.
2. Import this repo into Vercel with the repository root as the project directory. The checked-in [Vercel configuration](vercel.json) routes requests to the [Node handler](api/index.mjs).
3. Add the server-side environment variables below to the environment you intend to deploy. Use a separate database branch for preview traffic.
4. Deploy, or redeploy after changing variables. Open `/api/desk` in a fresh browser session and confirm it returns a JSON dashboard. Then try the practice case to check database writes and pickup.

| Variable | Used for |
| --- | --- |
| `DATABASE_URL` | Required on Vercel. Supply the TLS-enabled pooled PostgreSQL connection string for the runtime role. |
| `GEMINI_API_KEY` | Enables server-side Gemini photo analysis. A provider failure falls back to labeled local color analysis. |
| `GEMINI_MODEL` | Optional model override. |

## Evidence and reproducibility

The [contest rehearsal](docs/contest-rehearsal.md) covers the homepage challenge and a two-person pickup at `/#pair`. Run `node qa/two-person.mjs` for an owner and finder in independent browser contexts. Run `node qa/campus-corpus.mjs` for the expanded synthetic inventory and lookalike checks.

Staff review is available at `/#staff` when the server has `STAFF_ACCESS_KEYS`, a JSON object mapping operator names to independently generated 32-byte lowercase hexadecimal keys. An operator enters `name:key`. The credential stays in browser memory while the staff screen is open. Remove or rotate a key in server configuration and restart the instance to revoke it. Use HTTPS for any shared staff endpoint. Staff can dismiss a held claim or record an item already returned in person. Each successful decision records the operator, outcome, claim and time. Reapply the idempotent PostgreSQL schema to provision the new review and lookup indexes on an existing database.

| Check | Observed result |
| --- | --- |
| **Hosted recovery** | In two independent sessions, a reviewed photo detail produced a match across campus areas. A wrong answer kept pickup locked. The correct answer enabled one pickup. In a separate production check, a recovered practice case survived a redeploy and rejected its spent code. |
| **Matching** | Six genuine items in the nine-query synthetic regression set ranked first and triggered exactly one correct alert each. All three absent items stayed quiet. These fixtures measure regression behavior. Real-world accuracy remains unmeasured. |
| **Security and concurrency** | Against PostgreSQL 17, two independent processes competed for one reservation and then one pickup. Exactly one operation succeeded each time. Tests also cover rejected cross-origin writes, malformed UTF-8, request limits, and session-bound photo receipts. |
| **Efficiency** | In a local 10,000-report category, the indexed query returned six eligible rows. Across 30 filings, local p95 fell from 42.51 ms to 3.47 ms. This measures the local database workflow, excluding hosted network latency. |
| **Accessibility** | The local Edge suite passed 27 axe scans with zero findings. It checks keyboard recovery, report errors in the browser accessibility tree, light and dark forced colors, and a 320px handoff with increased text spacing. Clipboard tests cover success and denied access using an isolated clipboard. Screen-reader speech and physical-device usability remain unverified. |
| **Regression suite** | The current local suite passed 69 tests. CI is configured to exercise Node 22, 24, and 26, a Chrome recovery flow, and PostgreSQL concurrency. [Earlier CI run](https://github.com/darshitn/Foundry/actions/runs/48526229819) |

Run the backend tests and matching fixtures from the repository root:

```sh
node --test
node qa/matching-holdout.mjs
```

For development checks, use Node.js 22.13+ on the 22.x line or Node.js 24+, install **pnpm 10** and use an installed Microsoft Edge on Windows, or set `BROWSER_PATH` to a compatible Chrome or Chromium executable.

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run test:coverage
pnpm run test:workflows
```

For layout checks, run `node qa/layout.mjs`. It exercises empty, single-report, long-title, and 1,000-report lists from 320px to 1440px. Use `node qa/layout.mjs --inspect` to switch between those fixtures in a local browser.

For database checks, set `FOUNDRY_TEST_DATABASE_URL` to a **disposable, loopback-only PostgreSQL server** with database creation privileges. Run `node qa/postgres.mjs` after installing dependencies. The harness creates and removes its own test database. For standalone performance measurements, run `node qa/matching-benchmark.mjs` or `node qa/dashboard-benchmark.mjs`.

See the [code quality review](docs/code-quality.md) for workflow checks, coverage scope and remaining maintenance risks.

## Repository guide

| Directory | Contents |
| --- | --- |
| [api](api) | Vercel entry point for the shared [server](server.mjs) |
| [lib](lib) | Recovery rules, storage adapters, session access and photo analysis |
| [db](db) | PostgreSQL schema and indexes |
| [public](public) | Browser modules, styles, fonts and case photographs |
| [test](test) | Node tests for the application and HTTP contracts |
| [qa](qa) | Browser workflows, matching fixtures and benchmarks |
| [docs](docs) | [Product](docs/product.md), [design](docs/design.md), [rehearsal](docs/contest-rehearsal.md), [screenshots](docs/screenshots) and [demo](docs/demo) |

Optional browser captures go to `.data/captures/`. The ignored `.data/` directory can also contain local application records. Keep it private.

### Where to read the code

| Component | Source |
| --- | --- |
| Browser navigation, form events, notifications, and accessible case markup | [app.js](public/app.js) · [views.js](public/views.js) |
| HTTP routes, session cookies, origin checks, and bounded JSON intake | [server.mjs](server.mjs) · [request-body.mjs](lib/request-body.mjs) · [static-files.mjs](lib/static-files.mjs) |
| Candidate eligibility, shared photo evidence, and match reasons | [matching.mjs](lib/matching.mjs) |
| Claim verification, ambiguous evidence, reservations, and redemption | [recovery.mjs](lib/recovery.mjs) and [pickup.mjs](lib/pickup.mjs) |
| Public dashboard fields and role-specific pickup code visibility | [dashboard-views.mjs](lib/dashboard-views.mjs) |
| Report validation and public input errors | [validation.mjs](lib/validation.mjs) |
| Photo analysis, quota reservations, and session-bound review receipts | [vision.mjs](lib/vision.mjs) · [photo-reviews.mjs](lib/photo-reviews.mjs) |
| Durable storage and atomic transactions | [postgres.mjs](lib/postgres.mjs) · [store.mjs](lib/store.mjs) |

## Campus activity

The homepage reads `/api/activity` separately from the personal inbox. Open reports count lost and found filings separately. Each return counts only the recovered found report. Practice sessions never contribute. The three most recent entries expose only category, event type and an hour bucket. Thumbnails are illustrations. Historical recoveries without a return time count toward totals but cannot be ordered in the feed. Personal timelines show new recoveries. Run `node qa/activity.mjs` for the three-session check.

See [Local improvements and operational limits](docs/local-improvements.md) for the recovery flow, cleanup settings, history pagination and test evidence.
