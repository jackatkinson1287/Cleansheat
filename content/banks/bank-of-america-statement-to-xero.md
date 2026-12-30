---
title: Import a Bank of America statement into Xero, with categories
meta_description: Bank of America checking files start with summary lines Xero can't read. Clean them, combine the months and import into Xero with account codes.
url: /banks/bank-of-america-statement-to-xero/
tool_preset: quickbooks
tool_layout: xero-coded
tool_categories: 1
---

# Import a Bank of America statement into Xero

To import a Bank of America statement into Xero, delete the summary lines above the column headings, keep Date, Description and Amount, and use Import a statement in Xero. Importoro removes those lines for you and can add Xero account codes.

## What Bank of America gives you

- **Checking and savings CSV:** a few summary lines first, such as the beginning balance and totals, then Date, Description, Amount and a running balance.
- **Credit card CSV:** no summary lines, but usually one month per download.
- **About 18 months online:** older periods are PDF only.

## Why the import fails

Xero expects the column headings on the first line. The summary lines above them can make Xero refuse the file, often with "The file does not contain valid statement data".

## Do it with Importoro

1. Download each period from Bank of America as CSV, plus PDF statements for older months.
2. Drop up to 24 files into Importoro. The summary lines are removed, and you get one file with overlaps removed.
3. "Xero, precoded" fills in account codes from Xero's standard chart, for example 420 for meals. Type your tax rate exactly as it's named in Xero. Clear the code on any line that pays an invoice or bill already in Xero, so it isn't recorded twice.
4. In Xero, open the bank account and choose Import a statement.

Files never leave your browser. First 3 files each month are free.

[Clean my Bank of America file for Xero](https://importoro.com/?preset=quickbooks&layout=xero-coded&categories=1&utm_source=seo&utm_medium=bank-page&utm_campaign=boa-xero#tool)

Sources: [Bank of America CSV format, beancount.io](https://beancount.io/tools/csv-to-beancount/bank-of-america.md) · [Xero "valid statement data" error, Invoice Data Extraction](https://invoicedataextraction.com/blog/xero-csv-import-errors)
