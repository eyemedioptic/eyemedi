/* Bộ đếm lượt truy cập & thời gian xem – EYEMEDI. Gửi về Google Sheet qua Apps Script. */
(function () {
  var URL = window.EM_TK_URL || 'https://script.google.com/macros/s/AKfycbzTE8l007v5XfusO_8hSE1r1J83AA2-mK9CbuE9xdfChZkwBGRMEqYTlKuPgPThX6NtBw/exec';
  /* Footer: "Đang truy cập" = số thiết bị đang mở web (2 phút gần nhất) (tối thiểu 1 = chính người đang xem).
     "Lượt truy cập" = 1.369.000 + tổng lượt xem thật; vượt 999 thì tự nhớ sang các số đầu (1.369.999 → 1.370.000). */
  (function () {
    var el = document.getElementById('tongTruyCap'), on = document.getElementById('online');
    if (!URL || (!el && !on)) return;
    var tong = 0;
    try { tong = Number(localStorage.getItem('em-tong')) || 0; } catch (e) {}
    var GOC = 1369000;
    function show() { if (el) el.textContent = (GOC + tong).toLocaleString('vi-VN'); }
    show();
    function load() { fetch(URL).then(function (r) { return r.json(); }).then(function (d) {
      if (!d) return;
      /* Đọc tổng chỉ lấy chữ số (máy chủ có thể trả "1.234" / "1,234") để cộng dồn đúng khi vượt 999 */
      var so = d.tong == null ? '' : String(d.tong).replace(/\D/g, '');
      if (so !== '') { tong = Number(so) || 0; show(); try { localStorage.setItem('em-tong', tong); } catch (e) {} }
      if (on && d.dangXem >= 0) on.textContent = Math.max(1, Number(d.dangXem) || 0);
    }).catch(function () {}); }
    setTimeout(load, 2500); setInterval(function () { if (!document.hidden) load(); }, 3000);
  })();
  if (!URL || navigator.webdriver || /bot|crawl|spider|lighthouse|headless/i.test(navigator.userAgent)) return;
  function id() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function get(s, k) { try { return s.getItem(k); } catch (e) { return null; } }
  function set(s, k, v) { try { s.setItem(k, v); } catch (e) {} }
  var moi = 0, vid = get(localStorage, 'em-vid');
  if (!vid) { vid = 'KH-' + id(); set(localStorage, 'em-vid', vid); moi = 1; }
  var sid = get(sessionStorage, 'em-sid');
  if (!sid) { sid = id(); set(sessionStorage, 'em-sid', sid); }
  var pv = id(), seen = 0, last = Date.now(), vis = !document.hidden, maxScroll = 0, sentEnd = 0;
  var dev = /iPad|Tablet/i.test(navigator.userAgent) ? 'Máy tính bảng' : (/Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'Điện thoại' : 'Máy tính');
  function send(o) {
    var b = new URLSearchParams(o);
    try { fetch(URL, { method: 'POST', body: b, mode: 'no-cors', credentials: 'omit', keepalive: true }).catch(function () { if (navigator.sendBeacon) navigator.sendBeacon(URL, b); }); }
    catch (e) { if (navigator.sendBeacon) navigator.sendBeacon(URL, b); }
  }
  function tick() { if (vis) seen += Date.now() - last; last = Date.now(); }
  function scrollPct() {
    var h = document.documentElement, t = (h.scrollHeight - h.clientHeight) || 1;
    maxScroll = Math.max(maxScroll, Math.round((h.scrollTop || document.body.scrollTop) / t * 100));
  }
  function end() {
    tick(); if (seen < 1000) return;
    send({ t: 'end', pv: pv, vid: vid, dur: Math.round(seen / 1000), scroll: Math.min(100, maxScroll) });
    sentEnd = 1;
  }
  /* Nguồn của phiên (giữ cho mọi trang trong phiên): link có utm_source > trang giới thiệu bên ngoài > trình duyệt trong ứng dụng (Facebook, Instagram, TikTok, Threads, Zalo) */
  var src = get(sessionStorage, 'em-ref');
  if (src === null) {
    var q = new URLSearchParams(location.search), ua = navigator.userAgent || '', rf = document.referrer && document.referrer.indexOf(location.host) < 0 ? document.referrer : '';
    var app = /Instagram/i.test(ua) ? 'instagram' : /Barcelona|Threads/i.test(ua) ? 'threads' : /musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua) ? 'tiktok'
      : /FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua) ? 'facebook' : /Zalo/i.test(ua) ? 'zalo' : '';
    if (q.get('utm_source')) src = 'utm:' + q.get('utm_source').slice(0, 40) + (q.get('utm_campaign') ? '|' + q.get('utm_campaign').slice(0, 60) : '');
    else if (rf) src = rf;
    else if (app) src = 'app:' + app;
    else if (q.get('fbclid')) src = 'utm:facebook';
    else if (q.get('ttclid')) src = 'utm:tiktok';
    else if (q.get('gclid') || q.get('gad_source')) src = 'utm:google';
    else src = '';
    set(sessionStorage, 'em-ref', src);
  }
  send({ t: 'pv', pv: pv, vid: vid, phien: sid, khmoi: moi, page: location.pathname + location.search, title: document.title, ref: src, dev: dev });
  window.addEventListener('scroll', scrollPct, { passive: true }); scrollPct();
  document.addEventListener('visibilitychange', function () {
    tick(); vis = !document.hidden;
    if (document.hidden) end();
  });
  window.addEventListener('pagehide', end);
  /* Báo còn mở web mỗi 45 giây để đếm "Đang truy cập" đúng số thiết bị */
  setInterval(function () { if (!document.hidden) send({ t: 'hb', vid: vid }); }, 45000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) send({ t: 'hb', vid: vid }); });

  /* Lượt bấm mua: bọc addToCart (Thêm vào giỏ / Mua) và submitOrder (Gửi đơn hàng) */
  function base(t) { return { t: t, vid: vid, phien: sid, page: location.pathname, ref: src, dev: dev }; }
  function sp(id) { try { return (typeof PRODUCTS !== 'undefined' && PRODUCTS.find(function (x) { return x.id === id; })) || {}; } catch (e) { return {}; } }
  function cartQty() { try { var n = 0; for (var k in cart) n += Number(cart[k]) || 0; return n; } catch (e) { return 0; } }
  function hook() {
    if (typeof window.addToCart === 'function' && !window.addToCart._em) {
      var a = window.addToCart;
      window.addToCart = function (id) {
        var r = a.apply(this, arguments);
        try { var p = sp(id), o = base('buy'); o.act = 'Thêm vào giỏ'; o.sp = p.code || id; o.ten = p.name || id; o.gia = p.price || 0; o.sl = 1; send(o); } catch (e) {}
        return r;
      };
      window.addToCart._em = 1;
    }
    if (typeof window.submitOrder === 'function' && !window.submitOrder._em) {
      var s = window.submitOrder;
      window.submitOrder = function () {
        var sl = cartQty(), had = document.querySelectorAll('.order-success').length;
        var r = s.apply(this, arguments);
        Promise.resolve(r).then(function () {
          if (document.querySelectorAll('.order-success').length <= had) return;
          var o = base('order'); o.sl = sl; o.tong = (document.getElementById('orderTotal') || {}).value || ''; send(o);
        }).catch(function () {});
        return r;
      };
      window.submitOrder._em = 1;
    }
  }
  hook();
  if (document.readyState !== 'complete') window.addEventListener('load', hook);
})();
