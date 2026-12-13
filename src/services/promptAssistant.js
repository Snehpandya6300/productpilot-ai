'use strict';

/**
 * Optional second AI provider: any OpenAI-compatible chat-completions endpoint.
 *
 * It is NOT an image model. It rewrites the user's short creative direction into
 * a richer art-direction brief, which the user reviews and edits. The accepted
 * text then becomes part of the real image prompt.
 */

const OpenAI = require('openai');

const { assistantKey, getSettings, isAssistantConfigured } = require('../config');

const TIMEOUT_MS = 60000;
let client = null;
let clientFingerprint = null;

function makeClient(baseUrl) {
  const fingerprint = `${baseUrl}|${assistantKey()}`;
  if (client && clientFingerprint === fingerprint) return client;
  client = new OpenAI({
    apiKey: assistantKey() || 'missing',
    baseURL: baseUrl,
    timeout: TIMEOUT_MS,
    maxRetries: 0,
  });
  clientFingerprint = fingerprint;
  return client;
}

function resolveTarget(overrides = {}) {
  const settings = getSettings();
  const baseUrl = String(overrides.baseUrl || settings.assistantBaseUrl || '').trim().replace(/\/+$/, '');
  const model = String(overrides.model || settings.assistantModel || '').trim();
  return { baseUrl, model };
}

const SYSTEM_PROMPT = `You are a senior jewellery advertising art director writing short photography briefs for a commercial studio.

Rewrite the user's direction into ONE concise paragraph (2-4 sentences, under 600 characters) describing ONLY:
- the set, surface and props
- the light (direction, softness, colour temperature)
- the framing and camera angle
- the mood and brand feeling

Rules:
- Never describe, change or invent the jewellery itself. Its design, stones, metal and engraving must stay exactly as photographed.
- No camera brand names, no lens focal lengths unless already implied, no text overlays, no logos, no watermarks.
- Merge the supplied style, lighting, background, composition and product notes into one coherent direction rather than listing them.
- Return the paragraph only. No preamble, no headings, no bullet points, no quotation marks.`;

function stripWrapping(text) {
  let out = String(text || '').trim();
  out = out.replace(/^```[a-z]*\s*/i, '').replace(/```$/, '').trim();
  if (/^["'“”]/.test(out) && /["'“”]$/.test(out)) out = out.slice(1, -1).trim();
  return out.replace(/\s+/g, ' ').trim();
}

function describeAssistantError(error) {
  const status = error && (error.status || error.statusCode);
  const raw = (error && error.message) || 'Unknown error';

  if (error && error.code === 'NO_ASSISTANT_KEY') {
    return { status: 400, message: raw, hint: 'Save the assistant API key in Settings first.' };
  }
  if (status === 401 || status === 403) {
    return {
      status,
      message: 'The assistant provider rejected the API key.',
      hint: 'Check the key and base URL in Settings → AI prompt assistant.',
    };
  }
  if (status === 404) {
    return {
      status: 404,
      message: 'The assistant base URL or model was not found (404).',
      hint: 'Confirm the base URL ends with /v1 and the model ID matches the provider dashboard.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: 'The assistant provider is rate limiting or out of quota (429).',
      hint: 'Wait a moment, or check the free-tier limits for this model.',
    };
  }
  if (status === 503) {
    return {
      status: 503,
      message: 'The assistant provider is temporarily busy (503).',
      hint: 'Retry in a moment. Free-tier capacity is limited; see https://100milionseek.top/dashboard#billing for higher limits.',
    };
  }
  if (status === 400) {
    return {
      status: 400,
      message: `The assistant provider rejected the request: ${raw}`,
      hint: 'The endpoint may not support chat completions. Check the base URL and model ID.',
    };
  }
  if (/timeout|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed|ECONNREFUSED/i.test(raw)) {
    return {
      status: 504,
      message: 'Could not reach the assistant endpoint from this computer.',
      hint: 'Check the base URL, your connection or a proxy, then retry.',
    };
  }
  return { status: 500, message: `The assistant request failed: ${raw}` };
}

function buildUserMessage(input = {}) {
  const lines = ['Current direction from the user:'];
  const current = String(input.instructions || '').trim();
  lines.push(current ? `"${current.slice(0, 900)}"` : '(none — write a fresh direction for the selections below)');
  lines.push('');
  lines.push('Selected photography setup:');
  if (input.styleName) lines.push(`- Style: ${input.styleName}`);
  if (input.category) lines.push(`- Category: ${input.category}`);
  if (input.material) lines.push(`- Material: ${input.material}`);
  if (input.lighting) lines.push(`- Lighting: ${input.lighting}`);
  if (input.background) lines.push(`- Background: ${input.background}`);
  if (input.composition) lines.push(`- Camera & composition: ${input.composition}`);
  if (input.aspectRatio) lines.push(`- Aspect ratio: ${input.aspectRatio}`);
  if (input.notes) lines.push(`- Product notes: ${String(input.notes).slice(0, 600)}`);
  lines.push('');
  lines.push('Write the improved art-direction paragraph now.');
  return lines.join('\n');
}

async function chatWithRetry(client, params, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await client.chat.completions.create(params);
    } catch (err) {
      lastErr = err;
      const status = err && (err.status || err.statusCode);
      if ((status === 503 || status === 429) && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function enhanceDirection(input = {}) {
  if (!isAssistantConfigured()) {
    const err = new Error('No assistant API key is configured yet.');
    err.code = 'NO_ASSISTANT_KEY';
    throw err;
  }
  const { baseUrl, model } = resolveTarget(input);
  if (!baseUrl || !model) {
    const err = new Error('The assistant base URL or model is missing.');
    err.code = 'NO_ASSISTANT_KEY';
    throw err;
  }

  const completion = await chatWithRetry(makeClient(baseUrl), {
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserMessage(input) },
    ],
    temperature: 0.7,
    max_tokens: 400,
  });

  const text = stripWrapping(completion?.choices?.[0]?.message?.content || '');
  if (!text) {
    const err = new Error('The assistant returned an empty direction. Nothing was changed.');
    err.code = 'EMPTY_ASSISTANT';
    throw err;
  }
  return { text: text.slice(0, 900), model };
}

/**
 * Connection test with one tiny chat request, so it proves the endpoint really
 * answers chat completions (a models list alone would not).
 */
async function testAssistant(overrides = {}) {
  if (!isAssistantConfigured()) {
    return { ok: false, message: 'No assistant API key saved yet.', hint: 'Paste the key from your provider, then save it.' };
  }
  const { baseUrl, model } = resolveTarget(overrides);
  if (!baseUrl || !model) {
    return { ok: false, message: 'Enter the base URL and model ID first.' };
  }
  try {
    const res = await chatWithRetry(makeClient(baseUrl), {
      model,
      messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
      max_tokens: 8,
      temperature: 0,
    });
    const reply = stripWrapping(res?.choices?.[0]?.message?.content || '');
    return {
      ok: true,
      connected: true,
      model,
      message: `Connected. "${model}" replied${reply ? `: ${reply.slice(0, 40)}` : ' successfully'}.`,
    };
  } catch (err) {
    const friendly = describeAssistantError(err);
    return { ok: false, message: friendly.message, hint: friendly.hint };
  }
}

module.exports = {
  enhanceDirection,
  testAssistant,
  describeAssistantError,
};
