---
title: Import a Wells Fargo CSV into QuickBooks Online
meta_description: Wells Fargo's CSV has no header row and five odd columns, so QuickBooks can't map it. Here's how to fix it in a minute.
url: /banks/wells-fargo-statement-to-quickbooks/
tool_preset: quickbooks
tool_layout: 3
tool_categories: 1
status: draft, not published
---

# Import a Wells Fargo CSV into QuickBooks Online

Wells Fargo's comma-delimited download is one of the hardest bank files to import, because QuickBooks needs headers to map columns and Wells Fargo doesn't include any.

## What's in the Wells Fargo file

- **No header row.** The file starts straight with data.
- **Five columns:** date, amount, an asterisk, an empty column, then the description.
- **The asterisk** just marks a posted transaction, and the empty column holds nothing.
- **Check numbers** sit inside the description ("CHECK # 1234"), not in their own column.

## Fix it by hand

Insert a top row, name the first column Date, second Amount, fifth Description, delete columns 3 and 4, and save as CSV.

## Or let CleanSheet do it

Drop the file (or several months at once, up to 24) into CleanSheet with QuickBooks selected. It recognises the layout, drops the filler columns, adds the headers and hands back one Date, Description, Amount file in date order with overlaps removed. Then upload it under Banking > Upload transactions.

Older months only available as PDF statements work too. Files never leave your browser. First 3 files each month are free.

[Clean my Wells Fargo file](https://cleansheet.cleansheet.workers.dev/?preset=quickbooks&layout=3&categories=1&utm_source=seo&utm_medium=bank-page&utm_campaign=wells-fargo-quickbooks#tool)

Source: [Wells Fargo CSV format, beancount.io](https://beancount.io/tools/csv-to-beancount/wells-fargo.md)
