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

| Stage | What happens |
| --- | --- |
| **Report** | The owner and finder file independently with a description, campus area, and observation time. With a photo, Gemini suggests visible attributes that the reporter can correct. Foundry stores the reviewed details and discards the original image. |
| **Match** | Each filing checks eligible opposite-type reports. The matcher combines category, time, location, and normalized text and photo details. For example, “rain brolly with a plaid sleeve” can match “folding umbrella with a tartan cover.” The inbox explains the shared evidence. |
| **Notify** | An open desk checks for changes every 30 seconds. A new match with an identifying detail can alert the owner. A single-case notice opens and focuses the relevant card. Weaker leads remain available in the inbox. |
| **Verify** | The finder chooses a question about contents, a marking, or an accessory. The server compares the owner's normalized answer with a salted scrypt digest. Three wrong answers or the same proof fitting multiple items sends the claim to review. |
| **Recover** | The owner receives a code valid for 30 minutes. The finder confirms pickup in a transaction that records recovery for both parties. Concurrent claims cannot reserve the same item twice, and a spent code cannot be redeemed again. |

For a live run, use two separate browser profiles and keep both open. A private session cookie identifies each participant. Clearing it loses that browser's access to its reports. The practice answers above belong only to the simulated case.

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

| Check | Observed result |
| --- | --- |
| **Hosted recovery** | In two independent sessions, a reviewed photo detail produced a match across campus areas. A wrong answer kept pickup locked. The correct answer enabled one pickup. In a separate production check, a recovered practice case survived a redeploy and rejected its spent code. |
| **Matching** | Six genuine items in the nine-query synthetic regression set ranked first and triggered exactly one correct alert each. All three absent items stayed quiet. These fixtures measure regression behavior. Real-world accuracy remains unmeasured. |
| **Security and concurrency** | Against PostgreSQL 17, two independent processes competed for one reservation and then one pickup. Exactly one operation succeeded each time. Tests also cover rejected cross-origin writes, malformed UTF-8, request limits, and session-bound photo receipts. |
| **Efficiency** | In a local 10,000-report category, the indexed query returned six eligible rows. Across 30 filings, local p95 fell from 42.51 ms to 3.47 ms. This measures the local database workflow, excluding hosted network latency. |
| **Accessibility** | The Edge suite passed 15 axe scans with zero findings across the tested views. Keyboard checks cover opening a specific match from its notice, preserving an answer draft, and completing pickup. |
| **Regression suite** | 37 backend tests passed. CI exercises Node 22, 24, and 26, a Chrome recovery flow, and PostgreSQL concurrency. [Verified run](https://github.com/darshitn/Foundry/actions/runs/48526229819) |

Run the backend tests and matching fixtures from the repository root:

```sh
node --test
node qa/matching-holdout.mjs
```

For browser checks, install **pnpm 10** and use an installed Microsoft Edge on Windows, or set `BROWSER_PATH` to a compatible Chrome or Chromium executable.

```sh
pnpm install --frozen-lockfile
pnpm run test:browser
```

For database checks, set `FOUNDRY_TEST_DATABASE_URL` to a **disposable, loopback-only PostgreSQL server** with database creation privileges. Run `node qa/postgres.mjs` after installing dependencies. The harness creates and removes its own test database. For standalone performance measurements, run `node qa/matching-benchmark.mjs` or `node qa/dashboard-benchmark.mjs`.

## Where to read the code

| Component | Source |
| --- | --- |
| Browser navigation, report form, keyboard focus, and notifications | [app.js](public/app.js) |
| Desk, report, match, and practice-case markup | [desk-views.js](public/desk-views.js) |
| HTTP routes, session cookies, origin checks, and bounded JSON intake | [server.mjs](server.mjs) · [request-body.mjs](lib/request-body.mjs) |
| Candidate eligibility, shared photo evidence, and match reasons | [matching.mjs](lib/matching.mjs) |
| Report filing, ownership verification, and reservations | [recovery.mjs](lib/recovery.mjs) |
| Pickup code lifetime and attempt limits | [pickup.mjs](lib/pickup.mjs) |
| Dashboard queries, ranking, and fields visible to each participant | [dashboard-views.mjs](lib/dashboard-views.mjs) |
| Photo review receipts, quotas, and Google image analysis | [photo-reviews.mjs](lib/photo-reviews.mjs) · [vision.mjs](lib/vision.mjs) |
| Durable storage and atomic transactions | [postgres.mjs](lib/postgres.mjs) · [store.mjs](lib/store.mjs) |
