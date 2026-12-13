'use strict';

const crypto = require('crypto');

/**
 * In-memory job registry used to stream *real* backend progress to the browser.
 * Only stages the server has actually reached are emitted.
 */

const jobs = new Map();
const MAX_AGE_MS = 30 * 60 * 1000;

function createJob(meta = {}) {
  const job = {
    id: crypto.randomUUID(),
    type: meta.type || 'generate',
    projectId: meta.projectId || null,
    status: 'running',
    createdAt: Date.now(),
    events: [],
    subscribers: new Set(),
    result: null,
    error: null,
    sequence: 0,
  };
  jobs.set(job.id, job);
  return job;
}

function emit(job, event) {
  if (!job) return;
  const payload = { ...event, seq: ++job.sequence, at: new Date().toISOString() };
  job.events.push(payload);
  job.subscribers.forEach((send) => {
    try {
      send(payload);
    } catch {
      /* subscriber gone */
    }
  });
}

function progress(job, stage, message, extra = {}) {
  emit(job, { type: 'progress', stage, message, ...extra });
}

function complete(job, result) {
  job.status = 'complete';
  job.result = result;
  emit(job, { type: 'complete', stage: 'done', message: 'Ready', result });
  job.subscribers.forEach((send) => {
    try {
      send(null);
    } catch {
      /* ignore */
    }
  });
  job.subscribers.clear();
}

function fail(job, message, extra = {}) {
  job.status = 'error';
  job.error = { message, ...extra };
  emit(job, { type: 'error', stage: 'error', message, ...extra });
  job.subscribers.forEach((send) => {
    try {
      send(null);
    } catch {
      /* ignore */
    }
  });
  job.subscribers.clear();
}

function subscribe(job, send) {
  job.subscribers.add(send);
  return () => job.subscribers.delete(job);
}

function getJob(id) {
  return jobs.get(id) || null;
}

setInterval(() => {
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff && job.subscribers.size === 0) jobs.delete(id);
  }
}, 5 * 60 * 1000).unref();

module.exports = { createJob, emit, progress, complete, fail, subscribe, getJob };
