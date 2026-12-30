/* Importoro: turns each message from the cleaner or the file readers into four plain parts:
   what happened, the problem it causes, what we changed, and how to fix it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroMessages = root.CleanSheetMessages = factory(); // old name kept until open branches move over
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NOT_CHANGED = 'Nothing. Your file wasn’t changed, and it never left your device.';
  const s = (n, one, many) => (String(n) === '1' ? one : many);
  const count = (n, one, many) => n + ' ' + s(n, one, many);

  // Each entry: a pattern for the message, then a function returning
  // { title, happened, problem, did, fix }. `m` is the regex match.
  const CATALOG = [
    // ---- Xero precoded statements ----
    [/^Xero needs a tax rate on every precoded line/, () => ({ title: 'Add a tax rate for Xero',
      happened: 'You chose a precoded Xero file, but the Tax rate box is empty.',
      problem: 'Xero only codes and reconciles lines that have an account code and a tax rate. Without one, it imports plain statement lines for you to code by hand.',
      did: 'Added the account codes and left the Tax rate column empty.',
      fix: 'Type a tax rate in the Tax rate box exactly as it’s named in Xero (Settings → Tax rates), for example “Tax Exempt” or “GST on Expenses”. Your download updates straight away.' })],
    [/^Only import a precoded statement for transactions that don’t pay an invoice/, () => ({ title: 'Check for invoices and bills first',
      happened: 'A precoded file makes Xero create a new spend or receive money transaction for every coded line.',
      problem: 'If a line is really a customer paying an invoice, or you paying a bill, that’s already in Xero, Xero ends up with the money twice.',
      did: 'Nothing. Your file is ready, and it never left your device.',
      fix: 'Clear the account code on any line that pays an invoice or bill (in the table below, or delete the code in the preview), or choose “Xero: Date, Payee, Amount” instead and match those lines on Xero’s Reconcile tab.' })],
    // ---- The file as a whole ----
    [/^The file is empty/, () => ({ title: 'The file is empty',
      happened: 'The file you added has nothing in it.',
      problem: 'There’s nothing to clean or import.',
      did: 'Nothing. There was nothing to clean.',
      fix: 'Check you picked the right file. If you exported it, export it again and make sure some rows were included.' })],
    [/^There are no rows under the header row/, () => ({ title: 'No rows under the headers',
      happened: 'The file has column names, but no data under them.',
      problem: 'There are no transactions or products to import.',
      did: 'Nothing. There were no rows to clean.',
      fix: 'Export the file again, and make sure the date range or filter includes some rows.' })],
    [/^(\d+) quote marks? (was|were) never closed/, (m) => ({ title: s(m[1], 'A quote mark is never closed', m[1] + ' quote marks are never closed'),
      happened: count(m[1], 'quote mark (") opens', 'quote marks (") open') + ' a cell but never ' + s(m[1], 'closes it', 'close them') + '.',
      problem: 'Left alone, it would swallow the rest of the file into one cell.',
      did: 'Kept the stray quote mark as plain text, so every row still reads correctly.',
      fix: 'Check the rows with a " in the preview. If one looks wrong, remove the stray " in your original and try again.' })],
    [/^(\d+) rows? (?:has|have) more values than there are headers/, (m) => ({ title: count(m[1], 'row has', 'rows have') + ' extra values',
      happened: s(m[1], 'A row has', 'Some rows have') + ' more cells than there are column names. Usually a comma inside a value wasn’t wrapped in quotes.',
      problem: 'A value may have been split across two columns.',
      did: 'Dropped the extra values from ' + s(m[1], 'that row', 'those rows') + '.',
      fix: 'Compare ' + s(m[1], 'that row', 'those rows') + ' with your original. If something is missing, save the file again as CSV from Excel (it adds the quotes for you) and try again.' })],
    [/^This file mixes currencies \(([^)]*)\)/, (m) => ({ title: 'More than one currency',
      happened: 'This file has amounts in ' + m[1] + '.',
      problem: 'A QuickBooks bank account holds only one currency, so the totals would be wrong.',
      did: 'Nothing. All rows are kept together in the cleaned file.',
      fix: 'Split the rows by currency and import each set into its own QuickBooks account.' })],

    [/^The first line, “(.*)”, was used as the column names/, (m) => ({ title: 'Check the column names',
      happened: 'The first line of your file, “' + m[1] + '”, was used as the column names, but the rows under it have more columns.',
      problem: 'If that line is a title, the columns have the wrong names.',
      did: 'Kept every line. We couldn’t tell for sure which one has the column names.',
      fix: 'If it’s a title, delete the lines above the real column names in your file and add it again. For a bank statement, choose QuickBooks at the top instead: it finds the columns by itself.' })],

    // ---- QuickBooks ----
    [/^No date column was found/, () => ({ title: 'No date column found',
      happened: 'None of the column names looks like a date column.',
      problem: 'QuickBooks needs a date for every transaction, so it will reject the file.',
      did: 'Cleaned the rest of the file. The Date column is left blank.',
      fix: 'Rename the date column to “Date” in your file, then try again.' })],
    [/^No description column was found/, () => ({ title: 'No description column found',
      happened: 'None of the column names looks like a description, payee or details column.',
      problem: 'QuickBooks needs a description to show what each transaction was.',
      did: 'Cleaned the rest of the file. The Description column is left blank.',
      fix: 'Rename the column with the payee or details to “Description”, then try again.' })],
    [/^No amount column was found/, () => ({ title: 'No amount column found',
      happened: 'None of the column names looks like an amount, debit or credit column.',
      problem: 'QuickBooks can’t import transactions without amounts.',
      did: 'Cleaned the rest of the file. The Amount column is left blank.',
      fix: 'Rename it to “Amount”, or use “Debit” and “Credit” columns for money out and in, then try again.' })],
    [/^(\d+) dates? could not be read/, (m) => ({ title: count(m[1], 'date couldn’t', 'dates couldn’t') + ' be read',
      happened: count(m[1], 'date is', 'dates are') + ' in a format we don’t recognise.',
      problem: 'QuickBooks rejects any row whose date isn’t in the same format as the rest.',
      did: 'Left ' + s(m[1], 'that date', 'those dates') + ' exactly as ' + s(m[1], 'it was', 'they were') + '.',
      fix: 'Find the row in the preview, click the date and type it as MM/DD/YYYY (for example 01/31/2026).' })],
    [/^(\d+) amounts? (?:is|are) not a number/, (m) => ({ title: count(m[1], 'amount isn’t', 'amounts aren’t') + ' a number',
      happened: 'The amount column has something other than a number in ' + count(m[1], 'row', 'rows') + '.',
      problem: 'QuickBooks will reject ' + s(m[1], 'that row', 'those rows') + '.',
      did: 'Left ' + s(m[1], 'that amount', 'those amounts') + ' exactly as ' + s(m[1], 'it was', 'they were') + '.',
      fix: 'Find the row in the preview and click the amount to type the right number, or delete the row if it isn’t a transaction.' })],
    [/^(\d+) rows? (?:don’t|doesn’t) add up with the running balance/, (m) => ({ title: count(m[1], 'row doesn’t', 'rows don’t') + ' add up',
      happened: 'We checked every amount against the running balance printed on your statement, and ' + count(m[1], 'row doesn’t', 'rows don’t') + ' match.',
      problem: 'A number was most likely misread or mistyped, so your books would be off.',
      did: 'Nothing. We highlighted ' + s(m[1], 'the row', 'the rows') + ' in red so you can check.',
      fix: 'Compare the red ' + s(m[1], 'row', 'rows') + ' below with your original and click the amount to correct it. The check reruns as you type.' })],
    [/^This statement has no running balance or totals/, () => ({ title: 'Double-check the numbers',
      happened: 'This statement was read from a photo or scan, and it has no running balance or totals.',
      problem: 'We can’t prove every number was read correctly.',
      did: 'Nothing. We read the numbers as carefully as we could.',
      fix: 'Compare the preview with your original before downloading. Numbers the reader was unsure of are underlined.' })],

    // ---- Shopify ----
    [/^No product title column was found/, () => ({ title: 'No product name column found',
      happened: 'None of the column names looks like a product name.',
      problem: 'Shopify needs a “Title” to create each product, so it will reject the file.',
      did: 'Cleaned the rest of the file. There’s no Title column in the output.',
      fix: 'Rename the column with your product names to “Title”, then try again.' })],
    [/^(\d+) products? ha(?:s|ve) no name \(rows? ([^)]*)\)/, (m) => ({ title: count(m[1], 'product has', 'products have') + ' no name',
      happened: s(m[1], 'Row ', 'Rows ') + m[2] + ' in the preview ' + s(m[1], 'has', 'have') + ' no product name, and ' + s(m[1], 'doesn’t', 'don’t') + ' say which size or colour of another product ' + s(m[1], 'it is', 'they are') + '.',
      problem: 'Shopify needs a “Title” for every product, so it will reject ' + s(m[1], 'that row', 'those rows') + '.',
      did: 'Left the name blank, and kept ' + s(m[1], 'the row', 'the rows') + ' apart from the product above.',
      fix: 'Click the empty Title in the preview and type the name, or delete the row in your file if it isn’t a product.' })],
    [/^(\d+) prices? (?:is|are) not a number/, (m) => ({ title: count(m[1], 'price isn’t', 'prices aren’t') + ' a number',
      happened: count(m[1], 'price has', 'prices have') + ' something other than a number in ' + s(m[1], 'it', 'them') + '.',
      problem: 'Shopify only accepts numbers there and will reject ' + s(m[1], 'that product', 'those products') + '.',
      did: 'Left ' + s(m[1], 'that price', 'those prices') + ' exactly as ' + s(m[1], 'it was', 'they were') + '.',
      fix: 'Find the price in the preview and click it to type a number like 19.99, or leave it blank.' })],
    [/^(\d+) (?:quantity or weight is|quantities or weights are) not a whole number/, (m) => ({ title: count(m[1], 'quantity isn’t', 'quantities aren’t') + ' a whole number',
      happened: count(m[1], 'stock or weight value has', 'stock or weight values have') + ' decimals or text in ' + s(m[1], 'it', 'them') + '.',
      problem: 'Shopify needs whole numbers for stock and weight.',
      did: 'Left ' + s(m[1], 'that value', 'those values') + ' exactly as ' + s(m[1], 'it was', 'they were') + '.',
      fix: 'Find it in the preview and click it to type a whole number like 12.' })],
    [/^(\d+) image links? (?:isn’t|aren’t) a web address Shopify can download \(rows? ([^)]*)\)/, (m) => ({ title: 'Image links Shopify can’t use',
      happened: count(m[1], 'image link', 'image links') + ' (row' + (m[1] === '1' ? ' ' : 's ') + m[2] + ' in the preview) ' + (m[1] === '1' ? 'is' : 'are') + ' not a full web address, such as a file on your computer or a link with no https://.',
      problem: 'Shopify downloads every image from its link while it imports. A link it can’t reach leaves that product without a picture.',
      did: 'Kept the link as it was.',
      fix: 'Upload the image somewhere public (your Shopify Files page works), then paste its https:// link into that row.' })],
    [/^(\d+) SKUs? appears? on more than one row \((.*)\)\. Shopify/, (m) => ({ title: 'Repeated SKUs',
      happened: count(m[1], 'SKU appears', 'SKUs appear') + ' on more than one row (' + m[2] + ').',
      problem: 'Shopify will treat each row as a separate item, which can create duplicate products.',
      did: 'Kept every row.',
      fix: 'If they’re the same product, delete the extra rows. If they’re different sizes or colours, give each one its own SKU.' })],

    [/^(\d+) rows? repeats? the same options as another row of the same product \((.*)\)\. Shopify/, (m) => ({ title: 'Duplicate variants',
      happened: count(m[1], 'row has', 'rows have') + ' the same product name and the same options as another row: ' + m[2] + '.',
      problem: 'Shopify can’t have two identical variants of one product, so it will reject the import.',
      did: 'Kept every row.',
      fix: 'Delete the extra row, or change its size or colour if it’s really a different variant.' })],

    // ---- Opening files ----
    [/^This PDF is password-protected/, () => ({ title: 'This PDF is locked',
      happened: 'The PDF is protected with a password.', problem: 'We can’t read anything inside it.',
      fix: 'Open it, choose Print → Save as PDF to make a copy without the password, then add that copy here.' })],
    [/^We couldn’t open this PDF/, () => ({ title: 'This PDF won’t open',
      happened: 'The PDF couldn’t be opened. It may be damaged or only partly downloaded.', problem: 'We can’t read anything inside it.',
      fix: 'Download it again from your bank or supplier, then try once more.' })],
    [/^We couldn’t find a table in this scanned PDF/, () => ({ title: 'No table found in this scan',
      happened: 'We read the scanned pages but couldn’t make out rows and columns.', problem: 'There’s nothing to turn into a spreadsheet.',
      fix: 'If the scan is faint or blurry, scan it again at 300 dpi. Or download the statement as CSV, Excel or a regular PDF instead.' })],
    [/^We couldn’t find a table in this file/, () => ({ title: 'No table found in this file',
      happened: 'The file has text in it, but no rows and columns.', problem: 'Importoro turns tables, like bank exports and price lists, into clean imports.',
      fix: 'Check it’s the right file. Export it from your bank, Shopify or spreadsheet as CSV or Excel, or paste the rows into the paste box.' })],
    [/^We couldn’t find a table in this PDF/, () => ({ title: 'No table found in this PDF',
      happened: 'This PDF has no rows and columns we could read.', problem: 'Importoro turns tables, like bank statements and price lists, into spreadsheets.',
      fix: 'Check it’s the right file. If your bank or supplier offers a CSV or Excel download, use that instead.' })],
    [/^We couldn’t find a table in this Word/, () => ({ title: 'No table found in this document',
      happened: 'This Word document has no table in it.', problem: 'Importoro reads the rows and columns of a table.',
      fix: 'Put the data in a table (Insert → Table), or paste the rows into the “paste your data” box instead.' })],
    [/^We couldn’t open this Word document/, () => ({ title: 'This Word file won’t open',
      happened: 'The document couldn’t be opened. It may be damaged or in an older format.', problem: 'We can’t read anything inside it.',
      fix: 'Open it in Word or Google Docs and save it again as .docx or PDF, then try again.' })],
    [/^This document type can’t be read/, () => ({ title: 'This file type isn’t supported',
      happened: 'This kind of file isn’t one we can read.', problem: 'We read CSV, Excel (.xlsx), PDF, Word (.docx) and photos.',
      fix: 'Save the file as Word (.docx) or PDF, then add that file here.' })],
    [/^This is an older Excel file \(\.xls\)/, () => ({ title: 'Older Excel file (.xls)',
      happened: 'This is the pre-2007 Excel format.', problem: 'Browsers can’t open it.',
      fix: 'Open it in Excel and choose File → Save As → Excel Workbook (.xlsx) or CSV, then add that file here.' })],
    [/^The first sheet of this Excel file is empty|^This Excel file is empty/, () => ({ title: 'The spreadsheet is empty',
      happened: 'We opened the Excel file but found no data in it.', problem: 'There’s nothing to clean.',
      fix: 'Check you picked the right file, and that the data isn’t on a hidden sheet.' })],
    [/^We couldn’t open this Excel file/, () => ({ title: 'This Excel file won’t open',
      happened: 'The Excel file couldn’t be opened. It may be damaged or saved in an unusual way.', problem: 'We can’t read anything inside it.',
      fix: 'In Excel, choose File → Save As → CSV UTF-8, then add that file here.' })],
    [/^This looks like an Excel or other non-CSV file/, () => ({ title: 'This isn’t a CSV file',
      happened: 'The file looks like a spreadsheet or another document, not plain CSV text.', problem: 'It can’t be read as rows of text.',
      fix: 'In Excel or Google Sheets, choose File → Save As (or Download) → CSV, then add that file here.' })],
    [/^Your browser could not read that file/, () => ({ title: 'The file couldn’t be read',
      happened: 'Your browser wasn’t able to open the file.', problem: 'We can’t see what’s inside it.',
      fix: 'Save it again as CSV and try once more. If it’s in iCloud or Google Drive, download it to your device first.' })],
    [/^Something went wrong reading this file/, () => ({ title: 'Something went wrong',
      happened: 'We hit an unexpected problem while reading this file.', problem: 'The file couldn’t be cleaned.',
      fix: 'Try saving it again as CSV. If it keeps happening, email us the file and we’ll fix it.' })],

    [/^You added\b/, () => ({ title: 'Too many files at once',
      happened: 'You added more than 24 files in one go.', problem: 'Reading that many at once could freeze your browser.',
      fix: 'Add up to 24 files at a time, download the combined file, then do the rest.' })],
    [/^We couldn’t read any of the\b/, () => ({ title: 'None of the files could be read',
      happened: 'We tried every file you added, and none of them could be opened.', problem: 'There’s nothing to combine.',
      fix: 'Add the files one at a time. Each one will show exactly what’s wrong with it and how to fix it.' })],

    // ---- Photos ----
    [/^Your browser can’t open this picture format/, () => ({ title: 'Photo format not supported',
      happened: 'Your browser can’t open this kind of picture (often HEIC photos on older devices).', problem: 'We can’t read the text in it.',
      fix: 'On iPhone, share the photo as JPEG or take a screenshot of it, then add that here.' })],
    [/^We couldn’t open this picture/, () => ({ title: 'This picture won’t open',
      happened: 'The picture couldn’t be opened. It may be damaged or only partly downloaded.', problem: 'We can’t read the text in it.',
      fix: 'Save or download the picture again, or take a screenshot of it, then add that here.' })],
    [/^We couldn’t find a table in this photo/, () => ({ title: 'No table found in this photo',
      happened: 'We read the photo but couldn’t make out rows and columns.', problem: 'There’s nothing to turn into a spreadsheet.',
      fix: 'Take the photo straight on, in good light, with the whole table in the frame and the text sharp, then try again.' })],
    [/^We couldn’t read this photo/, () => ({ title: 'The photo couldn’t be read',
      happened: 'Something went wrong reading the text in your photo.', problem: 'The photo couldn’t be cleaned.',
      fix: 'Try again, or use the CSV, Excel or PDF version of the statement.' })],
    [/^The text reader couldn’t be downloaded/, () => ({ title: 'You seem to be offline',
      happened: 'Reading photos and scans needs a one-time download of the text reader, and it didn’t arrive.', problem: 'Photos and scans can’t be read yet.',
      fix: 'Check your internet connection and try again. Once it’s downloaded, it works offline.' })],

    // ---- Clipboard ----
    [/^Your clipboard is empty/, () => ({ title: 'Nothing to paste',
      happened: 'You tapped Paste, but your clipboard is empty.', problem: 'There’s nothing to clean.',
      fix: 'Copy a photo, a file or some rows first, then tap Paste again.' })],
    [/^Your browser didn’t allow reading the clipboard/, () => ({ title: 'Clipboard access was blocked',
      happened: 'Your browser didn’t let the page read what you copied.', problem: 'We can’t see what you copied.',
      fix: 'Tap “paste your data” and paste into the box instead, or choose the file.' })],

    // ---- Good news ----
    [/^✓ Verified: every amount adds up[^(]*\(([^)]*)\)/, (m) => ({ title: 'Verified: every amount checks out',
      happened: 'Each amount matches the running balance printed on your statement (' + m[1].replace(/;.*/, '') + ').' })],
    [/^✓ Totals match: the (.*) add up/, (m) => ({ title: 'Totals match',
      happened: 'The ' + m[1] + ' add up to a total printed on your statement.' })],
    [/^Fixed (\d+) misread amounts? \(rows ([^)]*)\)/, (m) => ({ title: 'Fixed ' + count(m[1], 'misread amount', 'misread amounts'),
      happened: s(m[1], 'Row ', 'Rows ') + m[2] + ' didn’t match the running balance printed on your statement.',
      problem: 'The reader had most likely misread a digit.',
      did: 'Corrected ' + s(m[1], 'the amount', 'the amounts') + ' to match the balance. ' + s(m[1], 'It’s', 'They’re') + ' marked in blue below.',
      fix: 'Nothing to do, but you can compare ' + s(m[1], 'it', 'them') + ' with your original if you like.' })]
  ];

  /** Returns { title, happened, problem, did, fix }. Unknown messages keep their text as "happened". */
  function explain(text) {
    const t = String(text || '').trim();
    for (const [re, fn] of CATALOG) {
      const m = t.match(re);
      if (m) {
        const x = fn(m, t);
        if (x.fix && !x.did) x.did = NOT_CHANGED;
        return x;
      }
    }
    return { title: '', happened: t };
  }

  return { explain, CATALOG };
}));
