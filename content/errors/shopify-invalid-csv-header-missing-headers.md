---
title: Fix "Invalid CSV header: missing headers" in Shopify
meta_description: Shopify needs exact column names. Here's how to turn a supplier price list into a header row Shopify accepts.
url: /fix/shopify-invalid-csv-header-missing-headers/
platform: Shopify
tool_preset: shopify
tool_layout: 
tool_categories: 
status: draft, not published
---

# Fix "Invalid CSV header: missing headers" in Shopify

> **Error:** Invalid CSV header: missing headers

## Why it happens

The first row of your file doesn't match Shopify's required column names. This happens almost every time you import a supplier's price list, because suppliers use names like "Product Name", "Item SKU" or "Retail" instead of Shopify's Title, Variant SKU and Variant Price. Trailing spaces in a header cause it too.

## Fix it by hand

1. Download Shopify's sample product CSV.
2. Rename each of your columns to the matching Shopify header, exactly, with no extra spaces.
3. Delete columns Shopify doesn't use, then import.

## Fix it in seconds with CleanSheet

CleanSheet maps common supplier headings (Product Name, Item SKU, Retail, Cost, Qty) to Shopify's columns for you and trims stray spaces. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file free](https://cleansheet.cleansheet.workers.dev/?preset=shopify&utm_source=seo&utm_medium=fix-page&utm_campaign=shopify-invalid-csv-header-missing-headers#tool)

## Related

- How to import products into Shopify without errors
- Other Shopify CSV import errors

Source for the error wording: Shopify's own help pages.
