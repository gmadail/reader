// Em cada alteração, subir a versão, senão os aparelhos ficam com a antiga.
const CACHE = 'reader-v8';
const FILES = ['./', 'index.html', 'style.css', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...['main', 'reader', 'epub', 'zip', 'store'].map((f) => `js/${f}.js`),
  ...['geist', 'newsreader', 'newsreader-italic', 'ebgaramond', 'ebgaramond-italic', 'atkinson', 'atkinson-italic'].map((f) => `fonts/${f}.woff2`)];
const fill = () => caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))));
self.addEventListener('install', (e) => e.waitUntil(fill().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('reader-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // A Mise está no mesmo endereço e, ao atualizar-se, apaga o que esta app guardou: se faltar, volta a guardar tudo.
  const saved = caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true }));
  e.respondWith(saved.then((r) => r || fetch(e.request)));
  if (e.request.mode === 'navigate') e.waitUntil(saved.then((r) => r || fill()).catch(() => {}));
});
