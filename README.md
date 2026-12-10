# Foundry — The Lost & Found Detective

Foundry helps campus finders and owners recover an item when several reports look alike. It compares visible details, descriptions, time and campus area, generates in-app match notifications, asks a private ownership question and records a single-use pickup. A shared clue can leave multiple bags eligible. In that case the app holds both claims for an in-person check.

## Verify the challenge in 90 seconds

Open the [two-backpack practice case](https://foundry-pearl-two.vercel.app/#lab). Answer **black backpack** first. Pickup stays locked. Answer **violet notebook** for bag A, redeem its code as the finder and refresh. Replay with identical clues and give the same answer. Both claims go to review. This fixture exercises the recovery workflow with simulated photos.

For the live photo comparison, use the [two-profile preview check](#live-acceptance-check-after-deployment-approval). Start with a text-only control and repeat with the same wording and an original item photo. Observe the extracted detail, the owner's automatic inbox alert, private verification, and the single-use pickup.

**Hosted check, 10 December 2026.** Two independent sessions exercised the [production site](https://foundry-pearl-two.vercel.app/) over HTTP. The text-only control produced no matching carrier. With the bundled backpack image, live Gemini returned black, canvas and backpack. Black and canvas contributed to the match across campus areas. An incorrect private answer kept pickup locked. The correct answer enabled one pickup, a second redemption returned 409, and both sessions subsequently read the recovered state. An earlier request fell back to local color. Persistence across a later redeploy and browser notification timing were outside this hosted run.

On the nine-query synthetic regression set, all six genuine items ranked first and triggered an alert. None of the three absent items triggered an alert. For example, “rain brolly” with a plaid sleeve matches a folding umbrella with a tartan cover. An umbrella with no shared identifying detail stays a possible lead.

## Run locally

Use Node.js 22 or newer. The local file-backed server uses Node built-ins. The Vercel entry point uses the PostgreSQL driver in the lockfile.

```sh
node server.mjs
```

Open **http://127.0.0.1:8080**. The local server binds to loopback. It saves cases across restarts in the ignored file `.data/cases.json`. The 30-day, HTTP-only session cookie identifies this browser. Use two browser profiles for an actual owner and finder. Clearing cookies loses access to that browser's reports. Practice mode lets a single visitor try both roles in an isolated scenario.

## A 60-second walkthrough

1. Open **Practice case**. Two similar black backpacks match one lost report.
2. For bag A, submit **black backpack**. The case stays open and pickup remains locked.
3. Submit **violet notebook**, the private detail from the simulated owner's case note. Bag A becomes reserved and the competing match closes.
4. Enter the displayed code in the simulated finder's pickup box. Both item reports move to recovered. Refresh to see the saved result.
5. Select **Replay with identical clues**. Try the same private answer. Both bags now match that evidence, both claims go to review, and neither yields a pickup code. **Restart original case** restores the two distinct clues.

For the live flow, file one lost report and one found report in separate browser profiles. Choose the same campus area, category and a compatible time. Keep the finder's answer separate from the public description. The item name and matching reasons may be shown to candidates. Each open desk checks for updates every 30 seconds. Only the lost-report owner can answer and see the code, and only the found-report author can redeem it. The finder receives an in-app notice when a verified claim is ready for pickup. The owner receives confirmation when the finder redeems the code. Both notices use the same active-tab polling cycle.

## How matching and recovery work

| Stage | Decision and implementation |
| --- | --- |
| Photo intake | The browser removes metadata by resizing the upload and computes a coarse color from the center of the image. The server calls Gemini for visible attributes when configured. The reporter can correct those attributes before filing. The app retains attributes, discarding the original image. Preview returns an opaque, session-bound receipt valid for one hour. Filing with that receipt reuses the reviewed result across instances without resending the image. The shared store enforces hourly preview/analysis budgets of 20 per session and 240 per desk. Text-only filing remains available. |
| Candidate matching | On filing a report, the service queries the opposite report type in the same category and workspace, excludes the same reporter, and checks event order and a 21-day window. It compares location and normalized visual/text details. The inbox ranks candidates sharing identifying details ahead of weaker leads. A shared category, area, time or common color can support a possible lead. Only new candidates with identifying details trigger an owner alert. |
| Ownership verification | The finder supplies a private answer. The server checks a salted scrypt digest after normalizing case, punctuation and spaces. Three incorrect answers put the claim into review. The limit follows the browser claimant and found item across refiled reports. All candidates sharing the same private evidence are held together. |
| Pickup | Verification reserves the reports and closes competing matches. The finder redeems the owner's eight-digit code in one transaction. The code expires after 30 minutes and the verified owner can request a replacement. Five incorrect handoff attempts lock collection for in-person review. |

Gemini interprets photo content. Matching and handoff decisions use deterministic rules. Without credentials or when a provider call fails, the UI labels local color analysis and keeps the text workflow available. The practice scenario uses fixtures and does not call Gemini. For a live model check, upload an original item photo and look for **Gemini image analysis**.

## Verification

```sh
node --test
```

The suite includes an HTTP integration test with independent browser sessions. It covers both report orders, category and timestamp exclusions, visual similarity, idempotent filing, hidden private proof, persistence, ambiguous claims, wrong answers, concurrent claims and one-time pickup. Provider contract tests exercise the Gemini request, cache, quota fallback and Firestore contention retry with simulated responses. Live credentials are unnecessary for the test suite.

### Local evaluation results

All 37 regression tests passed on Node 24.22.3. Across the HTTP server and the five library modules loaded by the Node suite, coverage was 95.29% of lines, 90.36% of branches and 94.78% of functions. GitHub Actions runs the backend tests and matching fixtures on Node 22, 24 and 26. Separate jobs exercise Chromium accessibility and PostgreSQL concurrency. Reproduce coverage with

```sh
node --test --experimental-test-coverage --test-coverage-include="lib/*.mjs" --test-coverage-include="server.mjs"
```

The reconstructed benchmark files nine synthetic found reports through the production service. The correct item ranked first for 7/7 corresponding lost reports. The five absent items produced zero alerts and eight reviewable leads, including both library electronics candidates for the power bank. Fresh fixtures cover sparse reports, color, a cross-location photo detail, both arrival orders and older stored matches. The benchmark measures this inventory only.

On a second synthetic set used for tuning, first-place accuracy rose from 6/8 to 8/8, silent genuine matches fell from three to zero, and unrelated alerts fell from four to zero. Before the accessory rule change, the nine-query evaluation ranked and alerted on 5/6 genuine items, with two unrelated alerts. After reviewing those cases, we reused them as regression fixtures. The accessory rule eliminated both unrelated alerts. Normalizing common item and pattern terms subsequently raised rank-one results and genuine alerts to 6/6. All three absent-item reports stayed quiet. Run `node qa/matching-holdout.mjs` to reproduce. Both sets were authored locally. Reports from independent human participants remain unmeasured.

The matcher prepares each incoming report once per filing. Across 30 warm local runs with 500 synthetic candidates, median comparison time fell from 6.28 to 2.60 ms for lost reports and from 5.94 to 2.37 ms for found reports. All 1,000 candidate comparisons returned identical evidence with and without reuse. Reproduce this CPU measurement with `node qa/matching-benchmark.mjs`.

Run `node qa/dashboard-benchmark.mjs` for the loopback polling benchmark. For 0, 20 and 100 candidates, full response bodies measured 703, 10,902 and 51,702 bytes. All 90 unchanged polls returned an empty HTTP 304 body. With 30 warm, sequential polls per size, local p95 before and after the change was 2.40 → 2.20 ms, 1.26 → 0.97 ms and 4.65 → 1.71 ms respectively. Each unchanged poll performed one version lookup and zero collection queries. Reports and matches update one version record per affected viewer in their transaction. All writers must support these updates when serving the same database. The ETag binds the viewer, workspace, response version and durable desk revision across instances. Change the response-version literal when changing its representation. Cold reads and active pickup codes take the full dashboard path. Hosted latency and billing remain unmeasured.

A two-session HTTP test files identical cross-location found reports with and without a photo. The reviewed photo attribute creates the only match. The test verifies pickup, restarts the server on a temporary case file, then verifies the saved match and rejects code reuse. The Google transport uses a fixture response. The browser suite also checks that the shared photo detail appears on the claim card.

The judge rehearsal in `qa/judge-flow.cjs` exercises the home-page practice button, a rejected claim, verified handoff, persistence after reload, the ambiguous-clue hold and reset at desktop and phone widths.

The Edge suite passed 15 axe scans with zero violations, including desktop and 320px layouts. Two isolated sessions exercised the active owner's 30-second poll, quiet weak leads, one announcement per new strong arrival, the inbox link name, claim draft retention and focus, wrong answers, verified pickup and ambiguous claims. A notification for one item opens and focuses its case heading. The keyboard tests cover an owner opening a second match while retaining a draft answer on the first, a finder opening a pickup notice, and the owner opening a recovery confirmation. Narrator speech remains a manual check.

```sh
pnpm install --frozen-lockfile
pnpm run test:browser
```

The browser suite uses installed Microsoft Edge on Windows. On Linux, install Chromium with `pnpm exec playwright-core install --with-deps chromium`, or set `BROWSER_PATH` to a compatible Chromium executable. Browser test dependencies are excluded from the application container.

| Published scoring criterion | Evidence to inspect |
| --- | --- |
| Code quality | HTTP handling in `server.mjs`, matching policy in `lib/matching.mjs`, and claim and pickup transactions in `lib/recovery.mjs`. Storage adapters live in `lib/store.mjs` and `lib/postgres.mjs`. Google model integration lives in `lib/vision.mjs`. |
| Security | Server-side provider identity, HTTP-only cookies, exact browser origin and cross-site checks, route-specific request size limits, bounded per-instance rate limiting, upload caps, validated fields, private clue digests, claim authorization and transactional redemption. |
| Efficiency | Client-side photo resizing, bounded model cache, indexed report buckets, single-use reservations and no browser framework download. |
| Testing | Run the unit, HTTP and provider contract tests in `test/`. |
| Accessibility | Labeled controls, skip link, native modal and fieldsets, keyboard navigation, text status feedback and responsive layouts. |
| Alignment | Report, shortlist, notify, verify and recover. The practice case and two-browser live flow use the same matching and claim code. |
| Google services | The Vercel entry point calls the Gemini Developer API server-side for photo analysis. The live provider and Vercel preview require separate verification. |

## Vercel preview setup

1. Use a separate Neon database or branch for the preview. Run `db/postgres.sql` once with the schema owner's connection. Use a runtime role with schema usage and SELECT, INSERT and UPDATE on `foundry_records`. Use the TLS-enabled pooled connection string for that runtime role.
2. Set `DATABASE_URL` and `GEMINI_API_KEY` in Vercel for the environment serving the URL you will test. Select **Production** for the public submission domain and **Preview** for preview deployments, using the corresponding Neon branch for each. Redeploy that environment after saving. The startup error `DATABASE_URL is required.` means the deployed function received an empty or missing value. An optional `GEMINI_MODEL` overrides the Gemini Developer API default. Keep all three server-side. Choose a Vercel function region near the Neon database.
3. From the repository root, install with `pnpm install --frozen-lockfile`. The Vercel configuration routes requests to `api/index.mjs`, which uses secure session cookies. The local JSON store is independent. Existing real cases stay in their original store.
4. After approval, deploy the preview and perform the live acceptance check below. Keep the preview database and the same preview origin for the redeploy check so browser session cookies still apply.

### Reproduce PostgreSQL verification locally

Set `FOUNDRY_TEST_DATABASE_URL` to a **loopback-only**, disposable PostgreSQL connection with permission to create databases. Run `node qa/postgres.mjs`. The harness creates a uniquely named database, runs the schema, starts independent app processes, exercises conflicting claims and redemptions, and removes its own test database. Gemini is simulated.

On PostgreSQL 17.9, two competing claims produced one successful reservation. Two redemptions produced one successful pickup. The Vercel request handler subsequently read the recovered case after both prior processes exited. A session-bound receipt worked across processes with one provider call. A foreign receipt was rejected, and exhausting the shared budget returned HTTP 429 without calling the provider.

In a local 10,000-report category with six eligible items, the SQL query returned six rows via an index scan. The bucket-only comparison returned 10,000. For 30 sequential service-level filings per implementation, p50/p95 were 32.78/42.51 ms before the date and state filter and 2.35/3.47 ms with it. All 60 filings produced six alert-eligible matches. These measurements exclude network transit to a hosted database.

### Live acceptance check after deployment approval

Use two separate browser profiles and retain both session cookies. In the owner profile, file a lost report describing a distinctive visible detail. In the finder profile, file a same-category text-only control at a different location with different wording and no shared detail. Check the owner's inbox after one poll. File another found report using the same wording and an original, non-sensitive item photo. Check **Gemini image analysis** and confirm the extracted detail matches the owner's wording before filing. Record the shared detail, the resulting owner alert and the difference from the control. Use a separate private clue for verification, redeem once as the finder and verify both reports show recovery. After an approved Vercel redeploy with the same PostgreSQL database, reopen both profiles and confirm the same case references, recovered state and spent code.

## Hackathon submission

- Push the source to a **public GitHub repository**, keep **one branch**, and submit its HTTPS clone URL ending in **.git**. The repository must stay **under 10 MB**. Exclude local data, credentials and the source zip.
- Submit the verified public **Vercel URL** and keep it live through the winners announcement.
- Publish a **public LinkedIn post** identifying The Lost & Found Detective, the recovery workflow and the technologies you actually used. Submit the post's permalink.
- Submit while the dashboard shows **ON-GOING**. Read the first evaluation before changing anything. The **latest** scored submission counts, with at most two scored attempts.

Practice photography is generated artwork. The fixture answers are public educational examples and are isolated from real reports. Live verification supports exact normalized clues. Ambiguous wording or weak evidence requires in-person staff judgment. The app provides a hold status for that manual process.
