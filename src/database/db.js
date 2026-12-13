'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR, DB_FILE, ensureDir } = require('../config');

let db = null;

function init() {
  if (db) return db;
  ensureDir(DATA_DIR);
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  return db;
}

const now = () => new Date().toISOString();

function createProject(input) {
  const d = init();
  const id = input.id;
  const ts = now();
  d.prepare(
    `INSERT INTO projects (id, name, category, material, notes, original_filename, original_path,
      original_width, original_height, style, background, lighting, composition, aspect_ratio,
      output_format, mode, model, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.name || 'Untitled project',
    input.category || 'Rings',
    input.material || 'Yellow Gold',
    input.notes || '',
    input.original_filename || null,
    input.original_path || null,
    input.original_width || null,
    input.original_height || null,
    input.style || 'white-studio',
    input.background || 'Auto (match style)',
    input.lighting || 'Soft Studio',
    input.composition || 'Centred hero shot',
    input.aspect_ratio || '1:1',
    input.output_format || 'png',
    input.mode || 'studio',
    input.model || null,
    input.status || 'draft',
    ts,
    ts
  );
  return getProject(id);
}

const PROJECT_FIELDS = [
  'name',
  'category',
  'material',
  'notes',
  'original_filename',
  'original_path',
  'original_width',
  'original_height',
  'cutout_path',
  'cutout_status',
  'style',
  'background',
  'lighting',
  'composition',
  'aspect_ratio',
  'output_format',
  'mode',
  'last_prompt',
  'model',
  'status',
];

function updateProject(id, patch) {
  const d = init();
  const keys = Object.keys(patch).filter((k) => PROJECT_FIELDS.includes(k));
  if (!keys.length) return getProject(id);
  const setSql = keys.map((k) => `${k} = ?`).join(', ');
  d.prepare(`UPDATE projects SET ${setSql}, updated_at = ? WHERE id = ?`).run(
    ...keys.map((k) => (patch[k] === undefined ? null : patch[k])),
    now(),
    id
  );
  return getProject(id);
}

function countsFor(projectIds) {
  const d = init();
  const out = new Map();
  if (!projectIds.length) return out;
  const placeholders = projectIds.map(() => '?').join(',');
  const rows = d
    .prepare(
      `SELECT project_id, role, COUNT(*) AS n FROM generations
       WHERE project_id IN (${placeholders}) AND status = 'complete'
       GROUP BY project_id, role`
    )
    .all(...projectIds);
  rows.forEach((row) => {
    const entry = out.get(row.project_id) || { photos: 0, backgrounds: 0 };
    if (row.role === 'background') entry.backgrounds += row.n;
    else entry.photos += row.n;
    out.set(row.project_id, entry);
  });
  return out;
}

function listProjects({ search = '' } = {}) {
  const d = init();
  const rows = search
    ? d
        .prepare(
          `SELECT * FROM projects WHERE name LIKE ? OR category LIKE ? OR material LIKE ?
           ORDER BY updated_at DESC`
        )
        .all(`%${search}%`, `%${search}%`, `%${search}%`)
    : d.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all();
  const counts = countsFor(rows.map((r) => r.id));
  return rows.map((row) => {
    const c = counts.get(row.id) || { photos: 0, backgrounds: 0 };
    return { ...row, generated_count: c.photos, background_count: c.backgrounds };
  });
}

function getProject(id) {
  const d = init();
  const project = d.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!project) return null;
  const generations = listGenerations(id);
  return {
    ...project,
    generations,
    generated_count: generations.filter((g) => g.role !== 'background').length,
    background_count: generations.filter((g) => g.role === 'background').length,
  };
}

function deleteProject(id) {
  const d = init();
  const project = getProject(id);
  if (!project) return null;
  d.prepare('DELETE FROM generations WHERE project_id = ?').run(id);
  d.prepare('DELETE FROM events WHERE project_id = ?').run(id);
  d.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return project;
}

function insertGeneration(gen) {
  const d = init();
  d.prepare(
    `INSERT INTO generations (id, project_id, role, style, mode, file_path, filename, format,
      width, height, bytes, prompt, model, status, error, parent_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    gen.id,
    gen.project_id,
    gen.role || 'photo',
    gen.style || null,
    gen.mode || null,
    gen.file_path,
    gen.filename || null,
    gen.format || null,
    gen.width || null,
    gen.height || null,
    gen.bytes || null,
    gen.prompt || null,
    gen.model || null,
    gen.status || 'complete',
    gen.error || null,
    gen.parent_id || null,
    gen.created_at || now()
  );
  return getGeneration(gen.id);
}

function getGeneration(id) {
  const d = init();
  return d.prepare('SELECT * FROM generations WHERE id = ?').get(id) || null;
}

function listGenerations(projectId) {
  const d = init();
  return d.prepare('SELECT * FROM generations WHERE project_id = ? ORDER BY created_at DESC').all(projectId);
}

function listAllGenerations({ role = 'photo', limit = 200 } = {}) {
  const d = init();
  return d
    .prepare(
      `SELECT g.*, p.name AS project_name, p.category AS category
       FROM generations g JOIN projects p ON p.id = g.project_id
       WHERE g.role = ? AND g.status = 'complete'
       ORDER BY g.created_at DESC LIMIT ?`
    )
    .all(role, limit);
}

function deleteGeneration(id) {
  const d = init();
  const gen = getGeneration(id);
  if (!gen) return null;
  const d2 = init();
  d2.prepare("DELETE FROM generations WHERE parent_id = ? AND role = 'photo'").run(id);
  d2.prepare('DELETE FROM generations WHERE id = ?').run(id);
  return gen;
}

function addEvent(projectId, payload) {
  const d = init();
  d.prepare('INSERT INTO events (project_id, payload, created_at) VALUES (?, ?, ?)').run(
    projectId || null,
    JSON.stringify(payload),
    now()
  );
}

function listEvents(limit = 100) {
  const d = init();
  return d
    .prepare(
      `SELECT e.id, e.payload, e.created_at, e.project_id, p.name AS project_name
       FROM events e LEFT JOIN projects p ON p.id = e.project_id
       ORDER BY e.id DESC LIMIT ?`
    )
    .all(limit)
    .map((row) => {
      let payload = {};
      try {
        payload = JSON.parse(row.payload);
      } catch {
        payload = {};
      }
      return { ...row, payload };
    });
}

function stats() {
  const d = init();
  const projects = d.prepare('SELECT COUNT(*) AS n FROM projects').get().n;
  const photos = d.prepare("SELECT COUNT(*) AS n FROM generations WHERE role = 'photo' AND status = 'complete'").get().n;
  const bytes = d
    .prepare("SELECT COALESCE(SUM(bytes), 0) AS b FROM generations WHERE status = 'complete'")
    .get().b;
  const originals = d.prepare('SELECT COUNT(*) AS n FROM projects WHERE original_path IS NOT NULL').get().n;
  return { projects, generated: photos, generatedBytes: bytes, originals };
}

module.exports = {
  init,
  createProject,
  updateProject,
  listProjects,
  getProject,
  deleteProject,
  insertGeneration,
  getGeneration,
  listGenerations,
  listAllGenerations,
  deleteGeneration,
  addEvent,
  listEvents,
  stats,
};
