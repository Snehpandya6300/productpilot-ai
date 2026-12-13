'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const db = require('../database/db');
const { ensureStorage, storagePaths, getSettings } = require('../config');
const { getUploader, detectSignature, cleanup, multerErrorToMessage, UploadError } = require('../middleware/uploadValidation');
const { verifyImageFile } = require('../services/imageProcessor');
const { safeName } = require('../services/util');

const router = express.Router();

const EXT_FOR = { jpeg: 'jpg', png: 'png', webp: 'webp' };

/**
 * POST /api/upload
 * Validates and stores one original product photograph, creating a project when
 * no projectId is supplied. The stored file is the exact uploaded bytes.
 */
router.post('/upload', (req, res, next) => {
  const upload = getUploader().single('image');
  upload(req, res, async (err) => {
    if (err) {
      const message = multerErrorToMessage(err);
      if (message) return res.status(err.status || 400).json({ error: message });
      return next(err);
    }
    if (!req.file) return res.status(400).json({ error: 'No image was uploaded. Choose a JPG, PNG or WEBP file.' });

    const tempPath = req.file.path;
    try {
      const signature = detectSignature(tempPath);
      if (!signature) {
        cleanup(tempPath);
        throw new UploadError('This file is not a valid JPG, PNG or WEBP image. Its content does not match an image format.', 415);
      }

      const meta = await verifyImageFile(tempPath);
      if (meta.width < 200 || meta.height < 200) {
        cleanup(tempPath);
        throw new UploadError('That image is too small for professional output. Use a photo at least 200 × 200 px (1000 px or more recommended).', 400);
      }

      const paths = ensureStorage();
      const ext = EXT_FOR[signature] || 'jpg';

      let projectId = (req.body.projectId || '').trim();
      let existing = projectId ? db.getProject(projectId) : null;
      if (projectId && !existing) {
        cleanup(tempPath);
        return res.status(404).json({ error: 'That project no longer exists. Start a new project.' });
      }

      if (!existing) projectId = crypto.randomUUID();

      const originalName = `${projectId}.${ext}`;
      const dest = path.join(paths.originals, originalName);

      // Move the untouched bytes into originals/.
      await fs.promises.rename(tempPath, dest).catch(async (renameErr) => {
        if (renameErr.code === 'EXDEV') {
          await fs.promises.copyFile(tempPath, dest);
          await fs.promises.unlink(tempPath);
        } else {
          throw renameErr;
        }
      });

      if (existing) {
        // Removing the replaced original only after the new one is safely stored.
        if (existing.original_path && path.resolve(existing.original_path) !== path.resolve(dest)) {
          const old = path.resolve(existing.original_path);
          if (old.startsWith(path.resolve(paths.originals))) fs.promises.unlink(old).catch(() => {});
        }
        db.updateProject(projectId, {
          original_filename: safeName(req.file.originalname || originalName),
          original_path: dest,
          original_width: meta.width,
          original_height: meta.height,
          status: 'ready',
        });
      } else {
        db.createProject({
          id: projectId,
          name: safeName((req.body.name || '').trim() || stripExtension(req.file.originalname) || 'New product'),
          category: req.body.category || getSettings().defaultCategory,
          material: req.body.material || getSettings().defaultMaterial,
          original_filename: safeName(req.file.originalname || originalName),
          original_path: dest,
          original_width: meta.width,
          original_height: meta.height,
          style: req.body.style || getSettings().defaultStyle,
          aspect_ratio: req.body.aspectRatio || getSettings().defaultAspectRatio,
          output_format: req.body.format || getSettings().defaultFormat,
          mode: req.body.mode === 'preservation' ? 'preservation' : 'studio',
          status: 'ready',
        });
      }

      const project = db.getProject(projectId);
      db.addEvent(projectId, { type: existing ? 'image-replaced' : 'project-created', name: project.name });

      res.status(existing ? 200 : 201).json({
        project,
        image: {
          filename: project.original_filename,
          width: meta.width,
          height: meta.height,
          bytes: req.file.size,
          url: `/api/projects/${projectId}/original?version=${Date.now()}`,
          format: signature,
        },
      });
    } catch (error) {
      cleanup(tempPath);
      res.status(error.status || 500).json({ error: error.message || 'The image could not be processed.' });
    }
  });
});

function stripExtension(name = '') {
  return path.basename(name).replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
}

module.exports = router;
