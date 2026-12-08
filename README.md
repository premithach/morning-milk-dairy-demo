# Morning Milk

Morning Milk is a mobile-first web app for a prepaid daily dairy service. Consumer, Rider and Admin sign in at the same URL. Use only the synthetic accounts below.

| Role | Phone | Mock OTP |
| --- | --- | --- |
| Consumer | 9000000001 | 246810 |
| Consumer with first-delivery offer | 9000000020 | 246810 |
| Rider A | 9000000101 | 246810 |
| Rider B | 9000000102 | 246810 |
| Admin | 9000000201 | 246810 |

## Run locally

Use Node.js 22.13 or later. From this directory, run `npm test` and `npm start`, then open `http://localhost:3000`. There are no package dependencies. The first authenticated request seeds six products, twenty customers, two routes and seven days of simulated delivery history. The local SQLite file persists changes. Open each role in a separate browser profile, or sign out between roles.

For Razorpay, generate a **test-mode** key pair in the Razorpay dashboard and enable automatic capture. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in the server environment. For local development, put both values in the ignored .env file and run `npm start`. Redeploy after setting hosted secrets. The server rejects live key IDs and never sends the secret to the browser. Test with Razorpay's [published test payment details](https://razorpay.com/docs/payments/payments/test-card-details/). Checkout stays disabled until server credentials exist. Use the ₹2,000 recharge quote to see the ₹100 bonus, once per customer. After a successful checkout, the browser can retry verification from Wallet if Razorpay has yet to capture the payment.

## Architecture

The responsive PWA uses a single server with role-scoped bearer sessions. The hosted build targets a Workers ES module with D1 storage. The local server uses the same handler with SQLite. Run `npm run build` before packaging. Apply `drizzle/0000_app_state.sql` to an empty D1 database and bind it as `DB` if deploying independently. Serve over HTTPS for service worker and mobile GPS access.

The server computes calendar days in IST. A shared dated plan drives procurement, rider and history views. Tomorrow's forecast freezes at cutoff and becomes today's route at midnight. Requests reconcile elapsed dates and overdue stops before returning operational state. Changes to cutoff or lockout take effect the following IST day. Route assignments, catalogue and instructions apply to forecasts that have yet to freeze. New add-ons close at cutoff. A skip or pause removes both subscription items and add-ons for that date.

Writes use a versioned, atomic compare-and-swap on the database row. The stop status, action ID, wallet ledger, offer use and milestone claim commit together. This keeps concurrent operations safe for the small demo dataset. An offline rider stores an action with a stable ID and GPS reading on the device, then syncs on reconnect and while the app is open. Replays of accepted actions return the original result. Device GPS is supporting proof and server receipt time is the authoritative timestamp.

Delivery savings and recharge bonuses are calculated on the server. Razorpay checkout gets a server-created order, and the server checks the signature, order ownership, captured amount and currency before crediting. Checkout verification can be retried without posting duplicate ledger entries. For the demo, the callback is relayed by the browser. A provider webhook would make settlement recoverable when the browser closes during checkout.

## Demo walkthrough

Before 20:00 IST, open Consumer Home, Rider A → Tomorrow and Admin → Operations in separate profiles. Note Demo household 1 and the Cow Milk quantity. In Consumer Home, select **Skip tomorrow**. The rider forecast loses the stop and the packing quantity drops by one. Open Consumer → Wallet and preview a ₹2,000 recharge. Once test credentials are configured, complete Razorpay Checkout and check the two new wallet entries. After cutoff, the skip moves to the day after tomorrow and tomorrow's sheet stays frozen.

## Business questions

### 1. What happens at 8:05 PM?

The app keeps tomorrow's order and shows which date the skip will affect before the customer confirms. At 8:05 PM, the earliest editable date is the day after tomorrow. The dairy may already have committed tomorrow's procurement and labels, so tomorrow's quantities, stop and wallet outcome continue to follow the frozen delivery plan. The server enforces this in IST.

### 2. What follows a failed delivery?

Keep the prepaid wallet untouched and record the reason. The customer can see it in the calendar. At a real hub, the rider should bring back unopened stock, separate it from accepted returns, and log quantity, temperature and time. The dairy can reallocate only stock still within its cold-chain rules and should log the rest as waste. Send a prompt notification with the reason and a clear statement that there was no charge. Push and SMS are outside this build.

### 3. What happens to a 6:55 AM offline action arriving at 7:20 AM?

Reject the new action. The server cannot establish the actual event time from an offline device clock, and GPS alone does not establish it either. At 7:00 AM, unresolved stops are logically missed and incur no charge. On reconnection, the rider sees the rejection. If the server accepted the same action before 7:00 AM and the rider only lost its response, retrying returns the recorded result. A trained dispatcher can reconcile disputes outside the delivery endpoint.

### 4. How would you forecast demand?

Start with scheduled orders, pauses and add-ons, then estimate where the live forecast will land at cutoff. Break this down by product and route with recent signup conversion, skip rates by weekday, building-level holidays and last year's festival demand. Call out sparse or unusual periods for a dispatcher. Keep safety stock separate from customer orders, with smaller buffers on short-life lines. Compare the forecast against packed, delivered and returned quantities each day and recalibrate.

### 5. Which feature cuts waste most?

The shared cutoff plan. Skips and pauses entered in time immediately remove units from the same plan the dairy will pack and the rider will carry. Freezing that plan gives procurement a reliable number and makes it possible to compare units packed with units delivered and returned. This avoids preparing stock for customers who have explicitly said they will be away.

### 6. Which metric belongs at the top?

I'd put today's unresolved stops before lockout. The team can still act on them by calling a rider, confirming directions or dispatching help. Show the oldest or most concentrated route first when drilling down. After lockout, summarize those stops as misses that need customer communication and stock reconciliation.

### 7. Which mechanic would retain customers?

The wallet reward after seven successful deliveries gives an early, tangible reason to stay. At 30 and 90 deliveries, customers get another credit. Scheduled skips, vacation pauses, missed deliveries and insufficient-wallet failures break the streak. Days outside the cadence leave it intact. Server-side milestone claims are unique per customer. The demo uses a fixed account roster. For open signups I'd verify phones and use delivery-address and payment-fingerprint limits on promotional eligibility, with manual review for shared homes and a cap on total promotion spend.

### 8. What was cut and what comes next?

I chose an installable web app to serve all three roles from one codebase. The demo has one recurring subscription per household plus add-ons, a rolling calendar, on-request status reconciliation and GPS proof. I left out complaints, push notifications, bottle returns, cash collection, route reordering, referral mechanics, native packages and a monthly statement. With another week I'd add checkout webhooks, scheduled closeout, complaint-to-refund handling and cold-chain returns. I'd also add device-level offline tests and move from the shared demo row to indexed tables for larger routes.

## AI use

OpenAI Codex helped design and implement the app, write the tests and document the operating choices. The source has separate commits for business rules, the backend, the interface and verification.

