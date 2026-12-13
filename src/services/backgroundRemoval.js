'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { ensureDir, storagePaths } = require('../config');

/**
 * Background removal for ProductPilot AI.
 *
 * The segmentation model runs in the user's browser (ONNX Runtime Web /
 * WebAssembly via @imgly/background-removal), which keeps every pixel on this
 * computer and avoids the native onnxruntime-node instability seen on some
 * Windows + Node 24 setups. The browser sends back a PNG where only the alpha
 * channel changed; this module stores it unchanged (apart from trimming fully
 * transparent borders) as storage/cutouts/<projectId>.png.
 *
 * Limitations (shown in the UI before approval):
 * - Fine chains, transparent stones and prongs may lose detail.
 * - Residual contact shadows from the original background can remain.
 * - The first run downloads the model weights (~40 MB) from the library's CDN.
 */

async function isAvailable() {
  return true;
}

/**
 * Persist a browser-produced cutout.
 * @param {Buffer} buffer PNG (or JPEG/WEBP) containing the isolated product
 * @param {string} projectId
 */
async function saveCutout(buffer, projectId) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 1024) {
    throw new Error('The cutout image came back empty. Try the removal again.');
  }

  const paths = storagePaths();
  ensureDir(paths.cutouts);

  let trimmed;
  try {
    trimmed = await sharp(buffer, { failOn: 'none' })
      .ensureAlpha()
      .trim({ threshold: 1 })
      .png({ compressionLevel: 9 })
      .toBuffer({ resolveWithObject: true });
  } catch (err) {
    throw new Error(`The cutout could not be processed: ${err.message}`);
  }

  if (!trimmed.info.width || !trimmed.info.height) {
    throw new Error('The cutout is empty. Use a photograph where the product is clearly separated from the background.');
  }

  const outPath = path.join(paths.cutouts, `${projectId}.png`);
  await fs.promises.writeFile(outPath, trimmed.data);

  return {
    path: outPath,
    width: trimmed.info.width,
    height: trimmed.info.height,
    bytes: trimmed.data.length,
  };
}

module.exports = { saveCutout, isAvailable };
