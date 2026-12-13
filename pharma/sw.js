// App đã chuyển sang https://epharma.ap.vn/ — service worker cũ tự gỡ bỏ.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(
  self.registration.unregister().then(()=>self.clients.matchAll()).then(cs=>cs.forEach(c=>c.navigate(c.url)))
));
