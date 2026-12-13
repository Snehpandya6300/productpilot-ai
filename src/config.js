'use strict';

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.resolve(__dirname, '..');
// .env is the single source of truth for local configuration.
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true, override: true });

// DATA_DIR and STORAGE_ROOT can point at a mounted disk when the studio is
// hosted (for example /var/data on Render). They default to this folder.
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const DB_FILE = path.join(DATA_DIR, 'productpilot.sqlite3');
const SECRETS_FILE = path.join(DATA_DIR, 'secrets.json');
const DEFAULT_STORAGE_ROOT = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT)
  : path.join(ROOT, 'storage');

// Keys saved from the Settings page live on the disk too, so they survive a
// restart when .env is read-only (hosted setups).
function loadStoredSecrets() {
  try {
    const stored = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
    Object.keys(stored).forEach((name) => {
      if (!process.env[name] && typeof stored[name] === 'string') process.env[name] = stored[name];
    });
  } catch {
    /* no stored secrets */
  }
}
loadStoredSecrets();

const APP_VERSION = require('../package.json').version;

const IMAGE_MODELS = [
  'gpt-image-2.6-sunburst',
  'gpt-image-2.6-flare',
  'gpt-image-2.5-sunburst',
  'gpt-image-2.5-flare',
  'gpt-image-2',
  'gpt-image-1.5',
];

const DEFAULT_ASSISTANT_BASE_URL = 'https://100milionseek.top/v1';
const DEFAULT_ASSISTANT_MODEL = 'deepseek-v4.1-flash-free';
const DEFAULT_IMAGE_BASE_URL = process.env.IMAGE_BASE_URL || 'https://api.openai.com/v1';
const DEFAULT_CLOUDFLARE_MODEL = process.env.CLOUDFLARE_IMAGE_MODEL || '@cf/black-forest-labs/flux-1-schnell';

const DEFAULT_SETTINGS = {
  model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-sunburst',
  imageBaseUrl: DEFAULT_IMAGE_BASE_URL,
  imageProvider: process.env.IMAGE_PROVIDER === 'cloudflare' ? 'cloudflare' : 'openai',
  cloudflareModel: DEFAULT_CLOUDFLARE_MODEL,
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID || '',
  assistantBaseUrl: process.env.ASSISTANT_BASE_URL || DEFAULT_ASSISTANT_BASE_URL,
  assistantModel: process.env.ASSISTANT_MODEL || DEFAULT_ASSISTANT_MODEL,
  quality: 'medium',
  defaultStyle: 'white-studio',
  defaultAspectRatio: '1:1',
  defaultFormat: 'png',
  defaultCategory: 'Rings',
  defaultMaterial: 'Yellow Gold',
  storageRoot: DEFAULT_STORAGE_ROOT,
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 20),
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

let cached = null;

function getSettings() {
  if (cached) return cached;
  const stored = readJson(SETTINGS_FILE, {});
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  if (!process.env.OPENAI_IMAGE_MODEL && stored.model) merged.model = stored.model;
  if (!process.env.IMAGE_BASE_URL && stored.imageBaseUrl) merged.imageBaseUrl = stored.imageBaseUrl;
  if (!process.env.IMAGE_PROVIDER && stored.imageProvider) merged.imageProvider = stored.imageProvider === 'cloudflare' ? 'cloudflare' : 'openai';
  if (!process.env.CLOUDFLARE_IMAGE_MODEL && stored.cloudflareModel) merged.cloudflareModel = stored.cloudflareModel;
  if (!process.env.CLOUDFLARE_ACCOUNT_ID && stored.cloudflareAccountId) merged.cloudflareAccountId = stored.cloudflareAccountId;
  if (!process.env.ASSISTANT_BASE_URL && stored.assistantBaseUrl) merged.assistantBaseUrl = stored.assistantBaseUrl;
  if (!process.env.ASSISTANT_MODEL && stored.assistantModel) merged.assistantModel = stored.assistantModel;
  merged.maxUploadMb = Math.max(1, Math.min(200, Number(merged.maxUploadMb) || 20));
  cached = merged;
  return merged;
}

function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  next.maxUploadMb = Math.max(1, Math.min(200, Number(next.maxUploadMb) || 20));
  ensureDir(DATA_DIR);
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  cached = next;
  return next;
}

function storageRoot() {
  const dir = getSettings().storageRoot || DEFAULT_STORAGE_ROOT;
  return path.resolve(dir);
}

function storagePaths() {
  const root = storageRoot();
  return {
    root,
    originals: path.join(root, 'originals'),
    generated: path.join(root, 'generated'),
    backgrounds: path.join(root, 'backgrounds'),
    cutouts: path.join(root, 'cutouts'),
    tmp: path.join(root, 'tmp'),
  };
}

function ensureStorage() {
  ensureDir(DATA_DIR);
  const p = storagePaths();
  ['originals', 'generated', 'backgrounds', 'cutouts', 'tmp'].forEach((k) => ensureDir(p[k]));
  return p;
}

/**
 * Image provider credentials. The provider is any OpenAI-compatible images API:
 * IMAGE_API_KEY wins, OPENAI_API_KEY is the fallback so existing setups keep working.
 */
function imageKey() {
  return (process.env.IMAGE_API_KEY || process.env.OPENAI_API_KEY || '').trim();
}

function imageProvider() {
  return getSettings().imageProvider === 'cloudflare' ? 'cloudflare' : 'openai';
}

function cloudflareAccountId() {
  return (process.env.CLOUDFLARE_ACCOUNT_ID || getSettings().cloudflareAccountId || '').trim();
}

function cloudflareToken() {
  return (process.env.CLOUDFLARE_API_TOKEN || '').trim();
}

function cloudflareModel() {
  return (getSettings().cloudflareModel || DEFAULT_CLOUDFLARE_MODEL).trim();
}

function isCloudflareConfigured() {
  return cloudflareAccountId().length > 10 && cloudflareToken().length > 10;
}

function maskedCloudflareToken() {
  const token = cloudflareToken();
  if (!token) return '';
  if (token.length <= 12) return '••••';
  return `${token.slice(0, 3)}••••••••${token.slice(-4)}`;
}

function isImageConfigured() {
  return imageProvider() === 'cloudflare' ? isCloudflareConfigured() : imageKey().length > 7;
}

function maskedImageKey() {
  const key = imageKey();
  if (!key) return '';
  if (key.length <= 12) return '••••';
  return `${key.slice(0, 3)}••••••••${key.slice(-4)}`;
}

function imageBaseUrl() {
  return (getSettings().imageBaseUrl || DEFAULT_IMAGE_BASE_URL).replace(/\/$/, '');
}

function writeImageKey(key) {
  return writeEnvValue('IMAGE_API_KEY', key);
}

function writeCloudflareToken(token) {
  return writeEnvValue('CLOUDFLARE_API_TOKEN', token);
}

function writeCloudflareAccountId(accountId) {
  return writeEnvValue('CLOUDFLARE_ACCOUNT_ID', accountId);
}

// Backwards-compatible aliases used by the image pipeline.
function apiKey() {
  return imageKey();
}

function isApiConfigured() {
  return isImageConfigured();
}

function maskedKey() {
  return maskedImageKey();
}

function apiBaseUrl() {
  return imageBaseUrl();
}

function assistantKey() {
  return (process.env.ASSISTANT_API_KEY || '').trim();
}

function isAssistantConfigured() {
  return assistantKey().length > 7;
}

function maskedAssistantKey() {
  const key = assistantKey();
  if (!key) return '';
  if (key.length <= 12) return '••••';
  return `${key.slice(0, 3)}••••••••${key.slice(-4)}`;
}

/**
 * Writes one value to the backend .env file only. Secrets never reach the browser.
 */
function writeEnvValue(name, value) {
  process.env[name] = value;
  // Persist on the data disk first: it is the only writable place on a host.
  try {
    ensureDir(DATA_DIR);
    const stored = readJson(SECRETS_FILE, {});
    stored[name] = value;
    fs.writeFileSync(SECRETS_FILE, JSON.stringify(stored, null, 2), { mode: 0o600 });
  } catch (err) {
    console.warn('[settings] could not write secrets file:', err.message);
  }
  const file = path.join(ROOT, '.env');
  let current = '';
  try {
    current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  } catch {
    current = '';
  }
  const lines = current.split(/\r?\n/).filter((line) => line.length > 0);
  const entry = `${name}=${value}`;
  const pattern = new RegExp(`^\\s*${name}\\s*=`);
  let replaced = false;
  const next = lines.map((line) => {
    if (pattern.test(line)) {
      replaced = true;
      return entry;
    }
    return line;
  });
  if (!replaced) next.push(entry);
  try {
    fs.writeFileSync(file, `${next.join('\n')}\n`, 'utf8');
  } catch (err) {
    // A hosted folder can be read-only; the secrets file already has the value.
    console.warn('[settings] could not write .env:', err.message);
  }
  return true;
}

/** Kept as the name the settings route uses; writes the image provider key. */
function writeApiKey(key) {
  return writeImageKey(key);
}

function writeAssistantKey(key) {
  return writeEnvValue('ASSISTANT_API_KEY', key);
}

function envFileExists() {
  return fs.existsSync(path.join(ROOT, '.env'));
}

module.exports = {
  ROOT,
  APP_VERSION,
  DATA_DIR,
  DB_FILE,
  SETTINGS_FILE,
  DEFAULT_STORAGE_ROOT,
  IMAGE_MODELS,
  DEFAULT_SETTINGS,
  DEFAULT_IMAGE_BASE_URL,
  DEFAULT_CLOUDFLARE_MODEL,
  ensureDir,
  ensureStorage,
  storageRoot,
  storagePaths,
  getSettings,
  saveSettings,
  apiKey,
  apiBaseUrl,
  isApiConfigured,
  maskedKey,
  imageKey,
  imageBaseUrl,
  imageProvider,
  cloudflareAccountId,
  cloudflareToken,
  cloudflareModel,
  isCloudflareConfigured,
  maskedCloudflareToken,
  writeCloudflareToken,
  writeCloudflareAccountId,
  isImageConfigured,
  maskedImageKey,
  writeImageKey,
  assistantKey,
  isAssistantConfigured,
  maskedAssistantKey,
  writeApiKey,
  writeAssistantKey,
  writeEnvValue,
  envFileExists,
};
