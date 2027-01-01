'use strict';
// Keeps the app screens on the device so it opens without internet. New versions load when online.
const CACHE = 'karobar-v8', FILES = ['./', 'index.html', 'fonts.css', 'style.css', 'data.js', 'app.js', 'version.json'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/download/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), saved = () => cache.match(e.request, {ignoreSearch:true});
    const net = fetch(e.request.url, {cache:'no-cache'}).then(r => { if (r.ok) cache.put(e.request.url, r.clone()); return r; });
    const slow = new Promise(ok => setTimeout(async () => ok(await saved()), 4000));
    try { return (await Promise.race([net, slow])) || await net; }
    catch(x){ return (await saved()) || Response.error(); }
  })());
});
