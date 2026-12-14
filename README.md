# Foundry · Campus lost and found

[![Foundry tests](https://github.com/darshitn/Foundry/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/darshitn/Foundry/actions/workflows/test.yml)

**Two black backpacks. One owner. Which bag can the finder safely hand over?**

Foundry compares lost and found reports, explains why items look alike, and checks a private detail before issuing a single-use pickup code. If the same clue fits both bags, Foundry holds both claims for a campus desk review.

**[Play the backpack case](https://foundry-pearl-two.vercel.app/#lab/backpacks/challenge)** · [Open the recovery desk](https://foundry-pearl-two.vercel.app/) · [Watch the demo](docs/demo/foundry.mp4)

For the full walkthrough, open the [recovery desk](https://foundry-pearl-two.vercel.app/) and select **Guided demo**. You’ll play both the owner and the finder.

## Recovery workflow

[![The owner and finder file independently. Foundry suggests a match. A unique private answer unlocks pickup. Ambiguous proof or three wrong answers lead to staff review.](docs/recovery-workflow.svg)](docs/recovery-workflow.svg)

**Follow the handoff** · [Open the desk](https://foundry-pearl-two.vercel.app/) → Choose **Guided demo** → [Test the private clue](https://foundry-pearl-two.vercel.app/#lab/backpacks/challenge) → [Try pickup with a partner](https://foundry-pearl-two.vercel.app/#pair)

The calculator, backpack and two-person cases each have their own practice session.

<details>
<summary><strong>Read the workflow step by step</strong></summary>

1. **Owner and finder file independently.** Each supplies an item description, time and campus area. The finder chooses a question and records the private answer. Either report can arrive first.
2. **Foundry compares open reports.** Category, time, location and normalized details help identify candidates. A reporter can review photo suggestions before filing. If no candidate qualifies, the report stays open for later filings.
3. **The owner opens Match inbox.** Each candidate explains the shared evidence. The owner selects a candidate and answers the finder’s question. The server checks a salted scrypt digest. The finder’s answer stays private.
4. **Foundry checks for ambiguity.** A correct answer also gets checked against pending claims for the same lost report with the same question and an open found item. If several fit, those claims go to review together. A wrong answer allows another try until the third failure sends that claim to review.
5. **A unique answer reserves the pair.** Foundry closes competing claims and shows the owner an eight-digit code. Either person can propose a time within seven days and the other can accept. Scheduling is optional.
6. **The finder confirms pickup.** The owner shows the code at handoff. One transaction consumes it and marks the claim and both reports recovered. A second redemption fails.

</details>

<details>
<summary><strong>Inspect claim states, retries and staff decisions</strong></summary>

| Event | Claim state | Effect |
| --- | --- | --- |
| A possible match appears | `candidate` | Both reports remain open. The owner can attempt verification. |
| A clue fits only the selected item | `verified` | Both reports become `reserved`. Competing pending claims become `closed`. |
| A clue fits multiple items or the owner exhausts three attempts | `review` | No code is issued. Authorized staff can dismiss a claim or record a completed in-person return. |
| A code expires after 30 minutes | `verified` | The reservation remains. The owner can renew the code if pickup is unlocked. |
| The finder enters five incorrect eight-digit codes | `verified` | Pickup locks. Contact the campus desk. This limit is separate from ownership attempts. |
| A finder redeems a valid code or staff record an in-person return | `recovered` | Both reports show the return. |
| Staff dismiss a claim | `closed` | Dismissal does not record a return. |

[Claim decisions](lib/recovery.mjs) · [Pickup rules](lib/pickup.mjs) · [What each role sees](lib/dashboard-views.mjs) · [Recovery tests](test/recovery.test.mjs)

</details>

## Try both outcomes in one minute

Open [Play the case](https://foundry-pearl-two.vercel.app/#lab/backpacks/challenge) in a fresh browser session. The fictional reports stay separate from campus activity.

| Your move | What changes |
| --- | --- |
| 1. Choose **Front zipper**. | Both bags have one. The visible detail leaves pickup locked. |
| 2. Choose **Violet notebook**. | Only Bag A has the matching private clue. Foundry reserves it, closes the competing claim and issues an eight-digit code. |
| 3. Select **Confirm pickup**. | The practice case plays the finder’s part and redeems the code. Bag A is returned and the code is spent. |
| 4. Select **Replay with identical clues**, then **Violet notebook**. | This time both finders recorded the notebook. Foundry shows **Hold both bags** and issues no code. |

[![Foundry’s two-backpack case. Open the video to see how photo evidence leads to a verified pickup.](docs/demo/preview.jpg)](docs/demo/foundry.mp4)

### Explore another workflow

- **[Guided demo](https://foundry-pearl-two.vercel.app/#tour)** walks you through a lost calculator report, the finder’s report, the match inbox, private verification and pickup. You play both roles.
- **[Two-person pickup](https://foundry-pearl-two.vercel.app/#pair)** lets you invite a finder in a second browser profile. Share the pickup code and watch both sessions record the return.
- **[Practice library](https://foundry-pearl-two.vercel.app/#lab)** includes the backpack comparison and eight single-item cases. Try the bottle to see how a pre-reviewed dent connects reports from different campus locations. The practice photos are synthetic.

## Using the live desk

The open desk checks for updates every 30 seconds. Strong leads can trigger a notification. Weaker leads remain in the inbox. When Gemini is enabled, reporters can correct suggested photo details. Foundry stores the reviewed details and discards the original photo.

**Keep access to your reports.** Before clearing browser cookies, open **My reports → Manage report access** and save a one-time recovery key. Keep it private. Only the pickup code goes to the finder.

The public activity feed counts each lost and found report separately and each return once. Recent entries show the category, event type and approximate hour. Practice cases never affect these counts.

## Run locally

Install **Node.js 22 or newer** and run these commands from a terminal. The local desk uses Node built-ins and starts without cloud credentials or a database installation.

```sh
git clone https://github.com/darshitn/Foundry.git
cd Foundry
node server.mjs
```

Open [localhost:8080](http://127.0.0.1:8080). Cases persist in the ignored file `.data/cases.json`. With no model credentials, photo review uses a labeled local color estimate. To enable Gemini locally, set `GEMINI_API_KEY` in the server environment before starting Node.

## Verification

[GitHub Actions run for eb87614](https://github.com/darshitn/Foundry/actions/runs/49166949459) passed on Node.js 22, 24 and 26, Chrome and PostgreSQL 17. The badge above tracks the latest run on `main`.

| Check | Observed result | Reproduce |
| --- | --- | --- |
| Node tests | 69 passed | `node --test` |
| Browser workflows | 13 scripts covering keyboard, touch, staff review, session recovery and pickup | `pnpm run test:workflows` |
| Accessibility | 27 axe scans with zero findings in the main local Edge suite | `node qa/browser.mjs` |
| Synthetic matching | 12 of 12 known matches ranked first. None of the six absent items triggered an alert. | `node qa/campus-corpus.mjs` |
| Concurrent claims | Two PostgreSQL clients competed for a reservation and a pickup. Each operation succeeded once. | `node qa/postgres.mjs` |

The synthetic cases measure regressions. Real campus matching accuracy, screen-reader speech and unaided first-time usability remain unmeasured. See the [quality review](docs/code-quality.md) for coverage scope and the [demo rehearsal](docs/contest-rehearsal.md) for the one-minute walkthrough.

### Run the checks

For development checks, use Node.js 22.13+ on the 22.x line or Node.js 24+, install **pnpm 10** and use an installed Microsoft Edge on Windows, or set `BROWSER_PATH` to a compatible Chrome or Chromium executable.

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run test:coverage
node qa/matching-holdout.mjs
node qa/campus-corpus.mjs
pnpm run test:workflows
```

For layout checks, run `node qa/layout.mjs`. It exercises empty, single-report, long-title, and 1,000-report lists from 320px to 1440px. Use `node qa/layout.mjs --inspect` to switch between those fixtures in a local browser.

For database checks, set `FOUNDRY_TEST_DATABASE_URL` to a **disposable, loopback-only PostgreSQL server** with database creation privileges. Run `node qa/postgres.mjs` after installing dependencies. The harness creates and removes its own test database. For standalone performance measurements, run `node qa/matching-benchmark.mjs` or `node qa/dashboard-benchmark.mjs`.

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

### Staff review

Staff review is available at `/#staff` when the server has `STAFF_ACCESS_KEYS`, a JSON object mapping operator names to independently generated 32-byte lowercase hexadecimal keys. An operator enters `name:key`. The credential stays in browser memory while the staff screen is open. Remove or rotate a key in server configuration and restart the instance to revoke it. Use HTTPS for any shared staff endpoint. Staff can dismiss a held claim or record an item already returned in person. Each successful decision records the operator, outcome, claim and time. Reapply the idempotent PostgreSQL schema to provision the new review and lookup indexes on an existing database.

See [operational notes](docs/local-improvements.md) for retention settings, report history and recovery keys.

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
