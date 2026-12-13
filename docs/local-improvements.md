# Local improvements · December 13

The experimental checkout uses a separate local store. No hosted settings or existing records were migrated. Historical screenshots and audit reports describe earlier builds.

## Report access

After filing a report, open **My reports → Manage report access → Create recovery key**. Save the key privately. It grants access to the whole casebook, including pending pickup codes. Never give it to a finder. Use a pickup code for the handoff.

In an empty browser profile on the same server, open **My reports → Manage report access**, paste the key and select **Restore reports**. The other browser loses server access. Content already displayed on a screen can remain visible until refreshed. Generate a fresh key after restoring.

Sessions renew on use at most once per day and expire after 30 days. The key is random, single-use and valid for 90 days. The database stores its digest. Generating a key invalidates the previous one. Losing both the cookie and the key leaves no self-service way back. This mechanism does not establish an institutional identity.

## Retention

The experimental values below are engineering defaults for testing. A campus would need to approve its own retention schedule. Automatic retirement is off by default. The new preview uses a fresh JSON file with automatic retirement enabled. Running the standalone server with `FOUNDRY_RETENTION=enabled` schedules a pass at start and daily thereafter. Use only on a store where that policy is intended.

- Expired network and session counters, photo receipts, recovery keys and practice rooms are removed on the next pass.
- Practice snapshots age out after 30 days from the last saved action. Pair snapshots use 45 minutes. Room access expires after 45 minutes from creation.
- Reports from inactive accounts become eligible after 90 days. A current recovery key or recent session protects its owner's records. Reserved reports, claims awaiting review and incomplete historical returns without reliable timestamps are protected. Old linked matches retire with reports. Review audit records and legacy revocation tombstones are preserved.
- `retireInactive(store)` returns counts by collection without deleting records. Actual removal requires `apply: true`. The scheduled path is for long-running servers. A serverless deployment would need a scheduled job. Maintenance scans collections, so measure the job with representative data before scheduling it for a large campus. Firestore was not tested against a hosted instance.

## History and request limits

The live HTTP desk returns at most 40 reports and 40 matches per response, with scoped totals, latest return and page information. Use `X-Foundry-Page: reports:1` or `X-Foundry-Page: matches:1` for the second page. Pages are zero-based. A page change also changes the ETag. The internal matcher still considers all eligible competitors. PostgreSQL bounds the page in SQL. JSON and Firestore use the in-process fallback. Exact totals and deep offsets still involve work proportional to the relevant history. The alert badge uses the total across pages. Individual notification details depend on the currently fetched match page.

The campus summary is reused until the shared activity revision changes. Reapply the idempotent schema in an appropriately configured environment to use the new index. This checkout ran it against a disposable local database only.

The application enforces 45 POST attempts per 60-second window at both session and connection-address level across instances sharing one transactional database. The in-process prefilter remains. The connection address is taken from the socket. Users behind a common proxy or campus NAT can share a limit. Configure a trusted ingress policy before a public rollout. Separate JSON files are independent stores.

## Verification

- `node --test` covers the backend, including rotating and expiring keys, concurrent redemption, protected pending claims and cleanup dry runs.
- `node qa/recovery-key.mjs` checks keyboard and mobile recovery, revocation, replay and two axe scans.
- `node qa/desk-preview.mjs` checks the interactive photograph and filters at 320, 390, 768 and 1440 pixels.
- `node qa/dashboard-benchmark.mjs` checks 100 matches across three pages and conditional reads. The 100-match response dropped from 55,602 bytes to 22,773 bytes for the first page. Each unchanged desk request now reads session validity and the revision.
- `qa/postgres.mjs` uses a disposable loopback PostgreSQL database. It checked the last page of 10,000 reports, shared limits, recovery across processes, maintenance and concurrent pickup.
- The browser, mobile, activity, layout, practice library, judge rehearsal, guided tour and two-person checks run separately. Browser screenshots do not measure unaided human comprehension.

[Desktop inspection](screenshots/inspection-1440.png) · [Phone inspection](screenshots/inspection-390.png)
