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
Paying unlocks Pro by itself. The Stripe Payment Link sends buyers back to `/?session_id={CHECKOUT_SESSION_ID}`; `worker/index.mjs` confirms the payment with Stripe and sets a signed cookie. On another browser, people log in with the email they paid with and the last 4 digits of their card (or their invoice number).
On each visit the page asks Stripe, through the Worker, whether the subscription is still running, so a cancelled subscription ends Pro. If the check can't be reached, Pro keeps working for 3 days.

Cleaning runs in the browser, so this stops sharing and lapsed subscriptions, not someone who edits the page's code.

The Worker needs one secret, `STRIPE_KEY`: a restricted Stripe key with **read** access to Checkout Sessions, Customers, Subscriptions, Prices and PaymentMethods, and nothing else. Set it in Cloudflare under Workers > cleansheet > Settings > Variables and Secrets. Replacing it signs everyone out until they log in again.
