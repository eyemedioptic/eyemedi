/** Báo cáo tổng hợp cho app bán hàng: GET .../exec?bc=1&ngay=7  (ngay=0: tất cả; 1: hôm nay;
 *  ngay=2026-12-01_2026-12-10: từ ngày đến ngày, ngay=2026-12-05: một ngày).
 *  Chỉ trả số đã cộng gộp, không trả mã khách. Gắn vào doGet:  if (e && e.parameter && e.parameter.bc) return out_(baoCao_(e.parameter.ngay)); */
function baoCao_(ngay) {
  var kh = String(ngay || '').match(/^(\d{4}-\d{2}-\d{2})(?:_(\d{4}-\d{2}-\d{2}))?$/);
  var soNgay = kh ? 0 : Math.max(0, Math.min(366, Number(ngay) || 0));
  var cache = CacheService.getScriptCache(), ck = 'bc_' + (kh ? kh[0] : soNgay);
  var c = cache.get(ck);
  if (c) return JSON.parse(c);
  var homNay = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var tu = soNgay ? Utilities.formatDate(new Date(Date.now() - (soNgay - 1) * 864e5), TZ, 'yyyy-MM-dd') : '';
  var den = '';
  if (kh) { tu = kh[1]; den = kh[2] || kh[1]; if (den < tu) { var t0 = tu; tu = den; den = t0; } }
  function ngay_(tg, ng) {
    var s = String(ng || ''), m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[0];
    m = (s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/) || String(tg || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/));
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return '';
  }
  function bang_(ten) {
    var sh = ss_().getSheetByName(ten);
    if (!sh || sh.getLastRow() < 2) return [];
    var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
    var h = v.shift();
    return v.map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o; });
  }
  function trang_(s) { s = String(s || '').split(/[?#]/)[0]; try { s = decodeURIComponent(s); } catch (e) {} return s || '/'; }
  function nhom_(m, k, f) { if (!m[k]) m[k] = f(); return m[k]; }
  var xem = bang_(LOG).filter(function (r) { return /^KH-/.test(r['Mã khách']); });
  var mua = bang_(BUY);
  var KENH = ['Facebook', 'Instagram', 'TikTok', 'Threads', 'Zalo', 'YouTube', 'Google', 'Tìm kiếm khác', 'Trực tiếp'];
  function kenhOf_(ng) { var k = nguon_(String(ng || '').split(' · ')[0]); return KENH.indexOf(k) >= 0 ? k : 'Website khác'; }
  var kenh = {}, chienDich = {};
  function cd_(ng) { var c = String(ng || '').split(' · ')[1]; if (!c) return null; if (!chienDich[c]) chienDich[c] = { ma: c, kenh: kenhOf_(ng), xem: 0, kh: {}, giay: 0, bamMua: 0, don: 0 }; return chienDich[c]; }
  function kn_(k) { if (!kenh[k]) kenh[k] = { kenh: k, xem: 0, kh: {}, ph: {}, giay: 0, bamMua: 0, don: 0 }; return kenh[k]; }
  var theoNgay = {}, trang = {}, nguon = {}, tb = {}, sp = {}, gio = [];
  for (var i = 0; i < 24; i++) gio.push(0);
  var khach = {}, phien = {}, moi = {}, tong = { luotXem: 0, khachMoi: 0, giay: 0, bamMua: 0, donGui: 0 };
  xem.forEach(function (r) {
    var d = ngay_(r['Thời gian'], r['Ngày']);
    if (!d || (tu && d < tu) || (den && d > den)) return;
    var g = num_(r['Thời gian xem (giây)']), k = r['Mã khách'];
    tong.luotXem++; tong.giay += g; khach[k] = 1; phien[r['Phiên'] || k] = 1;
    if (num_(r['Khách mới']) === 1) moi[k] = 1;
    var n = nhom_(theoNgay, d, function () { return { ngay: d, xem: 0, kh: {}, giay: 0, bamMua: 0, don: 0 }; });
    n.xem++; n.kh[k] = 1; n.giay += g;
    var p = trang_(r['Trang']);
    var t = nhom_(trang, p, function () { return { trang: p, tieuDe: '', xem: 0, giay: 0, cuon: 0 }; });
    t.xem++; t.giay += g; t.cuon += num_(r['Cuộn trang (%)']); if (r['Tiêu đề']) t.tieuDe = String(r['Tiêu đề']).replace(/\s*\|\s*EYEMEDI\s*$/, '');
    var ng = r['Nguồn vào'] || 'Khác';
    var a = nhom_(nguon, ng, function () { return { nguon: ng, xem: 0, kh: {}, bamMua: 0 }; });
    a.xem++; a.kh[k] = 1;
    var kk = kn_(kenhOf_(ng)); kk.xem++; kk.kh[k] = 1; kk.ph[r['Phiên'] || k] = 1; kk.giay += g;
    var cc = cd_(ng); if (cc) { cc.xem++; cc.kh[k] = 1; cc.giay += g; }
    var tbi = r['Thiết bị'] || 'Khác';
    var b = nhom_(tb, tbi, function () { return { thietBi: tbi, xem: 0, kh: {}, giay: 0 }; });
    b.xem++; b.kh[k] = 1; b.giay += g;
    var h = Number(String(r['Giờ'] || '').split(':')[0]);
    if (h >= 0 && h < 24) gio[h]++;
  });
  mua.forEach(function (r) {
    var d = ngay_(r['Thời gian'], r['Ngày']);
    if (!d || (tu && d < tu) || (den && d > den)) return;
    var don = /đơn/i.test(r['Hành động'] || '');
    var n = nhom_(theoNgay, d, function () { return { ngay: d, xem: 0, kh: {}, giay: 0, bamMua: 0, don: 0 }; });
    var kb = kn_(kenhOf_(r['Nguồn vào'])), cb = cd_(r['Nguồn vào']);
    if (don) { tong.donGui++; n.don++; kb.don++; if (cb) cb.don++; return; }
    kb.bamMua++; if (cb) cb.bamMua++;
    tong.bamMua++; n.bamMua++;
    var ng = r['Nguồn vào'] || 'Khác';
    nhom_(nguon, ng, function () { return { nguon: ng, xem: 0, kh: {}, bamMua: 0 }; }).bamMua++;
    var ten = r['Tên sản phẩm'] || r['Mã SP'] || 'Không rõ';
    var s = nhom_(sp, ten, function () { return { ten: ten, bam: 0, gia: num_(r['Giá (đ)']) }; });
    s.bam++;
  });
  var dem = function (o) { return Object.keys(o).length; };
  var tbg = function (g, n) { return n ? Math.round(g / n) : 0; };
  var vals = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
  var soKhach = dem(khach);
  var res = {
    ok: true, tu: tu, den: den, homNay: homNay, soNgay: soNgay,
    tong: { luotXem: tong.luotXem, khach: soKhach, khachMoi: dem(moi), phien: dem(phien),
      tbGiay: tbg(tong.giay, tong.luotXem), tongPhut: Math.round(tong.giay / 60),
      bamMua: tong.bamMua, donGui: tong.donGui, tyLe: soKhach ? Math.round(tong.bamMua / soKhach * 1000) / 10 : 0 },
    theoNgay: vals(theoNgay).sort(function (a, b) { return a.ngay < b.ngay ? -1 : 1; }).map(function (n) {
      return { ngay: n.ngay, xem: n.xem, khach: dem(n.kh), tbGiay: tbg(n.giay, n.xem), bamMua: n.bamMua, don: n.don }; }),
    trang: vals(trang).sort(function (a, b) { return b.xem - a.xem; }).slice(0, 20).map(function (t) {
      return { trang: t.trang, tieuDe: t.tieuDe, xem: t.xem, tbGiay: tbg(t.giay, t.xem), cuon: tbg(t.cuon, t.xem) }; }),
    nguon: vals(nguon).map(function (a) { return { nguon: a.nguon, xem: a.xem, khach: dem(a.kh), bamMua: a.bamMua }; })
      .sort(function (a, b) { return b.khach - a.khach; }),
    thietBi: vals(tb).map(function (b) { return { thietBi: b.thietBi, xem: b.xem, khach: dem(b.kh), tbGiay: tbg(b.giay, b.xem) }; })
      .sort(function (a, b) { return b.khach - a.khach; }),
    sanPham: vals(sp).sort(function (a, b) { return b.bam - a.bam; }).slice(0, 30),
    kenh: vals(kenh).map(function (a) { return { kenh: a.kenh, xem: a.xem, khach: dem(a.kh), phien: dem(a.ph), tbGiay: tbg(a.giay, a.xem), bamMua: a.bamMua, don: a.don }; })
      .sort(function (a, b) { return b.khach - a.khach || b.xem - a.xem; }),
    chienDich: vals(chienDich).map(function (a) { return { ma: a.ma, kenh: a.kenh, xem: a.xem, khach: dem(a.kh), tbGiay: tbg(a.giay, a.xem), bamMua: a.bamMua, don: a.don }; }),
    gio: gio
  };
  try { cache.put(ck, JSON.stringify(res), 60); } catch (e) {}
  return res;
}
