'use strict';

/**
 * Static demo layer.
 *
 * The public demo on Vercel has no server, so every /api call is answered here
 * from committed JSON files. Writes are refused with a clear message. Nothing
 * in this file touches real data or an API key.
 */
(function () {
  var realFetch = window.fetch.bind(window);
  var cache = {};
  var BLOCKED =
    'This is a static demo of the studio. Upload and image generation run only in the local app.';

  function load(file) {
    if (!cache[file]) {
      cache[file] = realFetch(file).then(function (res) {
        if (!res.ok) throw new Error('Demo data missing: ' + file);
        return res.json();
      });
    }
    return cache[file];
  }

  function reply(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var path = url.split('?')[0];
    if (path.indexOf('/api/') !== 0) return realFetch(input, init);

    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return Promise.resolve(reply({ error: BLOCKED }, 403));

    if (path === '/api/styles') return load('mock/styles.json').then(reply);
    if (path === '/api/settings') return load('mock/settings.json').then(reply);
    if (path === '/api/health') {
      return Promise.resolve(
        reply({
          ok: true,
          version: '1.0.0-demo',
          model: 'gpt-image-2.6-sunburst',
          apiConfigured: false,
          backgroundRemoval: false,
          maxUploadMb: 20,
        })
      );
    }
    if (path === '/api/history') {
      return Promise.resolve(
        reply({ events: [], stats: { projects: 0, generated: 0, generatedBytes: 0, originals: 0 } })
      );
    }
    if (path === '/api/projects') return Promise.resolve(reply({ projects: [] }));
    if (path === '/api/generated') return Promise.resolve(reply({ images: [] }));
    return Promise.resolve(reply({ error: 'Not available in the static demo.' }, 404));
  };
})();
