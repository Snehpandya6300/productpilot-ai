/* ProductPilot AI — products, generated library, projects, history, lightbox */
(function () {
  'use strict';

  const PP = window.PP;
  const GAL = (PP.gallery = {});
  let lightboxItems = [];
  let lightboxIndex = -1;

  function styleName(id) {
    return PP.generator ? PP.generator.styleName(id) : (id || 'Generated');
  }

  /* ------------------------------------------------------------ products */
  GAL.loadProducts = async function () {
    const grid = PP.$('#productsGrid');
    const empty = PP.$('#productsEmpty');
    if (!grid) return;
    try {
      const { projects } = await PP.api('/api/projects');
      const withImages = projects.filter((p) => p.original_path);
      if (!withImages.length) {
        grid.innerHTML = '';
        empty.hidden = false;
        PP.icons();
        return;
      }
      empty.hidden = true;
      grid.innerHTML = withImages
        .map(
          (p) => `<article class="product-card" data-project="${p.id}">
            <div class="product-thumb">
              <img src="/api/projects/${p.id}/original?v=${encodeURIComponent(p.updated_at)}" alt="${PP.escape(p.name)}" decoding="async">
              <span class="thumb-count">${p.generated_count || 0} generated</span>
            </div>
            <div class="product-body">
              <h3>${PP.escape(p.name)}</h3>
              <div class="meta"><span>${PP.escape(p.category)}</span>·<span>${PP.escape(p.material)}</span></div>
              <div class="product-foot">
                <span class="date">${PP.escape(PP.relative(p.updated_at))}</span>
                <span class="link-btn">Open <i data-lucide="arrow-up-right"></i></span>
              </div>
            </div>
          </article>`
        )
        .join('');
      PP.$$('#productsGrid .product-card').forEach((card) => {
        card.addEventListener('click', () => PP.loadProject(card.dataset.project));
      });
      PP.icons();
    } catch (err) {
      PP.alertError(err, 'Could not load products');
    }
  };

  /* ------------------------------------------------------------ generated */
  GAL.loadGenerated = async function () {
    const grid = PP.$('#generatedGrid');
    const empty = PP.$('#generatedEmpty');
    if (!grid) return;
    try {
      const { images } = await PP.api(`/api/generated?role=${PP.state.generatedFilter}`);
      if (PP.state.generatedFilter === 'photo') {
        PP.$('#generatedCount').textContent = images.length;
        PP.$('#view-generated .library-head p').innerHTML = `<span id="generatedCount">${images.length}</span> AI photograph${images.length === 1 ? '' : 's'} across all projects.`;
      } else {
        PP.$('#view-generated .library-head p').innerHTML = `${images.length} generated background plate${images.length === 1 ? '' : 's'}.`;
      }
      if (!images.length) {
        grid.innerHTML = '';
        empty.hidden = false;
        PP.icons();
        return;
      }
      empty.hidden = true;
      lightboxItems = images.map((img) => ({ ...img, url: img.url }));
      grid.innerHTML = images
        .map(
          (img) => `<article class="gen-card" data-id="${img.id}">
            <div class="card-media">
              <img src="${img.url}" alt="${PP.escape(styleName(img.style))} · ${PP.escape(img.project_name || '')}" decoding="async">
              <div class="result-overlay">
                <span class="style-tag">${PP.escape(img.project_name || '')}</span>
                <div class="result-actions">
                  <button class="result-action" data-act="view" title="View full image"><i data-lucide="maximize-2"></i></button>
                  <button class="result-action" data-act="download" title="Download"><i data-lucide="download"></i></button>
                  <button class="result-action" data-act="delete" title="Delete"><i data-lucide="trash-2"></i></button>
                </div>
              </div>
            </div>
            <div class="card-caption">
              <span class="cc-style">${PP.escape(styleName(img.style))}</span>
              <span class="cc-meta">${img.role === 'background' ? 'Background plate' : `${img.width}×${img.height} · ${(img.format || '').toUpperCase()}`}</span>
              <span class="cc-date">${PP.escape(PP.relative(img.created_at))}</span>
            </div>
          </article>`
        )
        .join('');

      PP.$$('#generatedGrid .gen-card').forEach((card) => {
        card.addEventListener('click', (e) => {
          const img = images.find((i) => i.id === card.dataset.id);
          const btn = e.target.closest('[data-act]');
          if (!btn) { GAL.openLightbox(img.id, lightboxItems); return; }
          const act = btn.dataset.act;
          if (act === 'view') GAL.openLightbox(img.id, lightboxItems);
          if (act === 'download') window.location.href = `/api/images/${img.id}?download=1`;
          if (act === 'delete') GAL.deleteImage(img.id);
        });
      });
      PP.icons();
    } catch (err) {
      PP.alertError(err, 'Could not load generated images');
    }
  };

  /* ------------------------------------------------------------ projects */
  GAL.loadProjects = async function () {
    const table = PP.$('#projectsTable');
    const empty = PP.$('#projectsEmpty');
    if (!table) return;
    const search = PP.$('#projectSearch')?.value || '';
    try {
      const { projects } = await PP.api(`/api/projects?search=${encodeURIComponent(search)}`);
      if (!projects.length) {
        table.innerHTML = '';
        empty.hidden = false;
        PP.icons();
        return;
      }
      empty.hidden = true;
      table.innerHTML = projects
        .map(
          (p) => `<div class="project-row" data-id="${p.id}">
            <div class="pr-thumb">${p.original_path ? `<img src="/api/projects/${p.id}/original?v=${encodeURIComponent(p.updated_at)}" alt="">` : '<div class="pr-thumb empty"></div>'}</div>
            <div>
              <div class="pr-name">${PP.escape(p.name)}</div>
              <div class="pr-sub">${PP.escape(p.category)} · ${PP.escape(p.material)} · ${p.original_width ? `${p.original_width}×${p.original_height}` : 'no image'}</div>
            </div>
            <div class="pr-cell">${PP.escape(styleName(p.style))}</div>
            <div class="pr-cell"><span class="pr-count"><i data-lucide="images"></i>${p.generated_count || 0}</span></div>
            <div class="pr-cell">${PP.escape(PP.relative(p.updated_at))}</div>
            <div class="pr-actions">
              <button class="icon-btn" data-act="open" title="Open project"><i data-lucide="arrow-up-right"></i></button>
              <button class="icon-btn" data-act="rename" title="Rename"><i data-lucide="pencil"></i></button>
              <button class="icon-btn" data-act="duplicate" title="Duplicate"><i data-lucide="copy"></i></button>
              <button class="icon-btn danger" data-act="delete" title="Delete"><i data-lucide="trash-2"></i></button>
            </div>
          </div>`
        )
        .join('');

      PP.$$('#projectsTable .project-row').forEach((row) => {
        row.addEventListener('click', async (e) => {
          const btn = e.target.closest('[data-act]');
          const id = row.dataset.id;
          if (!btn) { PP.loadProject(id); return; }
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act === 'open') PP.loadProject(id);
          if (act === 'rename') GAL.renameProject(id);
          if (act === 'duplicate') GAL.duplicateProject(id);
          if (act === 'delete') GAL.deleteProject(id);
        });
      });
      PP.icons();
    } catch (err) {
      PP.alertError(err, 'Could not load projects');
    }
  };

  GAL.renameProject = async function (id) {
    const { projects } = await PP.api('/api/projects');
    const project = projects.find((p) => p.id === id);
    const name = await PP.renameDialog(project ? project.name : '');
    if (!name) return;
    try {
      await PP.api(`/api/projects/${id}`, { method: 'PATCH', body: { name } });
      PP.toast('Project renamed', name);
      if (PP.state.project?.id === id) {
        PP.state.project.name = name;
        PP.$('#projectTitle').textContent = name;
      }
      GAL.loadProjects();
      GAL.loadProducts();
    } catch (err) { PP.alertError(err, 'Rename failed'); }
  };

  GAL.duplicateProject = async function (id) {
    try {
      await PP.api(`/api/projects/${id}/duplicate`, { method: 'POST' });
      PP.toast('Project duplicated', 'A copy with the original photograph is ready.');
      GAL.loadProjects();
    } catch (err) { PP.alertError(err, 'Duplicate failed'); }
  };

  GAL.deleteProject = async function (id) {
    const ok = await PP.confirm(
      'Delete this project?',
      'The project record and its generated images are removed. The original photograph file is kept on disk unless you tick the cleanup option next time — this action cannot be undone.',
      'Delete project'
    );
    if (!ok) return;
    try {
      await PP.api(`/api/projects/${id}`, { method: 'DELETE' });
      PP.toast('Project deleted');
      if (PP.state.project?.id === id) { PP.state.project = null; PP.setProject(null); }
      GAL.loadProjects();
      if (PP.state.view === 'products') GAL.loadProducts();
      PP.refreshStats();
    } catch (err) { PP.alertError(err, 'Delete failed'); }
  };

  async function deleteProjectWithFiles(id) {
    return PP.api(`/api/projects/${id}?removeImages=true`, { method: 'DELETE' });
  }
  GAL.deleteProjectWithFiles = deleteProjectWithFiles;

  /* ------------------------------------------------------------ history */
  const EVENT_ICON = {
    'project-created': 'folder-plus',
    'project-updated': 'pencil',
    'project-duplicated': 'copy',
    'project-deleted': 'trash-2',
    'image-replaced': 'refresh-cw',
    'image-removed': 'image-off',
    'image-deleted': 'trash-2',
    generated: 'sparkles',
    'background-generated': 'image',
    'cutout-created': 'scissors',
    composed: 'layers',
  };
  const EVENT_LABEL = {
    'project-created': 'Project created',
    'project-updated': 'Project updated',
    'project-duplicated': 'Project duplicated',
    'project-deleted': 'Project deleted',
    'image-replaced': 'Original photograph replaced',
    'image-removed': 'Original photograph removed',
    'image-deleted': 'Generated image deleted',
    generated: 'Photographs generated',
    'background-generated': 'Background plate generated',
    'cutout-created': 'Product cutout created',
    composed: 'Product composited',
  };

  GAL.loadHistory = async function () {
    const list = PP.$('#historyList');
    const empty = PP.$('#historyEmpty');
    if (!list) return;
    try {
      const data = await PP.api('/api/history');
      const stats = data.stats || {};
      const statEl = PP.$('#historyStats');
      if (statEl) {
        statEl.innerHTML = `
          <div class="stat-chip"><strong>${stats.projects || 0}</strong><span>Projects</span></div>
          <div class="stat-chip"><strong>${stats.generated || 0}</strong><span>Images</span></div>
          <div class="stat-chip"><strong>${PP.bytes(stats.generatedBytes || 0)}</strong><span>On disk</span></div>`;
      }
      if (!data.events.length) {
        list.innerHTML = '';
        empty.hidden = false;
        PP.icons();
        return;
      }
      empty.hidden = true;
      list.innerHTML = data.events
        .map((ev) => {
          const type = ev.payload.type || 'event';
          const projectName = ev.project_name || 'Library';
          const detail =
            type === 'generated'
              ? `${ev.payload.count} image${ev.payload.count === 1 ? '' : 's'} · ${styleName(ev.payload.style)} · ${ev.payload.mode === 'studio' ? 'AI studio edit' : 'preservation'}`
              : type === 'background-generated'
                ? `${styleName(ev.payload.style)} background plate`
                : type === 'composed'
                  ? 'Original cutout composited onto an AI background'
                  : projectName;
          return `<div class="tl-item">
            <div class="tl-icon"><i data-lucide="${EVENT_ICON[type] || 'activity'}"></i></div>
            <div class="tl-body"><strong>${EVENT_LABEL[type] || 'Activity'}</strong><p>${PP.escape(detail)}</p></div>
            <div class="tl-time">${PP.escape(PP.date(ev.created_at, true))}</div>
          </div>`;
        })
        .join('');
      PP.icons();
    } catch (err) {
      PP.alertError(err, 'Could not load history');
    }
  };

  /* ------------------------------------------------------------ lightbox */
  GAL.openLightbox = function (id, items) {
    const source = items && items.length ? items : PP.state.results;
    lightboxItems = source.map((i) => ({ ...i, url: i.url || `/api/images/${i.id}` }));
    lightboxIndex = lightboxItems.findIndex((i) => i.id === id);
    if (lightboxIndex < 0) lightboxIndex = 0;
    PP.$('#lightbox').hidden = false;
    PP.$('#lbCompareLayer').hidden = true;
    PP.$('#lbCompare').classList.remove('active');
    renderLightbox();
    document.body.style.overflow = 'hidden';
    if (window.gsap) gsap.fromTo('.lightbox-body', { opacity: 0, scale: 0.985 }, { opacity: 1, scale: 1, duration: 0.3, ease: 'power2.out' });
    PP.icons();
  };

  function closeLightbox() {
    PP.$('#lightbox').hidden = true;
    document.body.style.overflow = '';
  }

  function renderLightbox() {
    const img = lightboxItems[lightboxIndex];
    if (!img) { closeLightbox(); return; }
    PP.$('#lbImage').src = img.url;
    PP.$('#lbImage').alt = `${styleName(img.style)} generated photograph`;
    PP.$('#lbStyle').textContent = img.project_name ? `${img.project_name} · ${styleName(img.style)}` : styleName(img.style);
    PP.$('#lbTitle').textContent = img.role === 'background' ? 'Generated background plate' : 'Generated photograph';
    PP.$('#lbMeta').innerHTML = [
      img.width ? `<span><b>${img.width} × ${img.height}</b> px</span>` : '',
      img.bytes ? `<span><b>${PP.bytes(img.bytes)}</b></span>` : '',
      img.format ? `<span><b>${String(img.format).toUpperCase()}</b></span>` : '',
      img.model ? `<span>Model <b>${PP.escape(img.model)}</b></span>` : '',
      `<span><b>${PP.escape(PP.date(img.created_at, true))}</b></span>`,
    ].filter(Boolean).join('');

    const canCompare = !!img.project_id;
    PP.$('#lbCompare').hidden = !canCompare;
    if (canCompare) {
      PP.$('#lbCompareImage').src = `/api/projects/${img.project_id}/original?v=${encodeURIComponent(img.updated_at || '')}`;
      const divider = PP.$('#lbDivider');
      const media = PP.$('#lbMedia');
      PP.$('#lbCompareImage').style.clipPath = 'inset(0 0 0 50%)';
      divider.style.left = '50%';
      PP.setupCompare(media, divider);
    }
    PP.$('#lbPrev').hidden = lightboxItems.length < 2;
    PP.$('#lbNext').hidden = lightboxItems.length < 2;
  }

  function step(delta) {
    if (!lightboxItems.length) return;
    lightboxIndex = (lightboxIndex + delta + lightboxItems.length) % lightboxItems.length;
    PP.$('#lbCompareLayer').hidden = true;
    PP.$('#lbCompare').classList.remove('active');
    renderLightbox();
    if (window.gsap) gsap.fromTo('#lbImage', { opacity: 0 }, { opacity: 1, duration: 0.25 });
  }

  GAL.deleteImage = async function (id) {
    const ok = await PP.confirm('Delete this generated image?', 'The file is removed from disk. Your original photograph is never deleted.', 'Delete image');
    if (!ok) return;
    try {
      await PP.api(`/api/images/${id}`, { method: 'DELETE' });
      PP.state.results = PP.state.results.filter((r) => r.id !== id);
      if (PP.generator) PP.generator.renderResults();
      lightboxItems = lightboxItems.filter((i) => i.id !== id);
      PP.toast('Image deleted', 'Original photograph untouched.');
      if (PP.$('#lightbox').hidden === false) {
        if (!lightboxItems.length) closeLightbox();
        else { lightboxIndex = Math.min(lightboxIndex, lightboxItems.length - 1); renderLightbox(); }
      }
      if (PP.state.view === 'generated') GAL.loadGenerated();
      PP.refreshStats();
    } catch (err) { PP.alertError(err, 'Delete failed'); }
  };

  /* ------------------------------------------------------------ init */
  GAL.init = function () {
    PP.$('#generatedFilter')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-value]');
      if (!btn) return;
      PP.state.generatedFilter = btn.dataset.value;
      PP.$$('#generatedFilter button').forEach((b) => b.classList.toggle('active', b === btn));
      GAL.loadGenerated();
    });

    PP.$('#projectSearch')?.addEventListener('input', () => {
      clearTimeout(GAL._searchTimer);
      GAL._searchTimer = setTimeout(() => GAL.loadProjects(), 220);
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-close-lightbox]')) closeLightbox();
    });
    PP.$('#lbPrev')?.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
    PP.$('#lbNext')?.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
    PP.$('#lbCompare')?.addEventListener('click', () => {
      const layer = PP.$('#lbCompareLayer');
      layer.hidden = !layer.hidden;
      PP.$('#lbCompare').classList.toggle('active', !layer.hidden);
      PP.icons();
    });
    PP.$('#lbDownload')?.addEventListener('click', () => {
      const img = lightboxItems[lightboxIndex];
      if (img) window.location.href = `/api/images/${img.id}?download=1`;
    });
    PP.$('#lbDelete')?.addEventListener('click', () => {
      const img = lightboxItems[lightboxIndex];
      if (img) GAL.deleteImage(img.id);
    });
    PP.$('#lbRegenerate')?.addEventListener('click', async () => {
      const img = lightboxItems[lightboxIndex];
      if (!img) return;
      closeLightbox();
      await PP.loadProject(img.project_id);
      if (img.style) PP.selection.style = img.style;
      if (img.mode === 'preservation') PP.generator.setMode('preservation');
      PP.generator.syncControls();
      PP.toast('Settings restored', 'Press generate to create a new variation.');
    });

    document.addEventListener('keydown', (e) => {
      if (PP.$('#lightbox').hidden !== false) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    });
  };
})();
