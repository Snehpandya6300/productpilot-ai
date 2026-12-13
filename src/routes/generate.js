'use strict';

const fs = require('fs');
const express = require('express');

const db = require('../database/db');
const jobs = require('../services/jobs');
const { getSettings } = require('../config');
const { generateStudioImage, generateBackgroundPlate, describeError } = require('../services/imageGenerator');
const { composeProduct } = require('../services/imageProcessor');
const { saveCutout } = require('../services/backgroundRemoval');
const { getUploader, detectSignature, multerErrorToMessage } = require('../middleware/uploadValidation');
const { buildStudioPrompt, buildBackgroundPrompt } = require('../services/promptBuilder');
const { STYLES, CATEGORIES, MATERIALS, LIGHTING, BACKGROUNDS, COMPOSITIONS, ASPECT_RATIOS } = require('../services/styles');

const router = express.Router();

const STYLE_IDS = STYLES.map((s) => s.id);
const ASPECT_IDS = ASPECT_RATIOS.map((a) => a.id);

function pick(list, value, fallback) {
  return list.includes(value) ? value : fallback;
}

function readSettings(body = {}) {
  const defaults = getSettings();
  return {
    style: pick(STYLE_IDS, body.style, defaults.defaultStyle),
    category: pick(CATEGORIES, body.category, defaults.defaultCategory),
    material: pick(MATERIALS, body.material, defaults.defaultMaterial),
    background: pick(BACKGROUNDS, body.background, 'Auto (match style)'),
    lighting: pick(LIGHTING, body.lighting, 'Auto (match style)'),
    composition: pick(COMPOSITIONS, body.composition, 'Centred hero shot'),
    aspectRatio: pick(ASPECT_IDS, body.aspectRatio, defaults.defaultAspectRatio),
    format: ['png', 'jpeg', 'webp'].includes(body.format) ? body.format : defaults.defaultFormat,
    quality: ['low', 'medium', 'high', 'xhigh', 'max', 'auto'].includes(body.quality) ? body.quality : defaults.quality,
    variations: Math.min(4, Math.max(1, Number(body.variations) || 1)),
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 900) : '',
    instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 900) : '',
    mode: body.mode === 'preservation' ? 'preservation' : 'studio',
  };
}

function failJob(job, err) {
  const friendly = err && err.status ? { message: err.message, hint: err.hint } : describeError(err);
  jobs.fail(job, friendly.message, { hint: friendly.hint || null, code: (err && err.code) || null });
}

function requireProject(req, res) {
  const project = db.getProject(req.params.id || req.body.projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return null;
  }
  return project;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

function persistGeneration(project, image, settings, role) {
  return db.insertGeneration({
    id: image.id,
    project_id: project.id,
    role,
    style: settings.style,
    mode: role === 'background' ? 'background' : settings.mode,
    file_path: image.filePath,
    filename: image.filename,
    format: image.format,
    width: image.width,
    height: image.height,
    bytes: image.bytes,
    prompt: image.prompt,
    model: image.model,
    status: 'complete',
  });
}

/**
 * POST /api/generate  → 202 { jobId }
 * Studio (Mode A): the original photo is edited by the image model.
 * Body: { projectId, settings }
 */
router.post('/generate', async (req, res) => {
  const project = requireProject(req, res);
  if (!project) return;
  if (!project.original_path || !fs.existsSync(project.original_path)) {
    return res.status(400).json({ error: 'Upload an original product photograph before generating.' });
  }

  const settings = readSettings(req.body.settings || req.body);
  const job = jobs.createJob({ type: 'studio', projectId: project.id });
  db.updateProject(project.id, { status: 'generating' });

  res.status(202).json({ jobId: job.id, settings });

  setImmediate(async () => {
    try {
      jobs.progress(job, 'preparing', 'Validating the original photograph and selections', { total: settings.variations });
      const prompt = buildStudioPrompt({ ...settings, aspectRatio: settings.aspectRatio });
      db.updateProject(project.id, {
        style: settings.style,
        category: settings.category,
        material: settings.material,
        background: settings.background,
        lighting: settings.lighting,
        composition: settings.composition,
        aspect_ratio: settings.aspectRatio,
        output_format: settings.format,
        mode: 'studio',
        last_prompt: prompt,
        model: getSettings().model,
        notes: settings.notes,
      });

      const indexes = Array.from({ length: settings.variations }, (_, i) => i + 1);
      const images = [];
      const warnings = [];

      await mapLimit(indexes, 2, async (n) => {
        try {
          jobs.progress(job, 'sending', `Sending variation ${n} of ${settings.variations} to the image model`, {
            index: n,
            total: settings.variations,
          });
          const image = await generateStudioImage({
            project,
            settings,
            onProgress: (message, extra = {}) => {
              const { stage = 'generating', ...rest } = extra;
              jobs.progress(job, stage, message, { index: n, total: settings.variations, ...rest });
            },
          });
          jobs.progress(job, 'saving', `Saving variation ${n}`, { index: n, total: settings.variations });
          const row = persistGeneration(project, image, settings, 'photo');
          images.push(row);
          jobs.emit(job, { type: 'image', image: row });
        } catch (err) {
          const friendly = describeError(err);
          warnings.push(`Variation ${n}: ${friendly.message}`);
          jobs.emit(job, { type: 'warning', message: `Variation ${n} failed: ${friendly.message}`, hint: friendly.hint || null });
        }
      });

      db.updateProject(project.id, { status: images.length ? 'complete' : 'error' });

      if (!images.length) {
        jobs.fail(job, warnings[0] || 'Generation failed.', { warnings });
        return;
      }

      db.addEvent(project.id, { type: 'generated', count: images.length, style: settings.style, mode: 'studio' });
      jobs.complete(job, { images, warnings });
    } catch (err) {
      db.updateProject(project.id, { status: 'error' });
      failJob(job, err);
    }
  });
});

/**
 * POST /api/generate-background → 202 { jobId }
 * Preservation mode step 2: empty set plate only, no jewellery in the prompt.
 */
router.post('/generate-background', async (req, res) => {
  const project = requireProject(req, res);
  if (!project) return;
  const settings = readSettings(req.body.settings || req.body);
  const job = jobs.createJob({ type: 'background', projectId: project.id });
  res.status(202).json({ jobId: job.id, settings });

  setImmediate(async () => {
    try {
      jobs.progress(job, 'preparing', 'Building the background-only prompt');
      const prompt = buildBackgroundPrompt(settings);
      db.updateProject(project.id, { last_prompt: prompt, model: getSettings().model });
      const image = await generateBackgroundPlate({
        project,
        settings,
        onProgress: (message, extra = {}) => {
          const { stage = 'generating', ...rest } = extra;
          jobs.progress(job, stage, message, { total: 1, index: 1, ...rest });
        },
      });
      jobs.progress(job, 'saving', 'Saving the background plate');
      const row = persistGeneration(project, image, settings, 'background');
      db.addEvent(project.id, { type: 'background-generated', style: settings.style });
      jobs.complete(job, { images: [row] });
    } catch (err) {
      failJob(job, err);
    }
  });
});

/**
 * POST /api/cutout
 * Preservation mode step 1: stores the cutout that the browser produced with the
 * local (WebAssembly) segmentation model. Nothing is uploaded anywhere.
 * Multipart: image file in "cutout", projectId in the body.
 */
router.post('/cutout', (req, res, next) => {
  getUploader().single('cutout')(req, res, async (err) => {
    if (err) {
      const message = multerErrorToMessage(err);
      if (message) return res.status(400).json({ error: message });
      return next(err);
    }
    const tempPath = req.file && req.file.path;
    try {
      if (!req.file) return res.status(400).json({ error: 'No cutout was uploaded.' });
      const project = db.getProject(String(req.body.projectId || ''));
      if (!project) return res.status(404).json({ error: 'Project not found.' });
      if (!project.original_path || !fs.existsSync(project.original_path)) {
        return res.status(400).json({ error: 'Upload an original product photograph first.' });
      }

      const signature = detectSignature(tempPath);
      if (!signature) return res.status(415).json({ error: 'The cutout must be a PNG image.' });

      const buffer = await fs.promises.readFile(tempPath);
      const result = await saveCutout(buffer, project.id);
      db.updateProject(project.id, { cutout_path: result.path, cutout_status: 'ready' });
      db.addEvent(project.id, { type: 'cutout-created' });

      res.status(201).json({
        cutout: {
          url: `/api/projects/${project.id}/cutout?version=${Date.now()}`,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
        },
      });
    } catch (error) {
      db.updateProject(String(req.body.projectId || ''), { cutout_status: 'error' });
      res.status(500).json({ error: `Background removal failed: ${error.message}` });
    } finally {
      if (tempPath) fs.promises.unlink(tempPath).catch(() => {});
    }
  });
});

/**
 * POST /api/compose
 * Preservation mode step 3: composite the untouched cutout onto a generated plate.
 */
router.post('/compose', async (req, res) => {
  try {
    const project = requireProject(req, res);
    if (!project) return;

    const background = db.getGeneration(String(req.body.backgroundId || ''));
    if (!background || background.project_id !== project.id) {
      return res.status(400).json({ error: 'Choose a generated background from this project.' });
    }
    if (!project.cutout_path || !fs.existsSync(project.cutout_path)) {
      return res.status(400).json({ error: 'Remove the product background first so the cutout is ready.' });
    }
    if (!fs.existsSync(background.file_path)) {
      return res.status(410).json({ error: 'That background image is no longer on disk. Generate a new one.' });
    }

    const settings = readSettings(req.body.settings || {});
    const options = {
      aspectRatio: settings.aspectRatio,
      format: settings.format,
      scale: Number(req.body.scale) || 0.72,
      offsetX: Number(req.body.offsetX) || 0,
      offsetY: Number(req.body.offsetY) || 0,
      shadow: req.body.shadow !== false,
      shadowOpacity: req.body.shadowOpacity,
    };

    const composed = await composeProduct(background.file_path, project.cutout_path, options);
    const { saveOutput } = require('../services/imageGenerator');
    const saved = await saveOutput(composed, { projectId: project.id, prefix: 'composite' });

    const row = db.insertGeneration({
      id: saved.id,
      project_id: project.id,
      role: 'photo',
      style: settings.style,
      mode: 'preservation',
      file_path: saved.filePath,
      filename: saved.filename,
      format: saved.format,
      width: saved.width,
      height: saved.height,
      bytes: saved.bytes,
      prompt: `Composite of original cutout onto background ${background.id}. Original product pixels unchanged.`,
      model: background.model,
      parent_id: background.id,
      status: 'complete',
    });

    db.updateProject(project.id, {
      mode: 'preservation',
      style: settings.style,
      aspect_ratio: settings.aspectRatio,
      output_format: settings.format,
      status: 'complete',
    });
    db.addEvent(project.id, { type: 'composed', backgroundId: background.id });

    res.status(201).json({ image: row });
  } catch (err) {
    res.status(500).json({ error: err.message || 'The composite could not be created.' });
  }
});

/**
 * SSE progress stream. Only real stages emitted by the running job are sent.
 */
router.get('/jobs/:id/events', (req, res) => {
  const job = jobs.getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found or expired.' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');

  const send = (event) => {
    if (event === null) {
      res.write('event: end\ndata: {}\n\n');
      res.end();
      return;
    }
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  job.events.forEach(send);
  if (job.status === 'complete' || job.status === 'error') {
    res.write('event: end\ndata: {}\n\n');
    return res.end();
  }

  const unsubscribe = jobs.subscribe(job, send);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

router.get('/jobs/:id', (req, res) => {
  const job = jobs.getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found or expired.' });
  res.json({ id: job.id, status: job.status, result: job.result, error: job.error, events: job.events });
});

/**
 * POST /api/white-background → 201 { image }
 * Preservation helper: a solid white plate at the chosen aspect ratio,
 * created locally without an image provider or credits.
 */
router.post('/white-background', async (req, res) => {
  const project = requireProject(req, res);
  if (!project) return;
  const settings = readSettings(req.body.settings || req.body);
  try {
    const ip = require('../services/imageProcessor');
    const { finaliseImage } = ip;
    const size = ip.exportSizeFor(settings.aspectRatio);
    const whitePng = await (require('sharp'))({
      create: { width: size.width, height: size.height, channels: 3, background: '#ffffff' },
    }).png().toBuffer();
    const final = await finaliseImage(whitePng, {
      aspectRatio: settings.aspectRatio,
      format: settings.format,
      quality: settings.quality,
    });
    const { saveOutput } = require('../services/imageGenerator');
    const saved = await saveOutput(final, { projectId: project.id, prefix: 'bg' });
    const row = persistGeneration(
      project,
      { ...saved, prompt: 'Solid white background plate (no AI, no credits).', model: 'local-white' },
      settings,
      'background'
    );
    db.addEvent(project.id, { type: 'background-generated', style: settings.style });
    res.status(201).json({ image: row });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not create the white background.' });
  }
});

module.exports = router;
