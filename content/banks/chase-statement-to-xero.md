---
title: Import a Chase bank statement into Xero, with categories
meta_description: Convert Chase CSV downloads or PDF statements into a Xero-ready statement file, with account codes so categories land in Xero.
url: /banks/chase-statement-to-xero/
tool_preset: quickbooks
tool_layout: xero-coded
tool_categories: 1
status: draft, not published
---

# Import a Chase statement into Xero

When the Xero bank feed misses months, or you're setting up a new Xero file, you need to import Chase history yourself. Xero's statement import wants Date, Payee and Amount; Chase's download has seven columns, and older months are only on PDF.

## Do it with CleanSheet

1. Download Chase activity as **Spreadsheet (CSV)** (commonly up to 24 months back for checking), or the PDF statements for older months.
2. Drop up to 24 files into CleanSheet. You get one file in date order with overlaps removed.
3. "Xero, precoded" is already chosen. CleanSheet fills in account codes from Xero's standard chart (for example 420 for meals). Type your tax rate exactly as it's named in Xero, and most lines arrive coded. Lines without a code, such as transfers, stay on the Reconcile tab as usual, and you can edit any code first. Clear the code on any line that pays an invoice or bill already in Xero, so it isn't recorded twice.
4. In Xero, open the bank account and choose Import a statement.

Chase dates are month first (08/01/2026) and purchases are already negative, so nothing needs flipping.

Files never leave your browser. First 3 files each month are free.

[Clean my Chase file for Xero](https://cleansheet.cleansheet.workers.dev/?preset=quickbooks&layout=xero-coded&categories=1&utm_source=seo&utm_medium=bank-page&utm_campaign=chase-xero#tool)

Source: [Chase CSV format, beancount.io](https://beancount.io/tools/csv-to-beancount/chase.md)
