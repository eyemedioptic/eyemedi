/* Service worker tối thiểu cho app khách EYEMEDI: chỉ để trình duyệt cho cài app, không lưu cache. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () {});
