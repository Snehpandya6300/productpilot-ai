/* ProductPilot AI — settings page */
(function () {
  'use strict';

  const PP = window.PP;
  const S = (PP.settings = {});

  let config = null;

  S.renderConfig = function (data) {
    config = data;
    S.applyAdmin(data.admin || { required: false, unlocked: true });
    const cfg = data.settings;

    const setVal = (sel, value) => { const el = PP.$(sel); if (el && document.activeElement !== el) el.value = value; };

    const modelList = PP.$('#modelList');
    if (modelList) modelList.innerHTML = data.models.map((m) => `<option value="${PP.escape(m)}"></option>`).join('');
    setVal('#cfgModel', cfg.model);
    setVal('#cfgImageBase', data.api.baseUrl || cfg.imageBaseUrl || '');

    const provider = data.api.provider === 'cloudflare' ? 'cloudflare' : 'openai';
    const cf = data.api.cloudflare || {};
    setVal('#cfgImageProvider', provider);
    setVal('#cfgCfAccount', cf.accountId || '');
    setVal('#cfgCfModel', cf.model || '');
    const openaiFields = PP.$('#openaiProviderFields');
    const cfFields = PP.$('#cloudflareProviderFields');
    if (openaiFields) openaiFields.hidden = provider === 'cloudflare';
    if (cfFields) cfFields.hidden = provider !== 'cloudflare';
    const providerHint = PP.$('#providerHint');
    if (providerHint) {
      providerHint.textContent = provider === 'cloudflare'
        ? 'Free tier: 10,000 neurons per day (~170 images). Creatives backgrounds only — it cannot edit your photograph, so use Product preservation.'
        : 'Any host that serves /v1/images/generations and /v1/images/edits.';
    }
    const cfHint = PP.$('#cfTokenHint');
    if (cfHint) {
      cfHint.textContent = cf.configured
        ? `Saved token: ${cf.maskedToken} — enter a new one only to replace it. Stored as CLOUDFLARE_API_TOKEN in .env.`
        : 'No token saved yet. Stored as CLOUDFLARE_API_TOKEN in .env.';
    }
    const cfInput = PP.$('#cfgCfToken');
    if (cfInput) cfInput.placeholder = cf.configured ? 'Enter a new token to rotate' : 'Paste the Workers AI API token';
    setVal('#cfgQuality', cfg.quality);
    setVal('#cfgDefaultFormat', cfg.defaultFormat);
    setVal('#cfgMaxUpload', cfg.maxUploadMb);
    setVal('#cfgStorage', cfg.storageRoot);
    setVal('#cfgAssistantBase', cfg.assistantBaseUrl || '');
    setVal('#cfgAssistantModel', cfg.assistantModel || '');

    const assistant = data.assistant || {};
    const assistantPill = PP.$('#assistantPill');
    if (assistantPill) {
      assistantPill.className = `pill ${assistant.configured ? 'ok' : 'bad'}`;
      const label = PP.$('#assistantPillText');
      if (label) label.textContent = assistant.configured ? 'Key saved' : 'Not configured';
    }
    const assistantHint = PP.$('#assistantKeyHint');
    if (assistantHint) {
      assistantHint.textContent = assistant.configured
        ? `Saved key: ${assistant.maskedKey} — enter a new key only to replace it. Stored as ASSISTANT_API_KEY in .env.`
        : 'No key saved yet. Stored in the backend .env file as ASSISTANT_API_KEY.';
    }
    const assistantInput = PP.$('#cfgAssistantKey');
    if (assistantInput) assistantInput.placeholder = assistant.configured ? 'Enter a new key to rotate' : 'Paste the provider key';

    const styleSelect = PP.$('#cfgDefaultStyle');
    if (styleSelect && !styleSelect.options.length) {
      styleSelect.innerHTML = (PP.state.catalog?.styles || [])
        .map((s) => `<option value="${s.id}">${PP.escape(s.name)}</option>`)
        .join('');
    }
    setVal('#cfgDefaultStyle', cfg.defaultStyle);
    const aspectSelect = PP.$('#cfgDefaultAspect');
    if (aspectSelect && !aspectSelect.options.length) {
      aspectSelect.innerHTML = (PP.state.catalog?.aspectRatios || [])
        .map((a) => `<option value="${a.id}">${a.label} · ${a.sub}</option>`)
        .join('');
    }
    setVal('#cfgDefaultAspect', cfg.defaultAspectRatio);

    const pill = PP.$('#apiPillSettings');
    if (pill) {
      pill.className = `pill ${data.api.configured ? 'ok' : 'bad'}`;
      PP.$('#apiPillSettingsText').textContent = data.api.configured ? 'Key saved' : 'Not configured';
    }
    const hint = PP.$('#keyHint');
    if (hint) {
      hint.textContent = data.api.configured
        ? `Saved key: ${data.api.maskedKey} — enter a new key only to replace it. Stored as IMAGE_API_KEY in .env.`
        : 'No key saved yet. Paste the key for the image provider above. Stored as IMAGE_API_KEY in .env.';
    }
    const apiInput = PP.$('#cfgApiKey');
    if (apiInput) apiInput.placeholder = data.api.configured ? 'Enter a new key to rotate' : 'Paste the image provider key';

    const pathList = PP.$('#pathList');
    if (pathList) {
      pathList.innerHTML = [
        ['Originals', data.paths.originals],
        ['Generated', data.paths.generated],
        ['Backgrounds', data.paths.backgrounds],
        ['Cutouts', data.paths.cutouts],
      ]
        .map(([label, value]) => `<li><span>${label}</span><code>${PP.escape(value)}</code></li>`)
        .join('');
    }

    const bgHint = PP.$('#storageHint');
    if (bgHint) {
      bgHint.textContent = data.capabilities.backgroundRemoval
        ? 'Existing images stay in their original location. Local background removal is installed.'
        : 'Existing images stay in their original location. Local background removal is not installed.';
    }
  };

  /** Shows the admin card and locks the other cards when the owner is not signed in. */
  S.applyAdmin = function (admin) {
    const card = PP.$('#adminCard');
    if (!card) return;
    card.hidden = !admin.required;
    if (!admin.required) return;

    const locked = !admin.unlocked;
    const pill = PP.$('#adminPill');
    if (pill) {
      pill.className = `pill ${locked ? 'bad' : 'ok'}`;
      const text = PP.$('#adminPillText');
      if (text) text.textContent = locked ? 'Locked' : 'Unlocked';
    }
    const loginRow = PP.$('#adminLoginRow');
    if (loginRow) loginRow.hidden = !locked;
    const lockRow = PP.$('#adminLockRow');
    if (lockRow) lockRow.hidden = locked;
    const desc = PP.$('#adminDesc');
    if (desc) {
      desc.textContent = locked
        ? 'This studio is shared. Only the owner can change the image provider, the keys, the storage folder or the studio defaults. Everyone can still upload and generate.'
        : 'You can change every setting below. Other people can still upload and generate while these are locked.';
    }

    document
      .querySelectorAll('#view-settings .settings-card:not(#adminCard) input, #view-settings .settings-card:not(#adminCard) select, #view-settings .settings-card:not(#adminCard) button, #view-settings #resetDefaultsBtn')
      .forEach((el) => { el.disabled = locked; });
  };

  S.load = async function () {
    try {
      const data = await PP.api('/api/settings');
      PP.state.config = data;
      S.renderConfig(data);
      const result = PP.$('#testApiResult');
      if (result && !data.api.configured) {
        result.textContent = 'Save a key to test the connection.';
        result.className = 'test-result';
      }
    } catch (err) {
      PP.alertError(err, 'Could not load settings');
    }
  };

  S.init = function () {
    PP.$('#adminUnlockBtn')?.addEventListener('click', async () => {
      const input = PP.$('#adminPassword');
      const value = (input && input.value ? input.value : '').trim();
      if (!value) { PP.toast('No password', 'Type the admin password first.', 'error'); return; }
      try { window.sessionStorage.setItem('pp.adminPassword', value); } catch { /* storage blocked */ }
      await S.load();
      const state = (PP.state.config && PP.state.config.admin) || {};
      if (state.required && !state.unlocked) {
        try { window.sessionStorage.removeItem('pp.adminPassword'); } catch { /* ignore */ }
        PP.toast('Wrong password', 'The server did not accept that admin password.', 'error');
        return;
      }
      if (input) input.value = '';
      PP.toast('Admin unlocked', 'You can now change the provider, keys and defaults.');
    });

    PP.$('#adminLockBtn')?.addEventListener('click', async () => {
      try { window.sessionStorage.removeItem('pp.adminPassword'); } catch { /* ignore */ }
      await S.load();
      PP.toast('Admin locked', 'Settings are read-only until you enter the password again.');
    });

    PP.$('#saveKeyBtn')?.addEventListener('click', async () => {
      const input = PP.$('#cfgApiKey');
      const key = (input.value || '').trim();
      const result = PP.$('#testApiResult');
      if (!key) { PP.toast('No key entered', 'Paste the image provider API key first.', 'error'); return; }
      const btn = PP.$('#saveKeyBtn');
      btn.disabled = true;
      try {
        const data = await PP.api('/api/settings/api-key', { method: 'POST', body: { key } });
        input.value = '';
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Image provider key saved', 'Stored in the backend .env file only.');
        PP.refreshStatus();
        if (result) { result.textContent = 'Key saved. Run a connection test.'; result.className = 'test-result'; }
      } catch (err) {
        PP.toast('Key not saved', err.message, 'error');
      } finally { btn.disabled = false; }
    });

    PP.$('#testApiBtn')?.addEventListener('click', async () => {
      const btn = PP.$('#testApiBtn');
      const result = PP.$('#testApiResult');
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader-circle" class="spin"></i>Testing…';
      PP.icons();
      if (result) { result.textContent = 'Contacting the image provider…'; result.className = 'test-result'; }
      try {
        const model = PP.$('#cfgModel')?.value;
        const data = await PP.api('/api/settings/test-api', { method: 'POST', body: { model } });
        if (result) {
          result.textContent = `${data.message}${data.hint ? ` ${data.hint}` : ''}`;
          result.className = `test-result ${data.ok ? 'ok' : 'bad'}`;
        }
        PP.toast(data.ok ? 'Connection OK' : 'Connection problem', data.message, data.ok ? 'success' : 'error');
      } catch (err) {
        const payload = err.data || {};
        if (result) {
          result.textContent = `${err.message}${payload.hint ? ` ${payload.hint}` : ''}`;
          result.className = 'test-result bad';
        }
        PP.toast('Connection problem', err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="plug-zap"></i>Test connection';
        PP.icons();
      }
    });

    PP.$('#cfgImageProvider')?.addEventListener('change', async (e) => {
      try {
        const data = await PP.api('/api/settings', { method: 'POST', body: { imageProvider: e.target.value } });
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Image provider switched', data.api.provider === 'cloudflare' ? 'Cloudflare Workers AI' : 'OpenAI-compatible API');
        PP.refreshStatus();
      } catch (err) {
        PP.alertError(err, 'Could not switch the provider');
      }
    });

    PP.$('#saveCfTokenBtn')?.addEventListener('click', async () => {
      const input = PP.$('#cfgCfToken');
      const token = (input.value || '').trim();
      if (!token) { PP.toast('No token entered', 'Paste the Cloudflare Workers AI API token first.', 'error'); return; }
      const btn = PP.$('#saveCfTokenBtn');
      btn.disabled = true;
      try {
        const data = await PP.api('/api/settings/cloudflare-token', { method: 'POST', body: { token } });
        input.value = '';
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Cloudflare token saved', 'Stored in the backend .env file only.');
        PP.refreshStatus();
      } catch (err) {
        PP.toast('Token not saved', err.message, 'error');
      } finally { btn.disabled = false; }
    });

    PP.$('#saveImageProviderBtn')?.addEventListener('click', async () => {
      const provider = PP.$('#cfgImageProvider').value;
      const body = { imageProvider: provider };
      if (provider === 'cloudflare') {
        body.cloudflareAccountId = PP.$('#cfgCfAccount').value.trim();
        body.cloudflareModel = PP.$('#cfgCfModel').value.trim();
        body.model = PP.$('#cfgModel').value.trim();
      } else {
        body.imageBaseUrl = PP.$('#cfgImageBase').value.trim();
        body.model = PP.$('#cfgModel').value.trim();
        if (!body.imageBaseUrl) { PP.toast('Base URL required', 'Enter the provider URL, for example https://api.openai.com/v1', 'error'); return; }
      }
      try {
        const data = await PP.api('/api/settings', { method: 'POST', body });
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Image provider saved', data.api.provider === 'cloudflare'
          ? `${data.settings.cloudflareModel} · account ${data.settings.cloudflareAccountId || 'not set'}`
          : `${data.settings.model} · ${data.api.baseUrl}`);
        PP.refreshStatus();
      } catch (err) { PP.alertError(err, 'Could not save the image provider'); }
    });

    PP.$('#saveDefaultsBtn')?.addEventListener('click', async () => {
      const body = {
        model: PP.$('#cfgModel').value.trim(),
        quality: PP.$('#cfgQuality').value,
        defaultStyle: PP.$('#cfgDefaultStyle').value,
        defaultAspectRatio: PP.$('#cfgDefaultAspect').value,
        defaultFormat: PP.$('#cfgDefaultFormat').value,
        maxUploadMb: Number(PP.$('#cfgMaxUpload').value),
      };
      try {
        const data = await PP.api('/api/settings', { method: 'POST', body: { ...body, imageBaseUrl: PP.$('#cfgImageBase').value.trim() } });
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Defaults saved', 'New projects start with these settings.');
        PP.refreshStatus();
      } catch (err) { PP.alertError(err, 'Could not save defaults'); }
    });

    PP.$('#saveStorageBtn')?.addEventListener('click', async () => {
      const root = PP.$('#cfgStorage').value.trim();
      if (!root) { PP.toast('Folder required', 'Enter an absolute folder path.', 'error'); return; }
      try {
        const data = await PP.api('/api/settings', { method: 'POST', body: { storageRoot: root } });
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Storage folder updated', data.paths.storageRoot);
        PP.refreshStatus();
      } catch (err) { PP.alertError(err, 'Could not change the folder'); }
    });

    PP.$('#saveAssistantKeyBtn')?.addEventListener('click', async () => {
      const input = PP.$('#cfgAssistantKey');
      const key = (input.value || '').trim();
      const result = PP.$('#assistantResult');
      if (!key) { PP.toast('No key entered', 'Paste the assistant provider key first.', 'error'); return; }
      const btn = PP.$('#saveAssistantKeyBtn');
      btn.disabled = true;
      try {
        const data = await PP.api('/api/settings/assistant-key', { method: 'POST', body: { key } });
        input.value = '';
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Assistant key saved', 'Stored in the backend .env file only.');
        if (result) { result.textContent = 'Key saved. Run a connection test.'; result.className = 'test-result'; }
      } catch (err) {
        PP.toast('Key not saved', err.message, 'error');
      } finally { btn.disabled = false; }
    });

    PP.$('#saveAssistantBtn')?.addEventListener('click', async () => {
      const body = {
        assistantBaseUrl: PP.$('#cfgAssistantBase').value.trim(),
        assistantModel: PP.$('#cfgAssistantModel').value.trim(),
      };
      try {
        const data = await PP.api('/api/settings', { method: 'POST', body });
        PP.state.config = data;
        S.renderConfig(data);
        PP.toast('Assistant model saved', `${data.assistant.model} · ${data.assistant.baseUrl}`);
      } catch (err) { PP.alertError(err, 'Could not save the assistant model'); }
    });

    PP.$('#testAssistantBtn')?.addEventListener('click', async () => {
      const btn = PP.$('#testAssistantBtn');
      const result = PP.$('#assistantResult');
      btn.disabled = true;
      if (result) { result.textContent = 'Contacting the assistant endpoint…'; result.className = 'test-result'; }
      try {
        const data = await PP.api('/api/settings/test-assistant', {
          method: 'POST',
          body: {
            baseUrl: PP.$('#cfgAssistantBase').value.trim(),
            model: PP.$('#cfgAssistantModel').value.trim(),
          },
        });
        if (result) {
          result.textContent = `${data.message}${data.hint ? ` ${data.hint}` : ''}`;
          result.className = 'test-result ok';
        }
        PP.toast('Assistant connected', data.message);
      } catch (err) {
        const payload = err.data || {};
        if (result) {
          result.textContent = `${err.message}${payload.hint ? ` ${payload.hint}` : ''}`;
          result.className = 'test-result bad';
        }
        PP.toast('Assistant problem', err.message, 'error');
      } finally { btn.disabled = false; }
    });

    PP.$('#clearCacheBtn')?.addEventListener('click', async () => {
      const result = PP.$('#clearCacheResult');
      try {
        const data = await PP.api('/api/settings/clear-cache', { method: 'POST' });
        if (result) { result.textContent = data.message; result.className = 'test-result ok'; }
        PP.toast('Temporary cache cleared', data.message);
      } catch (err) { PP.alertError(err, 'Could not clear the cache'); }
    });
  };
})();
