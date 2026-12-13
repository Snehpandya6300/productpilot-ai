'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { ZipArchive } = require('archiver');

const db = require('../database/db');
const { getSettings, ensureStorage, storagePaths } = require('../config');
const { safeName } = require('../services/util');

const router = express.Router();

router.get('/projects', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
  res.json({ projects: db.listProjects({ search }) });
});

router.post('/projects', (req, res) => {
  const settings = getSettings();
  const body = req.body || {};
  const project = db.createProject({
    id: crypto.randomUUID(),
    name: safeName(body.name || 'Untitled product'),
    category: body.category || settings.defaultCategory,
    material: body.material || settings.defaultMaterial,
    notes: body.notes || '',
    style: body.style || settings.defaultStyle,
    aspect_ratio: body.aspectRatio || settings.defaultAspectRatio,
    output_format: body.format || settings.defaultFormat,
    mode: body.mode === 'preservation' ? 'preservation' : 'studio',
    status: 'draft',
  });
  db.addEvent(project.id, { type: 'project-created', name: project.name });
  res.status(201).json({ project });
});

router.get('/projects/:id', (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  res.json({
    project: {
      ...project,
      original_url: project.original_path ? `/api/projects/${project.id}/original` : null,
      cutout_url: project.cutout_path ? `/api/projects/${project.id}/cutout` : null,
    },
  });
});

router.patch('/projects/:id', (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const body = req.body || {};
  const patch = {};
  if (typeof body.name === 'string' && body.name.trim()) patch.name = safeName(body.name);
  if (typeof body.category === 'string') patch.category = body.category;
  if (typeof body.material === 'string') patch.material = body.material;
  if (typeof body.notes === 'string') patch.notes = body.notes.slice(0, 900);
  if (typeof body.style === 'string') patch.style = body.style;
  if (!Object.keys(patch).length) return res.status(400).json({ error: 'Nothing to update.' });
  const updated = db.updateProject(project.id, patch);
  db.addEvent(project.id, { type: 'project-updated' });
  res.json({ project: updated });
});

router.post('/projects/:id/duplicate', async (req, res) => {
  const source = db.getProject(req.params.id);
  if (!source) return res.status(404).json({ error: 'Project not found.' });
  const paths = ensureStorage();
  const id = crypto.randomUUID();
  let originalPath = null;
  if (source.original_path && fs.existsSync(source.original_path)) {
    const ext = path.extname(source.original_path) || '.jpg';
    originalPath = path.join(paths.originals, `${id}${ext}`);
    await fs.promises.copyFile(source.original_path, originalPath);
  }
  const project = db.createProject({
    id,
    name: `${source.name} copy`,
    category: source.category,
    material: source.material,
    notes: source.notes,
    original_filename: source.original_filename,
    original_path: originalPath,
    original_width: source.original_width,
    original_height: source.original_height,
    style: source.style,
    background: source.background,
    lighting: source.lighting,
    composition: source.composition,
    aspect_ratio: source.aspect_ratio,
    output_format: source.output_format,
    mode: source.mode,
    status: originalPath ? 'ready' : 'draft',
  });
  db.addEvent(project.id, { type: 'project-duplicated', from: source.name });
  res.status(201).json({ project });
});

router.delete('/projects/:id', async (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const remove = typeof req.query.removeImages === 'string' && req.query.removeImages === 'true';

  if (remove) {
    const files = [project.original_path, project.cutout_path, ...project.generations.map((g) => g.file_path)].filter(Boolean);
    await Promise.all(
      files.map(async (file) => {
        try {
          await fs.promises.unlink(file);
        } catch {
          /* already gone */
        }
      })
    );
  }

  db.deleteProject(project.id);
  db.addEvent(null, { type: 'project-deleted', name: project.name });
  res.json({ ok: true, removedFiles: remove });
});

/**
 * ZIP of every generated photo plus the original for one project.
 */
router.get('/projects/:id/download.zip', (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  const photos = project.generations.filter((g) => g.role !== 'background' && g.status === 'complete');
  if (!photos.length && !project.original_path) {
    return res.status(400).json({ error: 'There is nothing to download for this project yet.' });
  }

  const safeProject = safeName(project.name).replace(/\s+/g, '-').toLowerCase();
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${safeProject || 'productpilot'}.zip"`);

  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.on('error', () => res.destroy());
  archive.pipe(res);

  photos.forEach((photo, index) => {
    if (fs.existsSync(photo.file_path)) {
      const ext = path.extname(photo.filename || photo.file_path);
      archive.file(photo.file_path, { name: `generated/${String(index + 1).padStart(2, '0')}-${photo.style || 'photo'}${ext}` });
    }
  });

  if (project.original_path && fs.existsSync(project.original_path)) {
    archive.file(project.original_path, { name: `original/${project.original_filename || 'original.jpg'}` });
  }

  archive.append(
    JSON.stringify(
      {
        project: project.name,
        category: project.category,
        material: project.material,
        model: project.model,
        exportedAt: new Date().toISOString(),
        prompt: project.last_prompt,
        images: photos.map((p) => ({ style: p.style, mode: p.mode, width: p.width, height: p.height, format: p.format })),
      },
      null,
      2
    ),
    { name: 'metadata.json' }
  );

  archive.finalize();
});

router.get('/history', (req, res) => {
  res.json({ events: db.listEvents(80), stats: db.stats() });
});

module.exports = router;
