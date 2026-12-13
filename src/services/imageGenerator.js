'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OpenAI = require('openai');
const { toFile } = require('openai');

const {
  apiKey,
  apiBaseUrl,
  getSettings,
  isApiConfigured,
  imageProvider,
  cloudflareAccountId,
  cloudflareToken,
  cloudflareModel,
  isCloudflareConfigured,
  storagePaths,
} = require('../config');
const {
  apiSizeFor,
  finaliseImage,
  prepareForApi,
  normaliseFormat,
} = require('./imageProcessor');
const { buildStudioPrompt, buildBackgroundPrompt } = require('./promptBuilder');

const OPENAI_TIMEOUT_MS = 300000;
let client = null;
let clientKey = null;

function getClient() {
  const key = apiKey();
  if (!key) {
    const err = new Error(
      'No image provider API key is configured yet. Add the key for your image provider in Settings, or set IMAGE_API_KEY in the .env file, then restart.'
    );
    err.code = 'NO_API_KEY';
    throw err;
  }
  if (client && clientKey === key) return client;
  client = new OpenAI({
    apiKey: key,
    baseURL: apiBaseUrl(),
    timeout: OPENAI_TIMEOUT_MS,
    maxRetries: 0,
  });
  clientKey = key;
  return client;
}

function currentModel(override) {
  if (imageProvider() === 'cloudflare') return cloudflareModel();
  const model = (override || getSettings().model || '').trim();
  if (!model) {
    const err = new Error('No image model is configured. Set OPENAI_IMAGE_MODEL in .env or choose a model in Settings.');
    err.code = 'NO_MODEL';
    throw err;
  }
  return model;
}

function currentQuality(override) {
  const q = String(override || getSettings().quality || 'medium').toLowerCase();
  return ['low', 'medium', 'high', 'xhigh', 'max', 'auto'].includes(q) ? q : 'medium';
}

async function withFile(relPath) {
  const abs = path.isAbsolute(relPath) ? relPath : path.join(process.cwd(), relPath);
  if (!fs.existsSync(abs)) {
    const err = new Error('The source image file could not be found on disk.');
    err.code = 'SOURCE_MISSING';
    throw err;
  }
  return abs;
}

/**
 * Cloudflare Workers AI (free tier: 10,000 neurons/day). Text-to-image only.
 * POST https://api.cloudflare.com/client/v4/accounts/{id}/ai/run/{model}
 * -> { result: { image: "<base64 jpeg>" }, success: true }
 */
async function cloudflareGenerate({ prompt, onProgress }) {
  if (!isCloudflareConfigured()) {
    const err = new Error('Cloudflare Workers AI is selected but the account ID or API token is missing.');
    err.code = 'NO_CF_CREDENTIALS';
    throw err;
  }
  const model = cloudflareModel();
  const url = `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId()}/ai/run/${model}`;
  if (onProgress) onProgress('Sending the prompt to Cloudflare Workers AI', { stage: 'sending', model, provider: 'cloudflare' });

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cloudflareToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: prompt.slice(0, 2048), steps: 4 }),
    });
  } catch (error) {
    const err = new Error(`Could not reach Cloudflare Workers AI: ${error.message}`);
    err.code = 'APIConnectionError';
    throw err;
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    const detail = payload?.errors?.[0]?.message || `Cloudflare Workers AI returned ${response.status}.`;
    const err = new Error(detail);
    err.status = response.status;
    err.code = 'CF_ERROR';
    err.provider = 'cloudflare';
    throw err;
  }

  const b64 = typeof payload.result === 'string' ? payload.result : payload.result?.image;
  if (!b64 || typeof b64 !== 'string') {
    const err = new Error('Cloudflare Workers AI returned no image data.');
    err.code = 'EMPTY_RESPONSE';
    throw err;
  }
  const buffer = Buffer.from(b64, 'base64');
  if (!buffer.length) {
    const err = new Error('The Cloudflare image data could not be decoded.');
    err.code = 'DECODE_FAILED';
    throw err;
  }
  return buffer;
}

/**
 * Friendly, non-leaky translation of provider errors.
 */
function describeError(error) {
  const status = error && (error.status || error.statusCode);
  const code = (error && (error.code || error.type)) || '';
  const raw = (error && error.message) || 'Unknown error';

  if (error && error.code === 'NO_API_KEY') return { status: 400, message: raw, hint: 'Open Settings → Image provider and save a valid key for an image-capable API.' };
  if (error && error.code === 'NO_CF_CREDENTIALS') return { status: 400, message: raw, hint: 'Add your Cloudflare account ID and API token in Settings → Image provider.' };
  if (error && error.code === 'NO_EDIT_ENDPOINT') {
    return {
      status: 400,
      message: raw,
      hint: 'Cloudflare Workers AI has no image-edit endpoint. Switch to Product preservation — it generates a background plate with Cloudflare and keeps your exact product pixels — or connect an images-capable provider.',
    };
  }
  if (error && error.code === 'NO_MODEL') return { status: 400, message: raw, hint: 'Set the model name in Settings.' };
  if (error && (error.code === 'SOURCE_MISSING')) return { status: 404, message: raw };

  if (error && error.provider === 'cloudflare' && status === 401) {
    return {
      status: 401,
      message: 'Cloudflare rejected the API token (401).',
      hint: 'Create a token with the Workers AI permissions at dash.cloudflare.com → Workers AI → Use REST API, then save it again.',
    };
  }
  if (error && error.provider === 'cloudflare' && status === 429) {
    return {
      status: 429,
      message: 'The Cloudflare free daily allowance (10,000 neurons) is used up, or you are being rate limited.',
      hint: 'The allowance resets at 00:00 UTC. It is roughly 170 FLUX images per day.',
    };
  }
  if (status === 401) {
    return {
      status: 401,
      message: 'The image provider rejected the API key (401 Unauthorized).',
      hint: 'Check the key in Settings → Image provider, and make sure it belongs to the base URL you saved.',
    };
  }
  if (status === 403) {
    return {
      status: 403,
      message: 'This API key is not allowed to use the selected image model (403).',
      hint: 'Verify your organisation has access to the model in Settings.',
    };
  }
  if (status === 404 || /model.*(not found|does not exist)/i.test(raw)) {
    return {
      status: 404,
      message: 'The selected image model is not available to this API key.',
      hint: 'Pick a different model in Settings (for example gpt-image-2.6-sunburst).',
    };
  }
  if (status === 429) {
    if (/quota|billing|insufficient/i.test(raw)) {
      return {
        status: 429,
        message: 'The image provider account has no remaining image quota / credit.',
        hint: 'Top up the account that owns this key, then retry.',
      };
    }
    return {
      status: 429,
      message: 'The image provider is rate limiting requests right now (429).',
      hint: 'Wait a few seconds and retry. Your image and settings are kept.',
    };
  }
  if (status === 400) {
    if (/image|decode|invalid.*file|unsupported/i.test(raw)) {
      return {
        status: 400,
        message: 'The image provider could not read the supplied image.',
        hint: 'Try a JPG or PNG under 20 MB. Very small or corrupted files fail validation.',
      };
    }
    if (/safety|moderation|policy/i.test(raw)) {
      return {
        status: 400,
        message: 'The request was rejected by the provider content policy.',
        hint: 'Adjust the custom instructions or try a different photograph.',
      };
    }
    return {
      status: 400,
      message: `The provider rejected the request: ${raw}`,
      hint: 'Check the model and quality settings. Some models do not accept every parameter.',
    };
  }
  if (status >= 500) {
    return {
      status: 502,
      message: 'The image provider had a server error while generating the image (5xx).',
      hint: 'This is usually temporary. Retry in a moment.',
    };
  }
  if (/timeout|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed/i.test(raw) || code === 'APIConnectionError') {
    return {
      status: 504,
      message: 'Could not reach the image provider from this computer.',
      hint: 'Check your internet connection, proxy or firewall, then retry.',
    };
  }
  return { status: 500, message: `Generation failed: ${raw}` };
}

function ensureConfigured() {
  if (!isApiConfigured()) {
    const err = new Error('No image provider API key is configured yet.');
    err.code = 'NO_API_KEY';
    throw err;
  }
  getClient();
}

/**
 * Mode A — studio editing. Sends the original photograph to the image-edit endpoint.
 */
async function generateStudioImage({ project, settings, onProgress }) {
  if (imageProvider() === 'cloudflare') {
    const err = new Error('Cloudflare Workers AI cannot edit your photograph: it only generates new images from text.');
    err.code = 'NO_EDIT_ENDPOINT';
    throw err;
  }
  ensureConfigured();
  const model = currentModel();
  const quality = currentQuality(settings.quality);
  const size = apiSizeFor(model, settings.aspectRatio);
  const prompt = buildStudioPrompt(settings);

  const sourcePath = await withFile(project.original_path);
  if (onProgress) onProgress('Preparing the original photograph for upload', { stage: 'preparing' });
  const prepared = await prepareForApi(sourcePath);

  const apiImage = await toFile(prepared.buffer, 'product.png', { type: 'image/png' });

      if (onProgress) onProgress('Sending the image to the image API', { stage: 'sending', model, size, quality });
  if (onProgress) onProgress('Waiting for the model to render the photograph', { stage: 'generating' });
  const response = await getClient().images.edit({
    model,
    image: apiImage,
    prompt,
    size,
    quality,
    output_format: 'png',
  });

  const b64 = response?.data?.[0]?.b64_json;
  if (!b64) {
    const err = new Error('The API returned no image data. Nothing was saved.');
    err.code = 'EMPTY_RESPONSE';
    throw err;
  }

  const raw = Buffer.from(b64, 'base64');
  if (!raw.length) {
    const err = new Error('The API image data could not be decoded.');
    err.code = 'DECODE_FAILED';
    throw err;
  }

  if (onProgress) onProgress('Processing the returned image', { stage: 'processing' });
  const final = await finaliseImage(raw, {
    aspectRatio: settings.aspectRatio,
    format: settings.format,
    quality,
  });

  if (onProgress) onProgress('Saving the final photograph to disk', { stage: 'saving' });
  const saved = await saveOutput(final, { projectId: project.id, prefix: 'studio' });

  return {
    ...saved,
    prompt,
    model,
    style: settings.style,
    mode: 'studio',
    apiSize: size,
    revisedPrompt: response?.data?.[0]?.revised_prompt || null,
  };
}

/**
 * Preservation mode step 1 — background plate only, product must not appear.
 */
async function generateBackgroundPlate({ project, settings, onProgress }) {
  const model = currentModel();
  if (imageProvider() === 'cloudflare') {
    const prompt = buildBackgroundPrompt(settings);
    if (onProgress) onProgress('Waiting for the background plate', { stage: 'generating', model, provider: 'cloudflare' });
    const raw = await cloudflareGenerate({ prompt, onProgress });
    if (onProgress) onProgress('Processing the background plate', { stage: 'processing' });
    const final = await finaliseImage(raw, {
      aspectRatio: settings.aspectRatio,
      format: settings.format,
      quality: currentQuality(settings.quality),
    });
    const saved = await saveOutput(final, { projectId: project.id, prefix: 'bg' });
    return {
      ...saved,
      prompt,
      model,
      style: settings.style,
      mode: 'background',
      apiSize: `${final.width}x${final.height}`,
      provider: 'cloudflare',
    };
  }

  ensureConfigured();
  const quality = currentQuality(settings.quality);
  const size = apiSizeFor(model, settings.aspectRatio);
  const prompt = buildBackgroundPrompt(settings);

  if (onProgress) onProgress('Sending the background brief to the image API', { stage: 'sending', model, size, quality });
  if (onProgress) onProgress('Waiting for the background plate', { stage: 'generating' });
  const response = await getClient().images.generate({
    model,
    prompt,
    size,
    quality,
    n: 1,
    output_format: 'png',
  });

  const b64 = response?.data?.[0]?.b64_json;
  if (!b64) {
    const err = new Error('The API returned no background image data.');
    err.code = 'EMPTY_RESPONSE';
    throw err;
  }

  const raw = Buffer.from(b64, 'base64');
  if (onProgress) onProgress('Processing the background plate', { stage: 'processing' });
  const final = await finaliseImage(raw, {
    aspectRatio: settings.aspectRatio,
    format: settings.format,
    quality,
  });

  const saved = await saveOutput(final, { projectId: project.id, prefix: 'bg' });
  return { ...saved, prompt, model, style: settings.style, mode: 'background', apiSize: size };
}

async function saveOutput(image, { projectId, prefix = 'gen' }) {
  const dir = storagePaths().generated;
  const ext = image.format === 'jpeg' ? 'jpg' : image.format;
  const stamp = new Date().toISOString().replace(/[:.]/g, '').slice(0, 15);
  const id = `${prefix}-${projectId.slice(0, 8)}-${stamp}-${crypto.randomBytes(3).toString('hex')}`;
  const filename = `${id}.${ext}`;
  const filePath = path.join(dir, filename);

  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(filePath, image.buffer);
  } catch (err) {
    const e = new Error(`The generated image could not be written to disk: ${err.message}`);
    e.code = 'WRITE_FAILED';
    throw e;
  }

  return {
    id,
    filePath,
    filename,
    format: image.format,
    width: image.width,
    height: image.height,
    bytes: image.buffer.length,
  };
}

/**
 * Connection test: verifies the key and whether the configured model is listed
 * for this account. Uses a models lookup, never spends image credits.
 */
async function testCloudflare() {
  if (!isCloudflareConfigured()) {
    return { ok: false, message: 'Cloudflare account ID or API token is missing.', hint: 'Add both in Settings → Image provider.' };
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccountId()}/ai/models/search?per_page=1`;
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${cloudflareToken()}` } });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.success === false) {
      const detail = payload?.errors?.[0]?.message || `Cloudflare returned ${response.status}.`;
      const err = new Error(detail);
      err.status = response.status;
      err.provider = 'cloudflare';
      throw err;
    }
    return {
      ok: true,
      connected: true,
      provider: 'cloudflare',
      message: `Connected to Cloudflare Workers AI. Images will use ${cloudflareModel()} (free daily allowance: 10,000 neurons).`,
      models: [cloudflareModel()],
    };
  } catch (err) {
    const friendly = describeError(err);
    return { ok: false, provider: 'cloudflare', message: friendly.message, hint: friendly.hint };
  }
}

async function testConnection(modelOverride) {
  if (imageProvider() === 'cloudflare') return testCloudflare();
  if (!isApiConfigured()) {
    return { ok: false, message: 'No API key saved yet.', hint: 'Save a key first.' };
  }
  const model = (modelOverride || getSettings().model || '').trim();
  try {
    const c = getClient();
    const list = await c.models.list();
    const ids = (list.data || []).map((m) => m.id);
    const hasModel = model ? ids.includes(model) : false;
    if (!model) {
      return { ok: true, message: 'Connected to the image provider. No model selected.', models: ids.filter((i) => i.includes('image')) };
    }
    if (!hasModel) {
      return {
        ok: false,
        connected: true,
        message: `Connected, but "${model}" is not listed for this API key.`,
        hint: 'Choose a model that your account can access, then save settings.',
        models: ids.filter((i) => i.includes('image')),
      };
    }
    return {
      ok: true,
      connected: true,
      message: `Connected. Model "${model}" is available.`,
      models: ids.filter((i) => i.includes('image')),
    };
  } catch (err) {
    const friendly = describeError(err);
    return { ok: false, message: friendly.message, hint: friendly.hint };
  }
}

module.exports = {
  generateStudioImage,
  generateBackgroundPlate,
  saveOutput,
  testConnection,
  describeError,
  ensureConfigured,
  currentModel,
  normaliseFormat,
};
