# PhaseField

**Voice-first field-sales CRM for FMCG distribution in Jaipur. A rep speaks or types a visit note, Gemini drafts it, a human verifies it, and the manager sees it immediately.**

Built for the Wadhwani Innovation Challenge (WIC). PhaseField is a local, fictional-data MVP. It runs on Bun, TypeScript and SQLite with no runtime dependencies.

## Problem

Field reps visit dozens of small retail outlets. What they learn there (orders, corrections, refusals, payment promises, competitor offers, stock-outs) usually lives in memory, chat messages or free-text notes. Managers see it late, unstructured and hard to trust. Typing structured forms on a phone between visits is slow, so data is skipped.

## Solution

PhaseField lets a rep dictate (or type) a visit note in Hinglish. Gemini turns it into a structured draft in which **every extracted fact is tied to the exact words that support it**. The rep reviews and edits the draft, then confirms once. Only then does anything reach the database. Managers and customer histories update from the same confirmed record.

## What makes it different

- **Evidence-grounded extraction.** Each order, refusal, promise and alert carries a transcript excerpt. Fabricated or ungrounded evidence is rejected. Unknown IDs fail closed.
- **Human-in-the-loop by design.** Nothing is saved until **Confirm & Update**. The server keeps the original AI extraction separate from the human-reviewed final record.
- **Money is never trusted from the client or the model.** The server recalculates every total from database prices.
- **Four ideas kept strictly apart:** outstanding balance, new order, payment promise, and (simulated) receipt. A promise is never treated as a payment.
- **Wrong-customer protection.** Two outlets called "Gupta General Store" exist in different localities. The app never auto-picks between them.
- **Unknown products become demand intelligence**, not fake sales (see below).

## Core functionality

- Rep field desk, manager dashboard and customer timeline (`/rep`, `/manager`, `/customers`) over one shared SQLite snapshot. Manager and customer views refresh automatically (every two seconds while visible).
- Voice recording (up to two minutes), audio upload (8 MB maximum) or typed note.
- Editable review screen: customer, order lines, declined items, payment promises, follow-ups, internal manager alerts, location and visit notes.
- Atomic confirmation with rollback, idempotent retries (one draft id gives one visit), and persistence across page reload and server restart.
- Customer-safe WhatsApp recap for preview and copy. PhaseField never sends messages.

## Architecture and stack

| Layer | Implementation |
| --- | --- |
| Runtime and server | Bun. `server.ts` serves three routes, local assets and a JSON API, and bundles the browser TypeScript in memory. |
| Storage | SQLite through `bun:sqlite` (`database.ts`). Prices are stored as integer paise where manager-set. |
| AI | Gemini, called only from the server (`extraction.ts`). The API key never reaches the browser. |
| Domain logic | `review.ts` (normalisation, IST dates, totals, outlet and product matching), `insight.ts` (manager metrics, action queue, pre-visit briefs), `location.ts` (proximity). |
| UI | Plain TypeScript and CSS: `client.ts`, `review-ui.ts`, `ops-ui.ts`, `voice.ts`, with `style.css`, `voice.css`, `polish.css`. |
| Data | `seed.ts` generates fictional records: 20 stores, 30 SKUs, 5 reps and 40 visits relative to today in Jaipur. |

Dependencies to install: none.

## Gemini integration

- Default model `gemini-3.8-flash`, changeable with `GEMINI_MODEL`.
- **Create live draft** sends one request per attempt. The input contains the note or audio, an IST timestamp, and fictional outlet names, localities, IDs and product labels. The server omits balances, prices, contacts and location readings.
- The response must match a structured schema and is then validated: IDs must exist, evidence must appear in the transcript, contradictory orders are rejected, and a model-guessed outlet is accepted only when the customer's own words identify it uniquely.
- Failures (missing key, quota, timeout, 503, malformed output) show a clear message. The app **never silently substitutes the sample**. After a recoverable error the browser keeps the recording in memory for up to two minutes so the rep can press **Retry same recording**. Nothing is saved on the server.

## Hinglish capture

Notes can mix Hindi and English. The saved sample transcript is Hinglish. Date handling understands examples such as *aaj*, *Friday ko*, *kal*, *parso* and *teen din baad*, resolved in IST. Vague phrases (*jaldi*, *soon*, *next Friday*) stay unresolved until the rep picks a date. See Verification for what has and has not been tested live.

## Human review

The rep sees the heard customer name and locality, product matches with evidence chips, and quantity corrections. For example, "ten cartons" corrected to "eight" shows the superseded 10 and the final 8. Only the final quantity is booked. Explicit refusals (a declined Monaco) are never order lines. Invalid quantities, unsupported units (carton-only), and unresolved products block confirmation with a message beside the field.

## Existing and new outlets

- **Existing outlet:** matched from the customer's own words. An ambiguous name such as Gupta General Store requires choosing the locality.
- **New outlet:** the review screen offers **Register new outlet** (name, area and city required; phone optional but validated). Duplicate phone numbers and normalised name and locality matches are blocked, and related names need explicit review. A new outlet starts with **₹0 opening dues** and **pending verification**. The first visit is linked to it. A balance the customer reports is kept as unverified evidence only and never becomes a ledger figure.

## Unknown products

A product that is not in the catalogue is never invented as an SKU and never booked. It becomes a **product request** linked to the visit, with the original wording, quantity, unit and evidence. A mixed visit books only the known items (8 cartons of Parle-G is ₹7,680) and records the unknown item separately. The customer WhatsApp recap does not mention it.

## Manager review and demand intelligence

The manager screen shows bookings, visits, open promises, overdue items, alerts, an action queue and per-customer pre-visit briefs. Product requests appear as demand. A manager can **map** a request to an existing SKU, **add** a new carton product (price in integer paise), **reject** it, or **classify it as a competitor signal**. Decisions never rewrite the original sale or the original evidence. Manager decisions and outlet verification are **simulated** in this MVP (a confirmation step is required, but there is no manager sign-in).

## Location and privacy

- Location is **optional**, read **once**, only after the rep presses a button. It is never tracked in the background and is not sent to Gemini or included in the WhatsApp text.
- The server classifies the reading against the registered outlet: **near** within 250 m, **outside** beyond it, or **Unknown** when the reading is denied, missing, older than 5 minutes, less accurate than 100 m or on the boundary. The client's own verdict is ignored.
- "Near" means proximity only. It does not prove a meeting took place.
- Sample coordinates are labelled fictional and never counted as device GPS. Raw coordinates stay out of the snapshot and the WhatsApp text. For a new outlet, a reading becomes a reference only after verification.

## Payment promises and receipts

A promise (for example ₹10,000 on a future date) is stored separately and cannot exceed the uncommitted balance. **Simulated receipts** can be recorded against a promise (partial or full). They reduce the outstanding balance and promise remainder exactly once per receipt id. They cannot exceed the promise or the balance. No real payment is processed.

## Run PhaseField

Requires [Bun](https://bun.sh) (tested with 1.4.3). Nothing else to install.

```powershell
bun run start
```

Keep the terminal open. The server binds to `127.0.0.1:3000` (or 3001 if busy; set `PORT` to choose). Stop with Ctrl+C. Restart after TypeScript edits.

| View | URL |
| --- | --- |
| Field desk | http://127.0.0.1:3000/rep |
| Manager | http://127.0.0.1:3000/manager |
| Customers | http://127.0.0.1:3000/customers |

Manual entry and **Replay sample** work with no account and no network.

## Environment configuration

Live drafts need a Gemini key. Create a local `.env` next to `package.json`:

```text
GEMINI_API_KEY=your-key-here
GEMINI_MODEL=gemini-3.8-flash
```

`.env` is ignored by Git. `.env.example` is committed with a blank key. Restart the server after changes. `bun run check:gemini` makes one live request with a fictional note and a temporary in-memory database. **It uses provider quota.**

## Demo walkthrough

1. Open `/rep` as Aarav Sharma and `/manager` in a second window.
2. Open Gupta General Store in **Vaishali Nagar** (SHOP_03). It is distinct from the Mansarovar outlet.
3. Choose **Replay sample** (no API call). Review the evidence chips, the 10 → 8 correction and the declined Monaco. Eight cartons of Parle-G at ₹960 gives ₹7,680.
4. Optionally use **Use sample coordinates (demo)**. Press **Confirm & Update** once.
5. In the manager window, bookings rise by ₹7,680, visits by one and open promises by ₹10,000, without a reload. The customer still owes ₹18,000 on earlier invoices.
6. Record a simulated receipt against the promise and watch the balance fall.
7. Copy the customer-safe WhatsApp draft. Internal alerts, competitors and location are excluded.
8. **Demo data → Reset demo data** restores the original dataset. Reopening the app does not reset it.

### Master-data rehearsal (new outlet and unknown product)

```powershell
bun run master-rehearsal.ts
```

Open http://127.0.0.1:3128/rep and choose **Sample replay (demo)**. This isolated server uses in-memory SQLite and no Gemini connection. All changes vanish on exit.

1. **Aarav** registers **Amber Lane Foods** in Sindhi Camp. The reported ₹3,200 stays unverified and opening dues stay ₹0.
2. **Diya** books 8 cartons of Parle-G (₹7,680) and moves 5 cartons of **Nova Pear** into product requests. Try a manager decision.
3. **Kabir** must choose a Gupta locality. Discard the draft and the visit count is unchanged.

## Sample replay fallback

**Replay sample** loads a saved fictional transcript and draft (Aarav, 20 December 2026) without calling Gemini or playing audio. It is labelled "Sample replay · No API call" on the review screen. Use it if the live service is slow or unavailable. The stored promise date (Friday, 25 December 2026) needs review after that date.

## Verification

| Area | Evidence | Result |
| --- | --- | --- |
| Automated tests | `bun test`, latest local run, 20 Dec 2026, Bun 1.4.3 | **97 passed, 0 failed, 1,011 assertions, 6 files, 1.35 s** |
| Master-data tests | Part of the same run | 20 of 20 passed |
| Test scope | Isolated in-memory or temporary SQLite, local HTTP server, mocked Gemini transport, initial view markup | Not a visual browser test |
| Live Gemini, typed note | `bun run check:gemini`, one run | **PASS** (below) |
| Browser QA (Step 06) | Manual, desktop and 390 × 844, cross-tab refresh, restart, reset, WhatsApp copy | Passed. See [STEP06-AUDIT.md](STEP06-AUDIT.md), a dated record. Its test counts predate the final suite. |
| Live Gemini, audio | One synthesized-speech WAV through the browser | Correct draft after one retry. The first request returned HTTP 503. |

Live typed-note check (fictional Amber Lane Foods note: 8 cartons of Parle-G, 5 cartons of an unlisted product, no balance stated):

```text
PASS gemini-3.8-flash {
  outlet: true,
  known: true,
  unmapped: true,
  orderCount: 2,
  noBalance: true,
}
Elapsed ms 61645
```

The new outlet stayed unmapped, the known SKU matched at 8 cartons, the unlisted product stayed unmapped at 5 cartons, exactly two lines were returned, and no balance was invented. **The 61,645 ms figure is a single observed measurement for one request. It is not an average or a latency guarantee.** Live responses were slow and once unavailable during testing, which is why the sample replay exists.

**Not verified:** a real microphone recording sent to Gemini in one continuous run; Hinglish extraction accuracy measured across many notes; a note that states a balance, live; real device GPS permission flow; forced clipboard denial; assistive-technology testing; deployment.

## Known MVP limitations

- **Localhost demo with no sign-in or role enforcement.** Any local operator can switch reps, view records, simulate receipts or reset data. Keep it off public networks.
- Fictional data only. Do not enter real customer information.
- Manager decisions, outlet verification and receipts are simulations. There is no real payment, UPI reconciliation, ERP link or message sending.
- A client can misreport a location. Proximity is a signal, not proof.
- Carton is the only selling unit. Other reported units are kept as demand.
- Live Gemini latency is high (about a minute in observed runs) and the provider can return errors. Drafts are held in server memory and expire on restart, reset or eviction. Confirmed visits and receipts persist.
- Seed visits have no transcript, so no evidence is shown for them.

## Data safety

Fictional SQLite files live in the ignored `data/` folder. Back it up with Bun stopped before opening a database from older code. Never reset a database to recover unsaved work. After a restart, recreate an expired draft only after checking the customer timeline for a prior confirmation. For isolated QA, set `$env:PHASEFIELD_REHEARSAL='1'` in a separate PowerShell window before starting the server. This opens `data/rehearsal.sqlite`.

## Roadmap (not implemented)

- Authentication, roles and a hosted deployment with per-rep data isolation.
- Real WhatsApp Business delivery with rep approval.
- Payment reconciliation against actual collections.
- Offline capture and sync for weak connectivity.
- Measured Hinglish accuracy benchmark and latency reduction.
- Wider unit support and a manager catalogue workflow.

## Tests

```powershell
bun test
```
