/* POST /api/help  { messages: [{ role, content }], alerted }  ->  { reply, contact, alerted }
   Solves problems with Importoro using Cloudflare Workers AI. The text is never saved or logged.
   A money problem is also emailed to the Importoro inbox, once for each conversation. */
import { mask } from '../assets/mask.mjs';
import { SYSTEM, PAGES, SUPPORT_EMAIL, MONEY_CHECK } from './help-facts.mjs';

// Runs on Cloudflare's own machines with zero data retention, and is included in the free plan's daily allowance.
const MODEL = '@cf/zai-org/glm-4.7-flash';
const MAX_QUESTION = 600;
const MAX_HISTORY = 6;
const MAX_BODY = 12000;

const answer = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function tidy(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#+\s*/gm, '').replace(/`/g, '')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1: $2')
    // Only real pages and the real support address get through.
    .replace(/https?:\/\/(?:www\.)?importoro\.com([^\s)>\]"”]*)/gi, (_, rest) => {
      const [, path, end] = /^(.*?)([.,;:!?]*)$/.exec(rest);
      const known = path === '' || path === '/' ? '/' : [path, path + '/'].find((p) => p in PAGES) || '/guides/';
      return 'https://importoro.com' + known + end;
    })
    .replace(/[\w.+-]+@importoro\.com/gi, SUPPORT_EMAIL)
    .replace(/\n{3,}/g, '\n\n').trim();
}

const line = (text) => String(text).replace(/\s+/g, ' ').trim();

function readMessages(body) {
  const list = Array.isArray(body?.messages) ? body.messages : [];
  return list.slice(-MAX_HISTORY)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: mask(m.content.trim()).slice(0, m.role === 'user' ? MAX_QUESTION : 1200) }));
}

async function run(env, messages, max_tokens, temperature) {
  const out = await env.AI.run(MODEL, { messages, max_tokens, temperature, chat_template_kwargs: { enable_thinking: false } });
  return String(out?.choices?.[0]?.message?.content ?? out?.response ?? '');
}

// Only used when the AI check fails. Narrow on purpose: customers also write about refunds and fees in their own bank files.
const MONEY_WORDS = /\b(money back|refund me|(want|need|get|give me) (a|my) refund|charged (me )?(twice|again|double)|double charged?|overcharged|still (being )?charged|chargeback|scam|card (was |got |is )?declined|payment (was |has )?(failed|declined)|i paid (but|and))\b/i;

async function isMoneyProblem(env, messages) {
  const talk = messages.slice(-3).map((m) => (m.role === 'user' ? 'Customer: ' : 'Helper: ') + line(m.content).slice(0, 600)).join('\n');
  try {
    const word = (await run(env, [{ role: 'system', content: MONEY_CHECK }, { role: 'user', content: talk }], 5, 0)).trim();
    if (/^(yes|no)\b/i.test(word)) return /^yes/i.test(word);
  } catch (e) { console.error('Money check failed:', e.name); }
  return MONEY_WORDS.test(messages.at(-1).content);
}

// Emails the Importoro inbox. Free on Cloudflare's free plan, because ALERT_TO is a verified address on the account (see README).
async function tellTeam(env, { subject, intro, messages, replyTo, live }) {
  if (!env.ALERT_EMAIL || !env.ALERT_TO) return false;
  try {
    if (env.ALERT_LIMIT && !(await env.ALERT_LIMIT.limit({ key: 'all' })).success) { console.error('Money alert skipped: too many in a minute'); return false; }
    await env.ALERT_EMAIL.send({
      from: { email: env.ALERT_FROM, name: 'Importoro help chat' }, to: env.ALERT_TO, ...(replyTo && { replyTo }),
      subject: (live ? '' : '[Test copy] ') + subject,
      text: intro + '\n\n' + messages.map((m) => (m.role === 'user' ? 'CUSTOMER: ' : 'AI HELPER: ') + m.content).join('\n\n')
        + '\n\nEmail addresses and long numbers in the chat are blanked out before we see them.\nStripe: https://dashboard.stripe.com/customers\n',
    });
    return true;
  } catch (e) { console.error('Money alert failed:', e.code || e.name); return false; }
}

async function open(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return { fail: answer({ error: 'too-long' }, 413) };
  let body = null;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  const messages = readMessages(body);
  return { body, messages, live: new URL(request.url).hostname.replace(/^www\./, '') === 'importoro.com' };
}

// Keeps one visitor, or a sudden rush, from using up the day's allowance.
async function tooFast(request, env) {
  if (!env.HELP_LIMIT || !env.HELP_TOTAL_LIMIT) return false;
  const one = await env.HELP_LIMIT.limit({ key: 'ip:' + (request.headers.get('CF-Connecting-IP') || 'unknown') });
  return !one.success || !(await env.HELP_TOTAL_LIMIT.limit({ key: 'all' })).success;
}

/** `plan` says in words what this browser's Pro cookie is for, or null. */
export async function help(request, env, plan) {
  if (!env.AI) return answer({ error: 'unavailable' }, 503);
  const { fail, body, messages, live } = await open(request);
  if (fail) return fail;
  if (messages.at(-1)?.role !== 'user') return answer({ error: 'invalid' }, 400);
  if (await tooFast(request, env)) return answer({ error: 'slow-down' }, 429);

  // One alert for each conversation: the page says when it has already sent one.
  const told = body.alerted === true;
  const [money, about] = await Promise.all([told ? false : isMoneyProblem(env, messages), plan().catch(() => null)]);
  const contact = money && !!(env.ALERT_EMAIL && env.ALERT_TO);
  const visitor = '\n\nThis visitor: ' + (about || 'not logged in to Pro in this browser, so you can’t see a plan. If the problem is about their plan, they can click Log in and ask again.')
    + (messages.filter((m) => m.role === 'assistant').length > 1 ? '\nYou have already answered twice. If the customer says it still isn’t fixed, don’t suggest another fix: say sorry and tell them how to reach a person, with the exact message they see and what they tried.' : '')
    + '\nHow to reach a person: ' + (told ? 'our team already has this chat. The customer can leave their email address in the box shown above, or email ' + SUPPORT_EMAIL + '.' : contact ? 'this is a payment problem, so a box to leave their email address appears under your answer. After the steps, always end by telling them to leave their email in the box below so a person can look into it. Don’t give the support email address, and don’t ask them to type their email in the chat.' : 'email ' + SUPPORT_EMAIL + '.');

  let reply = '';
  try { reply = tidy(await run(env, [{ role: 'system', content: SYSTEM + visitor }, ...messages], 400, 0.2)); } catch (e) {
    // Most often the free daily allowance has run out; it resets at midnight UTC. The page then offers email.
    console.error('Help chat failed:', e.name);
  }
  // Sent even when there is no answer: a money problem is when a person matters most.
  const alerted = money && await tellTeam(env, {
    subject: 'Money problem: ' + line(messages.at(-1).content).slice(0, 80), live,
    intro: 'A customer told the help chat about a money problem.' + (about ? '\nTheir plan: ' + about : '\nThey aren’t logged in to Pro, so the chat can’t see who they are.')
      + '\nIf they leave their email address, you’ll get a second email you can reply to.',
    messages: reply ? [...messages, { role: 'assistant', content: reply }] : messages,
  });
  return reply ? answer({ reply, contact, alerted }) : answer({ error: 'unavailable', contact, alerted }, 503);
}

/** POST /api/help/contact  { email, messages }: the customer asks a person to write back. */
export async function askForReply(request, env) {
  const { fail, body, messages, live } = await open(request);
  if (fail) return fail;
  const email = String(body?.email || '').trim();
  if (email.length > 200 || !/^[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[a-z]{2,}$/i.test(email) || !messages.length) return answer({ error: 'invalid' }, 400);
  if (await tooFast(request, env)) return answer({ error: 'slow-down' }, 429);
  const sent = await tellTeam(env, {
    subject: 'Please reply to ' + email + ' about a money problem', live, replyTo: email, messages,
    intro: 'This customer left their email address for a reply: ' + email + '\nPress Reply to answer them. Nobody has checked that the address is theirs, so look them up in Stripe before sharing anything about an account.',
  });
  return sent ? answer({ sent: true }) : answer({ error: 'unavailable' }, 503);
}
