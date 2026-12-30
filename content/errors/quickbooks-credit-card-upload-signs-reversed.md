---
title: Fix QuickBooks bank upload showing purchases as deposits
meta_description: After uploading a credit card CSV, QuickBooks puts purchases in Received and payments in Spent. Here's why, and how to turn the signs around.
url: /fix/quickbooks-credit-card-upload-signs-reversed/
platform: QuickBooks
tool_preset: quickbooks
tool_layout: 3
tool_categories: 
---

# Fix purchases showing as deposits after a QuickBooks upload

> **Error:** after a credit card CSV upload, purchases land in Received and payments in Spent

**Quick answer:** QuickBooks reads a positive amount as money in, and many card files, like American Express, list purchases as positive numbers. Turn the signs around before you upload, and purchases land in Spent.

## Why it happens

Bank accounts write money out as a negative number. Many card companies, American Express among them, write purchases as positive numbers instead. QuickBooks reads a positive amount as money in, so every purchase becomes a deposit.

It also happens when a file has separate debit and credit columns and the wrong layout is picked on the mapping screen. QuickBooks accepts a 3-column file with one Amount, or a 4-column file with Credit and Debit.

## Fix it by hand

1. Remove the uploaded transactions in QuickBooks before you categorize anything.
2. In a spreadsheet, put =-B2 (your amount cell) in a new column, copy it down, and paste it back over the amounts as values.
3. Save as CSV and upload again, choosing the 3-column layout.

## Fix it in seconds with Importoro

Importoro recognises most card files and turns the signs around for you, so purchases are money out and payments are money in. If a file still comes out backwards, tick "Swap money in and money out". Your file never leaves your browser, and there's no sign-up. Your first 3 files each month are free.

[Fix my card file free](https://importoro.com/?preset=quickbooks&layout=3&utm_source=seo&utm_medium=fix-page&utm_campaign=quickbooks-credit-card-upload-signs-reversed#tool)

Source: [Amex purchases landing in Received, QuickBooks Community](https://quickbooks.intuit.com/community/banking-4/when-i-attempt-to-upload-a-csv-file-from-american-express-purchases-end-up-in-the-received-column-and-payments-in-the-spent-column-how-do-i-fix-this-25758)
