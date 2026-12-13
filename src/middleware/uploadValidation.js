'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { getSettings, ensureStorage, storagePaths } = require('../config');

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

class UploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.name = 'UploadError';
  }
}

function storage() {
  ensureStorage();
  return multer.diskStorage({
    destination: (req, file, cb) => cb(null, storagePaths().tmp),
    filename: (req, file, cb) => cb(null, `up-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`),
  });
}

function getUploader() {
  return multer({
    storage: storage(),
    limits: { fileSize: getSettings().maxUploadMb * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
      if (!ALLOWED_MIME.includes(file.mimetype)) {
        return cb(new UploadError('Only JPG, PNG and WEBP images are accepted.', 415));
      }
      cb(null, true);
    },
  });
}

/**
 * Magic-byte signature check so a renamed file cannot pass as an image.
 */
function detectSignature(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const header = Buffer.alloc(12);
  try {
    fs.readSync(fd, header, 0, 12, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'jpeg';
  if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) return 'png';
  if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function cleanup(filePath) {
  if (!filePath) return;
  fs.promises.unlink(filePath).catch(() => {});
}

function multerErrorToMessage(err) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return `That image is larger than the ${getSettings().maxUploadMb} MB limit. Resize it or raise the limit in Settings.`;
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') return 'Unexpected file field. Upload a single image as "image".';
    return `Upload failed: ${err.message}`;
  }
  return null;
}

module.exports = { getUploader, detectSignature, cleanup, UploadError, multerErrorToMessage, ALLOWED_MIME };
