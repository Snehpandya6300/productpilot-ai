/* ProductPilot AI — studio controls, generation, preservation workflow */
(function () {
  'use strict';

  const PP = window.PP;
  const G = (PP.generator = {});

  const STEPS = [
    { key: 'uploaded', label: 'Upload complete' },
    { key: 'preparing', label: 'Preparing image' },
    { key: 'sending', label: 'Sending to AI' },
    { key: 'generating', label: 'Generating photography' },
    { key: 'processing', label: 'Processing output' },
    { key: 'saving', label: 'Saving image' },
  ];
  const STAGE_INDEX = { preparing: 1, sending: 2, generating: 3, processing: 4, saving: 5, done: 6 };

  let stream = null;
  let activeJob = null;
  let composeBackgroundId = null;
  let lastJobType = 'studio';

  /* ------------------------------------------------------------ controls */
  function options(list, selected) {
    return list
      .map((item) => {
        const value = typeof item === 'string' ? item : item.id;
        const label = typeof item === 'string' ? item : `${item.label} ${item.sub ? `· ${item.sub}` : ''}`;
        return `<option value="${PP.escape(value)}" ${value === selected ? 'selected' : ''}>${PP.escape(label)}</option>`;
      })
      .join('');
  }

  function buildCatalogControls() {
    const cat = PP.state.catalog;
    if (!cat) return;
    const s = PP.selection;
    PP.$('#setCategory').innerHTML = options(cat.categories, s.category);
    PP.$('#setMaterial').innerHTML = options(cat.materials, s.material);
    PP.$('#setBackground').innerHTML = options(cat.backgrounds, s.background);
    PP.$('#setLighting').innerHTML = options(cat.lighting, s.lighting);
    PP.$('#setComposition').innerHTML = options(cat.compositions, s.composition);

    PP.$('#styleGrid').innerHTML = cat.styles
      .map(
        (style) => `
        <button type="button" class="style-card ${style.id === s.style ? 'active' : ''}" data-style="${style.id}"
          title="${PP.escape(style.purpose)}">
          <img src="${style.thumb}" alt="" decoding="async">
          <span class="check-badge"><i data-lucide="check"></i></span>
          <span class="style-name">${PP.escape(style.name)}</span>
        </button>`
      )
      .join('');

    PP.$$('.style-card').forEach((card) => {
      card.addEventListener('click', () => {
        PP.selection.style = card.dataset.style;
        PP.$$('.style-card').forEach((c) => c.classList.toggle('active', c === card));
        if (window.gsap) gsap.fromTo(card, { scale: 0.97 }, { scale: 1, duration: 0.25, ease: 'power2.out' });
      });
    });

    PP.$('#ratioGrid').innerHTML = cat.aspectRatios
      .map((r) => {
        const w = r.id === '16:9' ? 15 : r.id === '9:16' ? 7 : r.id === '1:1' ? 11 : 9;
        const h = r.id === '16:9' ? 8 : r.id === '9:16' ? 13 : r.id === '1:1' ? 11 : 12;
        return `<button type="button" class="ratio-btn ${r.id === s.aspectRatio ? 'active' : ''}" data-ratio="${r.id}">
          <i style="width:${w}px;height:${h}px"></i><span>${PP.escape(r.label)}</span><small>${PP.escape(r.sub)}</small>
        </button>`;
      })
      .join('');
    PP.$$('.ratio-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        PP.selection.aspectRatio = btn.dataset.ratio;
        PP.$$('.ratio-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
  }

  function bindPanel() {
    const map = {
      '#setCategory': 'category',
      '#setMaterial': 'material',
      '#setBackground': 'background',
      '#setLighting': 'lighting',
      '#setComposition': 'composition',
    };
    Object.entries(map).forEach(([sel, key]) => {
      PP.$(sel)?.addEventListener('change', (e) => { PP.selection[key] = e.target.value; });
    });

    PP.$('#formatSeg')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      PP.selection.format = btn.dataset.value;
      PP.$$('#formatSeg button').forEach((b) => b.classList.toggle('active', b === btn));
    });

    PP.$('#variationSeg')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      PP.selection.variations = Number(btn.dataset.value);
      PP.$$('#variationSeg button').forEach((b) => b.classList.toggle('active', b === btn));
    });

    PP.$('#resetPresetBtn')?.addEventListener('click', () => {
      const keep = { ...PP.selection };
      PP.selection = PP.defaultSelection();
      PP.selection.notes = keep.notes;
      PP.selection.instructions = keep.instructions;
      G.syncControls();
      PP.toast('Studio settings reset', 'Back to your saved defaults.');
    });

    PP.$$('.mode-option').forEach((btn) => {
      btn.addEventListener('click', () => G.setMode(btn.dataset.mode));
    });

    PP.$('#generateBtn')?.addEventListener('click', () => {
      if (PP.state.mode === 'preservation') G.composeOrBackground();
      else G.generate();
    });

    PP.$('#genRetry')?.addEventListener('click', () => {
      if (lastJobType === 'background') G.generateBackground();
      else if (lastJobType === 'cutout') G.createCutout();
      else G.generate();
    });

    PP.$('#compareToggle')?.addEventListener('click', () => {
      const layer = PP.$('#compareLayer');
      const on = layer.hidden;
      layer.hidden = !on;
      PP.$('#compareToggle').classList.toggle('active', on);
      if (on && PP.state.project) {
        PP.$('#compareImage').src = `/api/projects/${PP.state.project.id}/original?v=${encodeURIComponent(PP.state.project.updated_at || '')}`;
        PP.$('#compareImage').style.clipPath = 'inset(0 0 0 50%)';
        PP.$('#compareDivider').style.left = '50%';
      }
      PP.icons();
    });

    PP.$('#fullscreenToggle')?.addEventListener('click', () => {
      PP.$('#stageFrame').classList.toggle('fullscreen');
    });

    PP.$('#downloadAllBtn')?.addEventListener('click', () => {
      if (!PP.state.project) return;
      window.location.href = `/api/projects/${PP.state.project.id}/download.zip`;
    });

    PP.$('#enhanceBtn')?.addEventListener('click', async () => {
      const btn = PP.$('#enhanceBtn');
      const area = PP.$('#setInstructions');
      const s = PP.readSelection();
      btn.disabled = true;
      const original = btn.innerHTML;
      btn.innerHTML = '<i data-lucide="loader-circle" class="spin"></i>Improving…';
      PP.icons();
      try {
        const data = await PP.api('/api/assistant/enhance', {
          method: 'POST',
          body: {
            instructions: area ? area.value : s.instructions,
            notes: s.notes,
            style: s.style,
            category: s.category,
            material: s.material,
            lighting: s.lighting,
            background: s.background,
            composition: s.composition,
            aspectRatio: s.aspectRatio,
          },
        });
        if (area) area.value = data.text;
        PP.selection.instructions = data.text;
        PP.toast('Direction improved', `Written by ${data.model}. Edit it freely before generating.`);
      } catch (err) {
        PP.toast('Assistant unavailable', err.message, 'error');
        if (err.data && err.data.hint) PP.toast('How to fix it', err.data.hint, 'error');
      } finally {
        btn.disabled = false;
        btn.innerHTML = original;
        PP.icons();
      }
    });

    PP.setupCompare(PP.$('#stageMedia'), PP.$('#compareDivider'));

    // Preservation controls
    PP.$('#cutoutBtn')?.addEventListener('click', () => G.createCutout());
    PP.$('#backgroundBtn')?.addEventListener('click', () => G.generateBackground());
    PP.$('#whiteBackgroundBtn')?.addEventListener('click', () => G.generateWhiteBackground());
    PP.$('#composeBtn')?.addEventListener('click', () => G.compose());

    ['#composeScale', '#composeX', '#composeY', '#composeShadowStrength'].forEach((sel) => {
      PP.$(sel)?.addEventListener('input', (e) => {
        const suffix = sel === '#composeShadowStrength' || sel === '#composeScale' ? '%' : '';
        const label = PP.$(`${sel}Val`);
        if (label) label.textContent = `${e.target.value}${suffix}`;
      });
    });
    PP.$('#composeShadow')?.addEventListener('change', (e) => {
      const slider = PP.$('#composeShadowStrength');
      if (slider) slider.disabled = !e.target.checked;
    });
  }

  G.syncControls = function () {
    const s = PP.selection;
    const setVal = (sel, value) => { const el = PP.$(sel); if (el && el.value !== value) el.value = value; };
    setVal('#setCategory', s.category);
    setVal('#setMaterial', s.material);
    setVal('#setBackground', s.background);
    setVal('#setLighting', s.lighting);
    setVal('#setComposition', s.composition);
    setVal('#setQuality', s.quality);
    const notes = PP.$('#setNotes');
    if (notes && notes.value !== (s.notes || '')) notes.value = s.notes || '';
    const instr = PP.$('#setInstructions');
    if (instr && instr.value !== (s.instructions || '')) instr.value = s.instructions || '';

    PP.$$('.style-card').forEach((c) => c.classList.toggle('active', c.dataset.style === s.style));
    PP.$$('.ratio-btn').forEach((b) => b.classList.toggle('active', b.dataset.ratio === s.aspectRatio));
    PP.$$('#formatSeg button').forEach((b) => b.classList.toggle('active', b.dataset.value === s.format));
    PP.$$('#variationSeg button').forEach((b) => b.classList.toggle('active', Number(b.dataset.value) === s.variations));
  };

  G.setMode = function (mode) {
    PP.state.mode = mode === 'preservation' ? 'preservation' : 'studio';
    PP.$$('.mode-option').forEach((b) => b.classList.toggle('active', b.dataset.mode === PP.state.mode));
    PP.$('#preservationPanel').hidden = PP.state.mode !== 'preservation';
    const btnText = PP.$('#generateBtnText');
    const hint = PP.$('#generateHint');
    const cfOnly = PP.state.config?.api?.provider === 'cloudflare';
    if (PP.state.mode === 'preservation') {
      if (btnText) btnText.textContent = 'Generate background';
      if (hint) hint.textContent = '1 upload · 2 cutout · 3 background · 4 compose';
    } else {
      if (btnText) btnText.textContent = 'Generate photograph';
      if (hint) {
        hint.textContent = cfOnly
          ? 'Cloudflare Workers AI cannot edit a photo — switch to Product preservation.'
          : PP.state.project?.original_path ? 'Ready when you are.' : 'Attach a photograph to start.';
      }
    }
    const generateBtn = PP.$('#generateBtn');
    if (generateBtn && PP.state.mode === 'studio' && cfOnly) generateBtn.disabled = true;
    if (PP.state.mode === 'preservation') G.syncPreservation();
  };

  /* ------------------------------------------------------------ job stream */
  function showProgress(title, index, total) {
    const panel = PP.$('#generationPanel');
    panel.hidden = false;
    PP.$('#genError').hidden = true;
    PP.$('#genTitle').textContent = title;
    PP.$('#genCount').textContent = total > 1 ? `Variation ${index} of ${total}` : '';
    PP.$('#genMessage').textContent = 'Starting…';
    renderSteps(-1, false);
    PP.$('#generateBtn').disabled = true;
  }

  function renderSteps(activeIndex, finished) {
    const list = PP.$('#genSteps');
    if (!list) return;
    list.innerHTML = STEPS.map((step, i) => {
      let cls = '';
      if (finished) cls = 'done';
      else if (i < activeIndex) cls = 'done';
      else if (i === activeIndex) cls = 'active';
      return `<li class="${cls}"><span class="bullet"></span>${step.label}</li>`;
    }).join('');
  }

  function showJobError(message, hint) {
    PP.$('#genError').hidden = false;
    PP.$('#genErrorTitle').textContent = message;
    PP.$('#genErrorHint').textContent = hint || 'Your photograph and settings are unchanged — retry when ready.';
    PP.$('#genMessage').textContent = '';
    PP.$('#genTitle').textContent = 'Generation stopped';
    PP.$('#generateBtn').disabled = !PP.state.project?.original_path;
    PP.icons();
  }

  function openStream(jobId, { title, total, type }) {
    if (stream) { stream.close(); stream = null; }
    lastJobType = type;
    activeJob = jobId;
    showProgress(title, 1, total || 1);

    stream = new EventSource(`/api/jobs/${jobId}/events`);
    let finished = false;

    stream.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'progress') {
        const idx = STAGE_INDEX[data.stage] ?? 0;
        renderSteps(Math.min(idx, STEPS.length - 1), false);
        if (data.message) PP.$('#genMessage').textContent = data.message;
        if (data.total > 1) PP.$('#genCount').textContent = `Variation ${data.index || 1} of ${data.total}`;
      } else if (data.type === 'image') {
        PP.toast('Photograph ready', `${data.image.style || 'Generated'} · ${data.image.width} × ${data.image.height}`);
      } else if (data.type === 'warning') {
        PP.$('#genMessage').textContent = data.message;
      } else if (data.type === 'complete') {
        finished = true;
        renderSteps(STEPS.length, true);
        PP.$('#genMessage').textContent = 'Saved to your local library.';
        PP.$('#genTitle').textContent = 'Complete';
        PP.$('#genCount').textContent = '';
        closeStream();
        setTimeout(() => { PP.$('#generationPanel').hidden = true; }, 1400);
        PP.refreshProject();
        PP.refreshStats();
      } else if (data.type === 'error') {
        finished = true;
        closeStream();
        showJobError(data.message, data.hint);
      }
    };

    stream.addEventListener('end', () => {
      closeStream();
      if (!finished) {
        // Stream ended without a terminal event (server restart / network).
        showJobError('The progress stream ended unexpectedly.', 'Check the terminal window, then retry.');
      }
    });

    stream.onerror = () => {
      if (finished) return;
      // EventSource retries automatically; only report if it stays closed for a while.
      setTimeout(() => {
        if (stream && stream.readyState === EventSource.CLOSED && !finished) {
          closeStream();
          showJobError('Lost the connection to the local server.', 'Confirm the ProductPilot window is still running, then retry.');
        }
      }, 4000);
    };
  }

  function closeStream() {
    if (stream) { stream.close(); stream = null; }
    activeJob = null;
  }

  /* ------------------------------------------------------------ generation */
  G.generate = async function () {
    if (!PP.state.project || !PP.state.project.original_path) {
      PP.toast('No photograph yet', 'Upload a jewellery photograph first.', 'error');
      return;
    }
    if (PP.state.busy) return;
    PP.state.busy = true;
    const settings = PP.readSelection();
    try {
      const res = await PP.api('/api/generate', {
        method: 'POST',
        body: { projectId: PP.state.project.id, settings },
      });
      openStream(res.jobId, { title: 'Generating photograph', total: settings.variations, type: 'studio' });
    } catch (err) {
      PP.state.busy = false;
      showJobError(err.message, err.data && err.data.hint);
      PP.toast('Generation could not start', err.message, 'error');
      return;
    }
    PP.state.busy = false;
  };

  let removerLoading = null;
  function loadRemover() {
    if (window.PP_REMOVE_BACKGROUND) return Promise.resolve(window.PP_REMOVE_BACKGROUND);
    if (removerLoading) return removerLoading;
    removerLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/imgly-remover.js';
      script.onload = () => (window.PP_REMOVE_BACKGROUND
        ? resolve(window.PP_REMOVE_BACKGROUND)
        : reject(new Error('The background-removal library did not initialise.')));
      script.onerror = () => reject(new Error('Could not load the local background-removal library.'));
      document.head.appendChild(script);
    });
    return removerLoading;
  }

  const CUT_STEPS = ['Load local model', 'Segment the product', 'Store the cutout'];
  function renderCutSteps(active, finished) {
    PP.$('#genSteps').innerHTML = CUT_STEPS.map((label, i) => {
      const cls = finished ? 'done' : i < active ? 'done' : i === active ? 'active' : '';
      return `<li class="${cls}"><span class="bullet"></span>${label}</li>`;
    }).join('');
  }

  /**
   * Preservation step 1 — segmentation runs in this browser via ONNX/WASM.
   * Only the resulting PNG travels to the local server; nothing goes online
   * except the one-time model download.
   */
  G.createCutout = async function () {
    const project = PP.state.project;
    if (!project || !project.original_path) {
      PP.toast('No photograph yet', 'Upload a jewellery photograph first.', 'error');
      return;
    }
    lastJobType = 'cutout';
    PP.$('#generationPanel').hidden = false;
    PP.$('#genError').hidden = true;
    PP.$('#genTitle').textContent = 'Removing the background';
    PP.$('#genCount').textContent = 'On this device';
    renderCutSteps(0, false);
    PP.$('#genMessage').textContent = 'Starting the local model…';
    PP.$('#generateBtn').disabled = true;

    try {
      const removeBackground = await loadRemover();
      renderCutSteps(0, false);
      PP.$('#genMessage').textContent = 'Loading the segmentation model. The first run downloads about 40 MB once.';

      const original = await fetch(`/api/projects/${project.id}/original`);
      if (!original.ok) throw new Error('Could not read the original photograph.');
      const blob = await original.blob();

      renderCutSteps(1, false);
      PP.$('#genMessage').textContent = 'Segmenting the jewellery…';
      const result = await removeBackground(blob, {
        model: 'small',
        output: { format: 'image/png' },
        progress: (key, current, total) => {
          if (!total || !Number.isFinite(total)) return;
          const pct = Math.round((current / total) * 100);
          PP.$('#genMessage').textContent = `Loading model assets… ${pct}%`;
        },
      });

      renderCutSteps(2, false);
      PP.$('#genMessage').textContent = 'Storing the cutout on this computer…';
      const form = new FormData();
      form.append('projectId', project.id);
      form.append('cutout', result, 'cutout.png');
      await PP.api('/api/cutout', { method: 'POST', body: form });

      renderCutSteps(3, true);
      PP.$('#genTitle').textContent = 'Cutout ready';
      PP.$('#genMessage').textContent = 'Inspect the edges, then approve the cutout.';
      setTimeout(() => { PP.$('#generationPanel').hidden = true; }, 1400);
      await PP.refreshProject();
      G.syncPreservation();
      PP.toast('Cutout ready', 'Check the edges before compositing.');
    } catch (err) {
      showJobError('Background removal failed', err.message || 'The local model could not run in this browser.');
    } finally {
      PP.$('#generateBtn').disabled = !PP.state.project?.original_path;
    }
  };

  G.generateBackground = async function () {
    if (!PP.state.project) return;
    try {
      const settings = PP.readSelection();
      const res = await PP.api('/api/generate-background', {
        method: 'POST',
        body: { projectId: PP.state.project.id, settings },
      });
      openStream(res.jobId, { title: 'Generating empty background', total: 1, type: 'background' });
      const check = setInterval(async () => {
        if (!activeJob) {
          clearInterval(check);
          await PP.refreshProject();
          G.syncPreservation();
        }
      }, 700);
      setTimeout(() => clearInterval(check), 120000);
    } catch (err) {
      showJobError(err.message, err.data && err.data.hint);
    }
  };

  G.generateWhiteBackground = async function () {
    if (!PP.state.project) return;
    try {
      const settings = PP.readSelection();
      const res = await PP.api('/api/white-background', {
        method: 'POST',
        body: { projectId: PP.state.project.id, settings },
      });
      PP.toast('White background ready', `${res.image.width} × ${res.image.height}`);
      await PP.refreshProject();
      G.syncPreservation();
    } catch (err) {
      PP.toast('Could not create white background', err.message, 'error');
    }
  };

  G.compose = async function () {
    const project = PP.state.project;
    if (!project) return;
    if (!project.cutout_path) {
      PP.toast('Cutout needed', 'Run background removal first, then approve the cutout.', 'error');
      return;
    }
    if (!PP.$('#approveCutout').checked) {
      PP.toast('Approve the cutout', 'Inspect the cutout, then tick the approval box before compositing.', 'error');
      return;
    }
    if (!composeBackgroundId) {
      PP.toast('Background needed', 'Generate a background plate first.', 'error');
      return;
    }
    const btn = PP.$('#composeBtn');
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader-circle" class="spin"></i>Compositing…';
    PP.icons();
    try {
      const res = await PP.api('/api/compose', {
        method: 'POST',
        body: {
          projectId: project.id,
          backgroundId: composeBackgroundId,
          scale: Number(PP.$('#composeScale').value) / 100,
          offsetX: (Number(PP.$('#composeX').value) / 100) * 400,
          offsetY: (Number(PP.$('#composeY').value) / 100) * 400,
          shadow: PP.$('#composeShadow').checked,
          shadowOpacity: Number(PP.$('#composeShadowStrength').value) / 100,
          settings: PP.readSelection(),
        },
      });
      PP.toast('Composite saved', `${res.image.width} × ${res.image.height} · original pixels preserved`);
      await PP.refreshProject();
      G.syncPreservation();
    } catch (err) {
      PP.toast('Composite failed', err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="layers"></i>Compose image';
      PP.icons();
    }
  };

  /** Generate bar action in preservation mode: compose if ready, otherwise run the next step. */
  G.composeOrBackground = function () {
    const p = PP.state.project;
    if (!p?.original_path) { PP.toast('No photograph yet', 'Upload a photograph first.', 'error'); return; }
    if (!p.cutout_path) { PP.setMode('preservation'); G.createCutout(); return; }
    if (!composeBackgroundId) { PP.setMode('preservation'); G.generateBackground(); return; }
    PP.setMode('preservation');
    G.compose();
  };

  /* ------------------------------------------------------------ preservation UI */
  G.syncPreservation = function () {
    const project = PP.state.project;
    const panel = PP.$('#preservationPanel');
    if (!panel) return;
    panel.hidden = PP.state.mode !== 'preservation' || !project?.original_path;
    if (panel.hidden) return;

    const cutoutPreview = PP.$('#cutoutPreview');
    const stepCutout = PP.$('#preserveStepCutout');
    if (project.cutout_path) {
      cutoutPreview.hidden = false;
      PP.$('#cutoutImage').src = `/api/projects/${project.id}/cutout?v=${encodeURIComponent(project.updated_at || '')}`;
      const dl = PP.$('#downloadCutoutBtn');
      if (dl) dl.href = `/api/projects/${project.id}/cutout?download=1`;
      stepCutout.classList.add('done');
      PP.$('#cutoutBtn').innerHTML = '<i data-lucide="refresh-cw"></i>Redo cutout';
      PP.$('#cutoutBtn').classList.remove('btn-dark');
      PP.$('#cutoutBtn').classList.add('btn-outline-dark');
    } else {
      cutoutPreview.hidden = true;
      stepCutout.classList.remove('done');
      PP.$('#cutoutBtn').innerHTML = '<i data-lucide="scissors"></i>Remove background';
      PP.$('#cutoutBtn').classList.add('btn-dark');
      PP.$('#cutoutBtn').classList.remove('btn-outline-dark');
    }

    const backgrounds = (project.generations || []).filter((g) => g.role === 'background');
    const list = PP.$('#bgList');
    const stepBg = PP.$('#preserveStepBackground');
    if (backgrounds.length) {
      PP.$('#bgPreview').hidden = false;
      stepBg.classList.add('done');
      if (!composeBackgroundId || !backgrounds.some((b) => b.id === composeBackgroundId)) composeBackgroundId = backgrounds[0].id;
      list.innerHTML = backgrounds
        .map(
          (bg) => `<button type="button" class="bg-thumb ${bg.id === composeBackgroundId ? 'active' : ''}" data-bg="${bg.id}">
            <img src="/api/images/${bg.id}" alt="Generated background plate">
          </button>`
        )
        .join('');
      PP.$$('#bgList .bg-thumb').forEach((thumb) => {
        thumb.addEventListener('click', () => {
          composeBackgroundId = thumb.dataset.bg;
          PP.$$('#bgList .bg-thumb').forEach((t) => t.classList.toggle('active', t === thumb));
        });
      });
    } else {
      PP.$('#bgPreview').hidden = true;
      stepBg.classList.remove('done');
      composeBackgroundId = null;
    }
    PP.icons();
  };

  /* ------------------------------------------------------------ results */
  function cardMarkup(img, project) {
    const url = img.url || `/api/images/${img.id}`;
    const dims = img.width && img.height ? `${img.width}×${img.height}` : '';
    const meta = [img.format ? img.format.toUpperCase() : '', dims, PP.bytes(img.bytes)].filter(Boolean).join(' · ');
    const isNew = img.created_at && Date.now() - new Date(img.created_at).getTime() < 5 * 60 * 1000;
    return `<article class="result-card" data-id="${img.id}">
      <div class="card-media">
        <img src="${url}" alt="${PP.escape(img.style || 'Generated')} photograph of ${PP.escape(project?.name || 'the product')}" decoding="async">
        ${isNew ? '<span class="result-new">New</span>' : ''}
        <div class="result-overlay">
          <span class="style-tag">${PP.escape(styleName(img.style))}</span>
          <div class="result-actions">
            <button class="result-action" data-act="view" title="View full image"><i data-lucide="maximize-2"></i></button>
            <button class="result-action" data-act="download" title="Download"><i data-lucide="download"></i></button>
            <button class="result-action" data-act="regenerate" title="Regenerate with these settings"><i data-lucide="rotate-ccw"></i></button>
            <button class="result-action" data-act="delete" title="Delete generated image"><i data-lucide="trash-2"></i></button>
          </div>
        </div>
      </div>
      <div class="card-caption">
        <span class="cc-style">${PP.escape(styleName(img.style))}</span>
        <span class="cc-meta">${PP.escape(meta)}</span>
        <span class="cc-date">${PP.escape(PP.date(img.created_at, true))}</span>
      </div>
    </article>`;
  }

  function styleName(id) {
    const styles = PP.state.catalog?.styles || [];
    return (styles.find((s) => s.id === id) || {}).name || (id ? id.replace(/-/g, ' ') : 'Generated');
  }

  G.styleName = styleName;

  G.renderResults = function () {
    const grid = PP.$('#resultsGrid');
    const empty = PP.$('#resultsEmpty');
    const count = PP.$('#resultsCount');
    if (!grid) return;
    const results = PP.state.results || [];
    grid.innerHTML = results.map((img) => cardMarkup(img, PP.state.project)).join('');
    if (empty) empty.hidden = results.length > 0;
    if (count) count.textContent = results.length;

    const latest = results[0];
    const layer = PP.$('#compareLayer');
    const stageImage = PP.$('#stageImage');
    const stageLabel = PP.$('#stageLabel');
    const downloadAll = PP.$('#downloadAllBtn');

    if (downloadAll) downloadAll.disabled = results.length === 0;

    if (latest) {
      // Hero shows the newest result; the compare overlay reveals the original.
      const latestUrl = latest.url || `/api/images/${latest.id}`;
      if (stageImage && stageImage.getAttribute('src') !== latestUrl) stageImage.src = latestUrl;
      if (stageImage) stageImage.alt = 'Latest generated photograph';
      const originalUrl = PP.state.project ? `/api/projects/${PP.state.project.id}/original` : '';
      PP.$('#compareImage').src = originalUrl;
      PP.$('#stageEmptyResult').hidden = true;
      PP.$('#compareToggle').hidden = false;
      if (stageLabel) stageLabel.innerHTML = '<i data-lucide="sparkles"></i> Latest result';
    } else {
      layer.hidden = true;
      PP.$('#compareToggle').hidden = true;
      PP.$('#compareToggle').classList.remove('active');
      PP.$('#stageEmptyResult').hidden = false;
      if (stageLabel) stageLabel.innerHTML = '<i data-lucide="image"></i> Original';
      const project = PP.state.project;
      if (stageImage && project && project.original_path) {
        stageImage.src = `/api/projects/${project.id}/original?v=${encodeURIComponent(project.updated_at || '')}`;
        stageImage.alt = `${project.name} original photograph`;
      }
    }
    PP.icons();
  };

  /* ------------------------------------------------------------ lightbox actions */
  async function handleCardAction(e, img) {
    const btn = e.target.closest('[data-act]');
    if (!btn) {
      if (PP.gallery) PP.gallery.openLightbox(img.id);
      return;
    }
    e.stopPropagation();
    const act = btn.dataset.act;
    if (act === 'view') { if (PP.gallery) PP.gallery.openLightbox(img.id); return; }
    if (act === 'download') { window.location.href = `/api/images/${img.id}?download=1`; return; }
    if (act === 'regenerate') {
      if (img.style) PP.selection.style = img.style;
      G.syncControls();
      PP.$('#stageFrame').scrollIntoView({ behavior: 'smooth', block: 'center' });
      G.generate();
      return;
    }
    if (act === 'delete') {
      const ok = await PP.confirm('Delete this generated image?', 'The file will be removed from disk. Your original photograph is never deleted.', 'Delete image');
      if (!ok) return;
      try {
        await PP.api(`/api/images/${img.id}`, { method: 'DELETE' });
        PP.state.results = PP.state.results.filter((r) => r.id !== img.id);
        G.renderResults();
        PP.toast('Image deleted', 'The original photograph is untouched.');
      } catch (err) { PP.alertError(err, 'Delete failed'); }
    }
  }

  /* ------------------------------------------------------------ init */
  G.init = function () {
    buildCatalogControls();
    bindPanel();
    PP.$('#resultsGrid')?.addEventListener('click', (e) => {
      const card = e.target.closest('.result-card');
      if (!card) return;
      const img = PP.state.results.find((r) => r.id === card.dataset.id);
      if (img) handleCardAction(e, img);
    });
    G.setMode(PP.state.mode);
    G.renderResults();
    window.addEventListener('pp:catalog', () => { buildCatalogControls(); G.syncControls(); });
  };

  G.activeJob = () => activeJob;
})();
