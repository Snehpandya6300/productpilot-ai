'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');

const {
  APP_VERSION,
  IMAGE_MODELS,
  getSettings,
  saveSettings,
  isApiConfigured,
  maskedKey,
  writeApiKey,
  imageBaseUrl,
  DEFAULT_IMAGE_BASE_URL,
  imageProvider,
  cloudflareAccountId,
  cloudflareModel,
  isCloudflareConfigured,
  maskedCloudflareToken,
  writeCloudflareToken,
  DEFAULT_CLOUDFLARE_MODEL,
  isAssistantConfigured,
  maskedAssistantKey,
  writeAssistantKey,
  storagePaths,
  ensureDir,
  DEFAULT_STORAGE_ROOT,
} = require('../config');
const { testConnection } = require('../services/imageGenerator');
const { enhanceDirection, testAssistant, describeAssistantError } = require('../services/promptAssistant');
const { STYLES, ASPECT_RATIOS } = require('../services/styles');
const { isAvailable } = require('../services/backgroundRemoval');

const router = express.Router();

function publicSettings(adminState) {
  const settings = getSettings();
  const paths = storagePaths();
  return {
    admin: adminState || { required: false, unlocked: true },
    settings: {
      model: settings.model,
      imageBaseUrl: settings.imageBaseUrl,
      imageProvider: imageProvider(),
      cloudflareModel: cloudflareModel(),
      cloudflareAccountId: cloudflareAccountId(),
      quality: settings.quality,
      defaultStyle: settings.defaultStyle,
      defaultAspectRatio: settings.defaultAspectRatio,
      defaultFormat: settings.defaultFormat,
      defaultCategory: settings.defaultCategory,
      defaultMaterial: settings.defaultMaterial,
      storageRoot: settings.storageRoot,
      maxUploadMb: settings.maxUploadMb,
      assistantBaseUrl: settings.assistantBaseUrl,
      assistantModel: settings.assistantModel,
    },
    api: {
      configured: isApiConfigured(),
      maskedKey: maskedKey(),
      baseUrl: imageBaseUrl(),
      defaultBaseUrl: DEFAULT_IMAGE_BASE_URL,
      provider: imageProvider(),
      cloudflare: {
        configured: isCloudflareConfigured(),
        maskedToken: maskedCloudflareToken(),
        accountId: cloudflareAccountId(),
        model: cloudflareModel(),
        defaultModel: DEFAULT_CLOUDFLARE_MODEL,
      },
    },
    assistant: {
      configured: isAssistantConfigured(),
      maskedKey: maskedAssistantKey(),
      baseUrl: settings.assistantBaseUrl,
      model: settings.assistantModel,
    },
    models: IMAGE_MODELS,
    paths: {
      storageRoot: paths.root,
      originals: paths.originals,
      generated: paths.generated,
      backgrounds: paths.backgrounds,
      cutouts: paths.cutouts,
      defaultStorageRoot: DEFAULT_STORAGE_ROOT,
    },
    capabilities: {
      backgroundRemoval: awaitableAvailability,
    },
    app: {
      version: APP_VERSION,
      port: Number(process.env.PORT || 3000),
      maxUploadMb: settings.maxUploadMb,
    },
    options: {
      styles: STYLES.map((s) => ({ id: s.id, name: s.name })),
      aspectRatios: ASPECT_RATIOS.map((a) => a.id),
    },
  };
}

// Resolved once per request by the async handler below.
let awaitableAvailability = true;

const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();

function adminStateFrom(req) {
  if (!ADMIN_PASSWORD) return { required: false, unlocked: true };
  return { required: true, unlocked: req.get('x-admin-password') === ADMIN_PASSWORD };
}

router.get('/settings', async (req, res) => {
  awaitableAvailability = await isAvailable();
  res.json(publicSettings(adminStateFrom(req)));
});

router.post('/settings', async (req, res) => {
  const body = req.body || {};
  const patch = {};

  if (typeof body.model === 'string' && body.model.trim()) patch.model = body.model.trim().slice(0, 80);
  if (['low', 'medium', 'high', 'xhigh', 'max', 'auto'].includes(body.quality)) patch.quality = body.quality;
  if (typeof body.defaultStyle === 'string' && STYLES.some((s) => s.id === body.defaultStyle)) patch.defaultStyle = body.defaultStyle;
  if (typeof body.defaultAspectRatio === 'string' && ASPECT_RATIOS.some((a) => a.id === body.defaultAspectRatio)) {
    patch.defaultAspectRatio = body.defaultAspectRatio;
  }
  if (['png', 'jpeg', 'webp'].includes(body.defaultFormat)) patch.defaultFormat = body.defaultFormat;
  if (typeof body.defaultCategory === 'string') patch.defaultCategory = body.defaultCategory.slice(0, 60);
  if (typeof body.defaultMaterial === 'string') patch.defaultMaterial = body.defaultMaterial.slice(0, 60);
  if (body.maxUploadMb !== undefined) {
    const n = Number(body.maxUploadMb);
    if (!Number.isFinite(n) || n < 1 || n > 200) return res.status(400).json({ error: 'Maximum upload size must be between 1 and 200 MB.' });
    patch.maxUploadMb = Math.round(n);
  }
  if (body.imageProvider === 'openai' || body.imageProvider === 'cloudflare') patch.imageProvider = body.imageProvider;
  if (typeof body.cloudflareModel === 'string' && body.cloudflareModel.trim()) {
    patch.cloudflareModel = body.cloudflareModel.trim().slice(0, 120);
  }
  if (typeof body.cloudflareAccountId === 'string') {
    const id = body.cloudflareAccountId.trim();
    if (id && !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      return res.status(400).json({ error: 'That does not look like a Cloudflare account ID (32 hex characters).' });
    }
    patch.cloudflareAccountId = id;
  }
  if (typeof body.imageBaseUrl === 'string' && body.imageBaseUrl.trim()) {
    const raw = body.imageBaseUrl.trim().replace(/\/+$/, '');
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return res.status(400).json({ error: 'That image provider URL is not valid. Example: https://api.openai.com/v1' });
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).json({ error: 'The image provider URL must start with http:// or https://' });
    }
    patch.imageBaseUrl = raw;
  }
  if (typeof body.assistantBaseUrl === 'string' && body.assistantBaseUrl.trim()) {
    const raw = body.assistantBaseUrl.trim().replace(/\/+$/, '');
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return res.status(400).json({ error: 'That is not a valid base URL. Example: https://100milionseek.top/v1' });
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).json({ error: 'The base URL must start with http:// or https://' });
    }
    patch.assistantBaseUrl = raw;
  }
  if (typeof body.assistantModel === 'string' && body.assistantModel.trim()) {
    patch.assistantModel = body.assistantModel.trim().slice(0, 120);
  }
  if (typeof body.storageRoot === 'string' && body.storageRoot.trim()) {
    const target = path.resolve(body.storageRoot.trim());
    try {
      ensureDir(target);
      ['originals', 'generated', 'backgrounds', 'cutouts', 'tmp'].forEach((sub) => ensureDir(path.join(target, sub)));
      patch.storageRoot = target;
    } catch (err) {
      return res.status(400).json({ error: `That folder cannot be used: ${err.message}` });
    }
  }

  if (!Object.keys(patch).length) return res.status(400).json({ error: 'No valid settings were supplied.' });

  saveSettings(patch);
  awaitableAvailability = await isAvailable();
  res.json(publicSettings());
});

router.post('/settings/api-key', async (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
  if (!key) return res.status(400).json({ error: 'Paste the image provider API key first.' });
  // Any OpenAI-compatible provider is allowed, so only sanity-check the shape.
  if (key.length < 8 || /\s/.test(key)) {
    return res.status(400).json({ error: 'That key looks incomplete: it must be at least 8 characters with no spaces.' });
  }
  writeApiKey(key);
  awaitableAvailability = await isAvailable();
  res.json({ ok: true, ...publicSettings() });
});

router.post('/settings/test-api', async (req, res) => {
  const model = typeof req.body?.model === 'string' ? req.body.model : getSettings().model;
  const result = await testConnection(model);
  res.status(result.ok ? 200 : 400).json(result);
});

router.post('/settings/assistant-key', async (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
  if (!key) return res.status(400).json({ error: 'Paste the assistant API key first.' });
  // Custom providers use their own key formats, so only sanity-check the shape.
  if (key.length < 8 || /\s/.test(key)) {
    return res.status(400).json({ error: 'That key looks incomplete: it must be at least 8 characters with no spaces.' });
  }
  writeAssistantKey(key);
  res.json({ ok: true, ...publicSettings() });
});

router.post('/settings/cloudflare-token', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) return res.status(400).json({ error: 'Paste the Cloudflare API token first.' });
  if (token.length < 20 || /\s/.test(token)) {
    return res.status(400).json({ error: 'That token looks incomplete: it must be at least 20 characters with no spaces.' });
  }
  writeCloudflareToken(token);
  awaitableAvailability = await isAvailable();
  res.json({ ok: true, ...publicSettings() });
});

router.post('/settings/test-assistant', async (req, res) => {
  const body = req.body || {};
  const result = await testAssistant({
    baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl.trim() : undefined,
    model: typeof body.model === 'string' ? body.model.trim() : undefined,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

/**
 * POST /api/assistant/enhance
 * Rewrites the creative direction with the optional text model. The result is
 * returned to the user for review; it is only used if they keep the text.
 */
router.post('/assistant/enhance', async (req, res) => {
  const body = req.body || {};
  const style = STYLES.find((s) => s.id === body.style);
  try {
    const result = await enhanceDirection({
      instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 900) : '',
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 900) : '',
      styleName: style ? `${style.name} (${style.purpose})` : '',
      category: typeof body.category === 'string' ? body.category.slice(0, 60) : '',
      material: typeof body.material === 'string' ? body.material.slice(0, 60) : '',
      lighting: typeof body.lighting === 'string' ? body.lighting.slice(0, 60) : '',
      background: typeof body.background === 'string' ? body.background.slice(0, 60) : '',
      composition: typeof body.composition === 'string' ? body.composition.slice(0, 60) : '',
      aspectRatio: typeof body.aspectRatio === 'string' ? body.aspectRatio.slice(0, 10) : '',
    });
    res.json(result);
  } catch (err) {
    const friendly = describeAssistantError(err);
    res.status(friendly.status).json({ error: friendly.message, hint: friendly.hint || null });
  }
});

router.post('/settings/clear-cache', async (req, res) => {
  const paths = storagePaths();
  let removed = 0;
  try {
    const entries = await fs.promises.readdir(paths.tmp);
    await Promise.all(
      entries.map(async (name) => {
        await fs.promises.rm(path.join(paths.tmp, name), { recursive: true, force: true });
        removed += 1;
      })
    );
  } catch {
    /* nothing to clear */
  }
  res.json({ ok: true, removed, message: `Cleared ${removed} temporary file${removed === 1 ? '' : 's'}. Projects and images were kept.` });
});

module.exports = router;
