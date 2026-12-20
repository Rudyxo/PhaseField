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
3. **Create live draft** sends the note to the local backend, which sends one Gemini request containing the input, time, assigned fictional outlets and product labels. It omits trade prices, contact fields, prior balances and coordinates. Use only fictional notes. The demo rep selector has no authentication.
4. Review the evidence, final quantities, declined items and unresolved questions. A voice or text draft never updates SQLite. You can edit the transcript as text for a new request. Discard closes the draft. Audio is held in memory for preview and submission, then released even on failure. The server does not save uploads and requests stateless processing with `store: false`. Provider policies still apply. Retry using a fresh recording or reselect a file.
5. **Replay sample** explicitly loads the saved fictional transcript and draft for Aarav on 20 December 2026, without calling Gemini or playing a recording. It showcases a correction from ten cartons to eight and a declined Monaco order.

## Manual demo walkthrough

1. Start with Aarav Sharma. Open the manager screen in a second window.
2. Open Gupta General Store in Vaishali Nagar (SHOP_03). This is distinct from the Mansarovar outlet.
3. Choose **Start visit** and **Add product**. Select Parle-G ₹10 (SKU_01) and enter 8 cartons. The booking is ₹7,680 at ₹960 per carton.
4. Enter a ₹10,000 payment promise and a future date. Add a discussion note, next step and internal market alert. Confirm once.
5. The manager view refreshes every three seconds when visible. Verify a ₹7,680 increase in bookings, one additional visit and a ₹10,000 increase in promises. The customer still owes ₹18,000 on earlier invoices, including ₹8,000 without a promise.
6. **Demo data → Reset demo data → Reset demo** discards added demo records and regenerates the original 20 stores, 30 products, 5 reps and 40 visits relative to today in Jaipur. Reopening the app does not reset the data.

## Scope

Bun serves the three routes and a TypeScript bundle. SQLite stores only fictional records in the ignored `data/demo.sqlite` file. Prices are whole INR per carton. Retail pack labels are descriptive. Booking an order neither issues an invoice nor records a payment. Contacts are non-dialable demo identifiers. The app does not send messages.

Only **Manual visit** or **Log visit** on the profile can write a visit. GPS checks, receipt settlement and outbound messaging are outside this checkpoint. Do not enter production data.

## Tests

Run `bun test`. Tests use isolated memory or temporary databases, exercise the local HTTP server and check initial view markup using a minimal document stub. They do not reset the working demo or perform visual browser testing.
