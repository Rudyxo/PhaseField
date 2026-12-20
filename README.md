# PhaseField

Local Jaipur field-sales demo for WIC. Requires Bun (tested with 1.4.3). No dependencies to install. Manual entry and sample replay work without an account. Live drafts require a Gemini API key and internet access.

## Run

From this folder, run `bun run dev` and keep that terminal open. Use the URLs printed at startup. By default the server binds to 127.0.0.1 on port 3000. If occupied, it tries 3001. Set PORT to choose another port. Stop with Ctrl+C. Restart after TypeScript edits to rebuild the in-memory browser bundle.

| View | URL | What to try |
| --- | --- | --- |
| Field desk | http://127.0.0.1:3000/rep | Choose a rep, filter outlets, inspect the catalog, log a visit |
| Manager | http://127.0.0.1:3000/manager | Inspect bookings, promises, alerts and daily trends |
| Customers | http://127.0.0.1:3000/customers | Search by name, location or ID and open the visit history |

## Voice and text drafts

1. Put GEMINI_API_KEY in the ignored local `.env` next to package.json. Keep `.env.example` blank for the key. GEMINI_MODEL defaults to `gemini-3.8-flash`. Restart the server after configuration changes. Run `bun run check:gemini` for one optional live request using fictional text and a temporary in-memory database. This can use provider quota.
2. On the field desk, choose **Record visit** and allow the microphone on localhost. Stop after speaking and listen before you submit. Recording stops after two minutes. Alternatively choose **Upload audio** (8 MB maximum) or **Type note**.
3. **Create live draft** submits one Gemini request per attempt. The input, IST timestamp, fictional outlet names, localities, IDs and product labels are included. The server omits database balances, prices, contacts and location readings. Anything you say or type is part of the note. Use fictional notes only.
4. Check the evidence, quantities, pack sizes, outlet and promises. Only **Confirm & Update** writes the reviewed visit. Edits to the transcript create a new extraction request. The browser keeps the audio in memory for up to two minutes after a recoverable error. **Retry same recording** resubmits once. Success, expiry, discard and closing the dialog release the audio. PhaseField saves no uploads. Provider policies still apply.
5. **Replay sample** explicitly loads the saved fictional transcript and draft for Aarav on 20 December 2026, without calling Gemini or playing a recording. It showcases a correction from ten cartons to eight and a declined Monaco order.

## Manual demo walkthrough

1. Start with Aarav Sharma. Open the manager screen in a second window.
2. Open Gupta General Store in Vaishali Nagar (SHOP_03). This is distinct from the Mansarovar outlet.
3. Choose **Start visit** and **Add product**. Select Parle-G ₹10 (SKU_01) and enter 8 cartons. The booking is ₹7,680 at ₹960 per carton.
4. Enter a ₹10,000 payment promise and a future date. Add a discussion note, next step and internal market alert. Confirm once.
5. The manager view checks every two seconds when visible. Verify a ₹7,680 increase in bookings, one additional visit and a ₹10,000 increase in promises. The customer still owes ₹18,000 on earlier invoices, including ₹8,000 without a promise.
6. **Demo data → Reset demo data → Reset demo** discards added demo records and regenerates the original 20 stores, 30 products, 5 reps and 40 visits relative to today in Jaipur. Reopening the app does not reset the data.

## Scope

Bun serves the three routes and a TypeScript bundle. SQLite stores fictional records in the ignored `data/demo.sqlite` file. Seed prices are whole rupees per carton. Manager-entered prices and new SKU line prices are stored in integer paise. Booking leaves prior balances unchanged. Enter fictional contacts only. The app does not send messages.

## Controlled master data checkpoint

Run `bun run master-rehearsal.ts` and open [the isolated field desk](http://127.0.0.1:3128/rep). Choose **Sample replay (demo)**. This process uses in-memory SQLite, has no live AI connection and loses its changes on exit. Restart it for a clean rehearsal.

1. **Aarav** registers Amber Lane Foods in Sindhi Camp, Jaipur. Confirm once and verify the first visit in Customers and the new outlet in Manager. The reported ₹3,200 stays unverified. Opening dues stay ₹0.
2. **Diya** moves five cartons of Nova Pear into product requests. Eight cartons of Parle-G book ₹7,680. Inspect the manager queue and WhatsApp preview. A manager decision leaves this order unchanged.
3. **Kabir** must choose a Gupta locality. Discard the draft to leave the visit count unchanged.

Manager verification and catalogue decisions are simulated. Selling units remain carton-only. Other reported units can be retained as demand. The new balance field and product matching still need live Gemini validation with fictional typed and microphone notes. Check the transcript against every suggestion. If extraction fails, use the labelled rehearsal. No live extraction is required for the regression suite.

For recovery, stop Bun, check `git status`, then run `bun test` and `bun run start` from this checkpoint. Before opening a pre-upgrade database, back up the entire ignored `data` folder with Bun stopped. The migration is additive. Use a matching backup with older code. Never reset a database to recover unsaved work. After restart, recreate an expired draft only after checking the customer timeline for a prior confirmation.

This is a localhost demo with no sign-in or role enforcement. Any local operator can switch reps, see the fictional records, simulate receipts or reset this demo. Keep it off public networks. Manual entries are restricted to assigned outlets. A reviewed note can select another outlet while preserving its visiting rep. Optional one-time device location indicates proximity only. Sample locations are fictional. Customer recaps support preview and copy only.

For isolated QA set `$env:PHASEFIELD_REHEARSAL='1'` in a separate PowerShell window before starting the server. This opens `data/rehearsal.sqlite`. Both databases are ignored by Git. Unconfirmed drafts live in server memory and expire on restart, reset or eviction. Confirmed visits and simulated receipts survive restarts.

## Tests

### Local checkpoint recovery

If the main branch still points to `5b4e4d2`, the file `PhaseField-master-data.bundle` contains the next commit. From the WIC folder, run the following commands to recover it in a separate folder without overwriting ongoing edits. The original repository supplies the parent commit.

```powershell
git bundle verify ./PhaseField-master-data.bundle
git fetch ./PhaseField-master-data.bundle refs/heads/main:refs/heads/phasefield-master-data
git worktree add ../PhaseField-recovered phasefield-master-data
Set-Location ../PhaseField-recovered
bun test
bun run master-rehearsal.ts
```

### Regression suite

Run `bun test`. Tests use isolated memory or temporary databases, exercise the local HTTP server and check initial view markup using a minimal document stub. They do not reset the working demo or perform visual browser testing.
