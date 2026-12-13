// Build-time placeholders are filled from the actual production output.
const scope = self.registration.scope;
const prefix = 'glow-trail:' + scope + ':';
const revision = '__REVISION__';
const cacheName = prefix + revision;
const shell = new URL('./', scope).href;
const urls = new Set(__FILES__.map(file => new URL(file, scope).href));

async function installRelease() {
  // During a rollout the entry URL may still serve the previous release.
  // Validate the exact response we cache before retiring any working version.
  const response = await fetch(shell, { cache: 'reload' });
  const marker = '<meta name="glow-trail-build" content="' + revision + '"';
  if (!response.ok || !(await response.clone().text()).includes(marker)) {
    throw new Error('The game shell and worker have different revisions.');
  }
  const existed = await caches.has(cacheName);
  const cache = await caches.open(cacheName);
  try {
    const assets = [...urls].filter(url => url !== shell);
    await cache.addAll(assets.map(url => new Request(url, { cache: 'reload' })));
    await cache.put(shell, response);
  } catch (error) {
    if (!existed) await caches.delete(cacheName);
    throw error;
  }
}

self.addEventListener('install', event => {
  event.waitUntil(installRelease());
});

// Leave the current puzzle and its assets together until all old tabs close.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  let key = url.href;
  if (request.mode === 'navigate') {
    const entry = new URL(url);
    entry.search = '';
    entry.hash = '';
    if (entry.href !== shell && entry.href !== new URL('index.html', scope).href) return;
    key = shell;
  }
  if (urls.has(key)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) ?? fetch(request)));
  }
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
