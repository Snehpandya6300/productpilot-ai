'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');

const db = require('../database/db');

const router = express.Router();

function sendImage(res, filePath, { downloadName } = {}) {
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'That image file is no longer on disk.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  if (downloadName) {
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName.replace(/"/g, '')}"`);
  }
  return res.sendFile(path.resolve(filePath));
}

router.get('/generated', (req, res) => {
  const role = req.query.role === 'background' ? 'background' : 'photo';
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
  const images = db.listAllGenerations({ role, limit }).map((row) => ({
    ...row,
    url: `/api/images/${row.id}`,
    project_name: row.project_name,
  }));
  res.json({ images });
});

router.get('/images/:id', (req, res) => {
  const gen = db.getGeneration(req.params.id);
  if (!gen) return res.status(404).json({ error: 'Image not found.' });
  const download = req.query.download === '1';
  return sendImage(res, gen.file_path, { downloadName: download ? gen.filename : null });
});

router.delete('/images/:id', async (req, res) => {
  const gen = db.getGeneration(req.params.id);
  if (!gen) return res.status(404).json({ error: 'Image not found.' });

  // Originals are never deleted here; only generated output files.
  if (gen.file_path && fs.existsSync(gen.file_path)) {
    await fs.promises.unlink(gen.file_path).catch(() => {});
  }
  db.deleteGeneration(gen.id);
  db.addEvent(gen.project_id, { type: 'image-deleted', id: gen.id });
  res.json({ ok: true });
});

router.get('/projects/:id/original', (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project || !project.original_path) return res.status(404).json({ error: 'No original image for this project.' });
  return sendImage(res, project.original_path, {
    downloadName: req.query.download === '1' ? project.original_filename || 'original.jpg' : null,
  });
});

router.delete('/projects/:id/original', async (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (!project.original_path) return res.status(400).json({ error: 'This project has no original photograph.' });

  const file = project.original_path;
  db.updateProject(project.id, { original_path: null, original_filename: null, cutout_path: null, cutout_status: 'none', status: 'draft' });
  await fs.promises.unlink(file).catch(() => {});
  if (project.cutout_path) await fs.promises.unlink(project.cutout_path).catch(() => {});
  db.addEvent(project.id, { type: 'image-removed' });
  res.json({ ok: true });
});

router.get('/projects/:id/cutout', (req, res) => {
  const project = db.getProject(req.params.id);
  if (!project || !project.cutout_path) return res.status(404).json({ error: 'No cutout yet for this project.' });
  const download = req.query.download === '1';
  return sendImage(res, project.cutout_path, { downloadName: download ? `cutout-${project.id}.png` : null });
});

module.exports = router;
