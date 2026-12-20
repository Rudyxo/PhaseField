# PhaseField · Step 06 engineering audit

20 December 2026 · Jaipur, IST · Local fictional demo · Baseline `5b4e4d2`

**Verdict. Step 06 can close for the local hackathon demo.** The reviewed sample, human confirmation, manager refresh, CRM evidence, simulated collections and restart all worked. Live Gemini returned a 503 once and recovered on one deliberate retry. Budget about a minute for a live attempt, with no guarantee of availability. Keep **Sample replay (demo)** visible as an explicitly labelled alternative. Step 07 has not started.

The verified rehearsal runs at [Field desk](http://127.0.0.1:3117/rep), [Manager](http://127.0.0.1:3117/manager) and [Customers](http://127.0.0.1:3117/customers) while the rehearsal terminal remains open. The original demo database was left alone. Rehearsal was restored to the clean seed after verification.

## A. Recovered state

- Inspected the WIC root, README, package scripts, sources, tests, local logs, [Notion handover](https://app.notion.com/p/43ca391344f8818998a6cd6d16f65ca3?pvs=204) and supplied recovery instructions. No separate guidebook or problem statement was present in the project root.
- Local `main` at `5b4e4d2`. Earlier checkpoints were `1effbff` for UI polish, `98914bf` for review and confirmation, and `8801c21` for the foundation. The last checkpoint included missing sources from multiple steps. There was no separate Step 04 commit.
- Recovered the existing Bun, TypeScript and SQLite app, Gemini recording and extraction, editable evidence review, atomic confirmation, manager queue, pre-visit briefs, timelines, receipts, one-shot proximity checks, responsive styles and tests. Preserved the architecture and design.
- Before edits, `git diff --stat` was empty and `git diff --check` passed. The three untracked files were `check-gemini.ts`, `step6.test.ts` and `test-results.txt`. Archived HEAD and copied these files to temporary local storage before editing. The UTF-16 test output was historical, with 56 passes and three failures. It remains on disk and is now ignored. The generated `test-run.log` was already ignored.
- Actual baseline from `bun test` was **65 passed, 0 failed, 774 assertions across five files**, 1.351 s. The six recovered Step 06 tests were present. The simultaneous HTTP test already launched two requests through `Promise.all`. The original restart test only reopened the database in the same process.
- Final changes to tracked files cover `.gitignore`, `README.md`, `client.ts`, `database.ts`, `extraction.ts`, `insight.ts`, `location.ts`, `ops-ui.ts`, `review-ui.ts`, `review.test.ts`, `review.ts`, `server.ts`, `voice.test.ts` and `voice.ts`. Untracked project files for the next checkpoint are `check-gemini.ts`, `step6.test.ts` and `STEP06-AUDIT.md`. Nothing was staged, committed, pushed or deployed.

## B. Defects and verification

| Severity | Root cause and fix | Files | Regression evidence |
| --- | --- | --- | --- |
| P0 | Generic service failure hid the provider status. Report the actual upstream HTTP status, distinguish safe network codes, and log request duration without logging notes, audio or keys. | extraction.ts, server.ts, check-gemini.ts | Live 503 surfaced in the browser. Mocked status, network and malformed output paths were inspected. HTTP status tests passed. |
| P0 | A known but unrelated outlet ID could pass if the guessed ID had a unique name. Require a unique match in the customer excerpt before preselecting. Show the full heard phrase and locality. Prevent retrying the same confirmation against a different customer or rep. | extraction.ts, review-ui.ts, database.ts | Automated conflicting, ambiguous, correct locality and cross-owner cases passed. Both outlet cards were selected manually in the browser. |
| P0 | Removing a refusal from the submitted list could allow it to become an order line. Enforce the immutable original refusals as well as the reviewed list, including unqualified product names. | database.ts, review.ts, review-ui.ts | Removed-refusal, invalid SKU, conflicting-line and duplicate sample tests passed. Monaco stayed outside the order. |
| P0 | A reset during inference could issue a draft for a different dataset. Bind drafts to the originating revision and check the revision when inference completes. Different promises cannot reuse one receipt ID. | server.ts, database.ts | Concurrent confirmation and receipt tests, reset during mocked inference, rollback and two-process restart all passed. |
| P1 | Audio was discarded immediately on every failure. Keep the clip only in tab memory for up to two minutes after a recoverable failure. Retry requires a click. Release on expiry, close, discard or success. | voice.ts, voice.test.ts | Real 503 then success with the same recording. Simulated double click, identical bytes, expiry, discard and MediaRecorder cleanup passed. |
| P1 | Fulfilled promises were still counted or labelled as unpaid on some screens. A focused visit duplicated receipt controls. Use remaining paise for the balance and show each promise once. The manual form no longer silently records a visit as someone else. | review-ui.ts, client.ts, ops-ui.ts, database.ts, review.ts | Browser showed ₹15,000 then ₹8,000 due. The restarted rep view said fulfilled. The focused CRM had one payment section. Automated settlement and exclusion checks passed. |
| P1 | The queue and brief kept payment reminders after settlement. Close a payment-only reminder when one promise on the same visit, shop and date is fully settled. Preserve the historical reminder. Ambiguous or mixed-purpose tasks remain open. | insight.ts, ops-ui.ts | Real browser follow-up count fell from 1 to 0 after the second receipt. Automated mixed-purpose and multiple-promise cases passed. |
| P1 | Unknown visits were shown as 0% near. Rounding distance before classification could cross the radius. A late location callback could override Skip. Use full precision, invalidate stale callbacks and show “No location data” without classified device readings. | location.ts, client.ts, ops-ui.ts, review-ui.ts | Boundary, permission-denial simulation and sample isolation tests passed. Browser showed 10 unknown and 1 sample separately. Late permission callback was source-reviewed. |
| P1 | Filter scope was unclear, and open dialogs could look current after external writes. Label current obligations separately, filter the market panel, display newer-data notice and preserve the open form. Count only assigned stops for route progress. | client.ts | Browser checked three periods, a live update without reload and an open manager dialog during a receipt. Period arithmetic was tested against raw rows. |
| P1 | Some relative dates could be used without relevant context. Require local date evidence, support clear future kal/parso, teen din baad and explicit Indian dates, and leave ambiguous phrases unresolved. | extraction.ts, review.ts | Date regressions and IST midnight passed. Friday resolved to 25 December 2026 in the sample. |
| P1 | Long internal alerts were single-line fields. The correction label could stay at the AI value after edits. Evidence with differing punctuation could lose highlighting. Separate preview from editing and allow the mobile grid to shrink and wrap. | review-ui.ts, review.ts | Browser verified highlighted original and final phrases, quantity zero disabled confirmation, 390 × 844 review and copy of edited text. Normalized-excerpt test passed. |

### Independent check of the three changed assertions

The seed contains eight visits with a payment promise, 40 with a next action, and six with a market signal. The additive backfill mirrors each source visit only once. Tests now compare the source visit IDs to those structured rows. A sample confirmation adds one extraction, one payment promise, one follow-up and two alerts. Structured totals become 9, 41 and 8. Late rollback preserves the complete pre-confirmation snapshot, including the original 8, 40 and 6, with zero rows for the failed visit. Retrying writes one complete set including one location row. Forty seeds have no reading. Adding a denied reading yields 41 unknown visits out of 41. The previous expectation corrections are legitimate.

## C. Verification matrix

The final `bun test` run passed **77 tests with 891 assertions and zero failures**. Tests use isolated databases. Real provider and browser checks below were separate.

| Scenario | Verification method | Actual result | Status |
| --- | --- | --- | --- |
| Start and route availability | `bun run dev` in isolated mode, HTTP and laptop browser | /rep, /manager and /customers all served HTTP 200. Seed 20 stores, 30 SKUs, 5 reps, 40 visits. | PASS |
| Provider authentication and typed extraction | User-run diagnostic output | Catalog 205 ms. HTTP 200 in 48,246 ms for extraction. Correct Gupta, eight cartons, Monaco declined. | PASS |
| First audio request | Browser upload of fictional synthetic speech to the laptop server | Gemini HTTP 503, no write, explicit retry available. | FAIL |
| Retry same audio | Browser, one deliberate retry | Live Gemini audio draft matched SHOP_03 and SKU_01 × 8. Unspecified Monaco pack stayed unresolved and declined. | PASS |
| Physical microphone | User on laptop | User confirmed recording and audible playback. | PASS |
| Actual hardware recording sent to Gemini | Separate from the uploaded WAV test | No request with a private microphone recording. | NOT RUN |
| Browser audio controls and errors | Simulated MediaRecorder and mocked provider | Stream stopped, blob released, permission errors, timeout, quota, malformed response, failed submission recovery and no silent fallback. | PASS |
| Live Gemini from the restricted command environment | Local diagnostic | DNS ENOTFOUND before the catalog. The laptop could reach Gemini. | BLOCKED |
| Bare and conflicting Gupta names | Automated validation and store tests, manual branch choice on sample | Bare Gupta stayed unresolved. Manual selection preserved the visiting rep. Mansarovar showed ₹4,200 available and blocked ₹10,000. | PASS |
| Review and transcript evidence | Desktop and mobile browser | Both 10 and 8 chips highlighted their real excerpts. Zero disabled Confirm. ₹960 × 8 gave ₹7,680. | PASS |
| Refusal, missing store, unknown SKU, units, quantity, no order | Automated DB and review tests | Invalid lines blocked. No-order visit saved with zero booked value. Client prices ignored. | PASS |
| Draft isolation and double save | Browser and overlapping HTTP tests | Metrics unchanged before Confirm. One visit after confirmation. Two requests for one ID gave one fresh and one replay. Competing promises could not exceed the balance. | PASS |
| Atomicity and evidence | Late injected failure, snapshot equality, retry | Full rollback, safe retry, server original and reviewed final retained separately. | PASS |
| Cross-tab manager and customer data | Three browser tabs without manual refresh | ₹52,775 to ₹60,455 booked, 10 to 11 visits and distinct outlets, ₹37,000 to ₹47,000 open promises, overdue ₹13,000 unchanged, alerts 6 to 8. | PASS |
| Today, seven days, thirty days | Browser on the clean seed plus row-level tests | ₹52,775 / 10 visits, ₹1,55,925 / 30, ₹1,96,490 / 40. Current obligations remained separate. | PASS |
| Simulated receipt flow | Browser plus five overlapping HTTP submissions using one ID | ₹3,000 then ₹7,000 fulfilled ₹10,000. Outstanding ₹18,000 → ₹15,000 → ₹8,000. Booked order unchanged. One deduction per ID. | PASS |
| Repeat sample | Browser and server rejection tests | Another ₹10,000 promise blocked with ₹8,000 available. | PASS |
| CRM links and privacy | Manager alert opened SHOP_03 visit, manual inspection and tests | Correct visiting rep, transcript, decline, alerts and corrections. SHOP_05 remained at ₹9,200 due. Seeded records had no invented evidence. | PASS |
| Editable WhatsApp recap | Browser edit, preview, Copy and clipboard comparison | Exact edited text copied. No sender. Excluded internal notes, competitor, stock-out, GPS and refused items. | PASS |
| Clipboard denied | Source inspection | Manual fallback is present. Clipboard denial was not forced. | NOT RUN |
| GPS | Synthetic readings in tests and sample button in browser | Accuracy, freshness, boundary, denied and missing readings handled. Sample kept separate. | PASS |
| Actual device GPS permission | Device | No real coordinates collected during QA. | NOT RUN |
| UI and polling | Desktop and 390 × 844 browser | No horizontal overflow on the checked views. Sticky confirmation usable. Open manager dialog showed newer-data notice. | PASS |
| Reload and restart | Laptop server restarted by user, browser checked again, separate two-process automated test | 41 visits, ₹60,455 booked, ₹10,000 receipts, evidence and fulfilled status persisted. Stale unsaved draft expired. | PASS |
| Rehearsal reset | Browser cancellation then explicit reset, HTTP stale operations, DB integrity check | Cancel preserved data. Confirm restored the clean seed across tabs. Stale drafts and receipt actions rejected. Equivalent ignored rehearsal backup retained. | PASS |
| Sensitive paths and Git checks | HTTP tests, ignore checks, targeted pattern scan, `git diff --check` | Sensitive paths returned 404. No matched credentials or sensitive candidate filenames. Whitespace check passed. | PASS |
| Deployment, authentication and fresh clone | Outside this audit | No deployment or Git changes to history. Fresh-clone verification remains pending. | NOT RUN |

## D. Gemini diagnosis

One laptop extraction used `gemini-3.8-flash` with the current structured schema, and took 48,452 ms overall including the 205 ms catalog check. The isolated browser test submitted a 425,522-byte speech-synthesized WAV as `audio/wav`. The initial request returned HTTP 503 within the first 23 seconds of observation. On retry the UI still showed processing at 54 seconds and the live result was visible by 67.636 seconds. These are observation bounds, not an exact provider latency. No automatic retry or sample substitution occurred. The temporary WAV was removed.

The earlier generic failure cannot be reconstructed with certainty because the old error path dropped the upstream status. The observed 503 establishes intermittent provider failure during this audit. It does not establish the cause of every earlier failure. The separate command sandbox DNS failure occurred before any provider response. Neither is evidence of a bad key. No additional provider was added.

## E. Backlog reconciliation

| Item | Status | Disposition |
| --- | --- | --- |
| R01 | Verified and resolved | Browser sample, evidence, refusal, validation, confirmation, edit and copy. |
| R02 | Verified and resolved | Explicit outlet evidence required for preselection. Ambiguous and conflicting IDs tested. |
| R03 | Verified and resolved | Live typed diagnostic and live WAV extraction after one retry. Physical recording checked separately. |
| R04 | Verified and resolved | Structured children, immutable extraction, authoritative prices, rollback and concurrent retries. |
| R05 | Verified and resolved | Manager and CRM consumed the same records. Multiple commitments and no-order cases tested. |
| R06 | Deferred improvement | Local persistence and secret exclusions checked. Deployment, production authorization and hosting were excluded. |
| R07 | Verified and resolved | Conservative IST handling for the requested examples. Bare kal, parso, jaldi and next Friday require clarification. |
| R08 | Blocked by external dependency | Latency measured. Timer and retry available. Provider response time cannot be guaranteed. |
| R09 | Verified and resolved | Unsaved drafts expire after restart, reset or eviction from the 50-entry registry. Confirmed retries survive restart. |
| R10 | Verified and resolved | Manual form keeps assigned-store and whole-rupee scope. Wrong-rep attribution blocked. Reviewed notes allow another locality. |
| R11 | Verified and resolved | Carton aliases only. No implicit peti, kg or pack conversion. |
| R12 | Deferred improvement | Corrected outdated operating and privacy statements only. Full architecture and submission documentation remain Step 07 work. |
| R13 | Verified and resolved | Responsive checks, evidence, focusable controls and actual clipboard success. Forced clipboard denial remains untested. |
| R14 | Verified and resolved | Repeated sample cannot overcommit. |
| R15 | Verified and resolved | Wider review controls, wrapping alert textareas and tested sticky footer. |
| R16 | Verified and resolved | Seed expectations justified and strengthened with source-ID and full rollback checks. |
| R17 | Verified and resolved | Full suite, real tabs, reloading, restart and isolated reset. |
| R18 | Verified and resolved | 250 m radius, 5 min freshness, 100 m accuracy, 60 s future skew, full-precision decision and stale-dialog notice. |
| R19 | Blocked by external dependency | Sanitized error now visible. One real 503 recovered. Provider uptime remains external. |
| R20 | Verified and resolved | Explicit retry/discard, release after successful extraction and two-minute expiry. |

| Additional item | Status | Disposition |
| --- | --- | --- |
| Settled payment follow-up | Verified and resolved | Linked payment-only reminders leave the open list. Independent work stays visible. |
| Zero-percent GPS implication | Verified and resolved | No location data label for unclassified visits. |
| Mobile alert clipping | Verified and resolved | Multiline controls, mobile field sizing checked. |
| Filter scope | Verified and resolved | Current obligations labelled separately from historical activity. |
| Duplicate WhatsApp preview | Verified and resolved | Preview can be expanded separately. |
| Queue density and repeated disclaimers | Deferred improvement | No redesign during the freeze. |
| Repository cleanup and secret scanning | Deferred improvement | Targeted scan clean. Full history scan and repository cleanup remain Step 08 work. |
| Clean clone | Not yet tested | The diagnostic and Step 06 tests remain untracked pending a checkpoint. |

## F. Remaining blockers and limits

**Local demo.** No unresolved P0 application defect was observed in the exercised paths. A live-only presentation remains vulnerable to provider downtime and latency. Use the clearly labelled sample if the service is unavailable. The stored example is anchored to 20 December 2026. After 25 December its promise date will need human review.

**Production.** Local origin checks, a static file allowlist and SQLite transactions do not implement identity verification. Anyone with access to the demo can choose a rep, view evidence, simulate receipts and reset the dataset. A client can also misrepresent a GPS reading. Proximity does not prove a meeting. Use fictional data only. Real customer data, public hosting and unattended messaging are outside this build.

**Optional verification.** Hardware mic to Gemini in one continuous run, denied clipboard access, real GPS permission behavior, assistive technology testing, a clean clone and a complete history scan remain unverified.

## G. Git checkpoint

Recommend a local checkpoint after reviewing the diff and explicitly including the three untracked source/report files. Suggested subject is `Verify PhaseField review, audio recovery, settlement and restart safety`. Keep logs, local configuration, WAVs and SQLite databases out of Git. The current HEAD is unchanged. No push, deployment, rebase or squash was performed.

## H. Decision

Step 06 is ready to close for the local demo. Step 07 can begin separately. No next-stage work was started.

## I. Addendum · live typed-note validation (20 December 2026)

The project owner ran `bun run check:gemini` once on the laptop. Result: `PASS gemini-3.8-flash` with outlet, known SKU, unmapped product and no-balance checks all true and two order lines. Elapsed 61,645 ms for that single request. This is one observation, not an average or a guarantee. It covers one typed fictional note only; microphone audio for this scenario and a note that states a balance remain unvalidated live. The call was not repeated. This supersedes the earlier BLOCKED command-environment diagnostic for the typed path.
