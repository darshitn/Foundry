# Foundry — The Lost & Found Detective

Foundry helps campus finders and owners recover an item when several reports look alike. It compares visible details, descriptions, time and campus area, generates in-app match notifications, asks a private ownership question and records a single-use pickup. A shared clue can leave multiple bags eligible. In that case the app holds both claims for an in-person check.

## Run locally

Use Node.js 22 or newer. The app has zero external runtime dependencies.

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

For the live flow, file one lost report and one found report in separate browser profiles. Choose the same campus area, category and a compatible time. Keep the finder's answer separate from the public description. The item name and matching reasons may be shown to candidates. Each open desk checks for updates every 30 seconds. Only the lost-report owner can answer and see the code, and only the found-report author can redeem it. Notifications are delivered inside Foundry.

## How matching and recovery work

| Stage | Decision and implementation |
| --- | --- |
| Photo intake | The browser removes metadata by resizing the upload and computes a coarse color from the center of the image. The server calls Gemini for visible attributes when configured. The reporter can correct those attributes before filing. The app retains attributes, discarding the original image. Successful Gemini results are cached by content digest within the server instance. |
| Candidate matching | On filing a report, the service queries the opposite report type in the same category and workspace, excludes the same reporter, and checks event order and a 21-day window. It compares location and normalized visual/text details. The inbox lists supporting evidence. |
| Ownership verification | The finder supplies a private answer. The server checks a salted scrypt digest after normalizing case, punctuation and spaces. Three incorrect answers put the claim into review. The limit follows the browser claimant and found item across refiled reports. All candidates sharing the same private evidence are held together. |
| Pickup | Verification reserves the reports and closes competing matches. The finder redeems the owner's eight-digit code in one transaction. The code expires after 30 minutes and the verified owner can request a replacement. Five incorrect handoff attempts lock collection for in-person review. |

Gemini interprets photo content. Matching and handoff decisions use deterministic rules. Without credentials or when a provider call fails, the UI labels local color analysis and keeps the text workflow available. The practice scenario uses fixtures and does not call Gemini. For a live model check, upload an original item photo and look for **Gemini image analysis**.

## Verification

```sh
node --test
```

The suite includes an HTTP integration test with independent browser sessions. It covers both report orders, category and timestamp exclusions, visual similarity, idempotent filing, hidden private proof, persistence, ambiguous claims, wrong answers, concurrent claims and one-time pickup. Provider contract tests exercise the Gemini request, cache, quota fallback and Firestore contention retry with simulated responses. Live credentials are unnecessary for the test suite.

### Local evaluation results

All 22 regression tests passed on the evaluated revision. Backend coverage was 94.68% of lines and 86.45% of branches across the HTTP server and the three modules in `lib/`. Reproduce the measurement with Node 24:

```sh
node --test --experimental-test-coverage --test-coverage-include="lib/*.mjs" --test-coverage-include="server.mjs"
```

The browser suite starts an isolated in-memory desk and drives two separate Edge/Chromium sessions through photo intake, a wrong claim, verification and pickup. It also checks the ambiguous practice replay, keyboard focus, dialog dismissal and narrow-screen reflow. All ten audited screen states had zero axe-core violations under the configured WCAG A/AA and best-practice rule tags. This result covers the exercised screens. Screen-reader usability and live Google credentials require separate validation.

```sh
pnpm install --frozen-lockfile
pnpm run test:browser
```

The browser suite uses installed Microsoft Edge on Windows. On Linux, install Chromium with `pnpm exec playwright-core install --with-deps chromium`, or set `BROWSER_PATH` to a compatible Chromium executable. Browser test dependencies are excluded from the application container.

| Published scoring criterion | Evidence to inspect |
| --- | --- |
| Code quality | HTTP entry point in `server.mjs`, matching and lifecycle in `lib/recovery.mjs`, persistence in `lib/store.mjs`, and model integration in `lib/vision.mjs`. |
| Security | Server-side provider identity, HTTP-only cookies, same-origin checks, upload caps, validated fields, private clue digests, claim authorization and transactional redemption. |
| Efficiency | Client-side photo resizing, bounded model cache, indexed report buckets, single-use reservations and no browser framework download. |
| Testing | Run the unit, HTTP and provider contract tests in `test/`. |
| Accessibility | Labeled controls, skip link, native modal and fieldsets, keyboard navigation, text status feedback and responsive layouts. |
| Alignment | Report, shortlist, notify, verify and recover. The practice case and two-browser live flow use the same matching and claim code. |
| Google services | Cloud Run hosts the HTTP app. Firestore persists case transitions. Vertex AI runs Gemini using the service identity. |

## Deploy to Google Cloud

1. Sign in to [Google Cloud](https://console.cloud.google.com/projectcreate). Select an organizer-provided project or create a dedicated project named **PromptWars Lost and Found**. Copy its **Project ID**. Check [Billing](https://console.cloud.google.com/billing) for an active linked billing account. Cloud usage can incur charges.
2. Open **Activate Cloud Shell** in the console's top bar. When the terminal is ready, select its **More** menu, choose **Upload**, and upload `foundry-source.zip`.
3. Paste the commands below into Cloud Shell. Replace `YOUR_PROJECT_ID` with the actual ID. Use a fresh directory for the first upload. For later revisions, update the source in that directory before running the script again.

```bash
mkdir -p ~/foundry
unzip -o ~/foundry-source.zip -d ~/foundry
cd ~/foundry
node --test
bash deploy.sh YOUR_PROJECT_ID
```

4. The script enables the Google APIs, provisions a Native Firestore database if needed, creates separate build and runtime identities, and deploys a public service named `foundry` in Mumbai. It uses the runtime identity for Vertex and Firestore. No downloaded service-account key is needed. Use a dedicated project where you have permission to enable APIs, create these identities, and deploy a public service. Organization policies may require help from the event administrator.
5. Copy the printed **Cloud Run URL**. Check it signed out. Complete the practice case to test database writes. Upload an ordinary item photo in a new report and check the image-analysis status. If model access is restricted, choose a supported model from your project's Vertex AI Model Garden, then run `GEMINI_MODEL=MODEL_ID bash deploy.sh YOUR_PROJECT_ID`. The source deployment can be rerun after IAM changes propagate.

The default runtime model for Vertex is `gemini-2.5-flash`. For local development you can set a server-side `GEMINI_API_KEY` and optionally `GEMINI_MODEL`. Keep keys in the process environment. Model access and quota depend on the account. [Cloud Run source deployment](https://cloud.google.com/run/docs/deploying-source-code) · [Public access](https://cloud.google.com/run/docs/authenticating/public) · [Vertex global endpoint](https://cloud.google.com/vertex-ai/generative-ai/docs/learn/locations)

## Hackathon submission

- Push the source to a **public GitHub repository**, keep **one branch**, and submit its HTTPS clone URL ending in **.git**. The repository must stay **under 10 MB**. Exclude local data, credentials and the source zip.
- Submit the verified public **Cloud Run URL** and keep it live through the winners announcement.
- Publish a **public LinkedIn post** identifying The Lost & Found Detective, the recovery workflow and the technologies you actually used. Submit the post's permalink.
- Submit while the dashboard shows **ON-GOING**. Read the first evaluation before changing anything. The **latest** scored submission counts, with at most two scored attempts.

Practice photography is generated artwork. The fixture answers are public educational examples and are isolated from real reports. Live verification supports exact normalized clues. Ambiguous wording or weak evidence requires in-person staff judgment. The app provides a hold status for that manual process.
