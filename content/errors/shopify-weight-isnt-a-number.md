---
title: Fix Shopify CSV import error "Weight isn't a number"
meta_description: Shopify only takes weights as whole grams, so "2 lb" or "1.5 kg" in a supplier list stops the import. Convert every weight to grams in seconds.
url: /fix/shopify-weight-isnt-a-number/
platform: Shopify
tool_preset: shopify
---

# Fix "Weight isn't a number" in a Shopify product import

> **Error:** There was an error importing your CSV file. Weight isn't a number.

**Quick answer:** Shopify's weight column only takes whole grams, with no unit. Change "2 lb" to 907 and "1.5 kg" to 1500, then import again.

## Why it happens

Shopify's grams column takes a plain whole number of grams and nothing else. Supplier lists often write weights with a unit, like "2 lb", or in kilograms with decimals, like "5.125". Shopify can't read either.

## Fix it by hand

1. Find the grams column: Variant Grams in older templates, Weight value (grams) in the current one.
2. Convert each weight to grams. For example, 5.125 kg becomes 5125, and 2 lb becomes 907.
3. Remove the units and any decimals, save as CSV and import again.

## Fix it in seconds with Importoro

Importoro reads the unit from the column heading, like "Weight (lb)", or from each cell, like "2 lb", and converts every weight to the grams Shopify imports. If a column doesn't say its unit, Importoro leaves it as it is and tells you, so nothing is guessed. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file free](https://importoro.com/?preset=shopify&utm_source=seo&utm_medium=fix-page&utm_campaign=shopify-weight-isnt-a-number#tool)

Source: ["Weight isn't a number" and the grams fix, Shopify Community](https://community.shopify.com/t/why-does-my-csv-file-import-show-a-weight-error/178991)
