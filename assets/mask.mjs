/* Blanks out private details in a help question. Used in the browser before a question is sent,
   and again in the Worker in case a request didn't come from our page. */
const SUPPORT = 'support@importoro.com';
const digits = (s) => s.replace(/\D/g, '').length;

export function mask(text) {
  return String(text)
    .replace(/[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[a-z]{2,}/gi, (m) => (m.toLowerCase() === SUPPORT ? m : '[email removed]'))
    // Card, account, tax and phone numbers: 6 or more digits in a row, or 9 or more split by spaces, dots or dashes.
    .replace(/\+?\(?\d(?:[ .()-]{0,2}\d){5,}/g, (m) => (/\d{6,}/.test(m) || digits(m) >= 9 ? '[number removed]' : m));
}
