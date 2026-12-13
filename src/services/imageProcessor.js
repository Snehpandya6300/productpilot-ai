'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ASPECT_EXPORT = {
  '1:1': { width: 1800, height: 1800 },
  '4:5': { width: 1440, height: 1800 },
  '3:4': { width: 1440, height: 1920 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

/**
 * Sizes accepted by the image API. GPT Image 2.x accepts any resolution that is a
 * multiple of 16 within the pixel bounds; earlier models only accept the three
 * canonical sizes, so we map those and crop locally afterwards.
 */
const API_SIZES_FREE = {
  '1:1': '1024x1024',
  '4:5': '1024x1280',
  '3:4': '1152x1536',
  '9:16': '864x1536',
  '16:9': '1536x864',
};

const API_SIZES_FIXED = {
  '1:1': '1024x1024',
  '4:5': '1024x1536',
  '3:4': '1024x1536',
  '9:16': '1024x1536',
  '16:9': '1536x1024',
};

function supportsCustomSizes(model = '') {
  return /^gpt-image-2/.test(model) || /^chatgpt-image/.test(model);
}

function apiSizeFor(model, aspectRatio) {
  const map = supportsCustomSizes(model) ? API_SIZES_FREE : API_SIZES_FIXED;
  return map[aspectRatio] || map['1:1'];
}

function exportSizeFor(aspectRatio) {
  return ASPECT_EXPORT[aspectRatio] || ASPECT_EXPORT['1:1'];
}

const FORMAT_INFO = {
  png: { ext: 'png', mime: 'image/png' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  jpg: { ext: 'jpg', mime: 'image/jpeg' },
  webp: { ext: 'webp', mime: 'image/webp' },
};

function normaliseFormat(format) {
  const f = String(format || 'png').toLowerCase();
  if (f === 'jpg') return 'jpeg';
  if (f === 'png' || f === 'jpeg' || f === 'webp') return f;
  return 'png';
}

async function readMetadata(filePath) {
  try {
    const meta = await sharp(filePath).metadata();
    return { width: meta.width, height: meta.height, format: meta.format, hasAlpha: !!meta.hasAlpha };
  } catch {
    return null;
  }
}

/**
 * Verify the real image signature, not just the client-supplied MIME type.
 */
async function verifyImageFile(filePath) {
  const meta = await readMetadata(filePath);
  if (!meta || !meta.width || !meta.height) {
    throw new Error('That file is not a readable image. Use a JPG, PNG or WEBP photograph.');
  }
  if (!['jpeg', 'png', 'webp'].includes(meta.format)) {
    throw new Error(`Unsupported image format "${meta.format}". Use JPG, PNG or WEBP.`);
  }
  return meta;
}

/**
 * Normalise any generated output into the requested export size + format.
 * The API output is never trusted for dimensions.
 */
async function finaliseImage(buffer, { aspectRatio, format, quality = 'high' }) {
  const fmt = normaliseFormat(format);
  const target = exportSizeFor(aspectRatio);
  let pipeline = sharp(buffer, { failOn: 'none' })
    .rotate()
    .resize({ width: target.width, height: target.height, fit: 'cover', position: 'attention' });

  const compression = quality === 'low' ? 78 : quality === 'medium' ? 90 : 95;
  if (fmt === 'jpeg') pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: compression, mozjpeg: true });
  else if (fmt === 'webp') pipeline = pipeline.webp({ quality: compression, effort: 5 });
  else pipeline = pipeline.png({ compressionLevel: 9 });

  const out = await pipeline.toBuffer({ resolveWithObject: true });
  return { buffer: out.data, width: out.info.width, height: out.info.height, format: fmt };
}

/**
 * Composite the untouched product cutout onto a generated background plate.
 */
async function composeProduct(backgroundPath, cutoutPath, options = {}) {
  const { width, height } = exportSizeFor(options.aspectRatio || '1:1');
  const fmt = normaliseFormat(options.format);
  const scale = Math.min(0.95, Math.max(0.2, Number(options.scale) || 0.72));
  const offsetX = Math.round(Number(options.offsetX) || 0);
  const offsetY = Math.round(Number(options.offsetY) || 0);

  const background = await sharp(backgroundPath, { failOn: 'none' })
    .rotate()
    .resize({ width, height, fit: 'cover', position: 'attention' })
    .png()
    .toBuffer();

  const productSource = await sharp(cutoutPath, { failOn: 'none' })
    .rotate()
    .ensureAlpha()
    .trim({ threshold: 1 })
    .toBuffer({ resolveWithObject: true });

  const pMeta = productSource.info;
  if (!pMeta.width || !pMeta.height) throw new Error('The product cutout is empty. Remove the background again or refine the cutout.');

  const maxW = width * scale;
  const maxH = height * scale;
  const ratio = Math.min(maxW / pMeta.width, maxH / pMeta.height);
  const prodW = Math.max(8, Math.round(pMeta.width * ratio));
  const prodH = Math.max(8, Math.round(pMeta.height * ratio));

  const product = await sharp(productSource.data)
    .resize({ width: prodW, height: prodH, fit: 'fill' })
    .png()
    .toBuffer();

  const left = Math.round((width - prodW) / 2 + offsetX);
  const top = Math.round((height - prodH) / 2 + offsetY);
  const layers = [];

  if (options.shadow !== false) {
    const shadowOpacity = Math.min(0.9, Math.max(0.05, Number(options.shadowOpacity) || 0.45));
    const silhouette = await sharp({
      create: { width: prodW, height: prodH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } },
    })
      .composite([{ input: product, blend: 'dest-in' }])
      .png()
      .toBuffer();

    const blurRadius = Math.max(2, Math.round(Math.max(prodW, prodH) * 0.018));
    const shadow = await sharp(silhouette)
      .blur(blurRadius)
      .ensureAlpha()
      .linear([1, 1, 1, shadowOpacity], [0, 0, 0, 0])
      .png()
      .toBuffer();

    layers.push({
      input: shadow,
      left: Math.min(width - prodW, Math.max(0, left + Math.round(prodW * 0.02))),
      top: Math.min(height - prodH, Math.max(0, top + Math.round(prodH * 0.035))),
      blend: 'over',
    });
  }

  layers.push({
    input: product,
    left: Math.min(width - 1, Math.max(0, left)),
    top: Math.min(height - 1, Math.max(0, top)),
    blend: 'over',
  });

  let pipeline = sharp(background).composite(layers);
  const compression = 95;
  if (fmt === 'jpeg') pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: compression, mozjpeg: true });
  else if (fmt === 'webp') pipeline = pipeline.webp({ quality: compression, effort: 5 });
  else pipeline = pipeline.png({ compressionLevel: 9 });

  const out = await pipeline.toBuffer({ resolveWithObject: true });
  return { buffer: out.data, width: out.info.width, height: out.info.height, format: fmt };
}

/**
 * Downscale a photograph for the API request (keeps payloads small and fast).
 */
async function prepareForApi(filePath, maxEdge = 1536) {
  const image = sharp(filePath, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' });
  const meta = await image.metadata();
  if (Math.max(meta.width, meta.height) > maxEdge) {
    image.resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true });
  }
  const buffer = await image.png().toBuffer();
  return { buffer, width: meta.width, height: meta.height };
}

function fileInfo(stat, filePath) {
  return { bytes: stat.size, path: filePath, name: path.basename(filePath) };
}

module.exports = {
  ASPECT_EXPORT,
  FORMAT_INFO,
  apiSizeFor,
  exportSizeFor,
  normaliseFormat,
  readMetadata,
  verifyImageFile,
  finaliseImage,
  composeProduct,
  prepareForApi,
  fileInfo,
  supportsCustomSizes,
  fs,
};
