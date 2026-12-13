# Foundry code quality review

This review covers the local working tree. It makes no claims about the submitted version or the contest scoring system.

## Reproduce the checks

Use Node.js 22.13+ on the 22.x line or Node.js 24+ for ESLint, pnpm 10, and Edge on Windows or a Chromium executable selected with `BROWSER_PATH`.

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run test:coverage
node qa/campus-corpus.mjs
node qa/matching-holdout.mjs
pnpm run test:workflows
```

The local review used Node 22.16.0 and Edge. A separate copy of the working source installed dependencies from the frozen lockfile offline with install scripts disabled. Lint, the Node tests, matching checks, the main browser suite and the judge rehearsal ran there. The full set of 13 browser scripts ran individually during development.

## Follow a recovery

| What to try | What should happen | Check |
| --- | --- | --- |
| File the lost and found calculator reports at `/#tour` | The meter advances through proof and pickup. Restart clears only the practice run. | `qa/guided-tour.mjs`, `qa/tour-frames.mjs` |
| Compare the backpacks at `/#lab` | A distinctive answer allows one pickup. A shared answer holds both claims for review. | `qa/judge-rehearsal.mjs`, `test/recovery.test.mjs` |
| Arrange a pickup and exchange a code across two browsers | Both sides see the return. A spent code cannot complete another pickup. | `qa/pickup-plan.mjs`, `qa/two-person.mjs`, `qa/practice-library.mjs` |
| Recover access or review a disputed return | Access stays scoped to the session or authorized staff role. | `qa/recovery-key.mjs`, `qa/staff-browser.mjs`, `test/staff-review.test.mjs` |
| Simulate an unavailable photo provider or malformed server response | Photo analysis falls back locally and the browser handles invalid responses. | `test/photo-analysis.test.mjs`, `test/browser-client.test.mjs` |
| Navigate by keyboard or use a narrow viewport | Users can follow the recovery flow and read validation errors. | `qa/browser.mjs`, `qa/mobile.mjs`, `qa/layout.mjs` |

## Measurements

| Measure | Earlier local run | Reviewed tree |
| --- | ---: | ---: |
| Passing Node tests | 59 | 69 |
| Backend line coverage | 95.21% | 95.75% |
| Backend branch coverage | 89.18% | 90.99% |
| Backend function coverage | 94.55% | 96.52% |

Coverage includes loaded modules in `lib/**/*.mjs` and `server.mjs`. It excludes browser code and does not establish PostgreSQL behavior. The main browser suite reported no findings in 27 axe scans. Frame sampling at 320, 390 and 1440 pixels found no missing meter, title or photo and no meter replacement. Automated checks cannot establish screen-reader speech quality or first-time usability.

## Maintenance risks

Configured ESLint checks passed with zero warnings. Run the following separate diagnostic to find functions with many execution paths.

```sh
pnpm exec eslint server.mjs lib api public --rule 'complexity: [warn, 10]'
```

In the pre-merge review using ESLint 10.17.0, the comparison starts at an intermediate checkpoint after the initial claim refactor. The maximum cyclomatic complexity fell from 78 to 28. Functions above 30 fell from nine to zero and those above 20 fell from 14 to eight. The count above 10 rose from 32 to 39 as large routines were split. Review those decisions in context before splitting more functions.

Start with browser loading and rendering in `public/app.js`, match visibility in `lib/dashboard-views.mjs`, report creation in `lib/recovery.mjs` and staff authorization in `lib/staff-access.mjs`. Keep regression tests around privacy and role boundaries when changing them.

Live PostgreSQL concurrency, live AI provider responses and hosted CI were outside this local run. See the README for the disposable PostgreSQL harness. Matching fixtures exercise known scenarios and cannot establish accuracy on a campus population.
