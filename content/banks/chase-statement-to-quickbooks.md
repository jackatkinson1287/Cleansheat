---
title: Import a Chase bank statement into QuickBooks Online (CSV)
meta_description: Turn a Chase checking or credit card download into a CSV QuickBooks Online accepts first time, including older months that are only on PDF.
url: /banks/chase-statement-to-quickbooks/
tool_preset: quickbooks
tool_layout: 3
tool_categories: 1
status: draft, not published
---

# Import a Chase statement into QuickBooks Online

QuickBooks' bank feed only pulls about 90 days by default, so catching up older Chase activity means uploading a file yourself. Here's how to get one QuickBooks accepts.

## What Chase gives you

- **Spreadsheet (CSV) download:** seven columns for checking, savings and Chase cards, dates written month first (08/01/2026), purchases already negative. It only covers activity still online, commonly the last 24 months for checking and less for some cards.
- **PDF statements:** for anything older, or when you need the exact statement period.

## Why the upload fails

QuickBooks wants three columns, Date, Description and Amount. The Chase file has extra columns (type, balance, check number) that confuse the mapping step, and a PDF can't be uploaded at all.

## Do it in a minute with CleanSheet

1. In Chase, download the account activity as **Spreadsheet (CSV)**, or the PDF statements for older months.
2. Drop them into CleanSheet with QuickBooks selected. You can drop up to 24 statements at once; you get one file back in date order with overlapping transactions removed.
3. Download the 3-column file and upload it in QuickBooks under Banking > Upload transactions.

Tick "Add a Category column" to get suggested categories for your own review. QuickBooks ignores that column on upload, so categorize inside QuickBooks as usual.

Tip: QuickBooks accepts bank CSV files up to 350 KB and 1,000 rows, so split a full year of a busy account into a few uploads.

Files never leave your browser. First 3 files each month are free.

[Clean my Chase file](https://cleansheet.cleansheet.workers.dev/?preset=quickbooks&layout=3&categories=1&utm_source=seo&utm_medium=bank-page&utm_campaign=chase-quickbooks#tool)

Sources: [Chase CSV format, beancount.io](https://beancount.io/tools/csv-to-beancount/chase.md) · [QuickBooks 90-day download note](https://quickbooks.intuit.com/learn-support/en-us/banking/does-anyone-know-how-to-download-more-than-24-months-of/00/829892) · [QuickBooks CSV size limit](https://quickbooks.intuit.com/learn-support/en-us/banking/i-cannot-download-the-csv-files-of-my-older-statements/00/1576723)
