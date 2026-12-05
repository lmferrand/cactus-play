/* Cactus Play: guarda la app en el dispositivo para que abra sin cobertura.
   - Página principal: primero la red, para cargar siempre la última versión; si no hay red o tarda, la copia guardada.
   - Iconos, manifiesto y librería del mapa: copia guardada.
   - Todo lo demás (teselas del mapa, Spotify, tiempo) va directo a la red, sin tocarlo. */
const CACHE = 'cactus-play-v1';                       // mismo nombre que en index.html
const ROOT = new URL('./', self.location.href).href;  // .../cactus-play/
const ROOT_PATH = new URL(ROOT).pathname;
const LOCAL = ['manifest.webmanifest', 'apple-touch-icon.png', 'icon-512.png'].map(f => new URL(f, ROOT).href);
const CDN = [
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'
];
const WAIT_MS = 2500;   // cuánto se espera a la red antes de abrir con la copia guardada

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // cada archivo por separado: si uno falla, los demás se guardan igual
    await Promise.all([ROOT, ...LOCAL, ...CDN].map(async u => {
      try { const r = await fetch(u, { cache: 'reload' }); if (r.ok) await c.put(u, r); } catch (_) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('cactus-play-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Descarga la página publicada y renueva la copia guardada.
async function freshPage() {
  let r = await fetch(ROOT, { cache: 'no-store' });
  // una respuesta redirigida no vale para una navegación: se reconstruye
  if (r.redirected) r = new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
  if (r.ok) { const c = await caches.open(CACHE); await c.put(ROOT, r.clone()); }
  return r;
}

async function page(net) {
  const cached = await (await caches.open(CACHE)).match(ROOT);
  if (!cached) return net;                                   // primera vez: solo hay red
  const timeout = new Promise(res => setTimeout(() => res(null), WAIT_MS));
  const r = await Promise.race([net.catch(() => null), timeout]);
  return (r && r.ok) ? r : cached;
}

async function asset(req, key) {
  const c = await caches.open(CACHE);
  const hit = await c.match(key);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) c.put(key, r.clone()).catch(() => {});
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.searchParams.has('nosw')) return;                  // comprobación de versión: siempre a la red

  if (req.mode === 'navigate') {
    const isRoot = url.origin === self.location.origin && (url.pathname === ROOT_PATH || url.pathname === ROOT_PATH + 'index.html');
    if (!isRoot) return;
    const net = freshPage();
    e.waitUntil(net.catch(() => {}));                        // aunque se abra con la copia, la red termina y la renueva
    e.respondWith(page(net).catch(() => fetch(req)));
    return;
  }

  const bare = url.origin + url.pathname;
  if (LOCAL.includes(bare)) { e.respondWith(asset(req, bare)); return; }
  if (CDN.includes(req.url)) { e.respondWith(asset(req, req.url)); return; }
});
