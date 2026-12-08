/**
 * EYEMEDI – Máy chủ bộ đếm truy cập web (Google Apps Script).
 * Nhận dữ liệu từ /thong-ke/dem.js và ghi vào Google Sheet.
 *
 * Cách cài (1 lần):
 *  1. Mở Sheet → Tiện ích mở rộng → Apps Script → xóa code cũ, dán toàn bộ file này → Lưu.
 *  2. Chạy hàm caiDat một lần (cấp quyền khi được hỏi) để tạo các tab.
 *  3. Triển khai → Tùy chọn triển khai mới → Ứng dụng web:
 *       Thực thi với tư cách: Tôi · Ai có quyền truy cập: Bất kỳ ai → Triển khai.
 *  4. Chép link .../exec dán vào biến API trong /thong-ke/dem.js.
 * Sửa code sau này: Triển khai → Quản lý → Chỉnh sửa → Phiên bản mới (giữ nguyên link).
 */
var SHEET_ID = '1XDX_WZl9ZLeNHF-VHzdvKf4cGizXmqGzOrTDpuWq2HA';
var TZ = 'Asia/Ho_Chi_Minh';

var TAB_NHAT_KY = 'NhatKy';
var TAB_NGAY = 'TheoNgay';
var TAB_TRANG = 'TheoTrang';
var TAB_NGUON = 'TheoNguon';

var COT_NHAT_KY = ['Thời gian', 'Ngày', 'Loại', 'Trang', 'Tiêu đề', 'Nguồn', 'Thiết bị', 'Giây', 'Chi tiết', 'Mã khách', 'Mã phiên'];
// Thứ tự cột của tab TheoNgay
var COT_NGAY = ['Ngày', 'Lượt xem', 'Khách', 'Khách mới', 'Phiên', 'Tổng phút xem', 'TB phút/phiên',
  'Thêm giỏ', 'Mở giỏ', 'Bấm gửi đơn', 'Đặt lịch', 'Gọi điện', 'Zalo', 'Messenger', 'Xem SP', 'Bấm đặt lịch (mở)'];
var COT_TRANG = ['Trang', 'Tiêu đề', 'Lượt xem', 'Tổng phút xem', 'TB phút/lượt', 'Thêm giỏ', 'Bấm gửi đơn', 'Gọi/Zalo/Messenger', 'Lần cuối'];
var COT_NGUON = ['Nguồn', 'Lượt xem', 'Phiên', 'Thêm giỏ', 'Bấm gửi đơn', 'Lần cuối'];

// Loại sự kiện → cột trong TheoNgay (tính từ 1)
var LOAI_COT_NGAY = { them_gio: 8, mo_gio: 9, dat_hang: 10, dat_lich: 11, goi_dien: 12, zalo: 13, messenger: 14, xem_sp: 15, mo_dat_lich: 16 };

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var base = d.base || {};
    var list = (d.su_kien || []).slice(0, 50);
    if (!list.length) return traVe_({ ok: true });
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      ghi_(base, list);
    } finally {
      lock.releaseLock();
    }
    return traVe_({ ok: true });
  } catch (err) {
    return traVe_({ ok: false, loi: String(err) });
  }
}

function doGet() {
  var sh = tab_(TAB_NGAY, COT_NGAY);
  var n = sh.getLastRow();
  var dong = n > 1 ? sh.getRange(n, 1, 1, COT_NGAY.length).getDisplayValues()[0] : [];
  var o = { ok: true, ban: '2026-12-08a' };
  COT_NGAY.forEach(function (c, i) { o[c] = dong[i] || ''; });
  return traVe_(o);
}

function caiDat() {
  tab_(TAB_NGAY, COT_NGAY);
  tab_(TAB_TRANG, COT_TRANG);
  tab_(TAB_NGUON, COT_NGUON);
  tab_(TAB_NHAT_KY, COT_NHAT_KY);
}

function ghi_(base, list) {
  var bayGio = new Date();
  var ngay = Utilities.formatDate(bayGio, TZ, 'yyyy-MM-dd');
  var trang = cat_(base.trang, 200) || '/';
  var tieuDe = cat_(base.tieude, 150);
  var nguon = cat_(base.nguon, 80) || 'khac';

  // Gộp số liệu của gói gửi lên
  var cong = {}; // cột TheoNgay -> số cộng thêm
  var xem = 0, giay = 0, themGio = 0, datHang = 0, lienHe = 0, phienMoi = 0;
  var rows = [];
  list.forEach(function (ev) {
    var loai = cat_(ev.loai, 30);
    var g = 0;
    if (loai === 'xem') {
      xem++;
      cong[2] = (cong[2] || 0) + 1;
      if (ev.khach_hom_nay) cong[3] = (cong[3] || 0) + 1;
      if (ev.khach_moi) cong[4] = (cong[4] || 0) + 1;
      if (ev.phien_moi) { cong[5] = (cong[5] || 0) + 1; phienMoi++; }
    } else if (loai === 'thoi_gian') {
      g = Math.max(0, Math.min(1800, Number(ev.giay) || 0));
      giay += g;
    } else if (LOAI_COT_NGAY[loai]) {
      var c = LOAI_COT_NGAY[loai];
      cong[c] = (cong[c] || 0) + 1;
      if (loai === 'them_gio') themGio++;
      if (loai === 'dat_hang') datHang++;
      if (loai === 'goi_dien' || loai === 'zalo' || loai === 'messenger') lienHe++;
    } else {
      return;
    }
    var t = Number(ev.t) ? new Date(Number(ev.t)) : bayGio;
    if (Math.abs(t - bayGio) > 864e5) t = bayGio;
    rows.push([t, ngay, loai, trang, tieuDe, nguon, cat_(base.thietbi, 20), g || '', cat_(ev.chi_tiet, 80),
      cat_(base.vid, 20), cat_(base.sid, 20)]);
  });
  if (!rows.length) return;
  if (giay) cong[6] = Math.round(giay / 60 * 100) / 100;

  // 1) Nhật ký chi tiết
  var nk = tab_(TAB_NHAT_KY, COT_NHAT_KY);
  nk.getRange(nk.getLastRow() + 1, 1, rows.length, COT_NHAT_KY.length).setValues(rows);

  // 2) Theo ngày
  var sh = tab_(TAB_NGAY, COT_NGAY);
  var r = timDong_(sh, ngay, true);
  if (!r) {
    r = sh.getLastRow() + 1;
    var moi = [ngay];
    for (var i = 2; i <= COT_NGAY.length; i++) moi.push(0);
    sh.getRange(r, 1, 1, COT_NGAY.length).setValues([moi]);
    sh.getRange(r, 1).setNumberFormat('@').setValue(ngay);
    sh.getRange(r, 7).setFormula('=IF(E' + r + '>0,ROUND(F' + r + '/E' + r + ',2),0)');
  }
  congDong_(sh, r, cong, COT_NGAY.length);

  // 3) Theo trang
  var st = tab_(TAB_TRANG, COT_TRANG);
  var rt = timDong_(st, trang, false);
  if (!rt) {
    rt = st.getLastRow() + 1;
    st.getRange(rt, 1, 1, COT_TRANG.length).setValues([[trang, tieuDe, 0, 0, '', 0, 0, 0, bayGio]]);
    st.getRange(rt, 5).setFormula('=IF(C' + rt + '>0,ROUND(D' + rt + '/C' + rt + ',2),0)');
  }
  var ct = {};
  if (xem) ct[3] = xem;
  if (giay) ct[4] = Math.round(giay / 60 * 100) / 100;
  if (themGio) ct[6] = themGio;
  if (datHang) ct[7] = datHang;
  if (lienHe) ct[8] = lienHe;
  congDong_(st, rt, ct, COT_TRANG.length);
  st.getRange(rt, 9).setValue(bayGio);
  if (tieuDe) st.getRange(rt, 2).setValue(tieuDe);

  // 4) Theo nguồn
  var sn = tab_(TAB_NGUON, COT_NGUON);
  var rn = timDong_(sn, nguon, false);
  if (!rn) {
    rn = sn.getLastRow() + 1;
    sn.getRange(rn, 1, 1, COT_NGUON.length).setValues([[nguon, 0, 0, 0, 0, bayGio]]);
  }
  var cn = {};
  if (xem) cn[2] = xem;
  if (phienMoi) cn[3] = phienMoi;
  if (themGio) cn[4] = themGio;
  if (datHang) cn[5] = datHang;
  congDong_(sn, rn, cn, COT_NGUON.length);
  sn.getRange(rn, 6).setValue(bayGio);
}

function congDong_(sh, r, cong, soCot) {
  var keys = Object.keys(cong);
  if (!keys.length) return;
  var rg = sh.getRange(r, 1, 1, soCot);
  var v = rg.getValues()[0];
  keys.forEach(function (k) {
    var i = Number(k) - 1;
    v[i] = Math.round(((Number(v[i]) || 0) + cong[k]) * 100) / 100;
  });
  keys.forEach(function (k) { sh.getRange(r, Number(k)).setValue(v[Number(k) - 1]); });
}

function timDong_(sh, khoa, tuCuoi) {
  var n = sh.getLastRow();
  if (n < 2) return 0;
  if (tuCuoi) {
    var cuoi = sh.getRange(n, 1).getDisplayValue();
    if (cuoi === khoa) return n;
  }
  var f = sh.getRange(2, 1, n - 1, 1).createTextFinder(khoa).matchEntireCell(true).findNext();
  return f ? f.getRow() : 0;
}

function tab_(ten, cot) {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(ten);
  if (!sh) {
    sh = ss.insertSheet(ten);
    sh.getRange(1, 1, 1, cot.length).setValues([cot]).setFontWeight('bold').setBackground('#e8f0fe');
    sh.setFrozenRows(1);
    if (ten === TAB_NGAY) sh.getRange('A:A').setNumberFormat('@');
  }
  return sh;
}

function cat_(s, n) { return String(s == null ? '' : s).replace(/^[=+\-@]/, "'$&").slice(0, n); }

function traVe_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
