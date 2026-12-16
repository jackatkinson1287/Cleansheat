---
title: Fix Shopify's "Illegal quoting on line" CSV error
meta_description: Shopify rejects your product CSV with "Illegal quoting on line"? Here's what causes it and how to fix the file in seconds.
url: /fix/shopify-illegal-quoting-on-line/
platform: Shopify
tool_preset: shopify
tool_layout: 
tool_categories: 
status: draft, not published
---

# Fix Shopify's "Illegal quoting on line" CSV error

> **Error:** Illegal quoting on line

## Why it happens

Shopify reads CSV files strictly. This error means a line has a character it can't read, usually because the file isn't saved as UTF-8, or because a quote mark is missing or doubled inside a cell (for example a product title like 12" Frame).

## Fix it by hand

1. Open the file in a plain text editor and go to the line number Shopify names.
2. Look for a quote mark inside a cell that isn't doubled ("") and fix it.
3. Re-save the file as "CSV UTF-8" (in Excel: File > Save As > CSV UTF-8).
4. Import again.

## Fix it in seconds with CleanSheet

Drop the file into CleanSheet, pick Shopify, and download the cleaned file. CleanSheet re-saves it as UTF-8, escapes stray quotes, and fixes garbled characters like CafÃ© back to Café. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file free](https://cleansheet.cleansheet.workers.dev/?preset=shopify&utm_source=seo&utm_medium=fix-page&utm_campaign=shopify-illegal-quoting-on-line#tool)

## Related

- How to import products into Shopify without errors
- Other Shopify CSV import errors

Source for the error wording: Shopify's own help pages.
