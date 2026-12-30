---
title: Fix Xero "The file does not contain valid statement data"
meta_description: Xero refuses a bank statement CSV when summary lines, blank rows or unmapped columns get in the way. Here's how to fix the file.
url: /fix/xero-file-does-not-contain-valid-statement-data/
platform: Xero
tool_preset: quickbooks
tool_layout: xero
tool_categories: 
---

# Fix "The file does not contain valid statement data" in Xero

> **Error:** The file does not contain valid statement data

**Quick answer:** Xero needs one Date column and one Amount column, with nothing above the column headings and no blank rows at the bottom. Delete any summary lines, map Date and Amount, and import again.

## Why it happens

Xero only needs two things from a statement file: a Date and an Amount. It refuses the file when it can't find them, usually because of one of these:

- Title or summary lines above the column headings, such as a beginning balance.
- Blank rows under the last transaction.
- No column mapped to Date or Amount on the import screen.

## Fix it by hand

1. Open the file and delete every line above the column headings.
2. Delete any blank or total rows at the bottom.
3. Import again, and map one column to Date and one to Amount.

While you're in there, use four-digit years and one date format for the whole file. Xero reads every row in a single format, and dates like 03/04 can swap day and month without any warning.

## Fix it in seconds with Importoro

Importoro strips summary and total lines, removes blank rows, and puts every date in one format. You get a Date, Payee, Amount file Xero reads first time. Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Clean my file for Xero free](https://importoro.com/?preset=quickbooks&layout=xero&utm_source=seo&utm_medium=fix-page&utm_campaign=xero-file-does-not-contain-valid-statement-data#tool)

Source: [Xero CSV import errors, Invoice Data Extraction](https://invoicedataextraction.com/blog/xero-csv-import-errors)
