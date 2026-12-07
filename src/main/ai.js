// Main-process side of the AI design assistant. The API key never reaches the renderer: it is
// stored with Electron safeStorage (OS-encrypted) by main.js and passed in here per request.
// Bundled by scripts/bundle.mjs to app/ai-main.cjs (Node, CommonJS) so the packaged app ships
// no node_modules.
import Anthropic from '@anthropic-ai/sdk';
import { RESPONSE_SCHEMA, SYSTEM_PROMPT } from '../core/aiops.js';

export const MODEL = 'claude-opus-5-5';

// history: [{role:'user'|'assistant', text}] (last few turns, plain text only)
export async function askDesign({ apiKey, prompt, summary, history = [] }) {
  const client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: 2 });
  const messages = [];
  for (const h of history.slice(-8)) messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.text).slice(0, 4000) });
  messages.push({ role: 'user', content: `Current design (JSON):\n${summary}\n\nRequest: ${prompt}` });
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: RESPONSE_SCHEMA } },
      messages,
    });
    if (res.stop_reason === 'refusal') return { ok: false, error: 'The assistant declined this request.' };
    if (res.stop_reason === 'max_tokens') return { ok: false, error: 'The reply was cut off. Try a smaller request.' };
    const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    let out;
    try { out = JSON.parse(text); } catch { return { ok: false, error: 'The reply was not in the expected format. Try again.' }; }
    if (typeof out?.message !== 'string' || !Array.isArray(out.operations)) return { ok: false, error: 'The reply was not in the expected format. Try again.' };
    return { ok: true, message: out.message, operations: out.operations, model: res.model, usage: { input: res.usage?.input_tokens, output: res.usage?.output_tokens } };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: 'The API key was rejected. Check it in Settings → AI assistant.' };
    if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, error: 'This API key is not allowed to use the model.' };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'Rate limited by the API — wait a moment and try again.' };
    if (e instanceof Anthropic.BadRequestError) return { ok: false, error: `The API refused the request: ${e.message}` };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, error: 'Could not reach the Claude API. Check the internet connection.' };
    if (e instanceof Anthropic.APIError) return { ok: false, error: `API error ${e.status}: ${e.message}` };
    return { ok: false, error: String(e?.message || e) };
  }
}
