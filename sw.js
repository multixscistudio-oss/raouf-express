// garde le jeu et les villes dans le telephone : chaque fichier est telecharge une seule fois, puis jouable sans internet
const JEU = 'raouf-jeu-5d7469c2', VILLES = 'raouf-villes-v1', BASE = ["./", "godot.js", "effets.js", "manifest.webmanifest", "affiche.jpg", "fennec.png", "icone-192.png", "icone-512.png", "raouf.audio.worklet.js", "raouf.audio.position.worklet.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(JEU).then(c => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const utiles = new Set(["effets-9767837f-0.bin", "moteur-af821a97-0.bin", "moteur-af821a97-1.bin", "pc-c838d9ed-0.bin", "pc-c838d9ed-1.bin", "pc-c838d9ed-2.bin", "pc-c838d9ed-3.bin", "pc-c838d9ed-4.bin", "pc-c838d9ed-5.bin", "pc-c838d9ed-6.bin", "tel-72c93c83-0.bin", "tel-72c93c83-1.bin", "tel-72c93c83-2.bin", "tel-72c93c83-3.bin", "tel-72c93c83-4.bin", "tel-72c93c83-5.bin", "tel-72c93c83-6.bin"]);   // les gros morceaux deja gardes sont repris d'une version a l'autre
  const neuf = await caches.open(JEU);
  for (const n of await caches.keys()) {
    if (!n.startsWith('raouf-') || n === JEU || n === VILLES) continue;
    if (n.startsWith('raouf-jeu-')) { const c = await caches.open(n); for (const q of await c.keys()) if (utiles.has(new URL(q.url).pathname.split('/').pop())) await neuf.put(q, await c.match(q)); }
    await caches.delete(n);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(JEU).then(c => c.put('./', k))); } return r; }).catch(() => caches.match('./', { cacheName: JEU })));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(/\/v\d+\//.test(u.pathname) ? VILLES : JEU), deja = await c.match(u.pathname);
    if (deja) return deja;
    const r = await fetch(e.request);
    if (r.status === 200) e.waitUntil(c.put(u.pathname, r.clone()).catch(() => {}));
    return r;
  })());
});
