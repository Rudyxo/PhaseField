# PhaseField

Local Jaipur field-sales demo for WIC. Requires Bun (tested with 1.4.3). All code, icons and artwork run locally. No dependencies to install, API key or account needed.

## Run

From this folder, run `bun run dev` and keep that terminal open. Use the URLs printed at startup. By default the server binds to 127.0.0.1 on port 3000. If occupied, it tries 3001. Set PORT to choose another port. Stop with Ctrl+C. Restart after TypeScript edits to rebuild the in-memory browser bundle.

| View | URL | What to try |
| --- | --- | --- |
| Field desk | http://127.0.0.1:3000/rep | Choose a rep, filter outlets, inspect the catalog, log a visit |
| Manager | http://127.0.0.1:3000/manager | Inspect bookings, promises, alerts and daily trends |
| Customers | http://127.0.0.1:3000/customers | Search by name, location or ID and open the visit history |

## Demo walkthrough

1. Start with Aarav Sharma. Open the manager screen in a second window.
2. Open Gupta General Store in Vaishali Nagar (SHOP_03). This is distinct from the Mansarovar outlet.
3. Choose **Start visit** and **Add product**. Select Parle-G ₹10 (SKU_01) and enter 8 cartons. The booking is ₹7,680 at ₹960 per carton.
4. Enter a ₹10,000 payment promise and a future date. Add a discussion note, next step and internal market alert. Confirm once.
5. The manager view refreshes every three seconds when visible. Verify a ₹7,680 increase in bookings, one additional visit and a ₹10,000 increase in promises. The customer still owes ₹18,000 on earlier invoices, including ₹8,000 without a promise.
6. **Demo data → Reset demo data → Reset demo** discards added demo records and regenerates the original 20 stores, 30 products, 5 reps and 40 visits relative to today in Jaipur. Reopening the app does not reset the data.

## Scope

Bun serves the three routes and a TypeScript bundle. SQLite stores only fictional records in the ignored `data/demo.sqlite` file. Prices are whole INR per carton. Retail pack labels are descriptive. Booking an order neither issues an invoice nor records a payment. Contacts are non-dialable demo identifiers. The app does not send messages.

This checkpoint supports manual visit entry. Voice extraction, GPS checks, receipt settlement and outbound integrations are outside this checkpoint. The environment example reserves fields for later use. Do not enter production data.

## Tests

Run `bun test`. Tests use isolated memory or temporary databases, exercise the local HTTP server and check initial view markup using a minimal document stub. They do not reset the working demo or perform visual browser testing.
