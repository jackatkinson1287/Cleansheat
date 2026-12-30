---
title: Import a Wells Fargo CSV into Xero, with categories
meta_description: Wells Fargo's CSV has no header row and two filler columns, so Xero can't map it. Fix it and import into Xero with account codes in a minute.
url: /banks/wells-fargo-statement-to-xero/
tool_preset: quickbooks
tool_layout: xero-coded
tool_categories: 1
---

# Import a Wells Fargo statement into Xero

To import a Wells Fargo CSV into Xero, add the missing column headings (Date, Amount, Description), delete the two filler columns, and import it as a statement. Importoro does all of this in one step, in your browser.

## What's in the Wells Fargo file

- **No header row.** The file starts straight with data.
- **Five columns:** date, amount, an asterisk, an empty column, then the description.
- **Check numbers** sit inside the description, such as "CHECK # 1234".

## Fix it by hand

Insert a top row and name the first column Date, the second Amount and the fifth Description. Delete columns 3 and 4, save as CSV, and map Description to Payee in Xero.

## Or let Importoro do it

1. Drop the file, or several months at once, up to 24, into Importoro.
2. Importoro recognises the layout, drops the filler columns and adds the headings. You get one Date, Payee, Amount file with overlaps removed.
3. "Xero, precoded" fills in account codes from Xero's standard chart, for example 420 for meals. Clear the code on any line that pays an invoice or bill already in Xero.
4. In Xero, open the bank account and choose Import a statement.

Older months that are only on PDF work too. Files never leave your browser. First 3 files each month are free.

[Clean my Wells Fargo file for Xero](https://importoro.com/?preset=quickbooks&layout=xero-coded&categories=1&utm_source=seo&utm_medium=bank-page&utm_campaign=wells-fargo-xero#tool)

Source: [Wells Fargo CSV format, beancount.io](https://beancount.io/tools/csv-to-beancount/wells-fargo.md)
