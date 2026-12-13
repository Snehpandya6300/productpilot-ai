/* ProductPilot AI — upload, validation and original handling */
(function () {
  'use strict';

  const PP = window.PP;
  const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
  let replacing = false;
  let uploading = false;

  function maxBytes() {
    const cfg = PP.state.config?.settings?.maxUploadMb || 20;
    return cfg * 1024 * 1024;
  }

  function validate(file) {
    if (!file) return 'No file selected.';
    if (!ACCEPTED.includes(file.type)) return 'Only JPG, PNG and WEBP images are accepted.';
    if (file.size > maxBytes()) {
      return `That file is ${PP.bytes(file.size)} — the limit is ${PP.state.config?.settings?.maxUploadMb || 20} MB. Resize it first.`;
    }
    if (file.size < 8 * 1024) return 'That file is too small to be a real photograph.';
    return null;
  }

  function imageDimensions(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth, height: img.naturalHeight }); };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function setProgress(percent, text) {
    const wrap = PP.$('#uploadProgress');
    const bar = PP.$('#uploadProgressBar');
    const pct = PP.$('#uploadProgressPct');
    const label = PP.$('#uploadProgressText');
    if (!wrap) return;
    wrap.hidden = false;
    if (bar) bar.style.width = `${Math.max(3, Math.min(100, percent))}%`;
    if (pct) pct.textContent = `${Math.round(percent)}%`;
    if (label && text) label.textContent = text;
  }

  async function upload(file) {
    const error = validate(file);
    if (error) { PP.toast('Cannot use that file', error, 'error'); return; }

    const dims = await imageDimensions(file);
    if (dims && (dims.width < 200 || dims.height < 200)) {
      PP.toast('Image too small', `That photograph is ${dims.width} × ${dims.height} px. Use at least 200 × 200 px (1000 px+ recommended).`, 'error');
      return;
    }

    uploading = true;
    const dz = PP.$('#dropzone');
    dz?.classList.add('is-busy');
    PP.$('#generateBtn').disabled = true;
    if (!replacing) {
      PP.$('#emptyStage').hidden = false;
      PP.$('#loadedStage').hidden = true;
    }
    setProgress(4, replacing ? 'Uploading replacement…' : 'Uploading photograph…');

    const form = new FormData();
    form.append('image', file);
    if (replacing && PP.state.project) form.append('projectId', PP.state.project.id);
    else form.append('name', file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim() || 'New product');
    if (PP.generator) {
      const sel = PP.readSelection();
      form.append('category', sel.category);
      form.append('material', sel.material);
      form.append('style', sel.style);
      form.append('aspectRatio', sel.aspectRatio);
      form.append('format', sel.format);
      form.append('mode', PP.state.mode);
    }

    await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        setProgress(6 + (e.loaded / e.total) * 88, replacing ? 'Uploading replacement…' : 'Uploading photograph…');
      };
      xhr.onload = async () => {
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300 && data && data.project) {
          setProgress(100, 'Upload complete');
          setTimeout(() => { PP.$('#uploadProgress').hidden = true; dz?.classList.remove('is-busy'); }, 500);
          PP.setProject(data.project);
          PP.toast(replacing ? 'Photograph replaced' : 'Photograph ready', `${data.image.width} × ${data.image.height} px · ${PP.bytes(data.image.bytes)}`);
          PP.refreshStats();
          PP.refreshStatus();
          if (window.gsap) {
            gsap.fromTo('#loadedStage', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power2.out' });
            gsap.fromTo('#stageImage', { scale: 0.97, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: 'power2.out', delay: 0.08 });
          }
        } else {
          PP.$('#uploadProgress').hidden = true;
          dz?.classList.remove('is-busy');
          const msg = (data && data.error) || `Upload failed (${xhr.status}).`;
          PP.toast('Upload failed', msg, 'error');
          PP.$('#generateBtn').disabled = !PP.state.project;
        }
        resolve();
      };
      xhr.onerror = () => {
        PP.$('#uploadProgress').hidden = true;
        dz?.classList.remove('is-busy');
        PP.toast('Upload failed', 'Could not reach the local server. Is the ProductPilot window running?', 'error');
        resolve();
      };
      xhr.send(form);
    });

    uploading = false;
    replacing = false;
  }

  PP.upload = {
    init() {
      const dz = PP.$('#dropzone');
      const input = PP.$('#fileInput');
      if (!dz || !input) return;

      const openPicker = (replace) => {
        replacing = !!replace;
        input.value = '';
        input.click();
      };

      PP.$('#browseBtn')?.addEventListener('click', (e) => { e.stopPropagation(); openPicker(false); });
      dz.addEventListener('click', () => openPicker(false));
      dz.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPicker(false); }
      });
      PP.$('#replaceImageBtn')?.addEventListener('click', () => openPicker(true));

      input.addEventListener('change', () => {
        if (input.files && input.files[0]) upload(input.files[0]);
      });

      ['dragenter', 'dragover'].forEach((evt) =>
        dz.addEventListener(evt, (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.add('dragover'); })
      );
      ['dragleave', 'drop'].forEach((evt) =>
        dz.addEventListener(evt, (e) => { e.preventDefault(); e.stopPropagation(); if (evt === 'dragleave' && dz.contains(e.relatedTarget)) return; dz.classList.remove('dragover'); })
      );
      dz.addEventListener('drop', (e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file) { replacing = false; upload(file); }
      });

      window.addEventListener('paste', (e) => {
        if (PP.state.view !== 'studio' || uploading) return;
        const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
        if (!item) return;
        const file = item.getAsFile();
        if (file) { replacing = false; upload(file); }
      });

      PP.$('#removeImageBtn')?.addEventListener('click', async () => {
        if (!PP.state.project) return;
        const ok = await PP.confirm(
          'Remove the original photograph?',
          'The photograph will be detached from this project and its generated images will stay. This cannot be undone.',
          'Remove photograph'
        );
        if (!ok) return;
        try {
          await PP.api(`/api/projects/${PP.state.project.id}/original`, { method: 'DELETE' });
          PP.toast('Photograph removed', 'The project is kept without an original image.');
          await PP.loadProject(PP.state.project.id, { keepView: true });
          PP.setProject({ ...PP.state.project, original_path: null });
          PP.showView('studio');
        } catch (err) { PP.alertError(err, 'Could not remove the photograph'); }
      });
    },
  };
})();
