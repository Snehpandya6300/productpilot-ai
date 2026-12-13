'use strict';

/**
 * Builds demo/ : a static copy of the studio UI that runs without a server.
 * It answers /api calls from committed JSON (see scripts/demo/mock-api.js).
 *
 *   node scripts/build-demo.js
 *
 * Vercel serves demo/ as the public site for this repository.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEMO = path.join(ROOT, 'demo');
const SOURCE_DEMO = path.join(__dirname, 'demo');
const PLACEHOLDER_ROOT = '/Users/you/ProductPilot-AI/storage';

fs.rmSync(DEMO, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), DEMO, { recursive: true });

const mockDir = path.join(DEMO, 'mock');
fs.mkdirSync(mockDir, { recursive: true });
fs.copyFileSync(path.join(SOURCE_DEMO, 'mock', 'styles.json'), path.join(mockDir, 'styles.json'));

// Point the storage paths at a neutral location instead of the build machine.
const settings = JSON.parse(fs.readFileSync(path.join(SOURCE_DEMO, 'mock', 'settings.json'), 'utf8'));
if (settings.settings) settings.settings.storageRoot = PLACEHOLDER_ROOT;
if (settings.paths) {
  Object.keys(settings.paths).forEach(function (key) {
    settings.paths[key] = PLACEHOLDER_ROOT;
  });
}
fs.writeFileSync(path.join(mockDir, 'settings.json'), JSON.stringify(settings, null, 2));

fs.copyFileSync(
  path.join(SOURCE_DEMO, 'mock-api.js'),
  path.join(DEMO, 'js', 'mock-api.js')
);

const BADGE =
  '<div id="demoBadge" style="position:fixed;left:50%;bottom:14px;transform:translateX(-50%);' +
  'z-index:1300;background:#171717;color:#f2f2f4;border-radius:999px;padding:7px 14px;' +
  'font:500 11.5px/1.2 system-ui,sans-serif;letter-spacing:.01em;' +
  'box-shadow:0 12px 30px -14px rgba(0,0,0,.7);pointer-events:none;white-space:nowrap;">' +
  'Static demo · upload and generation run in the local app</div>';

const indexFile = path.join(DEMO, 'index.html');
let html = fs.readFileSync(indexFile, 'utf8');
html = html.replace(
  '<script src="/js/app.js"></script>',
  '<script src="/js/mock-api.js"></script>\n<script src="/js/app.js"></script>'
);
html = html.replace('</body>', BADGE + '\n</body>');
fs.writeFileSync(indexFile, html);

console.log('demo/ built from public/ with a static API layer');
