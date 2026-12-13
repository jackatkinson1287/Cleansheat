# CleanSheet

Browser-only CSV cleaner for Shopify product imports and QuickBooks Online bank uploads.
Served as static files by the `cleansheet` Cloudflare Worker. Files are never uploaded: all cleaning runs in the visitor's browser.

## Files
- `index.html` – the page
- `assets/cleaner.js` – the cleaning engine (no DOM, also loads in Node for tests)
- `assets/app.js` – page logic: file reading, preview, free limit, Pro unlock. **Stripe link and price settings are at the top.**
- `assets/styles.css` – styles
- `tests/` – tests and sample files (not served; see `.assetsignore`)

## Tests
```
node --test tests/*.test.js
```
`cleaner.test.js` needs only Node 18+. `e2e.test.js` drives a real Chrome through every flow and needs Playwright (`npm i -g playwright`); it skips itself if Playwright isn't installed.

## Pro access
After Stripe checkout, buyers unlock Pro with the access code, or automatically if the Payment Link redirects to `/?unlock=<CODE>`.
The page stores only a SHA-256 hash of the code. To change the code, put the new hash in `PRO_CODE_HASH` in `assets/app.js`:
`printf 'NEW-CODE' | sha256sum`
