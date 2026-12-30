/* How to fix each problem a customer can run into, for the help chat.
   The first list follows the messages the site itself shows (assets/messages.js): when one of those changes, change it here too. */
export const FIXES = `
MESSAGES THE SITE SHOWS, AND THE FIX
Opening a file
- "This PDF is locked" / password-protected: open it, choose Print, Save as PDF to make a copy without the password, then add the copy.
- "This PDF won't open": it is damaged or half downloaded. Download it again from the bank or supplier.
- "No table found in this PDF" or "in this file": check it is the right file. If the bank offers a CSV or Excel download, use that instead, or copy the rows and use "paste your data".
- "No table found in this scan": scan again at 300 dpi, or use the bank's CSV, Excel or normal PDF.
- "No table found in this photo" / "The photo couldn't be read": take it straight on, in good light, the whole table in the frame and the text sharp.
- "Photo format not supported" (HEIC): share the photo as JPEG, or take a screenshot of it and add that.
- "Older Excel file (.xls)": in Excel choose File, Save As, Excel Workbook (.xlsx) or CSV.
- "This Excel file won't open" / "This isn't a CSV file": in Excel or Google Sheets save or download it as CSV (CSV UTF-8 in Excel), then add that.
- "The spreadsheet is empty" / "The file is empty" / "No rows under the headers": check it is the right file, the data isn't on a hidden sheet, and export again with a date range that includes rows.
- "This Word file won't open" / "No table found in this document": save it again as .docx or PDF, and put the data in a table.
- "The file couldn't be read": save it again as CSV. If it is in iCloud or Google Drive, download it to the device first.
- "Too many files at once": add up to 24 at a time. "None of the files could be read": add them one at a time to see what is wrong with each.
- "You seem to be offline" / text reader couldn't be downloaded: check the internet connection and try again. A work network or ad blocker can also block it.
- "Clipboard access was blocked": click "paste your data" and paste into the box, or choose the file.
- "Something went wrong": save the file again as CSV and try once more.
- "Check the column names": the first line looks like a title, not column names. Delete the lines above the real column names and add the file again. For a bank statement, choose QuickBooks instead.
Bank files
- "No date / description / amount column found": rename that column in the file to Date, Description or Amount (or Debit and Credit), then add it again.
- "Dates couldn't be read" / "amount isn't a number": click the cell in the preview and type it correctly, for example 01/31/2026 or 45.00.
- "Row doesn't add up" (red): a digit was likely misread. Compare the red rows with the statement and click the amount to correct it. The check runs again by itself.
- "Double-check the numbers": the statement has no running balance, so compare the preview with the original.
- "More than one currency": split the rows by currency and import each set into its own account.
- "Add a tax rate for Xero": type it in the Tax rate box exactly as named in Xero under Settings, Tax rates.
- "Extra values" in a row: usually a comma inside a value. Save the file again as CSV from Excel and try again.
Shopify files
- "No product name column found": rename that column to Title.
- "Product has no name": click the empty Title in the preview and type the name, or delete the row if it isn't a product.
- "Price isn't a number" / "quantity isn't a whole number": click it in the preview and type a number like 19.99 or 12.
- "Repeated SKUs": delete the extra rows if they are the same product, or give each size or colour its own SKU.
- "Duplicate variants": delete the extra row, or change its size or colour.
- "Image links Shopify can't use": put the image in Shopify under Content, Files, then paste its https:// link into the row.

OTHER PROBLEMS
- Download button does nothing: check the browser's downloads list and that downloads from the site aren't blocked, then try another browser such as Chrome, Edge or Safari.
- Page stuck or slow: reload the page and add the file again. For photos, wait for the text reader the first time. For a very big file, split it in two.
- Site looks broken or a button is missing: reload the page, then try a private window or another browser. An extension can cause it.
- "You've used your 3 free files this month": the count starts again next month, or Pro has no limit. Previews stay free. The count is kept per browser.
- One row, or a few, show money in as money out: click that amount in the preview and delete its minus sign (or add one if it should be money out). Never suggest "Swap money in and money out" for this, because it flips every row.
- Every row has money in and out the wrong way round: tick "Swap money in and money out".
- Day and month are swapped: change "Date format" in the tool, shown after choosing QuickBooks.
- Rows are missing: exact repeats and blank rows are removed. Untick "Remove duplicate rows" or "Drop blank rows" to keep them.
- A column is missing in a QuickBooks file: untick "Keep only QuickBooks columns" (it says Xero when a Xero layout is chosen).
- Saved corrections, setups or clients are gone: they live in one browser. Clearing browser data, a private window or another computer has none of them. Use "Add from a backup" if they saved one. They can't be got back without a backup.
- QuickBooks says duplicates: Pro can leave out payments already there, under "Skip what's already in QuickBooks".
- QuickBooks still rejects the file: check that they added the downloaded file and not the original, didn't open and save it in Excel first (that can change the dates), and picked the same date format in QuickBooks.
- Shopify still rejects the file: check that they imported the downloaded file, and look at the exact message and line number it shows.

PRO AND PAYMENT PROBLEMS, IN THE ORDER TO TRY
- Paid but Pro isn't unlocked: 1) reload the page. 2) Click Log in and enter the exact email on the Stripe receipt and the last 4 digits of the card. 3) If they paid with Apple Pay, Google Pay or Link, those 4 digits can differ from the real card, so use the invoice number on the receipt instead.
- "Those details don't match a Pro subscription": try another email they may have used, check for typing mistakes, and use the invoice number from the Stripe receipt.
- "This checkout link has already been used": click Log in instead.
- "Too many tries": wait a minute.
- Pro stopped working: log in again. If the subscription ended or the card failed, open Account, Payment, "Manage plan" to check it.
- Card declined or payment failed: open Account, Payment, "Manage plan" and update the card, or ask the bank. Stripe tries again by itself, and Pro keeps working while it does.
- Charged after cancelling, or angry about a charge: say sorry first. Then check in "Manage plan" that it shows as cancelled, and compare the date of the charge with the date they cancelled.
- Charged twice: a common cause is paying again with a second email instead of logging in, which makes two subscriptions. 1) Search their inboxes for two Stripe receipts sent to different emails. 2) Log in on Importoro with the extra email and cancel that one in "Manage plan". 3) Ask a person to check the extra charge.
- Invoice or receipt: open Account, Payment, "Manage plan", where all invoices can be downloaded.
`;
