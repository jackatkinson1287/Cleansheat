---
title: Shopify CSV "price can't be blank": causes and fix
meta_description: Shopify says price can't be blank even though your sheet has prices? Usually it's the format. Here's the fix.
url: /fix/shopify-price-cant-be-blank/
platform: Shopify
tool_preset: shopify
tool_layout: 
tool_categories: 
status: draft, not published
---

# Shopify CSV "price can't be blank": causes and fix

> **Error:** Validation failed: price can't be blank

## Why it happens

Either a row really has no price, or the price is written in a way Shopify can't read, such as "$1,029.00" with a currency sign and comma, so Shopify treats it as empty.

## Fix it by hand

1. Fill in any missing prices.
2. Remove currency symbols and thousands separators so prices read like 1029.00.
3. Re-import.

## Fix it in seconds with CleanSheet

CleanSheet strips currency signs and commas and writes every price as a plain number with two decimals, so $1,029.00 becomes 1029.00. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file free](https://cleansheet.cleansheet.workers.dev/?preset=shopify&utm_source=seo&utm_medium=fix-page&utm_campaign=shopify-price-cant-be-blank#tool)

## Related

- How to import products into Shopify without errors
- Other Shopify CSV import errors

Source for the error wording: Shopify's own help pages.
