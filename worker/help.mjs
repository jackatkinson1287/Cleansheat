/* POST /api/help  { messages: [{ role, content }] }  ->  { reply }
   Answers questions about Importoro with Cloudflare Workers AI. Nothing is saved, and the text is never logged. */
import { mask } from '../assets/mask.mjs';
import { SYSTEM, PAGES, SUPPORT_EMAIL } from './help-facts.mjs';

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

export async function help(request, env) {
  if (!env.AI) return answer({ error: 'unavailable' }, 503);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return answer({ error: 'too-long' }, 413);
  let body = null;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  const list = Array.isArray(body?.messages) ? body.messages : [];
  const messages = list.slice(-MAX_HISTORY)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: mask(m.content.trim()).slice(0, m.role === 'user' ? MAX_QUESTION : 1200) }));
  if (messages.at(-1)?.role !== 'user') return answer({ error: 'invalid' }, 400);

  // Keeps one visitor, or a sudden rush, from using up the day's allowance.
  if (env.HELP_LIMIT && env.HELP_TOTAL_LIMIT) {
    const one = await env.HELP_LIMIT.limit({ key: 'ip:' + (request.headers.get('CF-Connecting-IP') || 'unknown') });
    if (!one.success || !(await env.HELP_TOTAL_LIMIT.limit({ key: 'all' })).success) return answer({ error: 'slow-down' }, 429);
  }
  try {
    const out = await env.AI.run(MODEL, {
      messages: [{ role: 'system', content: SYSTEM }, ...messages],
      max_tokens: 400, temperature: 0.2, chat_template_kwargs: { enable_thinking: false },
    });
    const reply = tidy(out?.choices?.[0]?.message?.content ?? out?.response);
    return reply ? answer({ reply }) : answer({ error: 'unavailable' }, 502);
  } catch (e) {
    // Most often the free daily allowance has run out; it resets at midnight UTC. The page then offers email.
    console.error('Help chat failed:', e.name);
    return answer({ error: 'unavailable' }, 503);
  }
}
