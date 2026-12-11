# Foundry

**A campus lost-and-found desk that explains why an item matched, verifies ownership privately, and records the return.**

PromptWars × NIAT S-VYASA · The Lost & Found Detective

[![Foundry tests](https://github.com/darshitn/Foundry/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/darshitn/Foundry/actions/workflows/test.yml)

**[Try the calculator recovery](https://foundry-pearl-two.vercel.app/#lab/calculator)** · [Open Foundry](https://foundry-pearl-two.vercel.app/) · [Browse six practice cases](https://foundry-pearl-two.vercel.app/#lab) · [Watch the original demo](docs/demo/foundry.mp4)

[![Two lookalike backpacks in Foundry’s original demo. Select to open the video.](docs/demo/preview.jpg)](docs/demo/foundry.mp4)

## Judge walkthrough

The practice cases use fictional reports and a private browser session. You can play both the owner and the finder using the same recovery rules that handle real reports.

| Try it live | What to do | What to look for |
| --- | --- | --- |
| **[1. Recover the calculator](https://foundry-pearl-two.vercel.app/#lab/calculator)** | Choose **Claim this calculator**, use the rehearsal clue to verify ownership, then show the code to the finder and confirm pickup. | The chipped cover explains the match. The hidden inscription verifies ownership. The handoff records the return. |
| **[2. Match the bottle across campus](https://foundry-pearl-two.vercel.app/#lab/bottle)** | Apply the reviewed dent observation and compare the result before and after review. | Reports from different locations become a match when a distinctive visual detail is added. The demonstration uses a labeled, pre-reviewed observation. |
| **[3. Compare two lookalike backpacks](https://foundry-pearl-two.vercel.app/#lab/backpacks)** | Try the original case, then **Replay with identical clues** and submit the owner’s same clue. | The original can release one bag. The replay holds both claims for in-person review and issues no pickup code. |

<details>
<summary>Three more cases</summary>

| Case | What it exercises |
| --- | --- |
| [Keys at the transit stop](https://foundry-pearl-two.vercel.app/#lab/keys) | Start with an empty inbox. File the finder’s report and see a match appear. |
| [Wireless earbuds](https://foundry-pearl-two.vercel.app/#lab/earbuds) | Try a wrong private marking. Repeat until the claim reaches the attempt limit and goes to review. |
| [Annotated textbook](https://foundry-pearl-two.vercel.app/#lab/textbook) | File the owner’s report after the finder’s. Complete the return and test a spent code. |

</details>

## How a real recovery works

```mermaid
flowchart LR
    A["Owner files a lost report"] --> C["Compare eligible reports"]
    B["Finder files a found report"] --> C
    P["Optional photo<br/>Reporter reviews suggested details"] --> C
    C --> D["Explain the match in the inbox"]
    D --> E["Check the owner's private answer"]
    E -->|One verified claim| F["Reserve item and issue pickup code"]
    E -->|Ambiguous proof or attempts exhausted| G["Hold for desk review"]
    F --> H["Finder confirms handoff"]
    H --> I["Record return and consume code"]
```

**Report and match.** The owner and finder file independently. Foundry considers category, observation time, location, descriptions, and reviewed photo details. It explains the shared evidence in the inbox. An open desk checks for updates every 30 seconds and can notify the owner when a candidate has an identifying detail. Weaker leads remain available for review.

**Verify and return.** The finder supplies a private question about the item. Foundry checks the answer against a salted scrypt digest. A verified claim reserves the item and gives the owner a code valid for 30 minutes. The finder enters that code at collection. The server records the return transactionally and rejects code reuse.

**Google Gemini photo review.** Gemini suggests visible attributes such as color, material, and shape. The reporter can correct them before filing. Foundry saves the reviewed attributes and discards the original upload. When Gemini is unavailable or unconfigured, the UI labels the local color fallback.

## Architecture

| Layer | Responsibility | Source |
| --- | --- | --- |
| Browser | Report forms, case library, match explanations, focus management, and in-app notices | [public/](public/) |
| HTTP | Session cookies, origin checks, bounded request parsing, caching, and asset allowlist | [Server](server.mjs) · [Request parsing](lib/request-body.mjs) · [Asset handling](lib/public-assets.mjs) |
| Matching | Candidate windows, normalized descriptions, and evidence shared between reports | [Matching](lib/matching.mjs) |
| Recovery | Ownership checks, ambiguous claims, reservations, and single-use pickup | [Recovery service](lib/recovery.mjs) · [Dashboard views](lib/dashboard-views.mjs) |
| Photo review | Model transport, labeled fallback, quotas, and session-bound review receipts | [Vision](lib/vision.mjs) · [Photo reviews](lib/photo-reviews.mjs) |
| Practice | Fictional reports, isolated cases, and replayable outcomes | [Practice service](lib/practice-library.mjs) |
| Storage | Local JSON for development and PostgreSQL for Vercel | [Local store](lib/store.mjs) · [PostgreSQL adapter](lib/postgres.mjs) · [Schema](db/postgres.sql) |

**Privacy and ownership boundaries.** The owner sees the pickup code. The finder submits it at handoff. Attempt limits apply to claims and pickup. A private browser cookie identifies each live participant, so use the same browser profile to follow a report. For a live two-person test, use two separate browser profiles.

## Verified evidence

| Area | What was checked |
| --- | --- |
| **Hosted workflow** | Calculator recovery, the bottle’s evidence-driven match, and both backpack outcomes passed on the Vercel URL at 390px and 1440px. |
| **Continuous integration** | All five jobs passed for the six-case release. Coverage included backend tests on Node 22, 24, and 26, Chrome recovery checks, and PostgreSQL integration. [Verified run](https://github.com/darshitn/Foundry/actions/runs/48716030053) |
| **Matching** | In the nine-query synthetic holdout, each of six present items ranked first and triggered one correct alert. The three absent items triggered no alerts. [Fixture and runner](qa/matching-holdout.mjs) |
| **Security and consistency** | Separate PostgreSQL processes competed for one claim and one pickup. Each race produced one success. Tests also cover session-bound photo receipts and reject cross-origin writes. [Integration checks](qa/postgres.mjs) · [HTTP checks](test/http-audit.test.mjs) |
| **Accessibility** | Browser checks cover keyboard recovery, focus after errors and updates, forced colors, and small viewports. Independent screen-reader and unaided first-time visitor testing remain open. [Browser checks](qa/browser.mjs) · [Mobile checks](qa/mobile.mjs) |
| **Efficiency** | A local PostgreSQL benchmark with 10,000 reports in one category returned six eligible rows with the indexed candidate query. Conditional inbox reads use ETags to avoid sending unchanged results. [Database benchmark](qa/postgres.mjs) · [Dashboard benchmark](qa/dashboard-benchmark.mjs) |

The matching figures describe synthetic fixtures. The database benchmark measures local query behavior. Campus-wide accuracy and venue-network performance have yet to be measured.

## Run locally

Use **Node.js 22 or newer**. The local server uses a JSON store and needs no database or model credentials to run the practice cases.

```sh
git clone https://github.com/darshitn/Foundry.git
cd Foundry
node server.mjs
```

Open [localhost:8080](http://127.0.0.1:8080/#desk). Practice data and live test reports are kept in the ignored `.data/cases.json` file by default.

## Test and review

| Purpose | Command |
| --- | --- |
| Backend regressions | `node --test` |
| Matching holdout | `node qa/matching-holdout.mjs` |
| Browser recovery and accessibility | `pnpm run test:browser` |
| Five additional item flows | `node qa/practice-library.mjs` |
| Complete judge route on mobile and desktop | `node qa/judge-rehearsal.mjs` |
| Layout stress test | `node qa/layout.mjs` |
| PostgreSQL locking, isolation, and persistence | `node qa/postgres.mjs` |

Install the browser and database test dependencies with `pnpm install --frozen-lockfile` using **pnpm 10**. Browser tests use Microsoft Edge on Windows by default. Set `BROWSER_PATH` to an installed Chrome or Chromium executable when needed. For the PostgreSQL check, set `FOUNDRY_TEST_DATABASE_URL` to a disposable loopback database with database creation privileges. The harness creates and removes its own test database.

To rehearse on a deployment, set `FOUNDRY_TEST_ORIGIN` to its URL and run the judge rehearsal. It creates fresh practice sessions. For a human check, ask a first-time visitor to recover the calculator without coaching, then ask which detail suggested a match and who confirmed the return.

## Deploy on Vercel

1. Create a PostgreSQL database or Neon branch. Apply [the schema](db/postgres.sql) with the schema owner. Give the runtime role schema usage and select, insert, and update access to `foundry_records`.
2. Import the repository into Vercel from its root. The configuration routes requests through the Node entry point and packages the public assets. [Vercel config](vercel.json) · [Entry point](api/index.mjs)
3. Set server-side environment variables. Use a separate database branch for preview traffic. Deploy and check `/api/desk`, then run the practice walkthrough against the resulting URL.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Required on Vercel. TLS-enabled pooled PostgreSQL connection string for the runtime role. |
| `GEMINI_API_KEY` | Optional. Enables server-side Gemini image analysis. |
| `GEMINI_MODEL` | Optional. Overrides the default Gemini model. |
