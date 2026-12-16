---
title: QuickBooks bank CSV import fails on amounts: how to fix it
meta_description: Currency symbols and commas in the Amount column stop QuickBooks Online bank imports. Here's how to clean them.
url: /fix/quickbooks-bank-csv-amount-currency-symbols/
platform: QuickBooks
tool_preset: quickbooks
tool_layout: 3
tool_categories: 
status: draft, not published
---

# QuickBooks bank CSV import fails on amounts: how to fix it

> **Error:** QuickBooks won't import amounts with $ signs or commas

## Why it happens

QuickBooks Online needs plain numbers in the Amount column. Bank exports often include "$", thousands separators, or brackets for negatives, which can block the upload.

## Fix it by hand

1. Select the Amount column in Excel and set the format to General.
2. Remove $ signs and commas (Ctrl+H).
3. Make sure money out is negative and money in is positive, or use separate Debit and Credit columns.
4. Save as CSV and upload.

## Fix it in seconds with CleanSheet

Choose QuickBooks in CleanSheet. It writes amounts as plain signed numbers and keeps only the Date, Description and Amount columns QuickBooks asks for. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file free](https://cleansheet.cleansheet.workers.dev/?preset=quickbooks&layout=3&utm_source=seo&utm_medium=fix-page&utm_campaign=quickbooks-bank-csv-amount-currency-symbols#tool)

## Related

- How to import products into QuickBooks without errors
- Other QuickBooks CSV import errors

Source for the error wording: QuickBooks's own help pages.
