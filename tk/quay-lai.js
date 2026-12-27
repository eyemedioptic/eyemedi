/* Chào khách quay lại – EYEMEDI.
   Web tự ghi dấu trên máy khách (localStorage). Khi khách quay lại web ở lần sau
   (cách lần trước từ 30 phút), hiện thông báo ưu đãi 1 lần trong lượt truy cập đó. */
(function () {
  var TIEU_DE = '👋 Chào mừng bạn quay lại EYEMEDI!';
  var NOI_DUNG = 'EYEMEDI đang có ưu đãi: Combo tròng + gọng 650K, mua gọng tặng tròng, thu gọng cũ 500K.';
  var NUT = 'VÀO XEM NGAY';
  var LINK = '/khuyen-mai.html';
  var CACH = 30 * 60 * 1000; /* 30 phút: tính là lượt quay lại mới */

  var ls, ss;
  try { ls = window.localStorage; ss = window.sessionStorage; } catch (e) { return; }
  if (!ls || !ss) return;
  var now = Date.now(), truoc = +ls.getItem('em_lan_cuoi') || 0;
  ls.setItem('em_lan_cuoi', String(now));
  if (ss.getItem('em_ql_phien') === null) ss.setItem('em_ql_phien', truoc && now - truoc > CACH ? '1' : '0');
  if (ss.getItem('em_ql_phien') !== '1' || ss.getItem('em_ql_da_hien')) return;
  if (/\/(ctv|quan-ly|caferoa|tk|thong-ke)\b/.test(location.pathname)) return;

  function hien() {
    ss.setItem('em_ql_da_hien', '1');
    try { var pp = document.getElementById('promo-popup'); if (pp) pp.style.display = 'none'; ss.setItem('eyemedi_promo_closed', '1'); } catch (e) {}
    var st = document.createElement('style');
    st.textContent = '#em-ql{position:fixed;left:50%;top:16px;transform:translate(-50%,-140%);z-index:2147483000;width:min(380px,calc(100% - 24px));box-sizing:border-box;padding:14px 38px 14px 16px;border-radius:16px;border-left:5px solid #e53935;background:#fff;box-shadow:0 12px 32px rgba(7,58,60,.25);font:14px/1.45 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#073a3c;transition:transform .45s ease}' +
      '#em-ql.mo{transform:translate(-50%,0)}#em-ql b{display:block;font-size:15px;margin-bottom:4px}#em-ql p{margin:0 0 10px;color:#3d5656}' +
      '#em-ql a{display:inline-block;padding:8px 18px;border-radius:999px;background:#e53935;color:#fff;font-weight:700;text-decoration:none;font-size:13px}' +
      '#em-ql button{position:absolute;top:8px;right:8px;width:24px;height:24px;border:0;border-radius:50%;background:#f1f5f5;color:#5b6b6b;font-size:16px;line-height:24px;cursor:pointer;padding:0}';
    document.head.appendChild(st);
    var d = document.createElement('div');
    d.id = 'em-ql'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Ưu đãi EYEMEDI');
    d.innerHTML = '<button type="button" aria-label="Đóng">×</button><b></b><p></p><a></a>';
    d.querySelector('b').textContent = TIEU_DE;
    d.querySelector('p').textContent = NOI_DUNG;
    var a = d.querySelector('a'); a.textContent = NUT; a.href = LINK;
    function dong() { d.classList.remove('mo'); setTimeout(function () { d.remove(); }, 500); }
    d.querySelector('button').onclick = dong;
    document.body.appendChild(d);
    requestAnimationFrame(function () { requestAnimationFrame(function () { d.classList.add('mo'); }); });
    setTimeout(dong, 15000);
  }
  function cho() { setTimeout(hien, 1500); }
  if (document.readyState === 'complete') cho(); else window.addEventListener('load', cho);
})();
