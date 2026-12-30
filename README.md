# Importoro

Browser-only CSV cleaner for Shopify product imports and QuickBooks Online bank uploads.
Served by the `cleansheet` Cloudflare Worker. Files are never uploaded: all cleaning runs in the visitor's browser.

## Files
- `index.html` – the page
- `assets/cleaner.js` – the cleaning engine (no DOM, also loads in Node for tests)
- `assets/app.js` – page logic: file reading, preview, free limit, Pro log-in. **Stripe link and price settings are at the top.**
- `worker/index.mjs` – the only server code: checks Pro subscriptions with Stripe
- `assets/styles.css` – styles
- `tests/` – tests and sample files (not served; see `.assetsignore`)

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
Optional for customers. They sign up with an email and password, confirm with a 6-digit code sent by email, and then have Pro on every browser they log in to, plus a history of the files they cleaned (date, file name, type and number of rows, never the file). The code is in `worker/accounts.mjs` and `assets/account.js`; the tables are in `worker/schema.sql`.

An account gets Pro when the subscription was bought or proven while signed in, or when its confirmed email matches a paying Stripe customer.

Accounts stay hidden until the Worker has all three settings below. Until then "Log in" asks for the email and card someone paid with.
1. Onboard the domain in Cloudflare under Compute > Email Service. Emailing customers needs the Workers Paid plan, which also gives password hashing the processor time it needs.
2. Create the database: `wrangler d1 create importoro-accounts`, then `wrangler d1 execute importoro-accounts --remote --file worker/schema.sql`.
3. Add to `wrangler.jsonc`:
```
"vars": { "MAIL_FROM": "hello@<domain>" },
"d1_databases": [{ "binding": "DB", "database_name": "importoro-accounts", "database_id": "<id>" }],
"send_email": [{ "name": "EMAIL" }]
```
