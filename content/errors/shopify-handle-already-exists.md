---
title: Shopify CSV: "handle already exists" and ignored lines
meta_description: Shopify skipped rows because a handle already exists? Here's why it happens and how to fix duplicates before importing.
url: /fix/shopify-handle-already-exists/
platform: Shopify
tool_preset: shopify
tool_layout: 
tool_categories: 
status: draft, not published
---

# Shopify CSV: "handle already exists" and ignored lines

> **Error:** Ignored line because handle already exists

## Why it happens

Every product in a Shopify CSV needs its own handle (the URL name). When two different products end up with the same handle, often because their titles are the same or a row was pasted twice, Shopify ignores the later lines.

## Fix it by hand

1. Sort the file by the Handle column.
2. Delete true duplicate rows.
3. For different products that share a handle, add something unique, like a colour or size.

## Fix it in seconds with CleanSheet

CleanSheet removes exact duplicate rows and gives every distinct product its own handle. Sizes and colours of the same item are grouped into one product with variants instead of clashing. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file free](https://cleansheet.cleansheet.workers.dev/?preset=shopify&utm_source=seo&utm_medium=fix-page&utm_campaign=shopify-handle-already-exists#tool)

## Related

- How to import products into Shopify without errors
- Other Shopify CSV import errors

Source for the error wording: Shopify's own help pages.
