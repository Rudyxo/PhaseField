# PhaseField

**A voice-first field-sales CRM for FMCG distribution in Jaipur. A sales rep speaks or types a visit note in Hindi, English or Hinglish. Gemini drafts a structured record, a human verifies every field, and the manager sees the confirmed result straight away.**

Built for the Wadhwani Innovation Challenge (WIC). PhaseField is a local MVP that uses **fictional data only**. It is written in TypeScript and runs on Bun with SQLite, with no packages to install.

## Table of contents

- [Overview](#overview)
- [Problem statement](#problem-statement)
- [Our solution](#our-solution)
- [Key innovations](#key-innovations)
- [Core features](#core-features)
- [Quick start](#quick-start)
- [Technology stack](#technology-stack)
- [System architecture and data flow](#system-architecture-and-data-flow)
- [Detailed installation guide](#detailed-installation-guide)
- [Gemini API configuration](#gemini-api-configuration)
- [Demonstration walkthrough](#demonstration-walkthrough)
- [Testing and validation](#testing-and-validation)
- [Troubleshooting](#troubleshooting)
- [Security and privacy](#security-and-privacy)
- [Known MVP limitations](#known-mvp-limitations)
- [Future roadmap](#future-roadmap)

## Overview

PhaseField has three screens that share one database:

| Screen | Who uses it | Purpose |
| --- | --- | --- |
| **Field desk** (`/rep`) | Sales representative | Log a visit by voice, upload, typing or sample replay. Review and confirm. |
| **Manager** (`/manager`) | Sales manager | Bookings, visits, payment promises, alerts, action queue, product requests. |
| **Customers** (`/customers`) | Anyone | Search outlets and open each customer's visit history with evidence. |

Two ways to run it: **Demo Mode** (no account, no key, no cost) and **Live AI Mode** (needs a Gemini API key). Judges should start with Demo Mode.

## Problem statement

Field reps visit many small retail outlets a day. What they learn (orders, quantity corrections, refusals, payment promises, competitor offers, stock-outs) usually stays in memory, chat messages or free-text notes. Managers see it late, unstructured and hard to trust. Typing structured forms on a phone between visits is slow, so details get skipped. A wrong customer, a wrong quantity or a promise mistaken for a payment then goes unnoticed.

## Our solution

A rep dictates or types the note. Gemini turns it into a structured draft in which **every extracted fact points to the words that support it**. The rep reviews, edits and confirms once. Only then is anything saved. Managers and customer timelines read the same confirmed record, so they update at the same time.

## Key innovations

- **Evidence-grounded extraction.** Orders, refusals, promises and alerts each carry a transcript excerpt. Invented evidence and unknown IDs are rejected.
- **Human-in-the-loop by design.** Nothing reaches the database before **Confirm & Update**. The server stores the original AI extraction separately from the human-reviewed final record.
- **The server owns the money.** Totals are recalculated from database prices. Client or model figures are ignored.
- **Four ideas kept apart:** outstanding balance, new order, payment promise and simulated receipt. A promise is never treated as a payment.
- **Wrong-customer protection.** Two outlets are called Gupta General Store, in Vaishali Nagar and Mansarovar. The app never guesses between them.
- **Unknown products become demand intelligence.** They are recorded as product requests and are never booked as invented SKUs.
- **Honest fallbacks.** If live AI fails, the app says so. It never silently swaps in a sample.

## Core features

- Voice recording (up to 2 minutes), audio upload (up to 8 MB), typed notes, and a labelled sample replay.
- Editable review screen: customer, order lines, declined items, payment promises, follow-ups, internal manager alerts, optional location and notes.
- Correction handling: "ten cartons" changed to "eight" shows the superseded 10 and books only 8.
- Existing-outlet matching, plus **new outlet registration** with duplicate checks.
- **Unknown product requests**, with manager actions to map, add, reject or mark as a competitor signal.
- Atomic confirmation with rollback, safe retries (one draft gives one visit), and data that survives reload and restart.
- Payment promises and **simulated** receipts (partial or full).
- Optional one-time location check against the registered outlet (proximity only).
- Customer-safe WhatsApp recap for preview and copy. PhaseField never sends messages.
- Manager and customer views refresh automatically, about every two seconds while the page is visible.

## Quick start

**Fastest path (Demo Mode, no API key).** You need [Git](https://git-scm.com/downloads) and [Bun](https://bun.sh/docs/installation). Full steps for each system are in the [installation guide](#detailed-installation-guide).

```bash
git clone https://github.com/Rudyxo/PhaseField.git
cd PhaseField
bun run start
```

Then open <http://127.0.0.1:3000/rep>, choose **Sample replay (demo)**, review the draft and press **Confirm & Update**. Open <http://127.0.0.1:3000/manager> in a second window to watch it update. Stop with `Ctrl+C`.

## Technology stack

| Layer | Implementation |
| --- | --- |
| Runtime and web server | [Bun](https://bun.sh) 1.4.3 (tested). `server.ts` serves three routes, static assets and a JSON API, and builds the browser bundle in memory. |
| Language | TypeScript on the server and in the browser. Plain CSS. No UI framework. |
| Database | SQLite through Bun's built-in `bun:sqlite` (`database.ts`). |
| AI | Google Gemini, called **only from the server** (`extraction.ts`). Default model `gemini-3.8-flash`. |
| Domain logic | `review.ts` (normalisation, IST dates, totals, matching), `insight.ts` (manager metrics, action queue, briefs), `location.ts` (proximity). |
| Interface | `client.ts`, `review-ui.ts`, `ops-ui.ts`, `voice.ts`, with `style.css`, `voice.css`, `polish.css`. |
| Seed data | `seed.ts`: 20 fictional stores, 30 products, 5 reps and 40 visits, generated relative to today in Jaipur. |
| Tests | `bun test`. Test files: `phasefield.test.ts`, `review.test.ts`, `step4.test.ts`, `step6.test.ts`, `voice.test.ts`, `master-data.test.ts`. |

`package.json` lists **no dependencies**, so there is nothing to download beyond Bun itself.

## System architecture and data flow

```mermaid
flowchart LR
  A[Rep: voice, upload, typed note or sample] --> B[Bun server]
  B -->|live mode only| C[Gemini API]
  C --> B
  B --> D[Validation: IDs, evidence, quantities, dates]
  D --> E[Draft held in server memory]
  E --> F[Rep reviews and edits in the browser]
  F -->|Confirm and Update| G[Atomic SQLite transaction]
  G --> H[Shared snapshot]
  H --> I[Manager screen]
  H --> J[Customer timeline]
```

1. The browser sends the note or audio to the local server. The API key never reaches the browser.
2. In live mode, the server sends Gemini the note or audio, an IST timestamp, and fictional outlet names, localities, IDs and product labels. Balances, prices, contacts and location readings are not sent.
3. The reply must fit a strict structure. The server then checks IDs, evidence text, quantities, units and dates. Anything that fails is rejected or left unresolved.
4. The checked draft stays in server memory. **It is not saved.**
5. The rep edits and confirms. The server re-validates everything, recalculates money and writes the visit, lines, promises, follow-ups, alerts and evidence in **one transaction**. A failure rolls everything back.
6. Manager and customer screens read the same snapshot.

## Detailed installation guide

### Step 1. Open a terminal

- **Windows:** press the Windows key, type `PowerShell` and press Enter.
- **macOS:** press `Cmd + Space`, type `Terminal` and press Enter.
- **Linux:** press `Ctrl + Alt + T`, or open "Terminal" from your applications menu.

### Step 2. Install Git

Download Git from the official page: <https://git-scm.com/downloads>. Run the installer and accept the defaults. **Close and reopen your terminal.** Then check it:

```bash
git --version
```

You should see a version number such as `git version 2.x.x`. (If you prefer not to use Git, use the ZIP option in Step 4.)

### Step 3. Install Bun

Official instructions: <https://bun.sh/docs/installation>.

| System | Command |
| --- | --- |
| Windows (PowerShell) | `powershell -c "irm bun.sh/install.ps1 \| iex"` |
| macOS and Linux | `curl -fsSL https://bun.sh/install \| bash` |

**Close and reopen your terminal**, then check:

```bash
bun --version
```

PhaseField was tested with Bun 1.4.3. A newer version should work, but only 1.4.3 has been tested.

### Step 4. Download PhaseField

**Option 1: Git (recommended).** Choose a folder, then run:

```bash
git clone https://github.com/Rudyxo/PhaseField.git
cd PhaseField
```

**Option 2: ZIP file.** Open <https://github.com/Rudyxo/PhaseField>, choose the green **Code** button, then **Download ZIP**. Extract it. Open a terminal in the extracted folder (the one that contains `package.json`). On Windows you can type `cd ` followed by a space, drag the folder into the terminal, and press Enter. The folder is usually named `PhaseField-main`.

Confirm you are in the right place. This should list `package.json`:

```bash
ls            # macOS and Linux
dir           # Windows
```

### Step 5. Install dependencies (usually not needed)

`package.json` has no dependencies, so **you can skip this step**. Running `bun install` is harmless but not required.

### Step 6. Start PhaseField

```bash
bun run start
```

Keep this terminal open. The server runs only on your own computer (`127.0.0.1`). The terminal prints the three addresses it is using.

| Screen | URL |
| --- | --- |
| Field desk (representative) | <http://127.0.0.1:3000/rep> |
| Manager dashboard | <http://127.0.0.1:3000/manager> |
| Customers | <http://127.0.0.1:3000/customers> |

If port 3000 is busy, PhaseField tries 3001 and prints the address. Use the address it prints.

### Step 7. Stop and restart

- **Stop:** click the terminal and press `Ctrl + C`.
- **Restart:** run `bun run start` again from the project folder. Confirmed visits and receipts are kept in `data/demo.sqlite`. Unconfirmed drafts are lost on restart.
- After editing a TypeScript file or `.env`, stop and start again so the changes load.

## Two ways to use PhaseField

### Option A: Demo Mode (recommended for judges)

No Gemini key, no internet needed after setup, and no API quota used.

1. Start the app: `bun run start`.
2. Open the field desk: <http://127.0.0.1:3000/rep>. Pick a representative (for example Aarav Sharma).
3. Choose **Sample replay (demo)**. The review screen is labelled **Sample replay · No API call**. It is a stored fictional visit, not a live recording.
4. Review, then press **Confirm & Update**.
5. Open the manager dashboard in a second window: <http://127.0.0.1:3000/manager>. Open the customer screen: <http://127.0.0.1:3000/customers>.
6. Follow the [demonstration walkthrough](#demonstration-walkthrough).

### Option B: Live AI Mode

Needs a Gemini API key and an internet connection. Set it up in [Gemini API configuration](#gemini-api-configuration). Then, on the field desk, use the large microphone button (record), **Upload audio** or **Type note**, and press **Create live draft**. Each attempt makes one Gemini request.

## Gemini API configuration

Only needed for Live AI Mode. Skip this section for Demo Mode.

### 1. Get an API key

1. Open Google AI Studio's key page: <https://aistudio.google.com/api-keys>.
2. Sign in with a Google account.
3. If asked, create or choose a project.
4. Create a new API key and **copy it immediately**. Treat it like a password.

Availability, free usage limits, quotas and billing depend on **your** account, project and the model you choose. Google can change them. Nothing here promises free or unlimited use. Check your own limits in Google AI Studio.

### 2. What the `.env` file is

A `.env` file is a plain text file of settings that stay on your computer. PhaseField reads your key from it so the key is never written into the code. It must be in the **project root, next to `package.json`**, and must be named exactly `.env` (not `.env.txt`).

### 3. Create it

If you already have a configured `.env`, **do not overwrite it**. The commands below only copy the template when `.env` is missing.

**Windows PowerShell**

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

In Notepad, if you use **Save As**, choose "All files" so it is not saved as `.env.txt`.

**macOS and Linux**

```bash
[ -f .env ] || cp .env.example .env
nano .env
```

(In nano: edit, press `Ctrl + O`, Enter to save, then `Ctrl + X` to exit.)

### 4. Fill it in

The template (`.env.example`) contains a blank key and the default model. Make your file look like this:

```env
GEMINI_API_KEY=YOUR_API_KEY_HERE
GEMINI_MODEL=gemini-3.8-flash
```

- Replace `YOUR_API_KEY_HERE` with your own key. No quotes, no spaces.
- Do not share the key, paste it into chat, screenshots or issues, or commit it.
- `.env` is listed in `.gitignore`, so Git ignores it. **Never force-add it to GitHub.** `.env.example` is the safe public template and must keep a blank key.
- The model must be available to your account. If it is not, change `GEMINI_MODEL` to one that is.
- **Restart the server** after any change to `.env`.

### 5. Optional: check the key

```bash
bun run check:gemini
```

This sends **one live request** with a fictional note and a temporary in-memory database. **It consumes provider quota** and may take about a minute. It makes no changes to your demo data. Run it only if you want to confirm your setup.

## Demonstration walkthrough

Steps marked **(Live)** need Live AI Mode. All others work in Demo Mode.

### 1. Representative dashboard

Open <http://127.0.0.1:3000/rep>. Choose a representative, filter outlets, inspect the catalogue and today's route. Open <http://127.0.0.1:3000/manager> in a second window and keep both visible.

### 2. Sample replay, ambiguous outlet, correction and refusal

1. Choose **Sample replay (demo)**. It loads a saved fictional visit for Aarav on 20 December 2026. No AI call is made.
2. **Outlet.** Two stores are named Gupta General Store: **Vaishali Nagar (SHOP_03)** and **Mansarovar (SHOP_05)**. The review shows both as cards. Check that Vaishali Nagar is selected. The app never auto-picks between them.
3. **Quantity correction.** Parle-G ₹10 shows a superseded **10** and a final **8 cartons**. Open the evidence chips to see the exact words. Only 8 is booked: 8 × ₹960 = **₹7,680**.
4. **Declined product.** Monaco ₹10 appears under **Declined · not ordered**. It is not an order line.
5. **Payment promise.** A ₹10,000 UPI promise from Manish ji on Friday 25 December 2026 is shown as **promised, not received**. The customer's earlier balance of ₹18,000 is unchanged by this visit.

### 3. Location proximity (optional)

In the **Visit location** section choose **Use sample coordinates (demo)** (fictional, labelled as sample), **Use my device location** (browser asks permission, read once) or **Skip location**. The server compares the reading with the outlet: near within 250 m, outside beyond it, or Unknown if the reading is missing, denied, older than 5 minutes or less accurate than 100 m. Nearness does not prove a meeting took place.

### 4. Human confirmation

Edit anything you like, then press **Confirm & Update** once. The success screen shows the new order, the promise, the unchanged outstanding balance and a **WhatsApp draft**.

### 5. WhatsApp draft

The draft is customer-safe. It contains the order, total and promise. It does **not** contain competitor notes, stock-outs, internal remarks, location or declined items. You can edit it and press **Copy message**. PhaseField never sends it.

### 6. Manager dashboard update

In the manager window, without reloading, bookings rise by ₹7,680, visits by one and open promises by ₹10,000. Open the customer from the Customers screen or the manager queue to see the timeline, transcript evidence and the human corrections.

### 7. Simulated receipts

On the customer's payment promise, use the simulated receipt control. Record a part-payment (for example ₹3,000) and then the rest. The outstanding balance falls (₹18,000 to ₹15,000 to ₹8,000), the promise becomes fulfilled, and the booked order does not change. Receipts are simulations. No money moves.

### 8. Typed note (Live)

On the field desk choose **Type note**, enter a fictional Hinglish note such as the one below, and press **Create live draft**.

```text
Gupta General Store Vaishali Nagar gaya tha. Parle-G ₹10 ke das carton bole the, phir aath carton final kiye. Monaco abhi nahi chahiye. Manish ji Friday ko das hazaar UPI karenge.
```

This is only an example. Results can vary, so check every field. Use fictional names only.

### 9. Hinglish voice capture (Live)

Press the large microphone button, allow the microphone, speak a fictional note in Hindi, English or both (up to 2 minutes), then **Stop recording**. Listen to the preview, then press **Create live draft**. To reuse a recording after a temporary error, press **Retry same recording**. You can also choose **Upload audio** (WebM, WAV, MP3, M4A, OGG, AAC or FLAC, 8 MB maximum).

### 10. Master-data rehearsal (new outlet, unknown product, ambiguous outlet)

An isolated server with its own in-memory database, no Gemini connection and no effect on your demo data. All changes vanish on exit.

```bash
bun run master-rehearsal.ts
```

Open <http://127.0.0.1:3128/rep> and choose **Sample replay (demo)** for each representative.

1. **Aarav, new outlet.** The draft finds no matching outlet and offers **Register new outlet** (name, area and city required). Amber Lane Foods in Sindhi Camp, Jaipur starts with **₹0 opening dues** and **pending verification**. The ₹3,200 old balance the customer mentioned stays unverified evidence only. Confirm once, then see the first visit under Customers and the new outlet in Manager.
2. **Diya, known and unknown product.** 8 cartons of Parle-G are booked (₹7,680). 5 cartons of **Nova Pear 250 ml** are not in the catalogue, so they become a **product request** and are not booked. Open the manager view and try a decision: map it to an existing SKU, add it as a new product, reject it, or mark it as a competitor signal. A decision never changes the original order or evidence.
3. **Kabir, ambiguous outlet.** The draft says only "Gupta General Store", so you must choose the locality. Discard the draft and the visit count does not change.

Manager verification and catalogue decisions are simulated. Selling units remain carton-only.

### 11. Demo reset and persistence

- **Persistence:** stop the server with `Ctrl + C`, start it again with `bun run start`, and reload the page. Confirmed visits, promises, receipts and evidence are still there. Drafts you had not confirmed are gone.
- **Reset:** open **Demo data → Reset demo data → Reset demo** and confirm. This removes everything you added and regenerates the original 20 stores, 30 products, 5 reps and 40 visits. Closing and reopening the app does not reset anything.

## Testing and validation

Run the automated tests (about two seconds, no API calls, does not touch your demo database):

```bash
bun test
```

The tests use temporary in-memory or temporary-file databases, the local HTTP server and a mocked Gemini connection.

| Area | Method | Result |
| --- | --- | --- |
| **Automated tests** | `bun test`, Bun 1.4.3, local run on 20 December 2026 | **97 passed, 0 failed, 1,011 assertions, 6 files, 1,354 ms** |
| **Master-data tests** | Included in the same run | **20 of 20 passed** (new outlets, unknown products, manager decisions, upgrade of older databases, restart and reset) |
| **Live AI, typed note** | `bun run check:gemini`, one run | **PASS** (below) |
| **Live AI, audio** | One synthetic-speech WAV through the browser (earlier Step 06 check) | First request returned HTTP 503. One explicit retry of the same audio then produced a correct draft. |
| **Manual browser checks** | Desktop and 390 × 844 phone width: cross-tab refresh, edit and confirm, receipts, reload, server restart, demo reset, WhatsApp copy | Passed. Details in [STEP06-AUDIT.md](STEP06-AUDIT.md), a dated record whose test counts predate the final suite. |

**Live typed-note check.** A fictional note about Amber Lane Foods: 8 cartons of Parle-G, 5 cartons of an unlisted product, no balance mentioned.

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

The new outlet stayed unmatched, the known product matched at 8 cartons, the unlisted product stayed unmapped at 5 cartons, exactly two lines were returned and no balance was invented. **61,645 ms is a single observed measurement for one request. It is not an average and not a latency guarantee.** Live responses were slow and were once unavailable during testing, which is why Sample replay exists.

**Not verified:**

- A real microphone recording sent to Gemini in one continuous run.
- Hinglish extraction accuracy measured across many notes.
- A live note that states an outstanding balance.
- The real device GPS permission flow.
- Forced clipboard denial and assistive-technology testing.
- Any hosted or production deployment.

## Troubleshooting

**`git` is not recognized.** Git is not installed or the terminal was opened before installing. Install it from <https://git-scm.com/downloads>, close and reopen the terminal, and run `git --version`. Or use the ZIP download instead.

**`bun` is not recognized.** Install Bun from <https://bun.sh/docs/installation>, **close and reopen the terminal**, and run `bun --version`. On Windows, if it still fails, sign out and back in.

**Wrong folder, or "script not found".** Run commands inside the folder that contains `package.json`. Check with `dir` (Windows) or `ls` (macOS and Linux), then `cd` into it. For a ZIP, make sure you are in the extracted folder, not the one that contains it.

**No `.env` file.** Demo Mode does not need one. For Live AI Mode, create it as shown in [Gemini API configuration](#gemini-api-configuration), in the same folder as `package.json`, and restart the server. Check the name is exactly `.env` and not `.env.txt` (on Windows enable "File name extensions" in File Explorer).

**Invalid API key.** Re-copy the key from <https://aistudio.google.com/api-keys> with no extra spaces or quotes, save `.env`, and restart. If the key was exposed, delete it there and create a new one.

**Model unsupported or unavailable.** Set `GEMINI_MODEL` in `.env` to a model your account can use, then restart. Available models depend on your account and can change.

**HTTP 429 (quota or rate limit).** You have hit a limit on your Gemini account or model. Wait and retry, check your usage and billing in Google AI Studio, or use Demo Mode and **Sample replay (demo)**.

**HTTP 503 (provider error).** Google's service was temporarily unavailable. Nothing is saved. Press **Retry same recording** (audio is kept in the tab for up to two minutes), try again later, or use Sample replay.

**AI extraction is slow.** About a minute was observed, and it is not guaranteed. A timer shows the wait. If it times out, try a shorter note or use Sample replay. Nothing is saved until you confirm.

**Microphone permission denied.** Allow the microphone for this site in your browser's address-bar permission settings and try again, or close other apps using the microphone. If it still fails, use **Upload audio**, **Type note** or Sample replay. The microphone works on `localhost` and `127.0.0.1`.

**GPS permission denied.** Location is optional. If denied, unavailable or old, the visit is still confirmed and the location is recorded as **Unknown**. For a demo use **Use sample coordinates (demo)**.

**Port already in use.** Without `PORT` set, PhaseField tries 3001 and prints the new address. Or choose a port yourself:

```powershell
$env:PORT = "3002"; bun run start
```

```bash
PORT=3002 bun run start
```

Then use `http://127.0.0.1:3002/rep`. Alternatively close the other program using port 3000.

**Browser cannot connect.** Check that the terminal is still running PhaseField and shows no error. Use the exact address it printed, with `127.0.0.1` or `localhost`. Other hostnames are refused. Make sure the port number matches.

**Restart and expired drafts.** Unconfirmed drafts are held in server memory and expire when you restart, reset the demo or open many newer drafts. After a restart, first check the customer's timeline to see whether the visit was already confirmed. Only if it was not, create the draft again.

## Security and privacy

- **Your API key stays on your computer**, in the ignored `.env` file, and is used only by the server. It is never sent to the browser. Do not commit or share it.
- **Local only.** The server listens on `127.0.0.1` and refuses other hostnames. Write requests must come from the same origin.
- **Fictional data only.** Do not enter real customer, contact or payment information. The sample phone numbers are placeholders.
- **What Gemini receives (Live mode):** the note or audio, an IST timestamp, and fictional outlet names, localities, IDs and product labels. Anything you say or type is part of the note. Google's own terms apply to what you send.
- **Not sent to Gemini:** balances, prices, contacts and location readings.
- **Audio is not stored.** It stays in browser memory only while you review it, and for up to two minutes after a temporary error so you can retry. PhaseField saves no uploads.
- **Location** is optional, read once after you press a button, and never tracked in the background. The server classifies it, ignoring any verdict from the browser. Raw coordinates are kept out of the shared data, the WhatsApp text and the Gemini request.
- **Git hygiene.** `.gitignore` excludes `.env`, `data/` and all SQLite files, logs, audio files and local bundles. The public repository contains `.env.example` only.
- **No sign-in.** See the limitations below.

## Known MVP limitations

- **Localhost demo with no sign-in or role enforcement.** Anyone with access can switch reps, view records, simulate receipts or reset data. Keep it off public networks. It is not deployed to production.
- **Manager authorization is simulated.** Manager decisions, outlet verification and catalogue changes ask for a confirmation but have no real manager identity.
- **Carton is the only selling unit.** Other reported units (for example peti or kg) are kept as demand and are not converted.
- **Receipts are simulated.** No real payment, UPI reconciliation or accounting link exists.
- **All data is fictional.**
- **GPS is a signal, not proof.** A client can misreport a location, and being near an outlet does not prove a meeting took place.
- **Live AI is slow and can fail.** Latency of about a minute was observed once, the provider returned a 503 once, and results can vary.
- **Hinglish accuracy has not been benchmarked.**
- **The saved sample is anchored to 20 December 2026.** Its Friday promise date (25 December 2026) needs review after that day.
- **Drafts live in memory.** They expire on restart, reset or eviction.
- Seeded visits have no transcript, so no evidence is shown for them.

## Future roadmap

Ideas, none of which are implemented:

- Sign-in, roles and hosted deployment with per-rep data isolation.
- WhatsApp Business delivery with rep approval.
- Reconciliation with real collections and payments.
- Offline capture with later sync for weak connectivity.
- A measured Hinglish accuracy benchmark and lower latency.
- Wider unit support and a fuller manager catalogue workflow.
