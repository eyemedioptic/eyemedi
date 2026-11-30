// Tối thiểu để cài app lên điện thoại; luôn lấy dữ liệu mới từ mạng.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',()=>{});
