/* ProductPilot AI — application shell, state and helpers */
(function () {
  'use strict';

  const PP = (window.PP = {
    state: {
      catalog: null,
      config: null,
      health: null,
      project: null,
      results: [],
      mode: 'studio',
      view: 'studio',
      generatedFilter: 'photo',
      lightboxIndex: -1,
      busy: false,
      lastError: null,
    },
    el: {},
  });

  /* ---------------------------------------------------------------- utils */
  PP.$ = (sel, root) => (root || document).querySelector(sel);
  PP.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  PP.escape = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  };

  PP.bytes = function (n) {
    if (!Number.isFinite(n)) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
    return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
  };

  PP.date = function (iso, withTime) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const opts = { day: 'numeric', month: 'short', year: 'numeric' };
    if (withTime) { opts.hour = '2-digit'; opts.minute = '2-digit'; }
    return d.toLocaleDateString(undefined, opts);
  };

  PP.relative = function (iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const diff = Date.now() - d.getTime();
    const mins = Math.round(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days} d ago`;
    return PP.date(iso);
  };

  PP.icons = function () {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons({ attrs: { 'stroke-width': 1.7 } });
    }
  };

  PP.api = async function (path, options = {}) {
    const opts = { ...options, headers: { ...(options.headers || {}) } };
    try {
      const admin = window.sessionStorage.getItem('pp.adminPassword');
      if (admin) opts.headers['x-admin-password'] = admin;
    } catch { /* storage blocked */ }
    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
    if (!res.ok) {
      const err = new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  };

  /* ---------------------------------------------------------------- toasts */
  PP.toast = function (title, message, kind) {
    const stack = PP.$('#toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast-msg ${kind === 'error' ? 'error' : ''}`;
    el.innerHTML = `<i data-lucide="${kind === 'error' ? 'alert-circle' : 'check-circle-2'}"></i>
      <div><strong>${PP.escape(title)}</strong>${message ? `<p>${PP.escape(message)}</p>` : ''}</div>`;
    stack.appendChild(el);
    PP.icons();
    if (window.gsap) gsap.from(el, { y: 12, opacity: 0, duration: 0.3, ease: 'power2.out' });
    setTimeout(() => {
      if (window.gsap) gsap.to(el, { opacity: 0, y: 8, duration: 0.25, onComplete: () => el.remove() });
      else el.remove();
    }, kind === 'error' ? 6500 : 3800);
  };

  PP.alertError = function (err, title) {
    PP.toast(title || 'Something went wrong', err && err.message ? err.message : String(err), 'error');
  };

  /* ---------------------------------------------------------------- modals */
  PP.confirm = function (title, text, okLabel) {
    return new Promise((resolve) => {
      const modalEl = PP.$('#confirmModal');
      PP.$('#confirmTitle').textContent = title;
      PP.$('#confirmText').textContent = text;
      const ok = PP.$('#confirmOk');
      ok.textContent = okLabel || 'Confirm';
      const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
      let resolved = false;
      const done = (value) => {
        if (resolved) return;
        resolved = true;
        ok.removeEventListener('click', onOk);
        modalEl.removeEventListener('hidden.bs.modal', onHidden);
        resolve(value);
      };
      const onOk = () => { done(true); modal.hide(); };
      const onHidden = () => done(false);
      ok.addEventListener('click', onOk);
      modalEl.addEventListener('hidden.bs.modal', onHidden);
      modal.show();
    });
  };

  PP.renameDialog = function (current) {
    return new Promise((resolve) => {
      const modalEl = PP.$('#renameModal');
      const input = PP.$('#renameInput');
      input.value = current || '';
      const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
      let resolved = false;
      const done = (value) => {
        if (resolved) return;
        resolved = true;
        PP.$('#renameSave').removeEventListener('click', onSave);
        modalEl.removeEventListener('hidden.bs.modal', onHidden);
        resolve(value);
      };
      const onSave = () => { done(input.value.trim() || null); modal.hide(); };
      const onHidden = () => done(null);
      PP.$('#renameSave').addEventListener('click', onSave);
      modalEl.addEventListener('hidden.bs.modal', onHidden);
      modal.show();
      modalEl.addEventListener('shown.bs.modal', () => { input.focus(); input.select(); }, { once: true });
    });
  };

  /* ---------------------------------------------------------------- views */
  PP.showView = function (view, opts = {}) {
    const name = view;
    const target = PP.$(`#view-${name}`);
    if (!target) return;
    PP.$$('.view').forEach((v) => { v.hidden = v !== target; });
    PP.$$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.view === name));
    PP.state.view = name;
    document.body.classList.remove('mobile-nav-open');
    const labels = {
      studio: 'Studio', products: 'My products', generated: 'Generated images',
      projects: 'Projects', history: 'History', settings: 'Settings',
    };
    const eyebrow = PP.$('#topEyebrow');
    if (eyebrow) eyebrow.textContent = labels[name] || 'Studio';
    PP.$('.view-container')?.scrollTo({ top: 0 });

    if (window.gsap && !opts.silent) {
      gsap.fromTo(target, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' });
    }

    if (name === 'products' && PP.gallery) PP.gallery.loadProducts();
    if (name === 'generated' && PP.gallery) PP.gallery.loadGenerated();
    if (name === 'projects' && PP.gallery) PP.gallery.loadProjects();
    if (name === 'history' && PP.gallery) PP.gallery.loadHistory();
    if (name === 'settings' && PP.settings) PP.settings.load();
  };

  /* ---------------------------------------------------------------- selection */
  PP.defaultSelection = function () {
    const cfg = (PP.state.config && PP.state.config.settings) || {};
    return {
      style: cfg.defaultStyle || 'white-studio',
      category: cfg.defaultCategory || 'Rings',
      material: cfg.defaultMaterial || 'Yellow Gold',
      background: 'Auto (match style)',
      lighting: 'Auto (match style)',
      composition: 'Centred hero shot',
      aspectRatio: cfg.defaultAspectRatio || '1:1',
      format: cfg.defaultFormat || 'png',
      quality: cfg.quality || 'medium',
      variations: 1,
      notes: '',
      instructions: '',
    };
  };

  PP.selection = PP.defaultSelection();

  PP.readSelection = function () {
    const s = PP.selection;
    const q = PP.$('#setQuality');
    const notes = PP.$('#setNotes');
    const instr = PP.$('#setInstructions');
    if (q) s.quality = q.value;
    if (notes) s.notes = notes.value;
    if (instr) s.instructions = instr.value;
    return { ...s };
  };

  /* ---------------------------------------------------------------- status */
  PP.refreshStatus = async function () {
    try {
      const data = await PP.api('/api/settings');
      PP.state.config = data;
      const configured = data.api.configured;
      const setDot = (id, cls) => {
        const el = PP.$(id);
        if (el) el.className = `status-dot ${cls}`;
      };
      setDot('#apiDot', configured ? 'ok' : 'bad');
      const apiText = PP.$('#apiStatusText');
      if (apiText) apiText.textContent = configured ? 'Key saved · ready' : 'Add an image key';
      const pill = PP.$('#apiPill');
      if (pill) {
        pill.className = `pill ${configured ? 'ok' : 'bad'}`;
        PP.$('#apiPillText').textContent = configured ? data.settings.model : 'API not configured';
      }
      const maxLabel = PP.$('#maxUploadLabel');
      if (maxLabel) maxLabel.textContent = `${data.settings.maxUploadMb} MB`;
      PP.state.health = { backgroundRemoval: data.capabilities.backgroundRemoval };

      const storageDot = PP.$('#storageDot');
      if (storageDot) storageDot.className = 'status-dot ok';
      const storageText = PP.$('#storageStatusText');
      if (storageText) storageText.textContent = 'Local · private';

      if (PP.selection) PP.selection.quality = data.settings.quality;
      if (PP.settings) PP.settings.renderConfig(data);
    } catch (err) {
      console.warn('Status refresh failed', err);
      const apiText = PP.$('#apiStatusText');
      if (apiText) apiText.textContent = 'Server unreachable';
    }
  };

  PP.refreshStats = async function () {
    try {
      const data = await PP.api('/api/history');
      const stats = data.stats || {};
      const text = PP.$('#storageStatusText');
      if (text) {
        text.textContent = stats.projects
          ? `${stats.projects} project${stats.projects === 1 ? '' : 's'} · ${PP.bytes(stats.generatedBytes)}`
          : 'Storage ready';
      }
    } catch { /* ignore */ }
  };

  /* ---------------------------------------------------------------- project */
  PP.setProject = function (project) {
    PP.state.project = project || null;
    const title = PP.$('#projectTitle');
    if (title) title.textContent = project ? project.name : 'Untitled project';
    PP.$('#topEyebrow').textContent = project ? (project.category || 'Studio') : 'Studio';

    const empty = PP.$('#emptyStage');
    const loaded = PP.$('#loadedStage');
    const hasImage = !!(project && project.original_path);

    if (empty) empty.hidden = hasImage;
    if (loaded) loaded.hidden = !hasImage;

    if (hasImage) {
      const img = PP.$('#stageImage');
      const url = `/api/projects/${project.id}/original?v=${encodeURIComponent(project.updated_at || '')}`;
      const hasResults = (project.generations || []).some((g) => g.role === 'photo' && g.status === 'complete');
      if (!hasResults && img.getAttribute('src') !== url) img.src = url;
      img.alt = `${project.name} original photograph`;
      PP.$('#metaName').textContent = project.original_filename || 'Original';
      PP.$('#metaDims').textContent = project.original_width ? `${project.original_width} × ${project.original_height} px` : '';
      if (project.original_width && project.original_filename) {
        // File size is not stored for originals; show model + date instead.
        PP.$('#metaSize').textContent = project.model ? `Last model: ${project.model}` : `Created ${PP.date(project.created_at)}`;
      }

      if (project.style) PP.selection.style = project.style;
      if (project.aspect_ratio) PP.selection.aspectRatio = project.aspect_ratio;
      if (project.output_format) PP.selection.format = project.output_format;
      if (project.category) PP.selection.category = project.category;
      if (project.material) PP.selection.material = project.material;
      if (project.notes) PP.selection.notes = project.notes;
      if (project.background) PP.selection.background = project.background;
      if (project.lighting) PP.selection.lighting = project.lighting;
      if (project.composition) PP.selection.composition = project.composition;
      PP.state.mode = project.mode === 'preservation' ? 'preservation' : PP.state.mode;

      PP.state.results = (project.generations || []).filter((g) => g.role === 'photo' && g.status === 'complete');
      if (PP.generator) PP.generator.syncControls();
      if (PP.generator) PP.generator.renderResults();
      if (PP.generator) PP.generator.syncPreservation();
      PP.$('#generateBtn').disabled = false;
      PP.$('#generateHint').textContent = 'Ready when you are.';
    } else {
      PP.state.results = [];
      if (PP.generator) PP.generator.renderResults();
      PP.$('#generateBtn').disabled = true;
      PP.$('#generateHint').textContent = 'Attach a photograph to start.';
    }
    localStorage.setItem('pp.lastProject', project ? project.id : '');
  };

  PP.loadProject = async function (id, opts = {}) {
    if (!id) return null;
    try {
      const data = await PP.api(`/api/projects/${id}`);
      PP.setProject(data.project);
      if (!opts.keepView) PP.showView('studio');
      return data.project;
    } catch (err) {
      if (err.status === 404) localStorage.removeItem('pp.lastProject');
      else PP.alertError(err, 'Could not open project');
      return null;
    }
  };

  PP.startNewProject = function () {
    PP.state.mode = 'studio';
    PP.selection = PP.defaultSelection();
    PP.setProject(null);
    PP.state.results = [];
    if (PP.generator) { PP.generator.setMode('studio'); PP.generator.renderResults(); PP.generator.syncPreservation(); }
    PP.showView('studio');
    PP.$('#dropzone')?.focus();
  };

  PP.refreshProject = async function () {
    if (!PP.state.project) return;
    await PP.loadProject(PP.state.project.id, { keepView: true });
  };

  /* ---------------------------------------------------------------- compare */
  PP.setupCompare = function (container, divider) {
    if (!container || !divider) return;
    const overlay = container.querySelector('.compare-layer img');
    let dragging = false;

    const apply = (clientX) => {
      const rect = container.getBoundingClientRect();
      const pct = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
      divider.style.left = `${pct}%`;
      if (overlay) overlay.style.clipPath = `inset(0 0 0 ${pct}%)`;
    };

    divider.addEventListener('pointerdown', (e) => {
      dragging = true;
      divider.setPointerCapture(e.pointerId);
      apply(e.clientX);
    });
    divider.addEventListener('pointermove', (e) => { if (dragging) apply(e.clientX); });
    divider.addEventListener('pointerup', () => { dragging = false; });
    container.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.compare-divider')) return;
      if (!container.querySelector('.compare-layer:not([hidden])')) return;
      apply(e.clientX);
    });
  };

  /* ---------------------------------------------------------------- boot */
  function bindShell() {
    PP.$$('[data-view]:not(.view)').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (el.tagName === 'A') e.preventDefault();
        PP.showView(el.dataset.view);
      });
    });

    PP.$$('[data-action="new-project"]').forEach((btn) => btn.addEventListener('click', PP.startNewProject));
    PP.$$('[data-action="goto-studio"]').forEach((btn) => btn.addEventListener('click', () => PP.showView('studio')));
    PP.$('#newProjectBtn')?.addEventListener('click', PP.startNewProject);
    PP.$('#topNewProject')?.addEventListener('click', PP.startNewProject);
    PP.$('#historyBtn')?.addEventListener('click', () => PP.showView('history'));

    const shell = document.body;
    const collapse = PP.$('#collapseSidebar');
    collapse?.addEventListener('click', () => {
      shell.classList.toggle('sidebar-collapsed');
      localStorage.setItem('pp.sidebar', shell.classList.contains('sidebar-collapsed') ? 'collapsed' : 'expanded');
      setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
    });
    if (localStorage.getItem('pp.sidebar') === 'collapsed') shell.classList.add('sidebar-collapsed');

    PP.$('#mobileSidebarBtn')?.addEventListener('click', () => shell.classList.toggle('mobile-nav-open'));

    PP.$('#projectTitleBtn')?.addEventListener('click', async () => {
      if (!PP.state.project) { PP.startNewProject(); return; }
      const name = await PP.renameDialog(PP.state.project.name);
      if (!name) return;
      try {
        await PP.api(`/api/projects/${PP.state.project.id}`, { method: 'PATCH', body: { name } });
        PP.state.project.name = name;
        PP.$('#projectTitle').textContent = name;
        PP.toast('Project renamed', name);
        if (PP.state.view === 'projects' && PP.gallery) PP.gallery.loadProjects();
      } catch (err) { PP.alertError(err, 'Rename failed'); }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const frame = PP.$('#stageFrame');
        if (frame?.classList.contains('fullscreen')) frame.classList.remove('fullscreen');
      }
    });
  }

  async function boot() {
    bindShell();
    PP.icons();

    try {
      PP.state.catalog = await PP.api('/api/styles');
    } catch (err) {
      PP.toast('Server unreachable', 'Is the ProductPilot window still running?', 'error');
    }

    await PP.refreshStatus();
    PP.refreshStats();

    if (PP.generator) PP.generator.init();
    if (PP.upload) PP.upload.init();
    if (PP.gallery) PP.gallery.init();
    if (PP.settings) PP.settings.init();

    const last = localStorage.getItem('pp.lastProject');
    if (last) {
      const project = await PP.loadProject(last, { keepView: true });
      if (project) PP.showView('studio', { silent: true });
    }
    PP.icons();
  }

  PP.boot = boot;
  document.addEventListener('DOMContentLoaded', boot);
})();
