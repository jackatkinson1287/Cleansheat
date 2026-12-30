# Importoro

Browser-only CSV cleaner for Shopify product imports and QuickBooks Online bank uploads.
Served by the `cleansheet` Cloudflare Worker. Files are never uploaded: all cleaning runs in the visitor's browser.

## Files
- `index.html` – the page
- `assets/cleaner.js` – the cleaning engine (no DOM, also loads in Node for tests)
- `assets/app.js` – page logic: file reading, preview, free limit, Pro log-in. **Stripe link and price settings are at the top.**
- `worker/index.mjs` – the server code: checks Pro subscriptions with Stripe, and passes on help questions
- `worker/help.mjs`, `worker/help-facts.mjs`, `worker/help-fixes.mjs` – the help chat and what it knows. **Update the facts when prices or features change.**
- `assets/help.js`, `assets/help.css`, `assets/mask.mjs` – the Help button and chat on every page
- `assets/styles.css` – styles
- `tests/` – tests and sample files (not served; see `.assetsignore`)
- `manifest.webmanifest`, `sw.js`, `assets/icons/` – make the site installable and able to open without internet

## Installable app and offline use
`sw.js` keeps the page and its code in the browser. Online, files still come from the server and refresh the kept copy, so a release needs no change there. Two exceptions, both checked or noted in the file: add new `assets/` files to its `CORE` list (`tests/offline.test.js` fails if one is missing), and raise the number in `CACHE` when pdf.js or a photo reader is replaced (and in `content/legal/cookies.md`).

## Tests
```
node --test tests/*.test.js
```
`cleaner.test.js` needs only Node 18+. `e2e.test.js` drives a real Chrome through every flow and needs Playwright (`npm i -g playwright`); it skips itself if Playwright isn't installed.

## Pro access
Paying unlocks Pro by itself. The Stripe Payment Link sends buyers back to `/?session_id={CHECKOUT_SESSION_ID}`; `worker/index.mjs` confirms the payment with Stripe and sets a signed cookie. On another browser, people log in to their account (below), or, while accounts are switched off, with the email they paid with and the last 4 digits of their card (or their invoice number).
On each visit the page asks Stripe, through the Worker, whether the subscription is still running, so a cancelled subscription ends Pro. If the check can't be reached, Pro keeps working for 3 days.

Cleaning runs in the browser, so this stops sharing and lapsed subscriptions, not someone who edits the page's code.

The Worker needs one secret, `STRIPE_KEY`: a restricted Stripe key with **read** access to Checkout Sessions, Customers, Subscriptions, Prices and PaymentMethods, and nothing else. Set it in Cloudflare under Workers > cleansheet > Settings > Variables and Secrets. Replacing it signs everyone out until they log in again.

## Accounts
Optional for customers. They sign up with an email and password, confirm with a 6-digit code sent by email, and then have Pro on every browser they log in to, plus a history of the files they cleaned (date, file name, type and number of rows, never the file), which they can switch off or clear. The code is in `worker/accounts.mjs` and `assets/account.js`; the tables are in `worker/schema.sql`.

An account gets Pro when the subscription was bought or proven while signed in, or when its confirmed email matches a paying Stripe customer.

Everything opens in one sidebar from "Log in" or "Account" in the header (`/?account` opens it from other pages): account, log in, create account, payment, history and settings. Payment and settings work without an account.

Accounts are switched on. They need all three settings below; without any one of them the sidebar leaves out Create account and History, and "Log in" asks for the email and card someone paid with.
1. Onboard the domain in Cloudflare under Compute > Email Service. Emailing customers needs the Workers Paid plan, which also gives password hashing the processor time it needs.
2. Create the database: `wrangler d1 create importoro-accounts`, then `wrangler d1 execute importoro-accounts --remote --file worker/schema.sql`.
3. Add to `wrangler.jsonc`:
```
"vars": { "MAIL_FROM": "<address on the domain>" },
"d1_databases": [{ "binding": "DB", "database_name": "importoro-accounts", "database_id": "<id>" }],
"send_email": [{ "name": "EMAIL" }]
```
4. If what an account stores changes, change what we say in the privacy and cookies text (now: email, scrambled password, Stripe customer number, history, two cookies). Previews use their own database, `importoro-accounts-test`, and can only email support@importoro.com.

## Help chat
The Help button sends the visitor's typed question, and nothing else from the page, to `/api/help`. Card, account and phone numbers and email addresses are blanked out in the browser first, and again in the Worker. Cloudflare Workers AI answers from `worker/help-facts.mjs` (what Importoro does) and `worker/help-fixes.mjs` (how to fix each problem); the text isn't stored or logged. When a message in `assets/messages.js` changes, change its fix too. If the visitor is logged in to Pro, the AI is also told whether the plan is running, cancelled or has a failed payment, never a name, card or id.
It uses the `AI` binding, so there is no key. An answer costs about 30 neurons and Cloudflare includes 10,000 a day. On the Workers Free plan the chat stops for the day when they're used up and offers support@importoro.com instead. On Workers Paid, extra use is billed at $0.011 per 1,000 neurons.

**Money problems** (refunds, wrong charges, failed payments) are emailed to `ALERT_TO`, once for each conversation, and the customer gets a box to leave an email address for a reply. This uses Cloudflare Email Service, which is free when sending to an address verified on the account. Until `support@importoro.com` is verified under Email Service > Destination addresses, nothing is sent and customers are asked to email instead. Alerts from a test copy start with "[Test copy]".
