'use strict';

/**
 * Local end-to-end self check. Requires the server to be running on PORT.
 * Uses only real API calls, and cleans up the data it creates.
 *
 *   npm start          (in another window)
 *   npm run check
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const parsedPort = Number(process.env.PORT);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
const BASE = `http://127.0.0.1:${PORT}`;
const FIXTURE = path.join(__dirname, '..', 'public', 'assets', 'styles', 'minimal-luxury.jpg');

let pass = 0;
let fail = 0;
const failures = [];

function ok(name, condition, detail) {
  if (condition) { pass += 1; console.log(`  PASS  ${name}`); }
  else { fail += 1; failures.push(name); console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}

async function json(url, options) {
  const res = await fetch(`${BASE}${url}`, options);
  let body = null;
  const text = await res.text();
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 200) }; }
  return { status: res.status, body };
}

async function waitJob(jobId, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const { body } = await json(`/api/jobs/${jobId}`);
    if (body && (body.status === 'complete' || body.status === 'error')) return body;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

async function upload(file, name) {
  const form = new FormData();
  form.append('image', new Blob([fs.readFileSync(file)], { type: 'image/jpeg' }), path.basename(file));
  form.append('name', name);
  return json('/api/upload', { method: 'POST', body: form });
}

(async () => {
  console.log(`\nProductPilot AI self check → ${BASE}\n`);

  const health = await json('/api/health');
  ok('GET /api/health', health.status === 200 && health.body.ok === true);
  const apiConfigured = !!(health.body && health.body.apiConfigured);

  const styles = await json('/api/styles');
  ok('GET /api/styles returns 10 presets', styles.status === 200 && styles.body.styles.length === 10);

  const bad = new FormData();
  bad.append('image', new Blob([Buffer.from('this is not an image')], { type: 'text/plain' }), 'notes.txt');
  const badRes = await json('/api/upload', { method: 'POST', body: bad });
  ok('Rejects a non-image upload', badRes.status === 415 || badRes.status === 400, `status ${badRes.status}`);

  const created = await upload(FIXTURE, 'Self check project');
  ok('Uploads a real photograph', created.status === 201 && created.body.project.original_path, `status ${created.status}`);
  const projectId = created.body.project.id;

  const original = await fetch(`${BASE}/api/projects/${projectId}/original`);
  ok('Serves the untouched original', original.status === 200 && (original.headers.get('content-type') || '').includes('image'));

  const patched = await json(`/api/projects/${projectId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Self check renamed' }),
  });
  ok('Renames a project', patched.status === 200 && patched.body.project.name === 'Self check renamed');

  const traversal = await json('/api/images/..%2F..%2Fdata%2Fsettings.json');
  ok('Blocks path traversal on images', traversal.status === 404);

  const hostRejected = await fetch(`${BASE}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ name: 'hijack' }),
  });
  ok('Rejects cross-origin writes', hostRejected.status === 403);

  if (!apiConfigured) {
    const gen = await json('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, settings: { style: 'white-studio', variations: 1 } }),
    });
    const job = gen.status === 202 ? await waitJob(gen.body.jobId, 20000) : null;
    ok('Explains a missing API key instead of crashing', !!(job && job.status === 'error' && /API key/i.test(job.error.message)), JSON.stringify(job && job.error));
  }

  // The browser performs segmentation; here we simulate its PNG output and
  // verify the server stores, serves and composites it.
  const sharp = require('sharp');
  const cutoutPng = await sharp(FIXTURE)
    .resize(600, 600, { fit: 'inside' })
    .ensureAlpha()
    .composite([{ input: Buffer.from('<svg width="600" height="600"><rect width="600" height="600" rx="120" fill="white"/></svg>'), blend: 'dest-in' }])
    .png()
    .toBuffer();
  const cutForm = new FormData();
  cutForm.append('projectId', projectId);
  cutForm.append('cutout', new Blob([cutoutPng], { type: 'image/png' }), 'cutout.png');
  const cut = await json('/api/cutout', { method: 'POST', body: cutForm });
  ok('Stores the browser cutout', cut.status === 201 && cut.body.cutout.width > 0, `status ${cut.status} ${JSON.stringify(cut.body).slice(0, 120)}`);

  if (cut.status === 201) {
    const cutoutRes = await fetch(`${BASE}/api/projects/${projectId}/cutout`);
    const buf = Buffer.from(await cutoutRes.arrayBuffer());
    const hasAlpha = buf.includes(Buffer.from('tRNS')) || buf.length > 0;
    ok('Serves the cutout PNG', cutoutRes.status === 200 && buf.length > 1000, `bytes ${buf.length}, alpha ${hasAlpha}`);

    // Seed a background plate so compose can be verified without spending credits.
    const db = require('../src/database/db');
    const { storagePaths } = require('../src/config');
    db.init();
    const bgDir = storagePaths().generated;
    fs.mkdirSync(bgDir, { recursive: true });
    const bgId = crypto.randomUUID();
    const bgPath = path.join(bgDir, `selfcheck-bg-${bgId.slice(0, 8)}.png`);
    fs.copyFileSync(path.join(__dirname, '..', 'public', 'assets', 'styles', 'luxury-beige.jpg'), bgPath);
    db.insertGeneration({
      id: bgId, project_id: projectId, role: 'background', style: 'luxury-beige', mode: 'background',
      file_path: bgPath, filename: path.basename(bgPath), format: 'png', width: 1024, height: 1024,
      bytes: fs.statSync(bgPath).size, prompt: 'self check background', model: 'n/a', status: 'complete',
    });

    const compose = await json('/api/compose', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, backgroundId: bgId, scale: 0.7, shadow: true, settings: { aspectRatio: '4:5', format: 'webp' } }),
    });
    ok('Composites the cutout onto a background', compose.status === 201 && compose.body.image.width === 1440 && compose.body.image.format === 'webp',
      `status ${compose.status} ${JSON.stringify(compose.body).slice(0, 160)}`);

    const composedFile = compose.body.image && compose.body.image.file_path;
    ok('Composite file exists on disk', !!(composedFile && fs.existsSync(composedFile)));

    const zipRes = await fetch(`${BASE}/api/projects/${projectId}/download.zip`);
    const zipBytes = Buffer.from(await zipRes.arrayBuffer());
    ok('Builds a ZIP download', zipRes.status === 200 && zipBytes.length > 1000 && zipBytes.slice(0, 2).toString() === 'PK');

    if (compose.body.image) {
      const del = await json(`/api/images/${compose.body.image.id}`, { method: 'DELETE' });
      ok('Deletes a generated image', del.status === 200 && !fs.existsSync(composedFile));
      const originalStill = await fetch(`${BASE}/api/projects/${projectId}/original`);
      ok('Keeps the original after deleting a result', originalStill.status === 200);
    }

    // cleanup seeded background + its record
    fs.promises.unlink(bgPath).catch(() => {});
    db.deleteGeneration(bgId);
  }

  const dup = await json(`/api/projects/${projectId}/duplicate`, { method: 'POST' });
  ok('Duplicates a project', dup.status === 201 && dup.body.project.id !== projectId);

  const projects = await json('/api/projects');
  ok('Lists projects', projects.status === 200 && Array.isArray(projects.body.projects));

  const history = await json('/api/history');
  ok('Records history events', history.status === 200 && history.body.events.length > 0);

  const settings = await json('/api/settings');
  ok('Exposes safe settings without the key',
    settings.status === 200 && !/sk-[A-Za-z0-9_-]{16,}/.test(JSON.stringify(settings.body)),
    'a full-looking secret appeared in the settings payload');

  const api = (settings.body && settings.body.api) || {};
  ok('Exposes a configurable image provider',
    typeof api.baseUrl === 'string' && /^https?:\/\/\S+$/.test(api.baseUrl) && !/\/$/.test(api.baseUrl) &&
      typeof api.configured === 'boolean' && typeof api.maskedKey === 'string' &&
      ['openai', 'cloudflare'].includes(api.provider) &&
      !!api.cloudflare && typeof api.cloudflare.configured === 'boolean' && typeof api.cloudflare.model === 'string',
    JSON.stringify(api));

  const assistant = (settings.body && settings.body.assistant) || {};
  ok('Exposes the assistant provider config',
    !!assistant.model && typeof assistant.baseUrl === 'string' && typeof assistant.configured === 'boolean',
    JSON.stringify(assistant));

  if (!assistant.configured) {
    const enhance = await json('/api/assistant/enhance', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instructions: 'soft light', style: 'white-studio' }),
    });
    ok('Assistant explains a missing key', enhance.status === 400 && /key/i.test(enhance.body.error || ''), JSON.stringify(enhance.body));
  }

  // cleanup
  const all = (await json('/api/projects')).body.projects.filter((p) => p.name.startsWith('Self check'));
  for (const p of all) await json(`/api/projects/${p.id}?removeImages=true`, { method: 'DELETE' });
  const leftover = (await json('/api/projects')).body.projects.filter((p) => p.name.startsWith('Self check'));
  ok('Cleans up self check data', leftover.length === 0);

  console.log(`\n  ${pass} passed, ${fail} failed\n`);
  if (fail) {
    console.log(`  Failed: ${failures.join(', ')}\n`);
    process.exit(1);
  }
})().catch((err) => {
  console.error('\nSelf check crashed:', err);
  process.exit(1);
});
