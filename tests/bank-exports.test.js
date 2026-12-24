// Column layouts of 39 real bank, card and payment app exports, with made-up transactions.
// Each has the rows it must come out as: [date, signed amount, words in the description].
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');

const EXPORTS = {
chaseChk:[`Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,01/30/2026,"AMAZON MKTPL*2X4 WA",-45.10,DEBIT_CARD,954.90,,
CREDIT,01/29/2026,"ORIG CO NAME:STRIPE",500.00,ACH_CREDIT,1000.00,,
CHECK,01/28/2026,"CHECK 1023",-100.00,CHECK_PAID,500.00,1023,`,[['01/30/2026',-45.10,'AMAZON'],['01/29/2026',500,'STRIPE'],['01/28/2026',-100,'CHECK 1023']]],
chaseCard:[`Transaction Date,Post Date,Description,Category,Type,Amount,Memo
01/20/2026,01/21/2026,STAPLES 0012,Office,Sale,-20.50,
01/22/2026,01/22/2026,Payment Thank You - Web,,Payment,300.00,`,[['01/20/2026',-20.5,'STAPLES'],['01/22/2026',300,'Payment']]],
bofa:[`Description,,Summary Amt.
Beginning balance as of 01/01/2026,,"1,000.00"
Total credits,,"500.00"
Total debits,,"-45.10"
Ending balance as of 01/31/2026,,"1,454.90"

Date,Description,Amount,Running Bal.
01/01/2026,Beginning balance as of 01/01/2026,,"1,000.00"
01/05/2026,"ZELLE FROM JOE","500.00","1,500.00"
01/06/2026,"SHELL OIL","-45.10","1,454.90"`,[['01/05/2026',500,'ZELLE'],['01/06/2026',-45.1,'SHELL']]],
bofaCard:[`Posted Date,Reference Number,Payee,Address,Amount
01/05/2026,24692160,"UBER TRIP","SAN FRANCISCO CA",-12.30
01/09/2026,24692161,"PAYMENT - THANK YOU","",100.00`,[['01/05/2026',-12.3,'UBER'],['01/09/2026',100,'PAYMENT']]],
wells:[`"01/30/2026","-4.50","*","","PURCHASE STARBUCKS"
"01/29/2026","1200.00","*","","DEPOSIT"
"01/28/2026","-300.00","*","1044","CHECK # 1044"`,[['01/30/2026',-4.5,'STARBUCKS'],['01/29/2026',1200,'DEPOSIT'],['01/28/2026',-300,'CHECK']]],
capOneCard:[`Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-01-20,2026-01-21,1234,LOWES #01,Merchandise,88.12,
2026-01-22,2026-01-22,1234,CAPITAL ONE AUTOPAY PYMT,Payment/Credit,,400.00`,[['01/20/2026',-88.12,'LOWES'],['01/22/2026',400,'AUTOPAY']]],
capOne360:[`Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance
5678,Debit Card Purchase - TARGET,01/20/26,Debit,30.00,970.00
5678,Deposit from PAYROLL,01/19/26,Credit,200.00,1000.00`,[['01/20/2026',-30,'TARGET'],['01/19/2026',200,'PAYROLL']]],
amex:[`Date,Description,Card Member,Account #,Amount
01/20/2026,DELTA AIR LINES,JACK A,-71001,320.00
01/15/2026,AUTOPAY PAYMENT - THANK YOU,JACK A,-71001,-500.00
01/12/2026,OFFICE DEPOT,JACK A,-71001,41.00
01/11/2026,UBER,JACK A,-71001,11.00`,[['01/20/2026',-320,'DELTA'],['01/15/2026',500,'AUTOPAY'],['01/12/2026',-41,'OFFICE'],['01/11/2026',-11,'UBER']]],
discover:[`Trans. Date,Post Date,Description,Amount,Category
01/20/2026,01/20/2026,KROGER,55.20,Supermarkets
01/21/2026,01/21/2026,SHELL,25.20,Gasoline
01/22/2026,01/22/2026,INTERNET PAYMENT - THANK YOU,-200.00,Payments and Credits`,[['01/20/2026',-55.2,'KROGER'],['01/21/2026',-25.2,'SHELL'],['01/22/2026',200,'PAYMENT']]],
citi:[`Status,Date,Description,Debit,Credit
Cleared,01/20/2026,"COSTCO WHSE",120.00,
Cleared,01/22/2026,"ONLINE PAYMENT, THANK YOU",,-300.00`,[['01/20/2026',-120,'COSTCO'],['01/22/2026',300,'PAYMENT']]],
usbank:[`"Date","Transaction","Name","Memo","Amount"
"2026-01-20","DEBIT","WEB AUTHORIZED PMT VENMO","Download from usbank.com.","-25.00"
"2026-01-21","CREDIT","MOBILE CHECK DEPOSIT","Download from usbank.com.","125.00"`,[['01/20/2026',-25,'VENMO'],['01/21/2026',125,'DEPOSIT']]],
pnc:[`Date,Description,Withdrawals,Deposits,Balance
01/20/2026,ACH DEBIT GUSTO,"$1,500.00",,"$500.00"
01/21/2026,DEPOSIT,,"$2,000.00","$2,500.00"`,[['01/20/2026',-1500,'GUSTO'],['01/21/2026',2000,'DEPOSIT']]],
td:[`Date,Bank RTN,Account Number,Transaction Type,Description,Debit,Credit,Check Number,Account Running Balance
2026-01-20,031101266,4321,DEBIT,"DEBIT CARD PURCHASE, WAWA",15.5,,,984.5
2026-01-21,031101266,4321,CREDIT,"ACH DEPOSIT, SQUARE",,200,,1184.5`,[['01/20/2026',-15.5,'WAWA'],['01/21/2026',200,'SQUARE']]],
ally:[`Date, Time, Amount, Type, Description
2026-01-20, 02:10:11, -50, Withdrawal, "Check Paid #101"
2026-01-21, 02:10:11, 500.25, Deposit, "Direct Deposit"`,[['01/20/2026',-50,'Check'],['01/21/2026',500.25,'Direct']]],
paypal:[`"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","From Email Address","To Email Address","Transaction ID"
"01/20/2026","10:11:12","PST","Jane Doe","Website Payment","Completed","USD","100.00","-3.20","96.80","j@x.com","me@x.com","1AB"
"01/21/2026","10:11:12","PST","GoDaddy","PreApproved Payment","Completed","USD","-20.00","0.00","-20.00","me@x.com","g@x.com","2AB"
"01/22/2026","10:11:12","PST","","General Withdrawal","Completed","USD","-76.80","0.00","-76.80","","","3AB"`,[['01/20/2026',96.8,'Jane'],['01/21/2026',-20,'GoDaddy'],['01/22/2026',-76.8,'Withdrawal']]],
stripe:[`id,Type,Source,Amount,Fee,Net,Currency,Created (UTC),Available On (UTC),Description
txn_1,charge,ch_1,50.00,1.75,48.25,usd,2026-01-20 10:00,2026-01-22 00:00,Order 1001
txn_2,payout,po_1,-48.25,0.00,-48.25,usd,2026-01-22 10:00,2026-01-22 00:00,STRIPE PAYOUT`,[['01/20/2026',48.25,'1001'],['01/22/2026',-48.25,'PAYOUT']]],
venmo:[`Account Statement - (@jack) ,,,,,,,,,
Account Activity,,,,,,,,,
,ID,Datetime,Type,Status,Note,From,To,Amount (total),Amount (tip)
,,,,,,,,,
,33,2026-01-20T17:01:02,Payment,Complete,Lunch,Jack A,Bob B,- $20.00,
,34,2026-01-21T17:01:02,Payment,Complete,Rent,Sue C,Jack A,+ $500.00,
,,,,,,,,,`,[['01/20/2026',-20,'Lunch'],['01/21/2026',500,'Rent']]],
barclays:[`Number,Date,Account,Amount,Subcategory,Memo
 ,20/01/2026,20-00-00 12345678,-15.00,PAYMENT,"TESCO STORES 2041    ON 19 JAN"
 ,21/01/2026,20-00-00 12345678,250.00,FT,"ACME LTD INV 12"`,[['01/20/2026',-15,'TESCO'],['01/21/2026',250,'ACME']]],
hsbcUK:[`20/01/2026,TESCO STORES 2041,-15.00
21/01/2026,ACME LTD,"1,250.00"`,[['01/20/2026',-15,'TESCO'],['01/21/2026',1250,'ACME']]],
lloyds:[`Transaction Date,Transaction Type,Sort Code,Account Number,Transaction Description,Debit Amount,Credit Amount,Balance
21/01/2026,DEB,'30-00-00,12345678,TESCO,15.00,,985.00
20/01/2026,FPI,'30-00-00,12345678,ACME LTD,,250.00,1000.00`,[['01/21/2026',-15,'TESCO'],['01/20/2026',250,'ACME']]],
nationwide:[`"Account Name:","FlexDirect ****12345"
"Account Balance:","£985.00"
"Available Balance: ","£985.00"

"Date","Transaction type","Description","Paid out","Paid in","Balance"
"20 Jan 2026","Contactless Payment","TESCO","£15.00","","£985.00"
"21 Jan 2026","Bank credit","ACME","","£250.00","£1,235.00"`,[['01/20/2026',-15,'TESCO'],['01/21/2026',250,'ACME']]],
monzo:[`Transaction ID,Date,Time,Type,Name,Emoji,Category,Amount,Currency,Local amount,Local currency,Notes and #tags,Address,Receipt,Description,Category split,Money Out,Money In
tx_1,20/01/2026,08:00:01,Card payment,Pret,🥪,Eating out,-5.50,GBP,-5.50,GBP,,1 High St,,PRET A MANGER LONDON,,-5.50,
tx_2,21/01/2026,08:00:01,Faster payment,ACME,,Income,250.00,GBP,250.00,GBP,,,,INV 12,,,250.00`,[['01/20/2026',-5.5,'P'],['01/21/2026',250,'']]],
starling:[`Date,Counter Party,Reference,Type,Amount (GBP),Balance (GBP),Spending Category,Notes
20/01/2026,Tesco,TESCO 2041,CONTACTLESS,-15.00,985.00,GROCERIES,
21/01/2026,ACME Ltd,INV 12,FASTER PAYMENT,250.00,1235.00,INCOME,`,[['01/20/2026',-15,'T'],['01/21/2026',250,'']]],
revolut:[`Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-01-20 10:00:00,2026-01-21 03:00:00,Uber,-12.00,0.00,GBP,COMPLETED,988.00
TRANSFER,Current,2026-01-21 10:00:00,2026-01-21 10:00:01,To Bob,-50.00,0.50,GBP,COMPLETED,937.50
CARD_PAYMENT,Current,2026-01-22 10:00:00,,Hotel,-99.00,0.00,GBP,REVERTED,`,[['01/21/2026',-12,'Uber'],['01/21/2026',-50.5,'Bob']]],
wise:[`"TransferWise ID",Date,Amount,Currency,Description,"Payment Reference","Running Balance","Exchange From","Exchange To","Exchange Rate","Payer Name","Payee Name","Payee Account Number",Merchant,"Total fees"
CARD-1,20-01-2026,-12.00,EUR,"Card transaction of 12.00 EUR issued by Bolt",,88.00,,,,,,,Bolt,0.00
TRANSFER-2,21-01-2026,250.00,EUR,"Received money from ACME","INV 12",338.00,,,,ACME,,,,0.60`,[['01/20/2026',-12,'Bolt'],['01/21/2026',250,'ACME']]],
cba:[`20/01/2026,"-4.50","COFFEE SHOP SYDNEY AU","+995.50"
19/01/2026,"+1000.00","Salary ACME","+1000.00"`,[['01/20/2026',-4.5,'COFFEE'],['01/19/2026',1000,'Salary']]],
nab:[`Date,Amount,Account Number,,Transaction Type,Transaction Details,Balance,Category,Merchant Name
20 Jan 26,-4.50,084-123 1234,,DEBIT CARD PURCHASE,COFFEE SHOP,995.50,Food,Coffee Shop
19 Jan 26,1000.00,084-123 1234,,INTER-BANK CREDIT,SALARY ACME,1000.00,Income,`,[['01/20/2026',-4.5,'COFFEE'],['01/19/2026',1000,'SALARY']]],
westpac:[`Bank Account,Date,Narrative,Debit Amount,Credit Amount,Balance,Categories,Serial
032123456,20/01/2026,"DEBIT CARD PURCHASE COLES",45.00,,955.00,POS,
032123456,19/01/2026,"DEPOSIT ACME",,1000.00,1000.00,DEP,`,[['01/20/2026',-45,'COLES'],['01/19/2026',1000,'ACME']]],
rbc:[`"Account Type","Account Number","Transaction Date","Cheque Number","Description 1","Description 2","CAD$","USD$"
Chequing,12345-1234567,1/20/2026,,"INTERAC PURCHASE","TIM HORTONS",-4.50,,
Chequing,12345-1234567,1/21/2026,,"PAYROLL DEPOSIT","ACME",1000.00,,`,[['01/20/2026',-4.5,'TIM HORTONS'],['01/21/2026',1000,'PAYROLL']]],
bmo:[`Following data is valid as of 20260131120000 (Year/Month/Day/Hour/Minute/Second)

First Bank Card,Transaction Type,Date Posted, Transaction Amount,Description
'5191230000000000',DEBIT,20260120,-4.5,[PR]TIM HORTONS
'5191230000000000',CREDIT,20260121,1000.0,[DN]ACME PAY`,[['01/20/2026',-4.5,'TIM'],['01/21/2026',1000,'ACME']]],
sparkasse:[`"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"
"DE12";"20.01.26";"20.01.26";"KARTENZAHLUNG";"EINKAUF";"REWE MARKT";"DE33";"XX";"-23,45";"EUR";"Umsatz gebucht"
"DE12";"21.01.26";"21.01.26";"GUTSCHRIFT";"RE 12";"ACME GMBH";"DE33";"XX";"1.250,00";"EUR";"Umsatz gebucht"`,[['01/20/2026',-23.45,''],['01/21/2026',1250,'']]],
ingNL:[`"Datum","Naam / Omschrijving","Rekening","Tegenrekening","Code","Af Bij","Bedrag (EUR)","Mutatiesoort","Mededelingen"
"20260120","Albert Heijn","NL12","","BA","Af","23,45","Betaalautomaat","Pasvolgnr"
"20260121","ACME BV","NL12","NL33","OV","Bij","1250,00","Overschrijving","INV 12"`,[['01/20/2026',-23.45,'Albert'],['01/21/2026',1250,'ACME']]],
mercury:[`Date (UTC),Description,Amount,Status,Source Account,Bank Description,Reference,Note,Last Four Digits
01-20-2026,AWS,-120.55,Sent,Mercury Checking ••1234,AMAZON WEB SERVICES,,,1234
01-21-2026,Stripe,900.00,Sent,Mercury Checking ••1234,STRIPE TRANSFER,,,
01-22-2026,Bad vendor,-70.00,Failed,Mercury Checking ••1234,X,,,`,[['01/20/2026',-120.55,'AWS'],['01/21/2026',900,'Stripe']]],
shopifyPayout:[`Transaction Date,Type,Order,Card Brand,Card Source,Payout Status,Payout Date,Available On,Checkout,Payment Method Name,Amount,Fee,Net,Currency
2026-01-20 10:00:00 -0500,charge,#1001,visa,online,paid,2026-01-22,2026-01-22,#1,card,50.00,1.75,48.25,USD
2026-01-21 10:00:00 -0500,refund,#1001,visa,online,paid,2026-01-23,2026-01-23,#1,card,-50.00,0.00,-50.00,USD`,[['01/20/2026',48.25,'1001'],['01/21/2026',-50,'1001']]],
square:[`Date,Time,Time Zone,Category,Item,Gross Sales,Discounts,Net Sales,Tax,Transaction ID
01/20/26,10:00:00,Eastern,Drinks,Latte,$5.00,$0.00,$5.00,$0.40,abc
01/20/26,10:05:00,Eastern,Drinks,Tea,"$1,003.00",$0.00,"$1,003.00",$0.24,abd`,[['01/20/2026',5,'Latte'],['01/20/2026',1003,'Tea']]],
truist:[`Posted Date,Transaction Date,Transaction Type,Check/Serial #,Full description,Merchant name,Category name,Sub-category name,Amount,Daily Posted Balance
01/20/2026,01/19/2026,Debit,,DEBIT CARD PURCHASE PUBLIX,Publix,Food,Groceries,($45.10),$954.90
01/21/2026,01/21/2026,Credit,,ACH ACME,,Income,,$100.00,$1054.90`,[['01/19/2026',-45.1,'PUBLIX'],['01/21/2026',100,'ACME']]],
pending:[`Date,Description,Amount,Status
01/20/2026,A SHOP,-10.00,Posted
01/21/2026,B SHOP,-11.00,Pending`,[['01/20/2026',-10,'A SHOP'],['01/21/2026',-11,'B SHOP']]],
drcr:[`Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance
20 Jan 2026,20 Jan 2026,TO TRANSFER-UPI/DR/123/SWIGGY,,"1,23,456.00", ,"2,00,000.00"
21 Jan 2026,21 Jan 2026,BY TRANSFER-NEFT,, ,"50,000.00","2,50,000.00"`,[['01/20/2026',-123456,'SWIGGY'],['01/21/2026',50000,'NEFT']]],
hdfc:[`Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
20/01/26,UPI-ZOMATO,000012,20/01/26,250.00,,9750.00
21/01/26,NEFT CR-ACME,000013,21/01/26,,5000.00,14750.00`,[['01/20/2026',-250,'ZOMATO'],['01/21/2026',5000,'ACME']]],
};

for (const [name, [text, expect]] of Object.entries(EXPORTS)) {
  test('bank export: ' + name, () => {
    const r = C.cleanCsv(text, { preset: 'quickbooks' });
    assert.deepEqual(r.rows.map((x) => [x[0], Number(x[2])]), expect.map((e) => [e[0], e[1]]));
    r.rows.forEach((x, i) => assert.ok(x[1] && x[1].toLowerCase().includes(expect[i][2].toLowerCase()), x[1]));
  });
}

test('card files: purchases listed as positive become money out, and a real bank file is left alone', () => {
  const amex = C.cleanCsv(EXPORTS.amex[0], { preset: 'quickbooks' });
  assert.equal(amex.stats.cardFlipped, true);
  assert.ok(amex.stats.notes.some((n) => /credit card file/.test(n)));
  // A bank account paying a card off: the payment is money out and deposits are money in.
  const bank = C.cleanCsv('Date,Description,Amount\n01/05/2026,DEPOSIT ACME,500.00\n01/06/2026,ONLINE PAYMENT TO CHASE CARD,-200.00\n01/07/2026,DEPOSIT B,80.00\n', { preset: 'quickbooks' });
  assert.equal(bank.stats.cardFlipped, false);
  assert.deepEqual(bank.rows.map((r) => r[2]), ['500.00', '-200.00', '80.00']);
  // A card that already lists purchases as negative.
  assert.equal(C.cleanCsv(EXPORTS.chaseCard[0], { preset: 'quickbooks' }).stats.cardFlipped, false);
});

test('swap turns money in and out around, on top of what was worked out', () => {
  const t = 'Date,Description,Amount\n01/05/2026,A,10.00\n01/06/2026,B,-4.00\n';
  assert.deepEqual(C.cleanCsv(t, { preset: 'quickbooks', swapSigns: true }).rows.map((r) => r[2]), ['-10.00', '4.00']);
  assert.equal(C.cleanCsv(EXPORTS.amex[0], { preset: 'quickbooks', swapSigns: true }).rows[0][2], '320.00');
});

test('failed payments are left out and pending ones are pointed out', () => {
  const m = C.cleanCsv(EXPORTS.mercury[0], { preset: 'quickbooks' });
  assert.ok(m.stats.notes.some((n) => /no money moved/.test(n)));
  assert.ok(C.cleanCsv(EXPORTS.pending[0], { preset: 'quickbooks' }).stats.warnings.some((w) => /still pending/.test(w)));
});

test('sales and fees on separate lines add up to the same total and keep the balance right', () => {
  const t = '"Date","Name","Type","Status","Currency","Gross","Fee","Net","Balance"\n01/22/2026,,General Withdrawal,Completed,USD,-76.80,0.00,-76.80,0.00\n01/21/2026,GoDaddy,Payment,Completed,USD,-20.00,0.00,-20.00,76.80\n01/20/2026,Jane Doe,Website Payment,Completed,USD,100.00,-3.20,96.80,96.80\n';
  const sum = (r) => r.rows.reduce((n, x) => n + Math.round(Number(x[2]) * 100), 0);
  for (const text of [t, t.split('\n').slice(0, 1).concat(t.trim().split('\n').slice(1).reverse()).join('\n')]) {
    const one = C.cleanCsv(text, { preset: 'quickbooks' }), two = C.cleanCsv(text, { preset: 'quickbooks', splitFees: true });
    assert.deepEqual(one.stats.fees, { count: 1, total: 3.2, split: false });
    assert.equal(two.rows.length, 4);
    assert.equal(sum(one), sum(two));
    assert.ok(two.rows.some((r) => r[1] === 'Jane Doe' && r[2] === '100.00'));
    assert.ok(two.rows.some((r) => r[1] === 'Payment processing fee: Jane Doe' && r[2] === '-3.20'));
    assert.deepEqual(two.stats.balanceCheck.bad, []);
  }
  // Tax between the sale and the net: the numbers don't add up, so nothing is split.
  assert.equal(C.cleanCsv('Date,Description,Gross,Fee,Tax,Net\n01/20/2026,A,100.00,-3.00,-5.00,92.00\n', { preset: 'quickbooks', splitFees: true }).rows.length, 1);
});
