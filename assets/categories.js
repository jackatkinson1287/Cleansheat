/* Importoro: suggests a bookkeeping category for a bank or card transaction from its
   description and its sign (money in or money out). Runs in the browser; nothing is sent anywhere.
   The rules are plain keyword lists, so every suggestion can be explained and checked. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroCategories = root.CleanSheetCategories = factory(); // old name kept until open branches move over
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const UNCATEGORIZED = 'Uncategorized';
  const OTHER_INCOME = 'Other income';

  // [category, applies to ('in' | 'out' | 'any'), keywords]. First match wins, so specific rules
  // (fees, transfers, payouts) come before broad ones (restaurants, shops).
  const RULES = [
    // Money moving between your own accounts is not income or spending.
    ['Credit card payment', 'any', ['credit card payment', 'card payment thank you', 'payment thank you', 'payment - thank you', 'payment received - thank you', 'autopay payment', 'amex epayment', 'visa payment', 'mastercard payment', 'cc payment', 'payment to credit card']],
    ['Transfer', 'any', ['transfer to', 'transfer from', 'online transfer', 'internal transfer', 'e-transfer', 'etransfer', 'interac', 'zelle', 'venmo', 'wire transfer', 'tfr', 'xfer', 'between accounts', 'to savings', 'from savings', 'to chequing', 'from chequing', 'to checking', 'from checking', 'atm withdrawal', 'atm deposit', 'cash withdrawal', 'withdrawal atm']],
    ['Loan payment', 'out', ['loan payment', 'loan pmt', 'mortgage', 'line of credit payment', 'loc payment', 'student loan', 'auto loan', 'car loan']],

    // Fees and interest.
    ['Payment processing fees', 'out', ['stripe fee', 'stripe', 'square fee', 'sq fee', 'paypal fee', 'shopify payments fee', 'merchant fee', 'processing fee', 'transaction fee', 'moneris', 'clover fee', 'helcim']],
    ['Bank fees', 'out', ['service charge', 'monthly fee', 'monthly service fee', 'account maintenance', 'maintenance charge', 'stop payment fee', 'account fee', 'maintenance fee', 'overdraft', 'nsf', 'non-sufficient', 'insufficient funds', 'wire fee', 'atm fee', 'foreign transaction fee', 'fx fee', 'bank fee', 'annual fee', 'interest charge', 'interest charged', 'late fee', 'returned item']],
    ['Interest income', 'in', ['interest paid', 'interest earned', 'interest payment', 'interest credit', 'interest']],
    ['Refund', 'in', ['refund~', 'revers~', 'return credit', 'chargeback', 'cashback', 'cash back', 'rebate']],

    // Sales coming in from selling platforms.
    ['Sales income', 'in', ['shopify', 'stripe', 'square', 'sq *', 'paypal', 'etsy', 'amazon payout', 'amazon.com services', 'amzn mktp payout', 'ebay', 'woocommerce', 'wix payments', 'clover', 'toast deposit', 'payout~', 'merchant deposit', 'sales deposit', 'pos deposit', 'customer payment', 'invoice payment', 'inv ']],

    // People.
    ['Payroll', 'out', ['payroll', 'gusto', 'adp', 'paychex', 'wagepoint', 'rippling', 'salary', 'wage~', 'direct dep', 'employee~']],
    ['Contractors', 'out', ['upwork', 'fiverr', 'contractor~', 'freelance', 'toptal', 'deel']],
    ['Professional fees', 'out', ['accountant~', 'accounting', 'bookkeep~', 'cpa', 'legal', 'lawyer', 'attorney', 'law office', 'notary', 'consult~']],
    ['Taxes & licenses', 'out', ['irs', 'cra ', 'canada revenue', 'receiver general', 'hmrc', 'ato ', 'tax payment', 'sales tax', 'gst', 'hst', 'vat', 'franchise tax', 'business license', 'licence', 'license fee', 'permit', 'dmv', 'service ontario', 'service nova scotia']],

    // Software and online services.
    ['Software & subscriptions', 'out', ['shopify', 'aws', 'amazon web services', 'google *', 'google workspace', 'gsuite', 'g suite', 'google cloud', 'microsoft', 'msft', 'office 365', 'adobe', 'canva', 'dropbox', 'slack', 'zoom', 'notion', 'figma', 'github', 'atlassian', 'intuit', 'quickbooks', 'xero', 'freshbooks', 'wave', 'mailchimp', 'klaviyo', 'squarespace', 'wix', 'godaddy', 'namecheap', 'cloudflare', 'heroku', 'digitalocean', 'openai', 'anthropic', 'chatgpt', 'claude.ai', 'hubspot', 'zapier', 'calendly', 'docusign', 'apple.com/bill', 'icloud', 'spotify', 'netflix', 'subscription~', 'saas', 'app store', 'google play']],
    ['Advertising & marketing', 'out', ['facebook ads', 'facebk~', 'fb ads', 'meta ads', 'meta platforms', 'instagram', 'google ads', 'adwords', 'tiktok ads', 'tiktok', 'linkedin ads', 'pinterest', 'bing ads', 'microsoft ads', 'yelp', 'advertis~', 'marketing', 'promo', 'vistaprint', 'printful']],
    ['Phone & internet', 'out', ['verizon', 'at&t', 'att*', 't-mobile', 'tmobile', 'sprint', 'comcast', 'xfinity', 'spectrum', 'rogers', 'bell canada', 'bell mobility', 'telus', 'fido', 'koodo', 'virgin mobile', 'freedom mobile', 'eastlink', 'shaw', 'vodafone', ' ee ', 'o2 ', 'internet', 'wireless', 'mobile bill', 'phone bill', 'telephone']],
    ['Utilities', 'out', ['hydro', 'electric~', 'nova scotia power', 'pg&e', 'con edison', 'duke energy', 'gas company', 'enbridge', 'water bill', 'utilit~', 'waste management', 'heating oil']],
    ['Travel', 'out', ['rent-a-car', 'rent a car', 'car rental', 'enterprise rent', 'budget rent', 'truck rental', 'u-haul', 'uhaul']],
    ['Rent', 'out', ['rent', 'lease', 'landlord', 'property management', 'regus', 'wework', 'coworking', 'storage unit', 'public storage']],
    ['Insurance', 'out', ['insurance', 'insur~', 'geico', 'state farm', 'allstate', 'progressive', 'intact', 'aviva', 'desjardins insurance', 'hiscox', 'next insurance', 'policy premium']],

    // Food delivery, before rides: "Uber Eats" is a meal, "Uber" is a ride.
    ['Meals', 'out', ['uber eats', 'ubereats', 'doordash', 'skip the dishes', 'skipthedishes', 'grubhub', 'deliveroo', 'postmates', 'just eat']],
    // Getting around.
    ['Fuel & auto', 'out', ['shell', 'esso', 'exxon', 'mobil', 'chevron', 'petro-canada', 'petro canada', 'petrocan', 'irving', 'ultramar', 'pioneer', 'husky', 'bp ', 'arco', 'sunoco', 'valero', 'circle k', 'costco gas', 'gas station', 'fuel', 'canadian tire gas', 'jiffy lube', 'mr. lube', 'mr lube', 'midas', 'car wash', 'auto repair', 'tire~']],
    ['Parking & tolls', 'out', ['parking', 'impark', 'indigo park', 'spothero', 'paybyphone', 'honk', 'toll~', 'e-zpass', 'ezpass', '407 etr', 'fastrak']],
    ['Travel', 'out', ['uber', 'lyft', 'taxi', 'cab ', 'airline~', 'air canada', 'westjet', 'porter', 'delta', 'united airlines', 'american airlines', 'southwest', 'jetblue', 'alaska air', 'flair', 'ryanair', 'easyjet', 'british airways', 'expedia', 'booking.com', 'airbnb', 'vrbo', 'hotel~', 'marriott', 'hilton', 'hyatt', 'holiday inn', 'best western', 'motel', 'via rail', 'amtrak', 'greyhound', 'enterprise rent', 'hertz', 'avis', 'budget rent', 'national car', 'turo', 'train', 'transit', 'presto']],

    // Food and drink.
    ['Meals', 'out', ['starbucks', 'tim hortons', 'tims ', 'dunkin', 'mcdonald~', 'burger king', 'wendy~', 'subway', 'chipotle', 'taco bell', 'kfc', 'popeyes', 'a&w', 'harvey~', 'mary brown', 'pizza~', 'domino~', 'papa john', 'little caesars', 'panera', 'pret', 'second cup', 'coffee', 'cafe', 'café', 'espresso', 'bakery', 'bagel', 'donut', 'restaurant~', 'bistro', 'grill', 'diner', 'pub', 'tavern', 'bar & grill', 'brewery', 'sushi', 'ramen', 'pho', 'thai', 'burrito', 'shawarma', 'kitchen', 'eatery', 'doordash', 'uber eats', 'ubereats', 'skip the dishes', 'skipthedishes', 'grubhub', 'deliveroo', 'just eat', 'seamless', 'postmates', 'chick-fil-a', 'five guys', 'shake shack', 'sweetgreen', 'freshii', 'booster juice', 'jamba', 'smoothie', 'lunch', 'dinner', 'catering']],
    ['Groceries', 'out', ['grocer~', 'sobeys', 'loblaws', 'superstore', 'no frills', 'metro inc', 'food basics', 'freshco', 'safeway', 'kroger', 'whole foods', 'trader joe~', 'aldi', 'lidl', 'publix', 'wegmans', 'tesco', 'sainsbury', 'atlantic superstore', 'save-on-foods', 'iga ', 'foodland', 'market']],

    // Things for the business.
    ['Shipping & postage', 'out', ['canada post', 'postes canada', 'usps', 'ups ', 'ups*', 'fedex', 'dhl', 'purolator', 'canpar', 'shippo', 'shipstation', 'stamps.com', 'pirate ship', 'chit chats', 'stallion express', 'royal mail', 'auspost', 'postage', 'shipping', 'courier', 'freight']],
    ['Office supplies', 'out', ['staples', 'office depot', 'officemax', 'bureau en gros', 'grand & toy', 'office supplies', 'paper', 'ink', 'toner', 'amazon', 'amzn', 'walmart', 'target', 'dollarama', 'dollar tree', 'costco', 'best buy', 'apple store', 'ikea']],
    ['Equipment', 'out', ['home depot', 'lowe~', 'rona', 'kent building', 'harbor freight', 'tools', 'hardware', 'equipment', 'dell', 'lenovo', 'b&h photo', 'newegg', 'memory express', 'canada computers']],
    ['Education & training', 'out', ['udemy', 'coursera', 'skillshare', 'masterclass', 'linkedin learning', 'course~', 'training', 'workshop', 'seminar', 'conference', 'tuition', 'books', 'indigo', 'chapters', 'audible', 'kindle']],
    ['Dues & memberships', 'out', ['membership', 'member dues', 'dues', 'chamber of commerce', 'association', 'costco membership', 'amazon prime', 'prime membership', 'union dues']],
    ['Charitable donations', 'out', ['donation~', 'charity', 'foundation', 'red cross', 'united way', 'gofundme', 'canadahelps']],
    ['Owner draw', 'out', ['owner draw', 'owners draw', "owner's draw"]]
  ];

  // Lowercase, collapse spaces and pad so keywords that end in a space still match at the end.
  function normalize(text) {
    return ' ' + String(text || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim() + ' ';
  }

  // Keywords match whole words, so 'rent' matches "Rent - March" but not "Parent Co" or "Rental".
  const cache = new Map();
  function matcher(keyword) {
    let re = cache.get(keyword);
    if (!re) {
      const k = keyword.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // A keyword ending in ~ is a word start ('insur~' matches insurance); others are whole words.
      const prefix = /~$/.test(keyword);
      const body = prefix ? k.slice(0, -1) : k;
      const startsWord = /^[a-z0-9]/.test(keyword), endsWord = /[a-z0-9]$/.test(body);
      re = new RegExp((startsWord ? '(?:^|[^a-z0-9])' : '') + body + (endsWord && !prefix ? '(?![a-z0-9])' : ''));
      cache.set(keyword, re);
    }
    return re;
  }

  /* Returns { category, keyword } for one transaction. amount is a number (money in is
     positive, money out is negative) or NaN / null when unknown. */
  function categorize(description, amount) {
    const text = normalize(description);
    const known = typeof amount === 'number' && !Number.isNaN(amount) && amount !== 0;
    const dir = !known ? 'any' : amount > 0 ? 'in' : 'out';
    for (const [category, applies, keywords] of RULES) {
      if (applies !== 'any' && dir !== 'any' && applies !== dir) continue;
      // With no sign we only use rules that fit either way, plus the spending rules (most rows are spending).
      if (dir === 'any' && applies === 'in') continue;
      for (const k of keywords) {
        if (matcher(k).test(text)) return { category, keyword: k.replace(/~$/, '').trim() };
      }
    }
    return { category: dir === 'in' ? OTHER_INCOME : UNCATEGORIZED, keyword: '' };
  }

  /* Adds up money in and out by category. items: [{ category, amount }]. */
  function summarize(items) {
    const by = new Map();
    for (const { category, amount } of items) {
      const e = by.get(category) || { category, count: 0, moneyIn: 0, moneyOut: 0 };
      e.count++;
      if (typeof amount === 'number' && !Number.isNaN(amount)) {
        if (amount > 0) e.moneyIn += amount; else e.moneyOut += -amount;
      }
      by.set(category, e);
    }
    const round = (n) => Math.round(n * 100) / 100;
    const last = (e) => (e.category === UNCATEGORIZED ? 2 : e.category === OTHER_INCOME ? 1 : 0);
    return [...by.values()]
      .map((e) => Object.assign(e, { moneyIn: round(e.moneyIn), moneyOut: round(e.moneyOut) }))
      // Biggest spending first; the catch-all groups go last so they don't crowd out real categories.
      .sort((a, b) => (last(a) - last(b)) || (b.moneyOut - a.moneyOut) || (b.moneyIn - a.moneyIn) || (b.count - a.count));
  }

  // Starting account codes from Xero's standard chart of accounts. Charts differ by country and
  // business, so people can change these; transfers and card payments are left for them to code.
  const XERO_CODES = {
    'Sales income': '200', 'Other income': '260', 'Interest income': '270',
    'Advertising & marketing': '400', 'Bank fees': '404', 'Payment processing fees': '404',
    'Professional fees': '412', 'Contractors': '412', 'Meals': '420', 'Shipping & postage': '425',
    'Groceries': '429', 'Equipment': '429', 'Education & training': '429', 'Dues & memberships': '429',
    'Charitable donations': '429', 'Taxes & licenses': '429', 'Insurance': '433', 'Utilities': '445',
    'Fuel & auto': '449', 'Office supplies': '461', 'Rent': '469', 'Payroll': '477',
    'Software & subscriptions': '485', 'Phone & internet': '489', 'Travel': '493', 'Parking & tolls': '493'
  };

  const CATEGORIES = RULES.map((r) => r[0]).filter((c, i, a) => a.indexOf(c) === i).concat([OTHER_INCOME, UNCATEGORIZED]);

  return { categorize, summarize, CATEGORIES, UNCATEGORIZED, OTHER_INCOME, XERO_CODES };
}));
