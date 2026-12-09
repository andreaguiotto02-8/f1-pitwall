/*
 * Service worker: tiene in memoria i file dell'app per aprirla anche senza rete.
 * NON mette mai in memoria i dati in diretta (richieste verso il ponte/MultiViewer).
 */
importScripts('js/versione.js');
const VERSIONE = 'pitwall-v' + self.PITWALL_VERSIONE;
const FILE_APP = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/design.css',
  './css/stile.css',
  './js/versione.js',
  './js/config.js',
  './js/uso.js',
  './js/demo-comune.js',
  './js/demo-gara.js',
  './js/demo-tempi.js',
  './js/demo.js',
  './js/differita.js',
  './js/interfaccia.js',
  './js/telemetria-dati.js',
  './js/telemetria.js',
  './js/app.js',
  './novita.json',
  './icone/icona.svg',
  './icone/icona-192.png',
  './icone/icona-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSIONE).then((c) => c.addAll(FILE_APP)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((chiavi) => Promise.all(chiavi.filter((k) => k !== VERSIONE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // solo file dell'app, solo GET, solo stessa origine: tutto il resto (dati in diretta) passa diretto
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/graphql')) return;
  // prima la rete (cosi' le modifiche si vedono subito), memoria se offline
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copia = r.clone();
          caches.open(VERSIONE).then((c) => c.put(e.request, copia));
        }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
