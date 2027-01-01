/**
 * EYEMEDI – Máy chủ Cộng tác viên (CTV / KOL / KOC / Đại lý) chạy trên Google Apps Script.
 *
 * CÀI ĐẶT (làm 1 lần):
 *  1. Tạo 1 Google Sheet mới, đặt tên "EYEMEDI - Cong tac vien".
 *  2. Tiện ích mở rộng → Apps Script → xóa hết code mẫu, dán toàn bộ file này vào, bấm Lưu.
 *  3. Chọn hàm "caiDat" ở thanh trên → Chạy → cấp quyền (Sheet + Drive).
 *  4. Triển khai → Tác vụ triển khai mới → Loại: Ứng dụng web
 *       Thực thi dưới dạng: Tôi   |   Người có quyền truy cập: Bất kỳ ai
 *     → Triển khai → chép "URL ứng dụng web" (…/exec) dán vào ctv/config.js.
 *  5. Đăng ký 1 tài khoản tại eyemedi.vn/ctv/ bằng SĐT của anh, rồi trong Sheet tab "CTV"
 *     ghi TRUE vào cột is_admin và "active" vào cột status của dòng đó → tài khoản quản trị.
 *  6. Chọn hàm "capQuyenGuiMail" → Chạy → cấp quyền gửi email (dùng cho "Quên mật khẩu").
 *  Khi sửa code: Triển khai → Quản lý triển khai → Sửa (bút chì) → Phiên bản mới → Triển khai.
 */

var SITE = 'https://eyemedi.vn';
var CONTRACT_VERSION = 'HD-CTV-2026.3';
var DEALER_CONTRACT_VERSION = 'HD-DL-2026.1';   // hợp đồng Đại lý
var DEALER = 'Đại lý';
var DEALER_MODES = { mua_ban: 'Mua bán', ky_gui: 'Ký gửi' };   // hình thức hợp đồng đại lý
function isDealer_(u) { return u && u.kind === DEALER; }
function contractVersion_(u) { return isDealer_(u) ? DEALER_CONTRACT_VERSION : CONTRACT_VERSION; }
var SAMPLE_DISCOUNT = 0.5;          // đơn mẫu = 50% giá web
// Hoa hồng theo DOANH THU THÁNG (tổng giá trị đơn ĐÃ GIAO trong tháng của CTV).
// Bậc đạt được áp dụng cho TẤT CẢ đơn trong tháng đó. Mỗi bậc kéo dài tới ngưỡng bậc sau.
// from = doanh thu tối thiểu, above = true nghĩa là phải VƯỢT mức from.
var TIERS = [
  { from: 0,         rate: 10, label: 'Dưới 5.000.000đ' },
  { from: 5000000,   rate: 15, label: '5.000.000đ – dưới 10.000.000đ' },
  { from: 10000000,  rate: 20, label: '10.000.000đ – 30.000.000đ' },
  { from: 30000000,  rate: 25, label: 'Trên 30.000.000đ – 50.000.000đ', above: true },
  { from: 50000000,  rate: 30, label: 'Trên 50.000.000đ – 100.000.000đ', above: true },
  { from: 100000000, rate: 35, label: 'Trên 100.000.000đ', above: true }
];
var SESSION_DAYS = 30;

var SHEETS = {
  CTV: ['id', 'created_at', 'full_name', 'phone', 'email', 'kind', 'channels', 'ref_code', 'status',
        'commission_rate', 'bank_name', 'bank_account', 'bank_holder', 'admin_note', 'is_admin',
        'pw_salt', 'pw_hash', 'username'],
  HopDong: ['ctv_id', 'ref_code', 'signed_at', 'version', 'full_name', 'id_number', 'id_issued',
            'address', 'pdf_url', 'user_agent', 'dob', 'phone', 'email', 'shop_name', 'tax_code', 'shop_address', 'dealer_mode'],
  DonMau: ['id', 'created_at', 'ctv_id', 'ref_code', 'product_id', 'product_name', 'variant',
           'web_price', 'sample_price', 'receiver', 'phone', 'address', 'note', 'status'],
  Video: ['id', 'created_at', 'ctv_id', 'ref_code', 'url', 'note', 'status', 'admin_note'],
  DonHang: ['order_code', 'created_at', 'ref_code', 'ctv_id', 'customer_name', 'customer_phone',
            'items', 'total', 'commission_rate', 'commission', 'status', 'paid', 'paid_at', 'page', 'eligible'],
  PhienDangNhap: ['token', 'ctv_id', 'expires'],
  DatLaiMK: ['token_hash', 'ctv_id', 'expires', 'used_at'],
  ThongBao: ['id', 'created_at', 'to', 'title', 'body', 'url']
};
// CTV có link bán hàng ngay sau khi đăng ký. Hoa hồng chỉ mở khi video review được duyệt (trạng thái active).
// Đơn bán TRƯỚC khi mở hoa hồng: false = không tính hoa hồng; true = được tính lại khi video được duyệt.
var RETRO_COMMISSION = true;
var RESET_MINUTES = 60;             // link đặt lại mật khẩu có hiệu lực 60 phút

// Trạng thái CTV theo quy trình
// pending → approved → signed → sample_ordered → sample_received → video_submitted → active
var STATUSES = ['pending', 'approved', 'signed', 'sample_ordered', 'sample_received',
                'video_submitted', 'active', 'rejected', 'locked'];

/* ====================== CÀI ĐẶT ====================== */
function caiDat() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var head = SHEETS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@'); // giữ nguyên số 0 đầu SĐT
  });
  var s1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('Trang tính1');
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  folder_();
  Logger.log('Xong. Thư mục Drive lưu hợp đồng: ' + folder_().getUrl());
}

function folder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = DriveApp.createFolder('EYEMEDI - Hop dong CTV');
  props.setProperty('FOLDER_ID', f.getId());
  return f;
}

/* ====================== CỔNG API ====================== */
var POS_CODE_VERSION = '2027-01-01a';
function doGet(e) {
  if (e && e.parameter && e.parameter.kiemtra !== undefined) return json_(posDiag_(e.parameter.ten));
  return json_({ ok: true, service: 'eyemedi-ctv', version: CONTRACT_VERSION, pos: POS_CODE_VERSION });
}
// Chẩn đoán: mở <link Apps Script>?kiemtra=1&ten=<tên đăng nhập> trên trình duyệt
function posDiag_(ten) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), out = { ban_ma_pos: POS_CODE_VERSION };
  if (!ss) { out.loi = 'Apps Script này không gắn với Google Sheet nào'; return out; }
  out.bang_tinh = ss.getName(); out.ma_bang_tinh_cuoi = ss.getId().slice(-6);
  out.co_tab_NhanVien = !!ss.getSheetByName('NhanVien');
  out.co_khai_bao_admin = typeof POS_SEED_ADMINS !== 'undefined';
  if (ten) {
    var nv = out.co_tab_NhanVien ? posFindLogin_(ten) : null;
    out.tim_thay_tai_khoan = !!nv;
    if (nv) { out.trang_thai = nv.status; out.vai_tro = nv.role; out.co_mat_khau = !!(nv.pw_salt && nv.pw_hash); out.bi_vo_hieu_do_ctv = !!nv.ctv_id; }
    out.dang_tam_khoa = Number(CacheService.getScriptCache().get('p' + loginKey_(ten)) || 0) >= 8;
  }
  return out;
}
/** KIỂM TRA: chọn hàm kiemTraBanHang → Chạy, so Nhật ký với kết quả mở link ?kiemtra=1 */
function kiemTraBanHang() { Logger.log(JSON.stringify(posDiag_('eyemedi.group@gmail.com'), null, 1)); }

// Việc chỉ đọc hoặc tự khóa khi ghi: không giữ khóa chung, để không bắt máy bán hàng chờ
var POS_NOLOCK = { posNotices: 1, posMsgList: 1, posMsgSync: 1, posMsgSet: 1 };   // posMsgSet chỉ ghi vài ô của một dòng LeadMess
function doPost(e) {
  var req = {};
  try { req = JSON.parse((e.postData && e.postData.contents) || '{}'); } catch (x) {}
  var action = String(req.action || '');
  var fn = API[action];
  if (!fn) return json_({ ok: false, error: 'Yêu cầu không hợp lệ' });
  var lock = LockService.getScriptLock();
  try {
    if (!POS_NOLOCK[action]) lock.waitLock(20000);
    var data = fn(req);
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

var API = {
  /* ---------- Bước 1: đăng ký tự tạo tài khoản ---------- */
  register: function (r) {
    var phone = normPhone_(r.phone);
    if (!phone) throw new Error('Số điện thoại không hợp lệ');
    if (String(r.password || '').length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự');
    var name = clean_(r.full_name, 80);
    if (name.length < 2) throw new Error('Vui lòng nhập họ tên');
    var kind = ['CTV', 'KOL', 'KOC', DEALER].indexOf(r.kind) >= 0 ? r.kind : 'CTV';
    var channels = clean_(r.channels, 500);
    if (kind === DEALER) { if (channels.length < 8) throw new Error('Vui lòng nhập địa chỉ cửa hàng hoặc link kênh bán hàng'); }
    else if (!/[a-z0-9-]\.[a-z]{2,}|@\w/i.test(channels)) throw new Error('Vui lòng nhập link kênh bán hàng (TikTok, Facebook, Instagram…)');
    var t = table_('CTV');
    if (t.find('phone', phone)) throw new Error('Số điện thoại này đã đăng ký, vui lòng đăng nhập');
    var email = clean_(r.email, 120).toLowerCase();
    if (email && t.find('email', email)) throw new Error('Email này đã được dùng cho tài khoản khác');
    var code = String(r.ref_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (code.length < 4 || t.find('ref_code', code)) {
      do { code = 'EM' + Math.random().toString(36).slice(2, 7).toUpperCase(); } while (t.find('ref_code', code));
    }
    var salt = Utilities.getUuid();
    var row = {
      id: Utilities.getUuid(), created_at: now_(), full_name: name, phone: phone,
      email: email, kind: kind, channels: channels, ref_code: code,
      status: 'pending', commission_rate: '', is_admin: 'FALSE',
      pw_salt: salt, pw_hash: hash_(salt, r.password)
    };
    t.insert(row);
    notify_('admin', 'CTV mới đăng ký', name + ' – ' + phone + ' (' + kind + ')', '/ctv/admin.html');
    notify_(row.id, 'Chào mừng bạn đến với EYEMEDI', 'Hồ sơ đang chờ duyệt. Link bán hàng của bạn đã sẵn sàng, chia sẻ ngay nhé!', '/ctv/app.html');
    return { token: newSession_(row.id), me: publicMe_(row) };
  },

  login: function (r) {
    // chống dò mật khẩu: sai 8 lần trong 15 phút thì tạm khóa đăng nhập tài khoản đó 15 phút
    var cache = CacheService.getScriptCache(), key = loginKey_(r.phone);
    var fails = Number(cache.get(key) || 0);
    if (fails >= 8) throw new Error('Bạn nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút hoặc bấm "Quên mật khẩu"');
    var u = findLogin_(r.phone);
    if (!u || !pwOk_(u, r.password)) { cache.put(key, String(fails + 1), 900); throw new Error('Sai thông tin đăng nhập hoặc mật khẩu'); }
    cache.remove(key);
    if (u.status === 'locked') throw new Error('Tài khoản đã bị khóa, vui lòng liên hệ EYEMEDI');
    return { token: newSession_(u.id), me: publicMe_(u) };
  },

  logout: function (r) {
    var t = table_('PhienDangNhap');
    var s = t.find('token', String(r.token || ''));
    if (s) t.remove(s);
    CacheService.getScriptCache().remove('s_' + r.token);
    return true;
  },

  me: function (r) {
    var u = auth_(r);
    var out = { me: publicMe_(u) };
    out.contract = pick_(table_('HopDong').find('ctv_id', u.id), ['signed_at', 'version', 'pdf_url']);
    out.sample = table_('DonMau').find('ctv_id', u.id) || null;
    out.videos = table_('Video').filterBy('ctv_id', u.id);
    var orders = table_('DonHang').filterBy('ctv_id', u.id).map(function (o) {
      return {
        order_code: o.order_code, created_at: o.created_at, items: o.items, total: num_(o.total),
        commission_rate: num_(o.commission_rate), commission: num_(o.commission), status: o.status,
        paid: o.paid === 'TRUE', paid_at: o.paid_at, eligible: eligible_(o),
        customer_name: String(o.customer_name || '').slice(0, 1) + '***',
        customer_phone: '*******' + String(o.customer_phone || '').slice(-3)
      };
    }).reverse();
    out.orders = orders;
    out.month = monthSummary_(u);
    out.tiers = TIERS;
    out.retro = RETRO_COMMISSION;
    return out;
  },

  updateProfile: function (r) {
    var u = auth_(r);
    var t = table_('CTV');
    var em = clean_(r.email, 120).toLowerCase();
    emailTaken_(em, u.id);
    t.update(u, {
      email: em, channels: clean_(r.channels, 500),
      bank_name: clean_(r.bank_name, 80), bank_account: clean_(r.bank_account, 40),
      bank_holder: clean_(r.bank_holder, 80)
    });
    return true;
  },

  changePassword: function (r) {
    var u = auth_(r);
    if (hash_(u.pw_salt, r.old_password) !== u.pw_hash) throw new Error('Mật khẩu cũ không đúng');
    if (String(r.new_password || '').length < 6) throw new Error('Mật khẩu mới tối thiểu 6 ký tự');
    var salt = Utilities.getUuid();
    table_('CTV').update(u, { pw_salt: salt, pw_hash: hash_(salt, r.new_password) });
    notify_(u.id, 'Mật khẩu vừa được đổi', 'Nếu không phải bạn đổi, hãy liên hệ EYEMEDI ngay.', '/ctv/app.html');
    return true;
  },

  /* Quên mật khẩu: gửi link đặt lại tới email đã đăng ký. Luôn trả cùng 1 câu để không lộ tài khoản. */
  forgotPassword: function (r) {
    var DONE = 'Nếu tài khoản có email, link đặt lại mật khẩu đã được gửi tới email đó (hiệu lực ' + RESET_MINUTES +
      ' phút). Hãy kiểm tra cả thư mục Spam/Quảng cáo.';
    var u = findLogin_(r.phone);
    if (!u || u.status === 'locked') return { message: DONE };
    var email = String(u.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { message: DONE };
    var cache = CacheService.getScriptCache();
    if (cache.get('rs_' + u.id)) return { message: DONE };   // chống gửi liên tục: 2 phút / lần
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Hôm nay đã hết lượt gửi email, vui lòng nhắn Zalo EYEMEDI');
    var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    var t = resetTable_();
    t.all().forEach(function (x) { if (x.ctv_id === u.id && !x.used_at) t.update(x, { used_at: 'thay thế ' + now_() }); });
    t.insert({ token_hash: sha_(token), ctv_id: u.id, expires: Date.now() + RESET_MINUTES * 6e4, used_at: '' });
    var link = SITE + '/ctv/dat-lai-mat-khau.html#t=' + token;
    var name = esc_(u.full_name || u.username || 'bạn');
    MailApp.sendEmail({
      to: email, name: 'EYEMEDI Cộng tác viên',
      subject: 'Đặt lại mật khẩu tài khoản cộng tác viên EYEMEDI',
      body: 'Chào ' + (u.full_name || 'bạn') + ',\n\nBấm link sau để đặt mật khẩu mới (hiệu lực ' + RESET_MINUTES + ' phút):\n' + link +
        '\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.\nEYEMEDI',
      htmlBody: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:520px">' +
        '<p>Chào <b>' + name + '</b>,</p><p>EYEMEDI nhận được yêu cầu đặt lại mật khẩu tài khoản cộng tác viên của bạn.</p>' +
        '<p style="margin:22px 0"><a href="' + link + '" style="background:#0b5558;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Đặt mật khẩu mới</a></p>' +
        '<p style="color:#666;font-size:13px">Link có hiệu lực ' + RESET_MINUTES + ' phút và chỉ dùng được 1 lần. Nếu bạn không yêu cầu, hãy bỏ qua email này, mật khẩu cũ vẫn giữ nguyên.</p>' +
        '<p>EYEMEDI</p></div>'
    });
    cache.put('rs_' + u.id, '1', 120);
    return { message: DONE };
  },

  resetPassword: function (r) {
    var bad = 'Link đặt lại mật khẩu không đúng hoặc đã hết hạn, vui lòng bấm "Quên mật khẩu" để nhận link mới';
    var token = String(r.reset_token || '');
    if (token.length < 40) throw new Error(bad);
    if (String(r.password || '').length < 6) throw new Error('Mật khẩu mới tối thiểu 6 ký tự');
    var t = resetTable_(), x = t.find('token_hash', sha_(token));
    if (!x || x.used_at || Number(x.expires) < Date.now()) throw new Error(bad);
    var ct = table_('CTV'), u = ct.find('id', x.ctv_id);
    if (!u) throw new Error(bad);
    if (u.status === 'locked') throw new Error('Tài khoản đã bị khóa, vui lòng liên hệ EYEMEDI');
    var salt = Utilities.getUuid();
    ct.update(u, { pw_salt: salt, pw_hash: hash_(salt, r.password) });
    t.update(x, { used_at: now_() });
    // đăng xuất mọi thiết bị cũ
    var ss = table_('PhienDangNhap'), cache = CacheService.getScriptCache();
    ss.all().slice().reverse().forEach(function (s) { if (s.ctv_id === u.id) { cache.remove('s_' + s.token); ss.remove(s); } });
    notify_(u.id, 'Mật khẩu vừa được đặt lại', 'Bạn đã đặt lại mật khẩu qua email. Các thiết bị cũ đã được đăng xuất.', '/ctv/app.html');
    return { token: newSession_(u.id), me: publicMe_(u) };
  },

  /* ---------- Bước 2: hợp đồng online ---------- */
  contractPreview: function (r) {
    var u = auth_(r);
    return { version: contractVersion_(u), html: contractHtml_(u, {
      full_name: u.full_name, id_number: '……………', id_issued: '……………', address: '……………',
      mode: DEALER_MODES[r.mode] ? r.mode : '' }, null) };
  },

  signContract: function (r) {
    var u = auth_(r);
    if (u.status !== 'approved') throw new Error('Tài khoản chưa được duyệt hoặc đã ký hợp đồng');
    var info = {
      full_name: clean_(r.full_name, 80), id_number: clean_(r.id_number, 20),
      id_issued: clean_(r.id_issued, 120), address: clean_(r.address, 200),
      dob: clean_(r.dob, 10), phone: normPhone_(r.phone), email: clean_(r.email, 120),
      shop_name: clean_(r.shop_name, 120), tax_code: clean_(r.tax_code, 20), shop_address: clean_(r.shop_address, 200)
    };
    if (isDealer_(u)) {
      info.mode = DEALER_MODES[r.mode] ? r.mode : '';
      if (!info.mode) throw new Error('Vui lòng chọn hình thức hợp đồng: Mua bán hoặc Ký gửi');
      if (!info.shop_address) throw new Error('Vui lòng nhập địa chỉ cửa hàng / điểm bán');
    }
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(info.dob);
    if (!m) throw new Error('Vui lòng nhập ngày sinh');
    var age = (Date.now() - new Date(+m[1], +m[2] - 1, +m[3]).getTime()) / (365.25 * 864e5);
    if (!(age >= 18 && age < 100)) throw new Error('Người ký hợp đồng phải từ đủ 18 tuổi');
    info.dob = m[3] + '/' + m[2] + '/' + m[1];
    if (!info.phone) throw new Error('Số điện thoại không hợp lệ');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(info.email)) throw new Error('Email không hợp lệ');
    if (!/^\d{9,12}$/.test(info.id_number)) throw new Error('Số CCCD không hợp lệ');
    if (!info.full_name || !info.address) throw new Error('Vui lòng điền đủ thông tin');
    var sig = String(r.signature || '');
    if (sig.indexOf('data:image/png;base64,') !== 0 || sig.length < 2000) throw new Error('Vui lòng ký tên');
    if (sig.length > 400000) throw new Error('Chữ ký quá lớn');
    var bank = { bank_name: clean_(r.bank_name, 80), bank_account: clean_(r.bank_account, 40), bank_holder: clean_(r.bank_holder, 80) };
    if (!bank.bank_name || !/^\d{6,20}$/.test(bank.bank_account.replace(/\s/g, '')) || !bank.bank_holder) throw new Error('Vui lòng nhập đủ tài khoản ngân hàng nhận hoa hồng');
    info.email = info.email.toLowerCase();
    emailTaken_(info.email, u.id);
    bank.email = info.email;
    table_('CTV').update(u, bank);
    var signedAt = now_();
    var html = contractHtml_(u, info, { sig: sig, at: signedAt });
    var pdf = Utilities.newBlob(html, 'text/html', 'hd.html').getAs('application/pdf')
      .setName((isDealer_(u) ? (info.mode === 'ky_gui' ? 'Hop dong Dai ly ky gui - ' : 'Hop dong Dai ly mua ban - ') : 'Hop dong CTV - ') + u.ref_code + ' - ' + u.full_name + '.pdf');
    var file = folder_().createFile(pdf);
    folder_().createFile(Utilities.newBlob(Utilities.base64Decode(sig.split(',')[1]), 'image/png',
      'Chu ky - ' + u.ref_code + '.png'));
    table_('HopDong').insert({
      ctv_id: u.id, ref_code: u.ref_code, signed_at: signedAt, version: contractVersion_(u),
      full_name: info.full_name, id_number: info.id_number, id_issued: info.id_issued,
      address: info.address, pdf_url: file.getUrl(), user_agent: clean_(r.user_agent, 300),
      dob: info.dob, phone: info.phone, email: info.email,
      shop_name: info.shop_name, tax_code: info.tax_code, shop_address: info.shop_address,
      dealer_mode: info.mode ? DEALER_MODES[info.mode] : ''
    });
    if (isDealer_(u)) {
      // Đại lý: không qua bước đặt mẫu / video, ký xong là hoạt động
      table_('CTV').update(u, { status: 'active' });
      openCommission_(u.id);
      notify_(u.id, 'Đã ký hợp đồng đại lý', 'Chào mừng đại lý mới của EYEMEDI. Liên hệ Zalo 0869 222 638 để đặt hàng hoặc ký gửi.', '/ctv/app.html');
    } else {
      table_('CTV').update(u, { status: 'signed' });
      notify_(u.id, 'Đã ký hợp đồng', 'Bước tiếp theo: chọn 1 sản phẩm mẫu giảm 50%.', '/ctv/app.html');
    }
    notify_('admin', u.full_name + ' đã ký hợp đồng', 'Mã CTV ' + u.ref_code, '/ctv/admin.html');
    return true;
  },

  /* ---------- Bước 3: đặt hàng mẫu -50% (1 lần) ---------- */
  products: function () { return catalog_(); },

  placeSample: function (r) {
    var u = auth_(r);
    if (isDealer_(u)) throw new Error('Đại lý đặt hàng theo hợp đồng mua bán / ký gửi, vui lòng liên hệ EYEMEDI');
    if (u.status !== 'signed') throw new Error('Chỉ đặt hàng mẫu được sau khi ký hợp đồng');
    var t = table_('DonMau');
    if (t.find('ctv_id', u.id)) throw new Error('Bạn đã dùng quyền đặt hàng mẫu (chỉ 1 lần)');
    var p = catalog_().filter(function (x) { return x.id === r.product_id; })[0];
    if (!p) throw new Error('Không tìm thấy sản phẩm');
    var price = p.price, variant = '';
    if (r.variant) {
      var v = (p.variants || []).filter(function (x) { return x.name === r.variant; })[0];
      if (v) { variant = v.name; if (v.price > 0) price = v.price; }
    }
    if (!(price > 0)) throw new Error('Sản phẩm chưa có giá, vui lòng chọn sản phẩm khác');
    var phone = normPhone_(r.phone);
    if (!phone) throw new Error('SĐT nhận hàng không hợp lệ');
    var addr = clean_(r.address, 300);
    if (addr.length < 10) throw new Error('Vui lòng nhập địa chỉ nhận hàng đầy đủ');
    var row = {
      id: 'MAU' + Date.now().toString(36).toUpperCase(), created_at: now_(), ctv_id: u.id,
      ref_code: u.ref_code, product_id: p.id, product_name: p.name + (p.code ? ' (' + p.code + ')' : ''),
      variant: variant, web_price: price, sample_price: Math.round(price * SAMPLE_DISCOUNT),
      receiver: clean_(r.receiver, 80) || u.full_name, phone: phone, address: addr,
      note: clean_(r.note, 300), status: 'new'
    };
    t.insert(row);
    table_('CTV').update(u, { status: 'sample_ordered' });
    mailSample_(u, row);
    notify_('admin', 'Đơn mẫu mới – ' + u.full_name, row.product_name + ' · ' + fmt_(row.sample_price), '/ctv/admin.html');
    notify_(u.id, 'EYEMEDI đã nhận đơn mẫu', row.product_name + ' · ' + fmt_(row.sample_price) + '. EYEMEDI sẽ liên hệ giao hàng.', '/ctv/app.html');
    return row;
  },

  /* ---------- Bước 4: gửi video ---------- */
  submitVideo: function (r) {
    var u = auth_(r);
    if (u.status !== 'sample_received') throw new Error('Chỉ gửi video sau khi đã nhận sản phẩm mẫu');
    var url = clean_(r.url, 500);
    if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('Link video không hợp lệ');
    table_('Video').insert({
      id: 'VID' + Date.now().toString(36).toUpperCase(), created_at: now_(), ctv_id: u.id,
      ref_code: u.ref_code, url: url, note: clean_(r.note, 300), status: 'pending'
    });
    table_('CTV').update(u, { status: 'video_submitted' });
    notify_('admin', 'Video mới chờ duyệt', u.full_name + ' (' + u.ref_code + ')', '/ctv/admin.html');
    notify_(u.id, 'Đã gửi video', 'EYEMEDI sẽ duyệt trong 1–2 ngày làm việc.', '/ctv/app.html');
    return true;
  },

  /* ---------- Ghi nhận đơn từ eyemedi.vn (khách không đăng nhập) ---------- */
  recordOrder: function (r) {
    var code = String(r.order_code || '');
    if (!/^EM[A-Z0-9]{4,12}$/.test(code)) return false;
    // giới hạn ghi nhận đơn: tối đa 30 đơn / giờ cho mỗi mã CTV (chống gửi đơn giả hàng loạt)
    var rc = CacheService.getScriptCache(), rk = 'ro_' + String(r.ref || '').toUpperCase().slice(0, 12), n = Number(rc.get(rk) || 0);
    if (n >= 30) return false;
    rc.put(rk, String(n + 1), 3600);
    var u = table_('CTV').find('ref_code', String(r.ref || '').toUpperCase());
    if (!u || u.status === 'rejected' || u.status === 'locked') return false;
    return insertOrder_(u, code, r, now_());
  },

  /* Quản trị thêm tay đơn khách đặt qua link CTV nhưng chưa được ghi nhận (lấy từ Sheet đơn hàng, cột "Mã CTV"). */
  adminAddOrder: function (r) {
    admin_(r);
    var u = table_('CTV').find('ref_code', String(r.ref || '').trim().toUpperCase());
    if (!u) throw new Error('Không tìm thấy CTV có mã ' + String(r.ref || ''));
    var code = String(r.order_code || '').trim().toUpperCase() || ('EMTAY' + Date.now().toString(36).toUpperCase().slice(-6));
    if (!/^EM[A-Z0-9]{4,14}$/.test(code)) throw new Error('Mã đơn phải bắt đầu bằng EM, VD: EMLX3K9P2A');
    if (!(num_(r.total) > 0)) throw new Error('Nhập giá trị đơn');
    var d = String(r.date || '').trim(), at = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d + ' 12:00:00' : now_();
    if (!insertOrder_(u, code, r, at)) throw new Error('Mã đơn ' + code + ' đã có trong danh sách');
    return true;
  },

  /* ====================== QUẢN TRỊ ====================== */
  /* Thông báo của tài khoản đang đăng nhập (admin nhận thêm thông báo quản trị). */
  notifications: function (r) {
    var u = auth_(r), isAdmin = u.is_admin === 'TRUE' || u.is_admin === 'true';
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('ThongBao');
    if (!sh || sh.getLastRow() < 2) return { items: [], push: !!pushCfg_().app };
    var n = Math.min(3000, sh.getLastRow() - 1), start = sh.getLastRow() - n + 1;
    var vals = sh.getRange(start, 1, n, 6).getValues(), out = [];
    for (var i = vals.length - 1; i >= 0 && out.length < 60; i--) {
      var to = String(vals[i][2]);
      if (to === u.id || (isAdmin && to === 'admin'))
        out.push({ id: String(vals[i][0]), t: String(vals[i][1]), title: String(vals[i][3]), body: String(vals[i][4]), url: String(vals[i][5]), admin: to === 'admin' });
    }
    return { items: out, push: !!pushCfg_().app };
  },

  adminData: function (r) {
    admin_(r);
    var ctv = table_('CTV').all().map(function (u) {
      var o = {}; Object.keys(u).forEach(function (k) { if (k !== 'pw_salt' && k !== 'pw_hash' && k[0] !== '_') o[k] = u[k]; });
      return o;
    });
    return {
      ctv: ctv,
      contracts: table_('HopDong').all().map(strip_),
      samples: table_('DonMau').all().map(strip_),
      videos: table_('Video').all().map(strip_),
      orders: table_('DonHang').all().map(strip_)
    };
  },

  adminSetCtv: function (r) {
    var me = admin_(r);
    var t = table_('CTV');
    var u = t.find('id', r.id);
    if (!u) throw new Error('Không tìm thấy CTV');
    var ch = {};
    if (r.status) { if (STATUSES.indexOf(r.status) < 0) throw new Error('Trạng thái sai'); ch.status = r.status; }
    // Không cho khóa / từ chối chính mình hoặc tài khoản Admin (tránh tự khóa mất quyền vào trang Quản trị)
    if (ch.status && ch.status !== 'active' && (u.id === me.id || u.is_admin === 'TRUE' || u.is_admin === 'true'))
      throw new Error('Không thể khóa hoặc đổi trạng thái tài khoản Admin');
    if (r.commission_rate !== undefined) ch.commission_rate = String(r.commission_rate).trim() === '' ? '' : num_(r.commission_rate);
    if (r.admin_note !== undefined) ch.admin_note = clean_(r.admin_note, 500);
    if (r.kind) { if (['CTV', 'KOL', 'KOC', DEALER].indexOf(r.kind) < 0) throw new Error('Loại tài khoản sai'); ch.kind = r.kind; }
    if (r.new_password) {
      if (String(r.new_password).length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự');
      ch.pw_salt = Utilities.getUuid(); ch.pw_hash = hash_(ch.pw_salt, r.new_password);
    }
    var wasActive = u.status === 'active', oldStatus = u.status, oldRate = String(u.commission_rate);
    t.update(u, ch);
    if (ch.status === 'active' && !wasActive) openCommission_(u.id);
    if (ch.commission_rate !== undefined) recalc_(u.id, month_(now_()));
    var MSG = {
      approved: ['Hồ sơ đã được duyệt', 'Mời bạn ký hợp đồng cộng tác online để tiếp tục.'],
      rejected: ['Hồ sơ chưa được duyệt', ch.admin_note || u.admin_note || 'Vui lòng liên hệ EYEMEDI để biết thêm.'],
      locked: ['Tài khoản đã bị khóa', ch.admin_note || u.admin_note || 'Vui lòng liên hệ EYEMEDI.'],
      active: ['Tài khoản đang hoạt động', 'Hoa hồng của bạn đã được mở.']
    };
    if (ch.status && ch.status !== oldStatus && MSG[ch.status]) notify_(u.id, MSG[ch.status][0], MSG[ch.status][1], '/ctv/app.html');
    if (ch.pw_hash) notify_(u.id, 'EYEMEDI đã cấp lại mật khẩu', 'Hãy đăng nhập bằng mật khẩu mới và đổi lại mật khẩu của riêng bạn.', '/ctv/app.html');
    if (ch.commission_rate !== undefined && String(ch.commission_rate) !== oldRate)
      notify_(u.id, 'Cập nhật % hoa hồng', ch.commission_rate === '' ? 'Bạn hưởng hoa hồng theo bậc doanh thu tháng.' : 'Bạn được hưởng mức cố định ' + ch.commission_rate + '%.', '/ctv/app.html');
    return true;
  },

  adminSampleStatus: function (r) {
    admin_(r);
    var t = table_('DonMau');
    var s = t.find('id', r.id);
    if (!s) throw new Error('Không tìm thấy đơn mẫu');
    var SM = { confirmed: ['Đơn mẫu đã được xác nhận', 'EYEMEDI đang chuẩn bị hàng cho bạn.'],
      shipping: ['Đơn mẫu đang được giao', 'Bạn chú ý điện thoại để nhận hàng nhé.'],
      delivered: ['Đã nhận hàng mẫu', 'Hãy quay video review và gửi link trong ' + VIDEO_DAYS + ' ngày để mở hoa hồng.'],
      cancelled: ['Đơn mẫu đã hủy', 'Vui lòng liên hệ EYEMEDI nếu cần hỗ trợ.'] };
    if (r.status !== s.status && SM[r.status]) notify_(s.ctv_id, SM[r.status][0], s.product_name + '. ' + SM[r.status][1], '/ctv/app.html');
    t.update(s, { status: r.status });
    if (r.status === 'delivered') {
      var c = table_('CTV'); var u = c.find('id', s.ctv_id);
      if (u && u.status === 'sample_ordered') c.update(u, { status: 'sample_received' });
    }
    return true;
  },

  adminReviewVideo: function (r) {
    admin_(r);
    var t = table_('Video');
    var v = t.find('id', r.id);
    if (!v) throw new Error('Không tìm thấy video');
    t.update(v, { status: r.ok ? 'approved' : 'rejected', admin_note: clean_(r.note, 300) });
    var c = table_('CTV'); var u = c.find('id', v.ctv_id);
    if (u && u.status === 'video_submitted') { c.update(u, { status: r.ok ? 'active' : 'sample_received' }); if (r.ok) openCommission_(u.id); }
    notify_(v.ctv_id, r.ok ? 'Video đạt – đã mở hoa hồng!' : 'Video chưa đạt', r.ok ? 'Chúc mừng bạn, từ giờ mọi đơn giao thành công đều được tính hoa hồng.' : (clean_(r.note, 300) || 'Vui lòng quay lại và gửi video mới.'), '/ctv/app.html');
    return true;
  },

  adminOrder: function (r) {
    admin_(r);
    var t = table_('DonHang');
    var o = t.find('order_code', r.order_code);
    if (!o) throw new Error('Không tìm thấy đơn');
    var ch = {};
    if (r.status) ch.status = r.status;
    if (r.total !== undefined && r.total !== '') {
      ch.total = Math.round(num_(r.total));
    }
    if (r.paid !== undefined) { ch.paid = r.paid ? 'TRUE' : 'FALSE'; ch.paid_at = r.paid ? now_() : ''; }
    var before = { status: o.status, paid: o.paid };
    t.update(o, ch);
    recalc_(o.ctv_id, month_(o.created_at));
    var o2 = table_('DonHang').find('order_code', o.order_code) || o;
    var OS = { confirmed: 'đã được xác nhận', delivered: 'đã giao thành công', cancelled: 'đã bị hủy', returned: 'bị hoàn trả' };
    if (ch.status && ch.status !== before.status && OS[ch.status])
      notify_(o.ctv_id, 'Đơn ' + o.order_code + ' ' + OS[ch.status], ch.status === 'delivered' ?
        (eligible_(o2) ? 'Hoa hồng: ' + fmt_(o2.commission) + ' (' + o2.commission_rate + '%).' : 'Hoa hồng được mở sau khi video review được duyệt.') :
        'Giá trị đơn ' + fmt_(o2.total) + '.', '/ctv/app.html');
    if (ch.paid === 'TRUE' && before.paid !== 'TRUE')
      notify_(o.ctv_id, 'EYEMEDI đã thanh toán hoa hồng', 'Đơn ' + o.order_code + ': ' + fmt_(o2.commission) + '.', '/ctv/app.html');
    return true;
  }
};

/* ====================== HỢP ĐỒNG ====================== */
// Thông tin pháp lý Bên A – Giám đốc điền đúng theo Giấy chứng nhận đăng ký kinh doanh.
// Ô để trống sẽ in "…………" trên hợp đồng.
var BEN_A = {
  ten: 'HỘ KINH DOANH EYEMEDI',       // tên đúng theo giấy chứng nhận đăng ký
  mst: '035193007533',                // mã số thuế
  dia_chi: '63C Lạc Long Quân, Phường Hòa Bình, TP. Hồ Chí Minh',
  dai_dien: 'Trần Thị Huế',
  chuc_vu: 'Chủ hộ kinh doanh',
  dien_thoai: '0967 190 005'
};
var VIDEO_DAYS = 15;                  // số ngày phải gửi video sau khi nhận mẫu

/** Điều khoản quyền sử dụng hình ảnh, video (dùng chung cho hợp đồng CTV/KOC/KOL và Đại lý). */
function imageClause_(so, nguon, doiUng) {
  return '<p><b>' + so + '. Quyền sử dụng hình ảnh, video.</b> Bên B đồng ý để Bên A <b>sử dụng hình ảnh, video, giọng nói, bài viết</b> có Bên B xuất hiện hoặc do Bên B thực hiện khi sử dụng, review, giới thiệu sản phẩm của Bên A (gồm ' + nguon + ') để <b>đăng tải trên website, fanpage, kênh mạng xã hội, sàn thương mại điện tử của Bên A và chạy quảng cáo</b> (Facebook, Instagram, TikTok, Google, YouTube, Zalo…) nhằm giới thiệu và bán sản phẩm. ' +
    'Quyền sử dụng là <b>miễn phí</b> (đã bao gồm trong ' + doiUng + '), không giới hạn số lần, lãnh thổ, có hiệu lực trong thời hạn hợp đồng và <b>24 tháng sau khi hợp đồng chấm dứt</b>; nội dung đã đăng trước thời điểm đó được tiếp tục lưu giữ trên các kênh của Bên A. ' +
    'Bên A được biên tập (cắt ghép, thêm chữ, phụ đề, nhạc, logo, thông tin giá, khuyến mãi) nhưng không làm sai lệch nội dung, không xúc phạm danh dự, uy tín của Bên B, không dùng cho sản phẩm không phải của Bên A và không chuyển giao cho bên thứ ba ngoài mục đích quảng cáo của Bên A. ' +
    'Bên B bảo đảm có đủ quyền đối với nội dung đã cung cấp (kể cả nhạc, hình ảnh người khác xuất hiện trong video) và không yêu cầu thù lao, gỡ bỏ trong thời gian nêu trên. Điều khoản này là sự đồng ý của Bên B về việc sử dụng hình ảnh theo Điều 32 Bộ luật Dân sự và về việc xử lý dữ liệu cá nhân (hình ảnh, giọng nói) cho mục đích nêu trên.</p>';
}

function contractHtml_(u, info, signed) {
  if (isDealer_(u)) return dealerContractHtml_(u, info, signed);
  var e = function (s) { var v = String(s == null ? '' : s).trim(); return v ? esc_(v) : '…………'; };
  var d = signed ? signed.at : now_();
  var ngay = 'ngày ' + d.slice(8, 10) + ' tháng ' + d.slice(5, 7) + ' năm ' + d.slice(0, 4);
  var f = fixedRate_(u);
  var hh = f !== null ? 'tỷ lệ cố định <b>' + f + '%</b>' :
    'tỷ lệ theo doanh thu tháng (tổng giá trị đơn đã giao trong tháng): ' +
    TIERS.map(function (t) { return t.label.replace(/\.000\.000đ/g, ' triệu').replace(/đ$/, '') + ': <b>' + t.rate + '%</b>'; }).join('; ') +
    '. Tỷ lệ của bậc đạt được áp dụng cho toàn bộ đơn đã giao trong tháng đó';
  var A = BEN_A;
  return '<html><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:11mm 14mm}' +
    'body{font-family:"Times New Roman",Times,serif;font-size:11pt;line-height:1.33;margin:0;color:#000}' +
    'p{margin:0 0 3pt;text-align:justify}.c{text-align:center}h1{font-size:13pt;text-align:center;margin:5pt 0 1pt}' +
    'table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:0}b.d{display:inline}' +
    '</style></head><body>' +
    '<p class="c"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập – Tự do – Hạnh phúc</b></p>' +
    '<h1>HỢP ĐỒNG CỘNG TÁC VIÊN BÁN HÀNG</h1>' +
    '<p class="c">Số: ' + e(CONTRACT_VERSION + '/' + u.ref_code) + '</p>' +
    '<p><i>Căn cứ Bộ luật Dân sự 2015, Luật Thương mại 2005, Luật Giao dịch điện tử 2023 và nhu cầu của hai bên. Hôm nay, ' + ngay + ', chúng tôi gồm:</i></p>' +
    '<p><b>BÊN A: ' + e(A.ten) + '</b> – MST: ' + e(A.mst) + ' – Địa chỉ: ' + e(A.dia_chi) +
    '<br>Đại diện: ' + e(A.dai_dien) + ' – Chức vụ: ' + e(A.chuc_vu) + ' – Điện thoại: ' + e(A.dien_thoai) + '</p>' +
    '<p><b>BÊN B (' + e(u.kind) + '): ' + e(info.full_name) + '</b> – Ngày sinh: ' + e(info.dob) + ' – CCCD số: ' + e(info.id_number) + ', cấp ngày/nơi cấp: ' + e(info.id_issued) +
    '<br>Địa chỉ: ' + e(info.address) + ' – Điện thoại: ' + e(info.phone || u.phone) + ' – Email: ' + e(info.email) + ' – Mã CTV: <b>' + e(u.ref_code) + '</b>' +
    '<br>Tài khoản nhận hoa hồng: ' + e(u.bank_account) + ' – Ngân hàng: ' + e(u.bank_name) + ' – Chủ TK: ' + e(u.bank_holder) + '</p>' +
    '<p><b>Điều 1. Nội dung.</b> Bên B giới thiệu, quảng bá sản phẩm của Bên A đến khách hàng bằng đường link/mã CTV riêng; khách đặt hàng và thanh toán trực tiếp với Bên A. Bên B tự chủ thời gian, phương tiện làm việc. Hợp đồng này là hợp đồng dịch vụ, <b>không phải hợp đồng lao động</b>; Bên A không đóng bảo hiểm xã hội cho Bên B.</p>' +
    '<p><b>Điều 2. Sản phẩm mẫu và điều kiện kích hoạt.</b> Sau khi ký, Bên B được mua <b>01 lần duy nhất</b> 01 sản phẩm mẫu bằng 50% giá niêm yết trên eyemedi.vn. Trong ' + VIDEO_DAYS + ' ngày kể từ khi nhận hàng, Bên B đăng video trải nghiệm sản phẩm trên kênh của mình và gửi link cho Bên A. Quyền hưởng hoa hồng chỉ phát sinh sau khi Bên A duyệt video' + (RETRO_COMMISSION ? ' (khi đó các đơn đã giao trước đó, chưa thanh toán, cũng được tính hoa hồng). ' : '; đơn hàng phát sinh trước thời điểm duyệt video không được tính hoa hồng.') + '</p>' +
    '<p><b>Điều 3. Hoa hồng và thanh toán.</b> Hoa hồng tính trên giá trị thực thu (sau giảm giá, không gồm phí vận chuyển) của đơn hàng phát sinh từ link/mã của Bên B và <b>đã giao thành công</b>; đơn hủy, hoàn trả không tính. Mức hoa hồng: ' + hh + '. Hai bên đối soát trên trang CTV trước ngày 10 hằng tháng; Bên A chuyển khoản hoa hồng tháng trước vào tài khoản nêu trên trước ngày 15.</p>' +
    '<p><b>Điều 4. Thuế.</b> Hoa hồng là thu nhập của Bên B. <b>Bên B tự kê khai và nộp thuế thu nhập cá nhân (và các khoản thuế khác nếu có) theo đúng quy định của pháp luật</b>, tự chịu trách nhiệm về nghĩa vụ thuế của mình. Trường hợp pháp luật bắt buộc Bên A khấu trừ thuế tại nguồn, Bên A sẽ khấu trừ trước khi chi trả và cấp chứng từ khấu trừ thuế cho Bên B; Bên B cung cấp mã số thuế cá nhân khi Bên A yêu cầu.</p>' +
    imageClause_('Điều 5', 'video gửi duyệt và mọi nội dung đăng trên kênh của Bên B', 'ưu đãi sản phẩm mẫu và hoa hồng') +
    '<p><b>Điều 6. Trách nhiệm Bên B.</b> Cung cấp thông tin trung thực theo tài liệu Bên A công bố; không quảng cáo sai sự thật, không tự hứa giá, khuyến mãi hay công dụng chữa bệnh; tuân thủ Luật Quảng cáo và quy định ghi rõ nội dung quảng cáo trên mạng xã hội; không spam, không gian lận, không tự đặt hàng qua mã của mình để hưởng hoa hồng; bảo mật thông tin khách hàng; giữ uy tín thương hiệu EYEMEDI.</p>' +
    '<p><b>Điều 7. Trách nhiệm Bên A.</b> Cung cấp thông tin, hình ảnh sản phẩm; chịu trách nhiệm về chất lượng, giao hàng, bảo hành và chăm sóc khách hàng; cập nhật đơn hàng, hoa hồng minh bạch trên trang CTV; chi trả hoa hồng đúng hạn.</p>' +
    '<p><b>Điều 8. Chấm dứt.</b> Mỗi bên được đơn phương chấm dứt hợp đồng bằng thông báo trước 07 ngày; hoa hồng của đơn đã giao trước ngày chấm dứt vẫn được thanh toán. Nếu Bên B vi phạm Điều 5 hoặc Điều 6, Bên A được chấm dứt ngay, khóa tài khoản và không chi trả hoa hồng cho các đơn vi phạm.</p>' +
    '<p><b>Điều 9. Hiệu lực.</b> Hợp đồng được giao kết bằng phương tiện điện tử, có giá trị pháp lý như bản giấy, hiệu lực 12 tháng kể từ ngày ký và tự động gia hạn nếu không bên nào có ý kiến khác. Tranh chấp được thương lượng; nếu không thành, đưa ra Tòa án có thẩm quyền nơi Bên A đăng ký kinh doanh. Mỗi bên lưu 01 bản điện tử.</p>' +
    '<table style="margin-top:6pt"><tr><td class="c" style="width:50%"><b>ĐẠI DIỆN BÊN A</b><br><i style="font-size:9pt">' + (signed ? 'Đã chấp thuận điện tử lúc ' + esc_(signed.at) : '') + '</i><br><br>' + e(A.dai_dien) + '</td>' +
    '<td class="c"><b>BÊN B</b><br>' + (signed ? '<img src="' + signed.sig + '" style="height:56px"><br>' : '<br><br>') + e(info.full_name) +
    (signed ? '<br><i style="font-size:9pt">Ký điện tử lúc ' + esc_(signed.at) + '</i>' : '') + '</td></tr></table>' +
    '</body></html>';
}

/** Hợp đồng ĐẠI LÝ (khung). Từng lần mua / ký gửi lập hợp đồng riêng tại /ctv/hop-dong-hang-hoa.html */
function dealerContractHtml_(u, info, signed) {
  var e = function (s) { var v = String(s == null ? '' : s).trim(); return v ? esc_(v) : '…………'; };
  var d = signed ? signed.at : now_();
  var ngay = 'ngày ' + d.slice(8, 10) + ' tháng ' + d.slice(5, 7) + ' năm ' + d.slice(0, 4);
  var f = fixedRate_(u);
  var hh = f !== null ? 'tỷ lệ cố định <b>' + f + '%</b>' :
    'tỷ lệ theo doanh thu tháng: ' + TIERS.map(function (t) { return t.label.replace(/\.000\.000đ/g, ' triệu').replace(/đ$/, '') + ': ' + t.rate + '%'; }).join('; ');
  var A = BEN_A, P = function (t) { return '<p>' + t + '</p>'; };
  var kg = info.mode === 'ky_gui', mb = info.mode === 'mua_ban';
  var tieuDe = kg ? 'HỢP ĐỒNG ĐẠI LÝ KÝ GỬI HÀNG HÓA' : mb ? 'HỢP ĐỒNG ĐẠI LÝ MUA BÁN HÀNG HÓA' : 'HỢP ĐỒNG ĐẠI LÝ';
  var hinhThuc = kg ?
    '<b>Điều 2. Hình thức: KÝ GỬI.</b> Bên A giao hàng cho Bên B bán theo hình thức <b>ký gửi</b>: <b>hàng hóa luôn thuộc quyền sở hữu của Bên A</b> cho đến khi Bên B bán và thanh toán đủ tiền; Bên B không được cầm cố, thế chấp, cho mượn hoặc giao cho bên thứ ba ký gửi lại. Mỗi lần giao hàng, hai bên lập <b>Hợp đồng ký gửi hàng hóa</b> kèm danh sách sản phẩm do Bên B tự chọn (số lượng, giá ký gửi, giá bán lẻ), là bộ phận không tách rời của Hợp đồng này. Bên B bán lẻ đúng giá niêm yết; phần chênh lệch giữa giá bán lẻ và giá ký gửi là thù lao của Bên B. Thời hạn mỗi đợt ký gửi tối đa 90 ngày, hết hạn Bên B trả lại hàng chưa bán còn nguyên tem, hộp; hàng không trả được tính như đã bán. Bên A được thu hồi hàng bất kỳ lúc nào, báo trước 03 ngày, và được kiểm kê đột xuất; hàng thiếu được coi là đã bán.' :
    mb ? '<b>Điều 2. Hình thức: MUA BÁN.</b> Bên B <b>mua đứt, bán đoạn</b> hàng của Bên A và tự bán lại cho khách. Mỗi lần lấy hàng, hai bên lập <b>Hợp đồng mua bán hàng hóa</b> (hoặc đơn đặt hàng được Bên A xác nhận qua Zalo, email) kèm danh sách sản phẩm do Bên B tự chọn, là bộ phận không tách rời của Hợp đồng này. Quyền sở hữu hàng hóa chuyển cho Bên B khi Bên B thanh toán đủ; rủi ro chuyển cho Bên B khi hàng được giao cho Bên B hoặc đơn vị vận chuyển. Bên A <b>không nhận trả lại hàng không lỗi</b>, kể cả hàng chậm bán.' :
    '<b>Điều 2. Hình thức.</b> (Bên B chọn hình thức Mua bán hoặc Ký gửi ở bước ký hợp đồng.)';
  var thanhToan = kg ?
    '<b>Điều 5. Ký quỹ, đối soát, thanh toán.</b> Trước khi nhận hàng, Bên B nộp ký quỹ tối thiểu <b>30% giá trị hàng ký gửi</b> (hoặc mức ghi tại từng hợp đồng ký gửi); ký quỹ không tính lãi, được hoàn trả trong 07 ngày sau khi thanh lý. Vào <b>ngày 05 hằng tháng</b> (hoặc kỳ ghi tại hợp đồng ký gửi), Bên B báo cáo hàng đã bán, hàng tồn và thanh toán toàn bộ tiền hàng đã bán theo giá ký gửi chậm nhất 03 ngày sau ngày đối soát. Hàng mất mát, hư hỏng kể từ khi Bên B nhận, Bên B bồi thường theo giá ký gửi. Chậm thanh toán chịu lãi <b>0,05%/ngày</b>; Bên A được cấn trừ ký quỹ, hoa hồng chưa chi trả, tạm ngưng giao hàng và thu hồi toàn bộ hàng ký gửi.' :
    '<b>Điều 5. Thanh toán.</b> Bên B thanh toán <b>100% giá trị đơn hàng trước khi Bên A giao hàng</b>, trừ khi hợp đồng mua bán từng lần cho phép đặt cọc hoặc trả sau. Thanh toán bằng chuyển khoản vào tài khoản do Bên A chỉ định. Chậm thanh toán chịu lãi <b>0,05%/ngày</b> trên số tiền chậm trả; Bên A được tạm ngưng giao hàng và cấn trừ vào hoa hồng chưa chi trả của Bên B cho đến khi Bên B thanh toán đủ.';
  return '<html><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:11mm 14mm}' +
    'body{font-family:"Times New Roman",Times,serif;font-size:10.5pt;line-height:1.3;margin:0;color:#000}' +
    'p{margin:0 0 3pt;text-align:justify}.c{text-align:center}h1{font-size:13pt;text-align:center;margin:5pt 0 1pt}' +
    'table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:0}' +
    '</style></head><body>' +
    '<p class="c"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập – Tự do – Hạnh phúc</b></p>' +
    '<h1>' + tieuDe + '</h1>' +
    '<p class="c">Số: ' + e(DEALER_CONTRACT_VERSION + '/' + u.ref_code) + '</p>' +
    '<p><i>Căn cứ Bộ luật Dân sự 2015, Luật Thương mại 2005 (Mục 4 Chương V về đại lý thương mại), Luật Giao dịch điện tử 2023 và nhu cầu của hai bên. Hôm nay, ' + ngay + ', chúng tôi gồm:</i></p>' +
    '<p><b>BÊN A (Bên giao đại lý): ' + e(A.ten) + '</b> – MST: ' + e(A.mst) + ' – Địa chỉ: ' + e(A.dia_chi) +
    '<br>Đại diện: ' + e(A.dai_dien) + ' – Chức vụ: ' + e(A.chuc_vu) + ' – Điện thoại: ' + e(A.dien_thoai) + '</p>' +
    '<p><b>BÊN B (Đại lý): ' + e(info.shop_name || info.full_name) + '</b> – MST (nếu có): ' + e(info.tax_code) + ' – Địa chỉ điểm bán: ' + e(info.shop_address) +
    '<br>Người đại diện: <b>' + e(info.full_name) + '</b> – Ngày sinh: ' + e(info.dob) + ' – CCCD số: ' + e(info.id_number) + ', cấp ngày/nơi cấp: ' + e(info.id_issued) +
    '<br>Địa chỉ thường trú: ' + e(info.address) + ' – Điện thoại: ' + e(info.phone || u.phone) + ' – Email: ' + e(info.email) + ' – Mã đại lý: <b>' + e(u.ref_code) + '</b>' +
    '<br>Tài khoản ngân hàng: ' + e(u.bank_account) + ' – Ngân hàng: ' + e(u.bank_name) + ' – Chủ TK: ' + e(u.bank_holder) + '</p>' +
    P('<b>Điều 1. Chỉ định đại lý.</b> Bên A chỉ định Bên B làm đại lý <b>không độc quyền</b> phân phối các sản phẩm mắt kính, gọng kính, tròng kính, kính áp tròng và phụ kiện do Bên A kinh doanh (“Sản phẩm”) tại điểm bán nêu trên và trên các kênh bán hàng online của Bên B. Bên A được quyền chỉ định đại lý khác, tự bán hàng trực tiếp tại cùng khu vực.') +
    P(hinhThuc) +
    P('<b>Điều 3. Giá và chiết khấu.</b> Giá bán lẻ do Bên A niêm yết trên eyemedi.vn và <b>đã bao gồm thuế giá trị gia tăng (VAT)</b>. Giá giao cho Bên B (giá mua hoặc giá ký gửi) bằng giá niêm yết trừ chiết khấu đại lý theo chính sách của Bên A từng thời kỳ hoặc ghi tại từng hợp đồng mua bán/ký gửi, <b>đã bao gồm VAT</b>. Bên B <b>không bán thấp hơn giá niêm yết</b> và không tự chạy khuyến mãi giảm giá khi chưa có đồng ý bằng văn bản hoặc tin nhắn của Bên A. Bên A được điều chỉnh giá, chính sách chiết khấu, thông báo trước 07 ngày; đơn đã xác nhận giữ nguyên giá. Ngoài ra, đơn khách đặt trực tiếp với Bên A qua link/mã đại lý của Bên B và đã giao thành công được tính hoa hồng theo ' + hh + '; đối soát, chi trả như chính sách cộng tác viên đăng trên trang đại lý. Bên B tự kê khai, nộp các khoản thuế phát sinh từ hoạt động kinh doanh và thu nhập của mình.') +
    P('<b>Điều 4. Đặt hàng, giao nhận.</b> Bên B đặt hàng qua Zalo ' + '0869 222 638' + ', email hoặc trang đại lý. Bên A giao hàng trong 03–07 ngày làm việc kể từ khi xác nhận đơn (hàng đặt riêng theo thỏa thuận). Phí vận chuyển do Bên B chịu, trừ khi hợp đồng từng lần ghi khác. Bên B kiểm hàng khi nhận (quay video mở hàng); khiếu nại thiếu, sai, lỗi trong <b>03 ngày</b> kể từ ngày nhận, quá hạn được coi là đã nhận đủ và đúng chất lượng. Rủi ro đối với hàng hóa chuyển sang Bên B kể từ khi hàng được giao cho Bên B hoặc đơn vị vận chuyển do Bên B chỉ định.') +
    P(thanhToan) +
    P('<b>Điều 6. Bảo hành, đổi trả.</b> Sản phẩm được bảo hành theo chính sách Bên A công bố. Bên B tiếp nhận yêu cầu của khách và gửi sản phẩm lỗi về Bên A; Bên A đổi mới sản phẩm lỗi do nhà sản xuất trong 07 ngày kể từ ngày Bên B nhận hàng. Hàng mua bán không lỗi không được trả lại (kể cả hàng chậm bán), trừ khi Bên A đồng ý; hàng ký gửi xử lý theo Điều 2. Hư hỏng do bảo quản, vận chuyển của Bên B, hoặc do khách sử dụng sai không được bảo hành.') +
    P('<b>Điều 7. Thương hiệu.</b> Bên B được dùng tên, logo EYEMEDI và hình ảnh sản phẩm do Bên A cung cấp để bán Sản phẩm trong thời hạn hợp đồng; không đăng ký nhãn hiệu, tên miền, tên cửa hàng, fanpage, tài khoản gây nhầm lẫn là của Bên A; ngừng sử dụng và gỡ bỏ trong 07 ngày sau khi chấm dứt hợp đồng.') +
    imageClause_('Điều 8', 'hình ảnh cửa hàng, video, livestream và mọi nội dung Bên B đăng trên các kênh của mình', 'chính sách chiết khấu đại lý') +
    P('<b>Điều 9. Trách nhiệm Bên B.</b> Chỉ bán hàng chính hãng do Bên A cung cấp dưới tên EYEMEDI, không trộn lẫn hàng giả, hàng nhái; bảo quản, trưng bày hàng đúng hướng dẫn; với hàng ký gửi, chịu trách nhiệm mất mát, hư hỏng kể từ khi nhận; tuân thủ quy định pháp luật về kinh doanh, thuế, quảng cáo và quy định chuyên môn đối với kính thuốc, kính áp tròng; không quảng cáo sai sự thật, không hứa công dụng chữa bệnh; bảo mật giá nhập, chính sách đại lý; báo cáo tồn kho, doanh số khi Bên A yêu cầu.') +
    P('<b>Điều 10. Trách nhiệm Bên A.</b> Cung cấp hàng đúng chủng loại, chất lượng, có nguồn gốc rõ ràng; cung cấp hình ảnh, thông tin sản phẩm, hướng dẫn bán hàng; thực hiện bảo hành theo Điều 6; xuất hóa đơn theo quy định áp dụng cho Bên A khi Bên B yêu cầu.') +
    P('<b>Điều 11. Vi phạm.</b> Bên vi phạm nghĩa vụ chịu phạt <b>8% giá trị phần nghĩa vụ bị vi phạm</b> và bồi thường thiệt hại thực tế. Nếu Bên B bán hàng giả, hàng nhái dưới tên EYEMEDI, bán phá giá, hoặc chậm thanh toán quá 15 ngày, Bên A được đơn phương chấm dứt hợp đồng ngay, thu hồi hàng ký gửi và không chi trả hoa hồng phát sinh từ vi phạm.') +
    P('<b>Điều 12. Thời hạn, chấm dứt.</b> Hợp đồng có hiệu lực 12 tháng kể từ ngày ký, tự động gia hạn nếu không bên nào có ý kiến khác. Mỗi bên được chấm dứt bằng thông báo trước <b>30 ngày</b>. Bên A được chấm dứt nếu Bên B không phát sinh đơn hàng trong 03 tháng liên tiếp. Khi chấm dứt, Bên B thanh toán hết công nợ và hoàn trả nguyên vẹn hàng ký gửi chưa bán trong 07 ngày (Bên B chịu phí vận chuyển); hàng không trả được tính như đã bán.') +
    P('<b>Điều 13. Điều khoản chung.</b> Hợp đồng được giao kết bằng phương tiện điện tử, có giá trị pháp lý như bản giấy; mỗi bên lưu 01 bản. Mọi sửa đổi phải được hai bên đồng ý bằng văn bản hoặc tin nhắn xác nhận. Tranh chấp được thương lượng; nếu không thành, đưa ra Tòa án có thẩm quyền nơi Bên A đăng ký kinh doanh.') +
    '<table style="margin-top:6pt"><tr><td class="c" style="width:50%"><b>ĐẠI DIỆN BÊN A</b><br><i style="font-size:9pt">' + (signed ? 'Đã chấp thuận điện tử lúc ' + esc_(signed.at) : '') + '</i><br><br>' + e(A.dai_dien) + '</td>' +
    '<td class="c"><b>ĐẠI DIỆN BÊN B</b><br>' + (signed ? '<img src="' + signed.sig + '" style="height:56px"><br>' : '<br><br>') + e(info.full_name) +
    (signed ? '<br><i style="font-size:9pt">Ký điện tử lúc ' + esc_(signed.at) + '</i>' : '') + '</td></tr></table>' +
    '</body></html>';
}

/* ====================== HOA HỒNG THEO BẬC ====================== */
function month_(d) { return String(d || '').slice(0, 7); }      // 'yyyy-MM'
function fixedRate_(u) { var v = String(u.commission_rate == null ? '' : u.commission_rate).trim(); return v === '' ? null : num_(v); }
function tierIndex_(rev) {
  var k = 0;
  for (var i = 0; i < TIERS.length; i++) if (TIERS[i].above ? rev > TIERS[i].from : rev >= TIERS[i].from) k = i;
  return k;
}
/** Doanh thu đơn đã giao trong tháng + bậc hiện tại + bậc kế tiếp. */
function monthSummary_(u, m) {
  m = m || month_(now_());
  var rev = 0, cnt = 0;
  table_('DonHang').all().forEach(function (o) {
    if (o.ctv_id === u.id && o.status === 'delivered' && eligible_(o) && month_(o.created_at) === m) { rev += num_(o.total); cnt++; }
  });
  var fixed = fixedRate_(u), k = tierIndex_(rev), next = TIERS[k + 1];
  return {
    month: m, revenue: rev, delivered: cnt, fixed: fixed !== null,
    rate: fixed !== null ? fixed : TIERS[k].rate, tier: k,
    next: fixed !== null || !next ? null : { rate: next.rate, need: Math.max(0, next.from - rev + (next.above ? 1 : 0)) }
  };
}
function insertOrder_(u, code, r, at) {
  var t = table_('DonHang');
  if (t.find('order_code', code)) return false;
  var total = Math.max(0, Math.round(num_(r.total)));
  var on = u.status === 'active';
  t.insert({
    order_code: code, created_at: at, ref_code: u.ref_code, ctv_id: u.id,
    customer_name: clean_(r.name, 120), customer_phone: clean_(r.phone, 20),
    items: clean_(r.items, 3000), total: total, commission_rate: 0, commission: 0,
    status: 'new', paid: 'FALSE', page: clean_(r.page, 200), eligible: on ? 'TRUE' : 'FALSE'
  });
  recalc_(u.id, month_(at));   // tính % và hoa hồng theo bậc của tháng
  notify_(u.id, 'Có đơn hàng mới qua link của bạn', 'Mã ' + code + ' · ' + fmt_(total) + '. Hoa hồng tính khi đơn giao thành công.', '/ctv/app.html');
  notify_('admin', 'Đơn mới từ CTV ' + u.full_name, 'Mã ' + code + ' · ' + fmt_(total), '/ctv/admin.html');
  return true;
}

/* ====================== THÔNG BÁO ====================== */
function fmt_(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }
function pushCfg_() {
  var p = PropertiesService.getScriptProperties();
  return { app: p.getProperty('ONESIGNAL_APP_ID') || '', key: p.getProperty('ONESIGNAL_KEY') || '' };
}
/** Ghi 1 thông báo cho 1 CTV (to = id) hoặc cho quản trị (to = 'admin'), và gửi thông báo đẩy nếu đã cài OneSignal. Không bao giờ làm hỏng thao tác chính. */
function notify_(to, title, body, url) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('ThongBao');
    if (!sh) {
      sh = ss.insertSheet('ThongBao');
      sh.getRange(1, 1, 1, SHEETS.ThongBao.length).setValues([SHEETS.ThongBao]).setFontWeight('bold');
      sh.setFrozenRows(1); sh.getRange('A:Z').setNumberFormat('@');
    }
    sh.appendRow(['TB' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(),
      now_(), String(to), cell_(clean_(title, 150)), cell_(clean_(body, 400)), String(url || '')]);
  } catch (e) { Logger.log('Không ghi được thông báo: ' + e); }
  try {
    var cfg = pushCfg_();
    if (!cfg.app || !cfg.key) return;
    var ids = to === 'admin' ? table_('CTV').all().filter(function (x) { return x.is_admin === 'TRUE' || x.is_admin === 'true'; }).map(function (x) { return x.id; }) : [String(to)];
    if (!ids.length) return;
    UrlFetchApp.fetch('https://api.onesignal.com/notifications', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Key ' + cfg.key },
      payload: JSON.stringify({ app_id: cfg.app, target_channel: 'push', include_aliases: { external_id: ids },
        headings: { en: String(title) }, contents: { en: String(body || title) }, url: SITE + (url || '/ctv/app.html') })
    });
  } catch (e) { Logger.log('Không gửi được thông báo đẩy: ' + e); }
}

/**
 * CÀI THÔNG BÁO ĐẨY (OneSignal): điền 2 dòng dưới (lấy trong OneSignal → Settings → Keys & IDs) → chọn hàm caiThongBaoDay → Chạy.
 * Chạy xong XÓA khóa REST API khỏi code (khóa đã được lưu an toàn trong Thuộc tính tập lệnh). Không cần triển khai lại.
 */
function caiThongBaoDay() {
  var ONESIGNAL_APP_ID = '';     // VD: 'a1b2c3d4-....'
  var ONESIGNAL_REST_KEY = '';   // "REST API Key" (bắt đầu bằng os_v2_...)
  if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_KEY) { Logger.log('Điền đủ ONESIGNAL_APP_ID và ONESIGNAL_REST_KEY rồi chạy lại.'); return; }
  PropertiesService.getScriptProperties().setProperties({ ONESIGNAL_APP_ID: ONESIGNAL_APP_ID.trim(), ONESIGNAL_KEY: ONESIGNAL_REST_KEY.trim() });
  notify_('admin', 'Đã bật thông báo đẩy', 'Từ giờ hoạt động của CTV sẽ báo về điện thoại.', '/ctv/admin.html');
  Logger.log('Đã lưu. Đã gửi 1 thông báo thử tới tài khoản quản trị (nếu điện thoại đã bật thông báo). Nhớ xóa khóa khỏi code.');
}

/** Đơn có được tính hoa hồng không (đơn cũ không có cột eligible = được tính). */
function eligible_(o) { return o.eligible !== 'FALSE'; }
/** Gọi khi CTV được mở hoa hồng: nếu RETRO_COMMISSION thì tính hoa hồng cho đơn chưa trả bán trước đó. */
function openCommission_(ctvId) {
  if (!RETRO_COMMISSION) return;
  var t = table_('DonHang'), months = {};
  t.all().forEach(function (o) {
    if (o.ctv_id === ctvId && o.eligible === 'FALSE' && o.paid !== 'TRUE') { t.update(o, { eligible: 'TRUE' }); months[month_(o.created_at)] = 1; }
  });
  Object.keys(months).forEach(function (m) { recalc_(ctvId, m); });
}
/** Tính lại % và hoa hồng cho mọi đơn CHƯA TRẢ của CTV trong tháng m. */
function recalc_(ctvId, m) {
  var u = table_('CTV').find('id', ctvId);
  if (!u || !m) return;
  var rate = monthSummary_(u, m).rate;
  var t = table_('DonHang');
  t.all().forEach(function (o) {
    if (o.ctv_id !== ctvId || month_(o.created_at) !== m || o.paid === 'TRUE') return;
    var rt = eligible_(o) ? rate : 0, c = Math.round(num_(o.total) * rt / 100);
    if (num_(o.commission_rate) !== rt || num_(o.commission) !== c) t.update(o, { commission_rate: rt, commission: c });
  });
}

/* ====================== DỮ LIỆU ====================== */
function table_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('Chưa chạy hàm caiDat');
  var head = SHEETS[name];
  if (sh.getLastColumn() < head.length) sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); // thêm cột mới
  var vals = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues() : [];
  var rows = vals.map(function (v, i) {
    var o = { _row: i + 2 }; head.forEach(function (h, j) { o[h] = v[j] === null ? '' : String(v[j]); }); return o;
  });
  return {
    all: function () { return rows; },
    find: function (k, val) {
      var want = String(val);
      for (var i = 0; i < rows.length; i++) {
        var v = rows[i][k];
        if (v === want || (k === 'phone' && want && normPhone_(v) === want) ||
            ((k === 'email' || k === 'username') && want && v.trim().toLowerCase() === want.toLowerCase())) return rows[i];
      }
      return null;
    },
    filterBy: function (k, val) { return rows.filter(function (r) { return r[k] === String(val); }).map(strip_); },
    insert: function (o) {
      sh.appendRow(head.map(function (h) { return o[h] === undefined ? '' : cell_(o[h]); }));
    },
    update: function (row, ch) {
      Object.keys(ch).forEach(function (k) {
        var j = head.indexOf(k); if (j < 0) return;
        sh.getRange(row._row, j + 1).setValue(cell_(ch[k])); row[k] = String(ch[k]);
      });
    },
    remove: function (row) { sh.deleteRow(row._row); }
  };
}

function catalog_() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('catalog');
  if (c) return JSON.parse(c);
  var res = UrlFetchApp.fetch(SITE + '/ctv/san-pham.json?t=' + Date.now(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Không tải được danh sách sản phẩm');
  var list = JSON.parse(res.getContentText());
  try { cache.put('catalog', JSON.stringify(list), 600); } catch (e) {}
  return list;
}

/* ====================== ĐĂNG NHẬP ====================== */
function hash_(salt, pw) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + String(pw || ''), Utilities.Charset.UTF_8);
  for (var i = 0; i < 999; i++) b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b.concat(Utilities.newBlob(salt).getBytes()));
  return Utilities.base64Encode(b);
}

function newSession_(id) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var exp = Date.now() + SESSION_DAYS * 864e5;
  table_('PhienDangNhap').insert({ token: token, ctv_id: id, expires: exp });
  return token;
}

function auth_(r) {
  var token = String(r.token || '');
  if (token.length < 40) throw new Error('Phiên đăng nhập hết hạn, vui lòng đăng nhập lại');
  var cache = CacheService.getScriptCache();
  var id = cache.get('s_' + token);
  if (!id) {
    var s = table_('PhienDangNhap').find('token', token);
    if (!s || Number(s.expires) < Date.now()) throw new Error('Phiên đăng nhập hết hạn, vui lòng đăng nhập lại');
    id = s.ctv_id; cache.put('s_' + token, id, 3600);
  }
  var u = table_('CTV').find('id', id);
  if (!u) throw new Error('Không tìm thấy tài khoản');
  if (u.status === 'locked') throw new Error('Tài khoản đã bị khóa');
  return u;
}

function admin_(r) {
  var u = auth_(r);
  if (u.is_admin !== 'TRUE' && u.is_admin !== 'true') throw new Error('Không có quyền quản trị');
  return u;
}

/**
 * ĐẶT LẠI MẬT KHẨU khi CTV / admin quên: sửa 2 dòng dưới rồi chọn hàm datLaiMatKhau → Chạy.
 * Không cần triển khai lại.
 */
function datLaiMatKhau() {
  var SO_DIEN_THOAI = '';   // SĐT, email hoặc tên đăng nhập. VD: '0901234567'
  var MAT_KHAU_MOI = '';    // mật khẩu mới, tối thiểu 6 ký tự
  if (MAT_KHAU_MOI.length < 6) { Logger.log('Nhập mật khẩu mới tối thiểu 6 ký tự'); return; }
  var t = table_('CTV'), u = findLogin_(SO_DIEN_THOAI);
  if (!u) { Logger.log('Không tìm thấy "' + SO_DIEN_THOAI + '" trong tab CTV. Chạy hàm kiemTraTaiKhoan để xem chi tiết.'); return; }
  var salt = Utilities.getUuid();
  t.update(u, { pw_salt: salt, pw_hash: hash_(salt, MAT_KHAU_MOI) });
  moKhoaDangNhap_(SO_DIEN_THOAI);
  Logger.log('Đã đặt lại mật khẩu cho ' + u.full_name + ' (SĐT ' + u.phone + ', email ' + (u.email || 'trống') + ').');
}

/**
 * KIỂM TRA TÀI KHOẢN khi ai đó báo không đăng nhập được: điền dòng TIM (và MAT_KHAU_THU nếu muốn thử mật khẩu)
 * rồi chọn hàm kiemTraTaiKhoan → Chạy → xem "Nhật ký thực thi". Hàm cũng gỡ tạm khóa do nhập sai nhiều lần.
 */
function kiemTraTaiKhoan() {
  var TIM = '';             // SĐT, email hoặc tên đăng nhập đã nhập ở ô đăng nhập
  var MAT_KHAU_THU = '';    // (không bắt buộc) mật khẩu muốn thử. Xóa sau khi chạy.
  var t = table_('CTV'), rows = t.all(), q = String(TIM).trim();
  Logger.log('Tab CTV có ' + rows.length + ' tài khoản. Đang tìm: "' + q + '"');
  var u = findLogin_(q);
  if (!u) {
    var frag = q.toLowerCase().replace(/@.*/, '').replace(/^0/, '').slice(0, 8);
    var near = rows.filter(function (x) {
      return frag && (String(x.email).toLowerCase().indexOf(frag) >= 0 || String(x.phone).indexOf(frag) >= 0 ||
        String(x.username).toLowerCase().indexOf(frag) >= 0 || String(x.full_name).toLowerCase().indexOf(frag) >= 0);
    });
    Logger.log('KHÔNG tìm thấy tài khoản khớp. ' + (q.indexOf('@') > 0 ? 'Đăng nhập bằng email chỉ được khi email nằm trong cột "email" của tab CTV (email nhập lúc đăng ký, ký hợp đồng hoặc lưu ở trang CTV).' : ''));
    near.forEach(function (x) { Logger.log('  Gần giống – dòng ' + x._row + ': ' + x.full_name + ' | SĐT ' + x.phone + ' | email "' + x.email + '" | user "' + x.username + '"'); });
    if (!near.length) Logger.log('  Không có dòng nào gần giống. Tài khoản có thể chưa đăng ký.');
  } else {
    Logger.log('Tìm thấy dòng ' + u._row + ': ' + u.full_name + ' | SĐT ' + u.phone + ' | email "' + u.email + '" | user "' + u.username +
      '" | trạng thái ' + u.status + ' | admin ' + u.is_admin);
    if (!u.pw_hash || !u.pw_salt) Logger.log('  Tài khoản CHƯA có mật khẩu (cột pw_salt/pw_hash trống) → chạy datLaiMatKhau.');
    if (u.status === 'locked') Logger.log('  Tài khoản đang bị KHÓA (status = locked).');
    if (MAT_KHAU_THU) Logger.log('  Mật khẩu thử: ' + (pwOk_(u, MAT_KHAU_THU) ? 'ĐÚNG' : 'SAI (' + MAT_KHAU_THU.length + ' ký tự) → chạy datLaiMatKhau để đặt lại'));
  }
  Logger.log(moKhoaDangNhap_(q) ? 'Đã gỡ tạm khóa do nhập sai nhiều lần.' : 'Không bị tạm khóa do nhập sai.');
}

function pwOk_(u, pw) {
  if (!u.pw_salt || !u.pw_hash) return false;
  pw = String(pw == null ? '' : pw);
  return hash_(u.pw_salt, pw) === u.pw_hash || (pw.trim() !== pw && hash_(u.pw_salt, pw.trim()) === u.pw_hash);
}
function loginKey_(id) { return 'lf_' + sha_(String(id || '').trim().toLowerCase()).slice(0, 40); }
function moKhoaDangNhap_(id) {
  var c = CacheService.getScriptCache(), k = loginKey_(id), had = Number(c.get(k) || 0) >= 8;
  c.remove(k); return had;
}

/**
 * TẠO TÀI KHOẢN QUẢN TRỊ: sửa các dòng dưới rồi chọn hàm taoAdmin → Chạy.
 * Đăng nhập bằng TEN_DANG_NHAP hoặc EMAIL. Tài khoản đã có thì chỉ cấp quyền admin và đặt lại mật khẩu.
 */
function taoAdmin() {
  var TEN_DANG_NHAP = 'admin';
  var EMAIL = '';          // VD: 'quanly@gmail.com' (có thể để trống)
  var MAT_KHAU = '';       // tối thiểu 6 ký tự
  var HO_TEN = 'Quản trị EYEMEDI';
  caiDat();                // bổ sung cột mới nếu Sheet tạo từ bản cũ
  var user = String(TEN_DANG_NHAP).trim().toLowerCase();
  var email = String(EMAIL).trim().toLowerCase();
  if (!/^[a-z][a-z0-9._]{2,30}$/.test(user)) { Logger.log('Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới'); return; }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { Logger.log('Email không hợp lệ'); return; }
  if (MAT_KHAU.length < 6) { Logger.log('Mật khẩu tối thiểu 6 ký tự'); return; }
  var t = table_('CTV'), u = t.find('username', user) || (email && t.find('email', email)), salt = Utilities.getUuid();
  if (u) {
    t.update(u, { username: user, email: email || u.email, is_admin: 'TRUE', status: 'active', pw_salt: salt, pw_hash: hash_(salt, MAT_KHAU) });
  } else {
    var code;
    do { code = 'AD' + Math.random().toString(36).slice(2, 7).toUpperCase(); } while (t.find('ref_code', code));
    t.insert({ id: Utilities.getUuid(), created_at: now_(), full_name: HO_TEN, phone: '', email: email,
      kind: 'CTV', channels: '', ref_code: code, status: 'active', commission_rate: '', is_admin: 'TRUE',
      pw_salt: salt, pw_hash: hash_(salt, MAT_KHAU), username: user });
  }
  Logger.log('Xong. Đăng nhập tại eyemedi.vn/ctv/ bằng "' + user + '"' + (email ? ' hoặc ' + email : '') + ' rồi mở trang Quản trị.');
}

/** Email nhận thông báo: email của các tài khoản quản trị (cột is_admin = TRUE), nếu không có thì gửi về chủ Apps Script. */
function adminEmails_() {
  var list = table_('CTV').all().filter(function (u) {
    return (u.is_admin === 'TRUE' || u.is_admin === 'true') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(u.email).trim());
  }).map(function (u) { return String(u.email).trim().toLowerCase(); });
  list = list.filter(function (e, i) { return list.indexOf(e) === i; });
  if (!list.length) { try { list = [Session.getEffectiveUser().getEmail()]; } catch (e) {} }
  return list.filter(String);
}

/** Gửi email khi CTV đặt đơn mẫu: 1 email cho quản trị, 1 email xác nhận cho CTV (nếu có email). Lỗi gửi mail không làm hỏng đơn. */
function mailSample_(u, s) {
  var money = function (n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; };
  var rows = [['Mã đơn mẫu', s.id], ['Thời gian', s.created_at], ['CTV', u.full_name + ' – ' + u.phone + ' – Mã ' + u.ref_code],
    ['Sản phẩm', s.product_name + (s.variant ? ' – ' + s.variant : '')], ['Giá web', money(s.web_price)],
    ['Giá mẫu (-' + Math.round(SAMPLE_DISCOUNT * 100) + '%)', money(s.sample_price)], ['Người nhận', s.receiver],
    ['SĐT nhận', s.phone], ['Địa chỉ', s.address], ['Ghi chú', s.note || '']];
  var table = '<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">' + rows.map(function (r) {
    return '<tr><td style="padding:6px 12px 6px 0;color:#666;vertical-align:top">' + esc_(r[0]) + '</td><td style="padding:6px 0"><b>' + esc_(r[1]) + '</b></td></tr>';
  }).join('') + '</table>';
  var text = rows.map(function (r) { return r[0] + ': ' + r[1]; }).join('\n');
  try {
    var to = adminEmails_();
    if (to.length) MailApp.sendEmail({
      to: to.join(','), name: 'EYEMEDI Cộng tác viên', replyTo: /@/.test(u.email) ? u.email : undefined,
      subject: '[Đơn mẫu CTV] ' + s.id + ' – ' + u.full_name + ' – ' + money(s.sample_price),
      body: 'Có đơn hàng mẫu mới từ CTV:\n\n' + text + '\n\nXử lý tại ' + SITE + '/ctv/admin.html',
      htmlBody: '<div style="font-family:Arial,sans-serif;color:#222"><p>Có <b>đơn hàng mẫu mới</b> từ CTV:</p>' + table +
        '<p style="margin-top:18px"><a href="' + SITE + '/ctv/admin.html" style="background:#0b5558;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Mở trang quản trị</a></p></div>'
    });
  } catch (e) { Logger.log('Không gửi được email đơn mẫu cho quản trị: ' + e); }
  try {
    var em = String(u.email || '').trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) MailApp.sendEmail({
      to: em, name: 'EYEMEDI Cộng tác viên',
      subject: 'EYEMEDI đã nhận đơn hàng mẫu ' + s.id,
      body: 'Chào ' + u.full_name + ',\n\nEYEMEDI đã nhận đơn hàng mẫu của bạn:\n\n' + text + '\n\nEYEMEDI sẽ liên hệ xác nhận và giao hàng sớm.\nEYEMEDI',
      htmlBody: '<div style="font-family:Arial,sans-serif;color:#222"><p>Chào <b>' + esc_(u.full_name) + '</b>,</p><p>EYEMEDI đã nhận đơn hàng mẫu của bạn:</p>' + table +
        '<p>EYEMEDI sẽ liên hệ xác nhận và giao hàng sớm. Theo dõi tại <a href="' + SITE + '/ctv/app.html">trang cộng tác viên</a>.</p><p>EYEMEDI</p></div>'
    });
  } catch (e) { Logger.log('Không gửi được email xác nhận cho CTV: ' + e); }
}

/** Tìm tài khoản theo SĐT, email hoặc tên đăng nhập. */
function findLogin_(v) {
  var id = String(v || '').trim(), t = table_('CTV');
  if (id.indexOf('@') > 0) return t.find('email', id.toLowerCase());
  if (normPhone_(id)) return t.find('phone', normPhone_(id));
  return id ? t.find('username', id.toLowerCase()) : null;
}

function sha_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8));
}

/** Bảng lưu link đặt lại mật khẩu (tự tạo nếu chưa có). */
function resetTable_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName('DatLaiMK')) {
    var sh = ss.insertSheet('DatLaiMK'), head = SHEETS.DatLaiMK;
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:Z').setNumberFormat('@');
  }
  return table_('DatLaiMK');
}

/**
 * Chạy 1 lần sau khi dán code: cấp quyền gửi email cho chức năng "Quên mật khẩu"
 * và gửi 1 email thử về chính tài khoản Google đang chạy.
 */
function capQuyenGuiMail() {
  var me = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(me, 'EYEMEDI CTV – thử gửi email', 'Chức năng Quên mật khẩu đã gửi được email. Còn ' +
    MailApp.getRemainingDailyQuota() + ' lượt gửi hôm nay.');
  resetTable_();
  Logger.log('Đã gửi email thử tới ' + me + '. Nhớ Triển khai → Quản lý triển khai → Phiên bản mới.');
}

/** Chạy tay định kỳ (hoặc đặt trình kích hoạt hằng ngày) để xóa phiên hết hạn. */
function donPhienHetHan() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PhienDangNhap');
  var v = sh.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (Number(v[i][2]) < Date.now()) sh.deleteRow(i + 1);
}

/* ====================== TIỆN ÍCH ====================== */
function publicMe_(u) {
  return pick_(u, ['id', 'full_name', 'phone', 'email', 'kind', 'channels', 'ref_code', 'status',
                   'commission_rate', 'bank_name', 'bank_account', 'bank_holder', 'admin_note', 'is_admin', 'created_at']);
}
function pick_(o, keys) { if (!o) return null; var r = {}; keys.forEach(function (k) { r[k] = o[k]; }); return r; }
function strip_(o) { var r = {}; Object.keys(o).forEach(function (k) { if (k[0] !== '_') r[k] = o[k]; }); return r; }
function clean_(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').replace(/^[=+\-@]+/, '').trim().slice(0, n); }
function num_(x) { var n = Number(String(x).replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : 0; }
function now_() { return Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss'); }
// Giữ giá trị ở dạng chữ: SĐT không mất số 0 đầu, chuỗi bắt đầu bằng = + - @ không bị hiểu là công thức.
function cell_(v) {
  var s = String(v);
  return /^[=+\-@]/.test(s) || /^0\d+$/.test(s) ? "'" + s : s;
}
function emailTaken_(email, myId) {
  var o = email && table_('CTV').find('email', email);
  if (o && o.id !== myId) throw new Error('Email này đã được dùng cho tài khoản khác');
}
function normPhone_(p) {
  var s = String(p || '').replace(/\D/g, '');
  if (s.indexOf('84') === 0 && s.length === 11) s = '0' + s.slice(2);
  if (/^[1-9]\d{8}$/.test(s)) s = '0' + s;   // ô Sheet đã mất số 0 đầu
  return /^0\d{9}$/.test(s) ? s : '';
}
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/* ==========================================================================
 * PHẦN MỀM BÁN HÀNG (eyemedi.vn/app) – tài khoản nhân viên, phân quyền,
 * dữ liệu bán hàng dùng chung. Dùng chung Google Sheet với hệ thống CTV.
 * Các tab mới (NhanVien, PhienNV, PosData, PosDon, PosKho) tự tạo khi cần.
 * Admin đầu tiên: đăng nhập eyemedi.vn/app bằng tài khoản quản trị CTV
 * (is_admin = TRUE) → hệ thống tự tạo tài khoản nhân viên quyền Admin.
 * ========================================================================== */
SHEETS.NhanVien = ['id', 'created_at', 'full_name', 'phone', 'username', 'role', 'perms', 'status',
                   'pw_salt', 'pw_hash', 'note', 'last_login', 'ctv_id', 'branches'];
SHEETS.PhienNV = ['token', 'nv_id', 'expires'];
SHEETS.PosData = ['kind', 'id', 'updated_at', 'updated_by', 'json'];
SHEETS.PosDon = ['code', 'id', 'created_at', 'staff_id', 'staff_name', 'channel', 'status', 'customer_id',
                 'total', 'updated_at', 'json', 'branch'];
SHEETS.PosKho = ['id', 'created_at', 'staff_id', 'staff_name', 'product_id', 'qty', 'type', 'note', 'branch'];

var POS_PERMS = ['ban_hang', 'don_tat_ca', 'xu_ly_don', 'san_pham', 'kho', 'khach_hang', 'bao_cao', 'quan_tri'];
var POS_ROLES = {
  admin: POS_PERMS,
  quan_ly: ['ban_hang', 'don_tat_ca', 'xu_ly_don', 'san_pham', 'kho', 'khach_hang', 'bao_cao'],
  ban_hang: ['ban_hang', 'xu_ly_don', 'khach_hang'],
  kho: ['kho', 'san_pham']
};
var POS_STATUS = ['draft', 'pending', 'pushed', 'shipping', 'done', 'cancelled'];
// Đơn đã ghi thu vào sổ quỹ chưa (đơn cũ hoàn thành trước bản này coi như đã ghi)
var POS_CARRIERS = ['', 'spx', 'ghn', 'chu_dong', 'self'];
function posShipInfo_(o, src) {
  o.carrier = POS_CARRIERS.indexOf(String(src.carrier || '')) >= 0 ? String(src.carrier || '') : '';
  o.trackingCode = clean_(src.trackingCode, 60);
}
/* Đặt cọc: o.deps = [{id,t,by,amount,method,cid}] (cid = phiếu thu), o.dep = tổng đã cọc.
   Mỗi lần nhận cọc ghi ngay 1 phiếu thu 'Đặt cọc'; khi thu đủ tiền, phiếu 'Bán hàng' chỉ ghi phần còn lại. */
function posDepSum_(o) { return (o.deps || []).reduce(function (a, d) { return a + num_(d.amount); }, 0); }
function posDepCheck_(o, d) {
  if (!d) return null;
  var amt = Math.round(num_(d.amount)), id = clean_(d.id, 40);
  if (id && (o.deps || []).some(function (x) { return x.id === id; })) return null;   // gửi lại do rớt mạng
  if (!(amt > 0)) throw new Error('Số tiền cọc phải lớn hơn 0');
  if (amt > o.total - posDepSum_(o)) throw new Error('Tiền cọc nhiều hơn số tiền còn phải thu');
  return { id: id || Utilities.getUuid().slice(0, 12), amount: amt, method: d.method === 'cash' ? 'cash' : 'bank' };
}
function posDepAdd_(nv, o, d) {
  if (!d) return;
  var c = posCashInsert_(nv, { type: 'thu', fund: posFundFor_(d.method), category: 'Đặt cọc', amount: d.amount, note: 'Khách đặt cọc đơn ' + o.code, ref: o.code, auto: true, branch: o.branchId });
  o.deps = (o.deps || []).concat([{ id: d.id, t: Date.now(), by: nv.full_name, amount: d.amount, method: d.method, cid: c.id }]);
  o.dep = posDepSum_(o);
}
function posCashed_(o) { return o.cashed === true || (o.cashed === undefined && o.status === 'done'); }

// Lấy tab (tạo nếu chưa có) mà không đọc dữ liệu: dùng khi chỉ cần ghi thêm
function posSheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(name);
  if (!sh) { posTable_(name); sh = ss.getSheetByName(name); }
  return sh;
}
function posTable_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(name)) {
    var sh = ss.insertSheet(name), head = SHEETS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:Z').setNumberFormat('@');
  }
  return table_(name);
}
function posPerms_(nv) {
  if (nv.role === 'admin') return POS_PERMS.slice();
  var p = String(nv.perms || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return POS_PERMS.indexOf(x) >= 0; });
  p = p.length ? p : (POS_ROLES[nv.role] || []).slice();
  return p.filter(function (x) { return x !== 'quan_tri'; });   // tạo chi nhánh, tạo/duyệt/cấp quyền nhân viên: chỉ Admin
}
function posPublic_(nv) {
  return { id: nv.id, full_name: nv.full_name, phone: nv.phone, username: nv.username, role: nv.role,
           status: nv.status, perms: posPerms_(nv), branches: String(nv.branches || '').split(',').filter(String), note: nv.note, created_at: nv.created_at, last_login: nv.last_login };
}
function posAuth_(r, perm) {
  try { if (typeof posMigCtvPerm_ === 'function') posMigCtvPerm_(); } catch (e) {}
  try { posMigSoiBong_(); } catch (e) {}
  var token = String(r.token || '');
  if (token.length < 40) throw new Error('Phiên đăng nhập hết hạn, vui lòng đăng nhập lại');
  var cache = CacheService.getScriptCache(), id = cache.get('pn_' + token);
  if (!id) {
    var s = posTable_('PhienNV').find('token', token);
    if (!s || Number(s.expires) < Date.now()) throw new Error('Phiên đăng nhập hết hạn, vui lòng đăng nhập lại');
    id = s.nv_id; cache.put('pn_' + token, id, 600);
  }
  var nv = posTable_('NhanVien').find('id', id);
  if (!nv || nv.ctv_id) throw new Error('Tài khoản không còn tồn tại, vui lòng đăng nhập lại');
  if (nv.status === 'locked') throw new Error('Tài khoản đã bị khóa, vui lòng đăng nhập lại hoặc liên hệ quản lý');
  if (nv.status !== 'active') throw new Error('Tài khoản đang chờ duyệt, vui lòng đăng nhập lại sau');
  nv._perms = posPerms_(nv);
  if (perm && nv._perms.indexOf(perm) < 0) throw new Error('Bạn chưa được cấp quyền cho việc này');
  try { cache.put('sn_' + nv.id, JSON.stringify({ t: Date.now(), b: String(r.branch || '') }), 21600); } catch (e) {}
  return nv;
}
function posCan_(nv, perm) { return nv._perms.indexOf(perm) >= 0; }
function posNewSession_(id) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  posTable_('PhienNV').insert({ token: token, nv_id: id, expires: Date.now() + SESSION_DAYS * 864e5 });
  return token;
}
function posKill_(nvId) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PhienNV');
  if (!sh) return;
  var v = sh.getDataRange().getValues(), c = CacheService.getScriptCache();
  for (var i = v.length - 1; i >= 1; i--) if (String(v[i][1]) === nvId) { c.remove('pn_' + v[i][0]); sh.deleteRow(i + 1); }
}
function posFindLogin_(v) {
  var id = String(v || '').trim(), t = posTable_('NhanVien');
  if (normPhone_(id)) return t.find('phone', normPhone_(id));
  return id ? t.find('username', id.toLowerCase()) : null;
}
function posData_(kind) {
  var list = posData0_(kind);
  return kind === 'product' ? list.map(posNormStock_) : list;
}
function posData0_(kind) {
  return posTable_('PosData').all().filter(function (x) { return x.kind === kind; })
    .map(function (x) { try { return JSON.parse(x.json); } catch (e) { return null; } }).filter(Boolean);
}
function posPut_(kind, obj, nv) {
  var json = JSON.stringify(obj);
  if (json.length > 45000) throw new Error('Dữ liệu quá lớn');
  var sh = posSheet_('PosData'), head = SHEETS.PosData, n = sh.getLastRow() - 1, at = -1;
  var ik = head.indexOf('kind'), ii = head.indexOf('id'), c0 = Math.min(ik, ii);
  if (n > 0) {
    var kv = sh.getRange(2, c0 + 1, n, Math.abs(ik - ii) + 1).getValues();
    for (var i = 0; i < kv.length; i++) if (String(kv[i][ik - c0]) === kind && String(kv[i][ii - c0]) === String(obj.id)) { at = i + 2; break; }
  }
  var o = { kind: kind, id: obj.id, updated_at: now_(), updated_by: nv.full_name, json: json };
  var row = head.map(function (h) { return o[h] === undefined ? '' : String(o[h]); });
  if (at > 0) sh.getRange(at, 1, 1, head.length).setValues([row]);
  else sh.getRange(sh.getLastRow() + 1, 1, 1, head.length).setValues([row]);
}
function posDel_(kind, id) {
  var t = posTable_('PosData'), rows = t.all();
  for (var i = 0; i < rows.length; i++) if (rows[i].kind === kind && rows[i].id === id) { t.remove(rows[i]); return true; }
  return false;
}
// Khách hàng thuộc chi nhánh tạo ra khách. Khách cũ chưa gắn chi nhánh: lấy chi nhánh của đơn đầu tiên khách mua;
// chưa có đơn nào thì để trống (chỉ người xem được mọi chi nhánh mới thấy, và có thể gán chi nhánh khi sửa khách).
function posCustBrFromOrders_() {
  var sh = posSheet_('PosDon'), h = SHEETS.PosDon, n = sh.getLastRow() - 1, m = {};
  if (n <= 0) return m;
  var ic = h.indexOf('customer_id'), ib = h.indexOf('branch'), vals = sh.getRange(2, 1, n, h.length).getValues();
  vals.forEach(function (v) { var c = String(v[ic] || ''), b = String(v[ib] || ''); if (c && b && !m[c]) m[c] = b; });
  return m;
}
function posSeeAllCust_(nv) { return posCan_(nv, 'moi_chi_nhanh'); }
function posCustomersFor_(nv, list) {
  list = list || posData_('customer');
  var need = list.some(function (c) { return !c.branchId; }), m = need ? posCustBrFromOrders_() : {};
  list.forEach(function (c) { if (!c.branchId && m[c.id]) c.branchId = m[c.id]; });
  if (posSeeAllCust_(nv)) return list;
  var mine = posMyBranches_(nv);
  return list.filter(function (c) { return c.branchId && mine.indexOf(c.branchId) >= 0; });
}
function posCustOk_(nv, c) {
  if (!c || posSeeAllCust_(nv)) return true;
  return posCustomersFor_(nv, [c]).length > 0;
}
function posOrderBrCheck_(nv, row) {
  if (!posCan_(nv, 'moi_chi_nhanh') && posMyBranches_(nv).indexOf(row.branch) < 0) throw new Error('Đơn này thuộc chi nhánh khác');
}
// Đơn "của tôi": tôi là nhân viên tạo đơn, nhân viên chốt sale hoặc người nhập đơn
function posOrderMine_(nv, row) {
  if (row.staff_id === nv.id) return true;
  if (String(row.json || '').indexOf(nv.id) < 0) return false;
  try { var j = JSON.parse(row.json); return j.careId === nv.id || j.createdById === nv.id; } catch (e) { return false; }
}
// Gán nhân viên tạo đơn (nhận hoa hồng) và nhân viên chốt sale theo lựa chọn khi lên/sửa đơn
function posOrderStaff_(o, n) {
  var list = null;
  function get(id) { list = list || posTable_('NhanVien').all(); for (var i = 0; i < list.length; i++) if (list[i].id === id && list[i].status === 'active') return list[i]; throw new Error('Nhân viên đã chọn không còn hoạt động'); }
  if (n.sellerId && n.sellerId !== o.staffId) { var s = get(String(n.sellerId)); o.staffId = s.id; o.staffName = s.full_name; }
  if (n.careId !== undefined && n.careId !== null) {
    if (!n.careId) { o.careId = ''; o.careName = ''; }
    else if (n.careId !== o.careId) { var c = get(String(n.careId)); o.careId = c.id; o.careName = c.full_name; }
  }
}
function posOrders_(nv) {
  var all = posTable_('PosDon').all();
  if (!posCan_(nv, 'don_tat_ca')) all = all.filter(function (o) { return posOrderMine_(nv, o); });
  if (!posCan_(nv, 'moi_chi_nhanh')) { var mine = posMyBranches_(nv); all = all.filter(function (o) { return mine.indexOf(o.branch) >= 0; }); }
  if (all.length > 3000) all = all.slice(all.length - 3000);
  return all.map(function (o) { try { return JSON.parse(o.json); } catch (e) { return null; } }).filter(Boolean);
}
function posLog_(nv, pid, qty, type, note, br) {
  posLogMany_(nv, [{ pid: pid, qty: qty, type: type, note: note, br: br }]);
}
function posStock_(nv, lines, sign, type, note, br) {
  // lines: [{pid, qty}] ; sign -1 trừ kho, +1 cộng kho. Trả về danh sách sản phẩm đã cập nhật.
  var prods = {}, out = [], logs = [], seen = {};
  posData_('product').forEach(function (p) { prods[p.id] = p; });
  br = br || posFirstBranch_();
  lines.forEach(function (l) {
    var p = prods[l.pid]; if (!p || p.service) return;
    var q = Math.round(num_(l.qty)); if (!q) return;
    p.stocks[br] = (p.stocks[br] || 0) + sign * q; posNormStock_(p);
    logs.push({ pid: p.id, qty: sign * q, type: type, note: note, br: br });
    if (!seen[p.id]) { seen[p.id] = 1; out.push(p); }
  });
  posPutMany_(out, nv); posLogMany_(nv, logs);
  return out;
}
/* Toa kính gắn vào đơn (chọn từ lịch sử toa của khách): giữ nguyên dạng để khớp lịch sử, chặn dữ liệu lạ hoặc quá dài */
function posCleanRx_(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  var j = JSON.stringify(x);
  if (j.length > 4000) throw new Error('Toa kính không hợp lệ');
  return JSON.parse(j);
}
/* Thêm toa vào lịch sử đơn kính của khách (c.rxHistory, mới nhất trước), c.rx = toa mới nhất */
function posRxPush_(c, rx, date, by) {
  var h = (c.rxHistory || []).slice();
  if (!h.length && c.rx) h.push({ id: Utilities.getUuid().slice(0, 12), date: c.createdAt || 0, by: '', rx: c.rx });
  var j = JSON.stringify(rx);
  if (!h.some(function (x) { return JSON.stringify(x.rx) === j; })) h.push({ id: Utilities.getUuid().slice(0, 12), date: date || Date.now(), by: by || '', rx: rx });
  h.sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
  c.rxHistory = h.slice(0, 30); c.rx = c.rxHistory[0].rx;
}
function posCleanItem_(kind, o) {
  o = JSON.parse(JSON.stringify(o || {}));
  if (!o.id) o.id = Utilities.getUuid().slice(0, 12);
  Object.keys(o).forEach(function (k) { if (typeof o[k] === 'string') o[k] = clean_(o[k], 500); });
  if (kind === 'product') {
    if (!o.name || !o.sku) throw new Error('Thiếu tên hoặc mã SKU');
    o.price = Math.round(num_(o.price)); o.cost = Math.round(num_(o.cost));
    o.service = o.cat === 'Dịch vụ';
    o.stock = o.service ? null : Math.round(num_(o.stock));
    posBoxClean_(o);
  }
  if (kind === 'customer') {
    o.phone = normPhone_(o.phone) || clean_(o.phone, 20);
    if (!o.name || !o.phone) throw new Error('Thiếu tên hoặc số điện thoại khách');
  }
  if (kind === 'contract') {   // hợp đồng mua bán / ký gửi, lưu theo chi nhánh ký
    if (!o.branchId || !posBranches_().some(function (b) { return b.id === o.branchId; })) throw new Error('Chọn chi nhánh ký hợp đồng');
    o.t = o.t === 'kg' ? 'kg' : 'mb'; o.total = Math.round(num_(o.total));
    o.items = (Array.isArray(o.items) ? o.items : []).slice(0, 200).map(function (x) { return { name: clean_(x.name, 200), qty: Math.round(num_(x.qty)), list: Math.round(num_(x.list)), price: Math.round(num_(x.price)) }; });
    var f = {}; Object.keys(o.f || {}).slice(0, 40).forEach(function (k) { f[clean_(k, 20)] = clean_(o.f[k], 300); }); o.f = f;
    if (!o.createdAt) o.createdAt = Date.now();
  }
  if (kind === 'ctv') { o.rate = Math.max(0, Math.min(100, Number(o.rate) || 0)); }
  delete o.sample;
  return o;
}
/* Bán theo cái và hộp: price = giá 1 cái, boxPrice = giá 1 hộp, boxQty = số cái trong 1 hộp. Tồn kho và giá vốn luôn tính theo cái.
   Dòng hàng trong đơn: u = 'cai' | 'hop', uq = số cái của 1 hộp lúc bán (giữ nguyên kể cả khi sau này đổi quy cách) */
function posBoxClean_(p) {
  var n = Math.round(num_(p.boxQty));
  if (p.service || n < 2) { delete p.boxQty; delete p.boxPrice; return p; }
  p.boxQty = n; p.boxPrice = Math.max(0, Math.round(num_(p.boxPrice)));
  return p;
}
function posBaseQty_(i) { return Math.round(num_(i.qty)) * (i.u === 'hop' ? Math.max(1, Math.round(num_(i.uq))) : 1); }
function posStockLines_(items) { return (items || []).map(function (i) { return { pid: i.pid, qty: posBaseQty_(i) }; }); }
function posLine_(p, i, oldItems) {
  var L = { pid: p.id, name: p.name, sku: p.sku, cat: p.cat || '', price: Math.round(num_(i.price)), cost: Math.round(num_(p.cost)), qty: Math.max(1, Math.round(num_(i.qty))) };
  if (i.u === 'hop') {
    var q = Math.round(num_(i.uq)), kept = (oldItems || []).some(function (x) { return x.pid === p.id && x.u === 'hop' && Math.round(num_(x.uq)) === q; });
    if (!kept) q = Math.round(num_(p.boxQty));
    if (q < 2) throw new Error('"' + p.name + '" chưa khai 1 hộp bằng bao nhiêu cái');
    L.u = 'hop'; L.uq = q; L.cost = L.cost * q;
  } else if (num_(p.boxQty) > 1) L.u = 'cai';
  return posItemDisc_(i, L);
}
/* Đặt giá cái / giá hộp cho 1 sản phẩm hoặc cả nhóm độ, gộp các mã tách rời ("1 cặp", "1 hộp", độ nhập trùng) trong một lần ghi.
   items: [{id, name, vColor, group, gName, webRoot, price, boxPrice, boxQty, stocks, was}] ; was = tồn lúc mở form, khác hiện tại thì dừng
   remove: [{id, was}] mã bị gộp, xóa khỏi danh mục (đơn cũ giữ nguyên tên và giá) */
API.posBoxApply = function (r) {
  var nv = posAuth_(r, 'san_pham');
  var by = {}, out = [], logs = [], brs = {};
  posBranchesAll_().forEach(function (b) { brs[b.id] = 1; });
  posData_('product').forEach(function (p) { by[p.id] = p; });
  function load(x) {
    var p = by[String(x.id || '')]; if (!p) throw new Error('Có mã đã bị xóa ở máy khác, tải lại trang rồi làm lại');
    if (x.was) {
      var ks = {}; Object.keys(x.was).concat(Object.keys(p.stocks || {})).forEach(function (k) { ks[k] = 1; });
      Object.keys(ks).forEach(function (k) { if (num_(x.was[k]) !== num_((p.stocks || {})[k])) throw new Error('Tồn kho "' + p.name + '" vừa thay đổi, tải lại trang rồi làm lại'); });
    }
    return p;
  }
  var items = (r.items || []).slice(0, 400), rem = (r.remove || []).slice(0, 400), keep = {};
  if (!items.length) throw new Error('Chưa có sản phẩm nào');
  items.forEach(function (x) {
    var p = load(x); keep[p.id] = 1;
    if (p.service) throw new Error('Dịch vụ không bán theo hộp');
    if (Math.round(num_(x.boxQty)) < 2 || !(num_(x.price) > 0) || !(num_(x.boxPrice) > 0)) throw new Error('Nhập đủ giá 1 cái, giá 1 hộp và số cái trong 1 hộp');
    p.price = Math.round(num_(x.price)); p.boxPrice = x.boxPrice; p.boxQty = x.boxQty; p.pricePending = false; posBoxClean_(p);
    if (x.name) p.name = clean_(x.name, 200);
    ['vColor', 'group', 'gName', 'webRoot'].forEach(function (k) { if (x[k] === undefined) return; if (x[k]) p[k] = clean_(x[k], 200); else delete p[k]; });
    if (x.stocks) Object.keys(x.stocks).forEach(function (b) {
      if (!brs[b]) return;
      var q = Math.round(num_(x.stocks[b])), d = q - num_(p.stocks[b]);
      p.stocks[b] = q; if (d) logs.push({ pid: p.id, qty: d, type: 'kiem', note: 'Quy đổi hộp ra cái', br: b });
    });
    out.push(posNormStock_(p));
  });
  rem.forEach(function (x) {
    var p = load(x); if (keep[p.id]) throw new Error('Mã vừa giữ vừa xóa');
    Object.keys(p.stocks || {}).forEach(function (b) { var q = num_(p.stocks[b]); if (q) logs.push({ pid: p.id, qty: -q, type: 'kiem', note: 'Gộp mã ' + p.sku + ' (' + p.name + ')', br: b }); });
  });
  posPutMany_(out, nv); posLogMany_(nv, logs);
  rem.forEach(function (x) { posDel_('product', String(x.id)); });
  return { products: posData_('product'), removed: rem.length };
};
function posNextCode_() {
  var p = PropertiesService.getScriptProperties(), n = Number(p.getProperty('POS_SEQ') || 1000) + 1;
  p.setProperty('POS_SEQ', String(n));
  return 'DH' + n;
}

/* ---------------- API ---------------- */
API.posPing = function () { return { pos: true, boxUnit: true, dataTools: true, deposit: true, taxRev: true, taxPerm: true, perms: POS_PERMS, roles: Object.keys(POS_ROLES), branches: posBranches_().filter(function (b) { return b.active !== false; }).map(function (b) { return { id: b.id, name: b.name }; }) }; };

API.posRegister = function (r) {
  var phone = normPhone_(r.phone);
  if (!phone) throw new Error('Số điện thoại không hợp lệ');
  if (String(r.password || '').length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự');
  var name = clean_(r.full_name, 80);
  if (name.length < 2) throw new Error('Vui lòng nhập họ tên');
  var t = posTable_('NhanVien');
  if (t.find('phone', phone)) throw new Error('Số điện thoại này đã đăng ký. Vui lòng đăng nhập hoặc chờ quản lý duyệt');
  var salt = Utilities.getUuid();
  t.insert({ id: Utilities.getUuid(), created_at: now_(), full_name: name, phone: phone, username: '',
             role: 'ban_hang', perms: '', status: 'pending', pw_salt: salt, pw_hash: hash_(salt, r.password),
             note: clean_(r.note, 200), branches: posBranches_().some(function (b) { return b.id === r.branch; }) ? r.branch : '' });
  notify_('admin', 'Nhân viên mới đăng ký phần mềm bán hàng', name + ' – ' + phone, '/app/#nhan-vien');
  return { pending: true };
};

API.posLogin = function (r) {
  var cache = CacheService.getScriptCache(), key = 'p' + loginKey_(r.login);
  var fails = Number(cache.get(key) || 0);
  if (fails >= 8) throw new Error('Bạn nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút');
  var t = posTable_('NhanVien'), nv = posFindLogin_(r.login);
  if (!nv) nv = posSeedAdmin_(r.login, r.password);
  // Tài khoản phần mềm bán hàng tách riêng khỏi tài khoản trang CTV: dòng NhanVien cũ tạo từ tài khoản CTV không còn dùng được
  if (nv && nv.ctv_id) nv = null;
  if (!nv || !pwOk_(nv, r.password)) { cache.put(key, String(fails + 1), 900); throw new Error('Sai tên đăng nhập hoặc mật khẩu'); }
  cache.remove(key);
  if (nv.status === 'pending') throw new Error('Tài khoản đang chờ quản lý duyệt');
  if (nv.status === 'locked') throw new Error('Tài khoản đã bị khóa, vui lòng liên hệ quản lý');
  t.update(nv, { last_login: now_() });
  return { token: posNewSession_(nv.id), me: posPublic_(nv) };
};

// Tài khoản Admin khai báo trong tệp TaiKhoanAdmin.gs (biến POS_SEED_ADMINS: username, full_name, salt, hash).
// Lần đăng nhập đầu đúng mật khẩu thì tự tạo dòng Admin trong tab NhanVien.
function posSeedAdmin_(login, pw) {
  if (typeof POS_SEED_ADMINS === 'undefined' || !POS_SEED_ADMINS) return null;
  var id = String(login || '').trim().toLowerCase(), t = posTable_('NhanVien');
  for (var i = 0; i < POS_SEED_ADMINS.length; i++) {
    var a = POS_SEED_ADMINS[i];
    if (String(a.username).toLowerCase() !== id || hash_(a.salt, pw) !== a.hash) continue;
    var row = { id: Utilities.getUuid(), created_at: now_(), full_name: a.full_name || 'EYEMEDI', phone: '', username: id,
                role: 'admin', perms: '', status: 'active', pw_salt: a.salt, pw_hash: a.hash, note: 'Tài khoản Admin chính' };
    t.insert(row);
    return posTable_('NhanVien').find('id', row.id);
  }
  return null;
}

/**
 * ĐẶT MẬT KHẨU ADMIN PHẦN MỀM BÁN HÀNG (cách chắc chắn nhất để vào được):
 * gõ mật khẩu mới vào MAT_KHAU bên dưới → chọn hàm datMatKhauBanHang → Chạy → xem Nhật ký.
 * Chạy xong nên xóa mật khẩu khỏi dòng MAT_KHAU rồi lưu lại.
 */
function datMatKhauBanHang() {
  var TEN = 'eyemedi.group@gmail.com';   // tên đăng nhập (hoặc số điện thoại)
  var MAT_KHAU = '';                      // gõ mật khẩu mới vào giữa hai dấu nháy
  var HO_TEN = 'EYEMEDI';
  if (String(MAT_KHAU).length < 6) { Logger.log('Hãy gõ mật khẩu mới (tối thiểu 6 ký tự) vào dòng MAT_KHAU rồi chạy lại.'); return; }
  var t = posTable_('NhanVien'), nv = posFindLogin_(TEN), salt = Utilities.getUuid();
  var ch = { pw_salt: salt, pw_hash: hash_(salt, MAT_KHAU), role: 'admin', status: 'active', ctv_id: '' };
  if (nv) t.update(nv, ch);
  else {
    var phone = normPhone_(TEN);
    t.insert({ id: Utilities.getUuid(), created_at: now_(), full_name: HO_TEN, phone: phone, username: phone ? '' : TEN.trim().toLowerCase(),
               role: 'admin', perms: '', status: 'active', pw_salt: salt, pw_hash: ch.pw_hash, note: 'Tài khoản Admin chính', ctv_id: '', branches: '' });
  }
  CacheService.getScriptCache().remove('p' + loginKey_(TEN));
  Logger.log('Xong: ' + (nv ? 'đã đặt lại mật khẩu' : 'đã tạo tài khoản Admin') + ' cho ' + TEN + ' và gỡ tạm khóa. Đăng nhập eyemedi.vn/app bằng tên này và mật khẩu vừa gõ.');
}

/**
 * MỞ KHÓA ĐĂNG NHẬP PHẦN MỀM BÁN HÀNG: chọn hàm moKhoaBanHang → Chạy.
 * Gỡ tạm khóa 15 phút do nhập sai nhiều lần cho tài khoản Admin chính (hoặc tên/SĐT ghi ở TEN), và ghi kết quả kiểm tra vào Nhật ký.
 */
function moKhoaBanHang() {
  var TEN = '';   // để trống = tài khoản Admin chính khai báo cuối tệp
  var ids = TEN ? [TEN] : (typeof POS_SEED_ADMINS === 'undefined' ? [] : POS_SEED_ADMINS.map(function (a) { return a.username; }));
  if (!ids.length) { Logger.log('Tệp Code.gs đang dán CHƯA có phần khai báo tài khoản Admin ở cuối. Hãy dán lại bản Code.gs đầy đủ rồi triển khai Phiên bản mới.'); return; }
  var c = CacheService.getScriptCache();
  ids.forEach(function (id) {
    c.remove('p' + loginKey_(id));
    var nv = posFindLogin_(id);
    Logger.log(id + ': đã gỡ tạm khóa. ' + (nv ? 'Đã có tài khoản trong tab NhanVien (trạng thái ' + nv.status + ', vai trò ' + nv.role + ').' : 'Chưa có trong tab NhanVien, sẽ tự tạo ở lần đăng nhập đúng mật khẩu đầu tiên.'));
  });
}

API.posLogout = function (r) {
  var t = posTable_('PhienNV'), s = t.find('token', String(r.token || ''));
  if (s) t.remove(s);
  CacheService.getScriptCache().remove('pn_' + r.token);
  return true;
};

API.posChangePassword = function (r) {
  var nv = posAuth_(r);
  if (!pwOk_(nv, r.old_password)) throw new Error('Mật khẩu hiện tại không đúng');
  if (String(r.new_password || '').length < 6) throw new Error('Mật khẩu mới tối thiểu 6 ký tự');
  var salt = Utilities.getUuid();
  posTable_('NhanVien').update(nv, { pw_salt: salt, pw_hash: hash_(salt, r.new_password) });
  return true;
};

API.posLoad = function (r) {
  var nv = posAuth_(r);
  var out = { me: posPublic_(nv), products: posData_('product'), customers: posCustomersFor_(nv),
              ctvs: posData_('ctv'), orders: posOrders_(nv), contracts: posCan_(nv, 'quan_tri') ? posData_('contract') : [],
              wkc: posData_('wkc').filter(function (c) { return posCan_(nv, 'quan_tri') || c.staffId === nv.id; }), wkcfg: posData_('wkcfg')[0] || {}, shifts: posShifts_(nv), shiftCa: posShiftCa_(), staffNames: posTable_('NhanVien').all().filter(function (x) { return x.status === 'active'; }).map(function (x) { return { id: x.id, name: x.full_name, branches: String(x.branches || '').split(',').filter(String), lich: x.role !== 'admin' && posPerms_(x).indexOf('lich_lam') >= 0 }; }), stockLog: [], branches: posBranches_(), oldBranches: posBranchesAll_().filter(function (b) { return b.deleted; }).map(function (b) { return { id: b.id, name: b.name }; }), myBranches: posMyBranches_(nv), bank: posBank_(), banks: posBanks_() };
  try { out.att = posAttState_(nv); } catch (e) {}
  if (PropertiesService.getScriptProperties().getProperty('POS_NO_AUTOWEB')) out.noAutoWeb = true;   // Admin đã xóa toàn bộ: không tự nạp sản phẩm từ trang web
  if (posCan_(nv, 'kho') || posCan_(nv, 'bao_cao')) {
    var ksh = posSheet_('PosKho'), kh = SHEETS.PosKho, kn = ksh.getLastRow() - 1, k = [];
    if (kn > 0) { var kst = Math.max(2, ksh.getLastRow() - 499); k = ksh.getRange(kst, 1, ksh.getLastRow() - kst + 1, kh.length).getValues().map(function (v) { var o = {}; kh.forEach(function (h, j) { o[h] = v[j] === null ? '' : String(v[j]); }); return o; }); }
    out.stockLog = k.map(function (x) {
      return { id: x.id, date: Number(x.created_at), pid: x.product_id, qty: Number(x.qty), type: x.type, note: x.note, staff: x.staff_name, branch: x.branch };
    });
  }
  return out;
};

API.posSave = function (r) {
  var need = { product: null, customer: null, ctv: null, contract: 'quan_tri' }[r.kind];
  if (need === undefined) throw new Error('Loại dữ liệu không hợp lệ');
  var nv = posAuth_(r, need);
  // Sản phẩm: sửa cần quyền san_pham; tạo mới được thêm cho nhân viên bán hàng / kho (tạo nhanh khi lên đơn, nhập hàng)
  var priceOnly = null;
  if (r.kind === 'product' && !posCan_(nv, 'san_pham')) {
    var ex = null; posData_('product').forEach(function (x) { if (x.id === String((r.item || {}).id || '')) ex = x; });
    if (!(posCan_(nv, 'ban_hang') || posCan_(nv, 'kho'))) throw new Error('Bạn chưa được cấp quyền cho việc này');
    if (ex) {   // nhân viên kho chỉ được đổi giá bán khi nhập hàng
      if (!posCan_(nv, 'kho')) throw new Error('Bạn chưa được cấp quyền sửa sản phẩm');
      priceOnly = ex; priceOnly.price = Math.round(num_((r.item || {}).price)); priceOnly.pricePending = false;
    }
  }
  if (priceOnly) { posPut_('product', posNormStock_(priceOnly), nv); return priceOnly; }
  if (r.kind === 'customer' && !posCan_(nv, 'khach_hang') && !posCan_(nv, 'ban_hang')) throw new Error('Bạn chưa được cấp quyền cho việc này');
  if (r.kind === 'ctv' && !posCan_(nv, 'cong_tac_vien')) {   // không có quyền CTV: chỉ được thêm CTV mới khi lên đơn kênh CTV
    var ctvId = String((r.item || {}).id || '');
    if (!posCan_(nv, 'ban_hang') || posData_('ctv').some(function (x) { return x.id === ctvId; })) throw new Error('Bạn chưa được cấp quyền Cộng tác viên');
  }
  var o = posCleanItem_(r.kind, r.item);
  var list = posData_(r.kind), old = null;
  list.forEach(function (x) { if (x.id === o.id) old = x; });
  if (r.kind === 'product') {
    list.forEach(function (x) { if (x.id !== o.id && String(x.sku).toLowerCase() === String(o.sku).toLowerCase()) throw new Error('Mã SKU đã tồn tại'); });
    if (old) { o.stocks = old.stocks; o.stock = old.stock; }   // tồn kho chỉ đổi qua phiếu kho / đơn
    else {
      var b0 = r.branch && posMyBranches_(nv).indexOf(r.branch) >= 0 ? r.branch : posFirstBranch_();
      o.stocks = {}; if (!o.service) o.stocks[b0] = Math.round(num_(o.stock));
      if (o.stock) posLog_(nv, o.id, o.stock, 'nhap', 'Tồn ban đầu', b0);
    }
    posNormStock_(o);
  }
  if (r.kind === 'customer') {
    list.forEach(function (x) {
      if (x.id !== o.id && x.phone === o.phone) throw new Error(posCustOk_(nv, x) ? 'Số điện thoại này đã có khách hàng' : 'Số điện thoại này đã là khách của chi nhánh khác');
    });
    if (old && !posCustOk_(nv, old)) throw new Error('Khách hàng này thuộc chi nhánh khác');
    // Nhân viên (không phải Admin): không sửa tên, SĐT, ghi chú, chi nhánh của khách đã có; vẫn lưu đơn kính, chăm sóc
    if (old && !posCan_(nv, 'kh_sua')) {
      ['name', 'phone', 'note'].forEach(function (k) { if (String(o[k] || '') !== String(old[k] || '')) throw new Error('Bạn chưa được cấp quyền sửa thông tin khách hàng'); });
      o.branchId = old.branchId || '';
    }
    if (!old) o.createdAt = Date.now(); else o.createdAt = old.createdAt;
    if (old && old.bookings) o.bookings = old.bookings; else delete o.bookings;   // lịch sử đặt lịch chỉ đổi qua posBookingSet
    var mine = posMyBranches_(nv), want = String(o.branchId || r.branch || '');
    if (posSeeAllCust_(nv)) o.branchId = want && posBranches_().some(function (b) { return b.id === want; }) ? want : (old && old.branchId) || mine[0] || '';
    else o.branchId = old && old.branchId ? old.branchId : (mine.indexOf(want) >= 0 ? want : mine[0] || '');
    if (old && !old.branchId && !o.branchId) o.branchId = posCustomersFor_({ _perms: ['moi_chi_nhanh'] }, [old])[0].branchId || '';
  }
  posPut_(r.kind, o, nv);
  return o;
};

// Nhập / cập nhật hàng loạt khách hàng từ file (khớp theo số điện thoại).
// Khách đã có: cập nhật tên; ghi chú, đơn kính chỉ ghi đè khi file có giá trị.
// Nhập lịch sử đơn từ phần mềm cũ (file xuất đơn hàng). Đơn cũ: không trừ kho, không ghi sổ quỹ; bỏ qua mã đơn đã nhập.
// Khách có SĐT: tạo / cập nhật khách (đơn kính lấy theo đơn mới nhất). Khách không SĐT: chỉ ghi tên trên đơn.
API.posImportHistory = function (r) {
  var nv = posAuth_(r, 'quan_tri');
  var br = String(r.branch || '');
  if (!posBranches_().some(function (b) { return b.id === br; })) throw new Error('Chọn chi nhánh nhận đơn');
  var list = r.orders || [];
  if (!list.length || list.length > 300) throw new Error('Danh sách đơn không hợp lệ (tối đa 300 đơn mỗi lần)');
  var sh = posSheet_('PosDon'), head = SHEETS.PosDon, n = sh.getLastRow() - 1, have = {};
  if (n > 0) sh.getRange(2, head.indexOf('json') + 1, n, 1).getValues().forEach(function (v) { try { var j = JSON.parse(v[0]); if (j.extCode) have[j.extCode] = 1; if (j.code) have[j.code] = 1; } catch (e) {} });
  var prods = {}; posData_('product').forEach(function (p) { prods[String(p.sku).toLowerCase()] = p; });
  var byPhone = {}; posData_('customer').forEach(function (c) { if (c.phone) byPhone[c.phone] = c; });
  var touched = {}, rows = [], skip = 0, newC = 0, now = now_(), brName = posBranchName_(br);
  // nằm trong JSON nên giữ dấu + - và xuống dòng
  var txt = function (v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, n); };
  var cleanRx = function (x) {
    if (!x || typeof x !== 'object') return null;
    var e = function (o) { o = o || {}; return { sph: txt(o.sph, 12), cyl: txt(o.cyl, 12), ax: txt(o.ax, 6), add: txt(o.add, 12) }; };
    return { od: e(x.od), os: e(x.os), pd: txt(x.pd, 12), note: txt(x.note, 1000) };
  };
  list.slice().sort(function (a, b) { return num_(a.date) - num_(b.date); }).forEach(function (g) {
    var ext = clean_(g.extCode, 40);
    if (!ext || have[ext]) { skip++; return; }
    have[ext] = 1;
    var items = (g.items || []).slice(0, 50).map(function (i) {
      var p = prods[String(i.sku || '').toLowerCase()];
      return { pid: '', name: clean_(i.name, 200)   // đơn cũ: không gắn mã SP để hủy / xóa đơn không cộng kho
             , sku: clean_(i.sku, 60), cat: p ? p.cat || '' : '', price: Math.round(num_(i.price)),
               cost: p ? Math.round(num_(p.cost)) : 0, qty: Math.max(1, Math.round(num_(i.qty))) };
    });
    if (!items.length) { skip++; return; }
    var date = num_(g.date) || Date.now(), rx = cleanRx(g.rx), phone = normPhone_(g.phone) || '', cu = null;
    if (phone) {
      cu = byPhone[phone];
      if (!cu) { cu = { id: Utilities.getUuid().slice(0, 12), name: clean_(g.name, 80) || 'Khách ' + phone, phone: phone, note: '', rx: null, createdAt: date, branchId: br }; byPhone[phone] = cu; newC++; }
      if (rx && (rx.od.sph || rx.os.sph || !cu.rx)) posRxPush_(cu, rx, date, 'Nhập file');   // toa mới vào lịch sử, không đè toa cũ
      touched[cu.id] = cu;
    }
    var sub = items.reduce(function (a, i) { return a + i.price * i.qty; }, 0), total = Math.round(num_(g.total)) || sub;
    var st = g.status === 'pending' ? 'pending' : 'done';
    var o = { id: Utilities.getUuid().slice(0, 12), code: ext, extCode: ext, date: date, status: st,
      channel: CHANNELS_OK_.indexOf(g.channel) >= 0 ? g.channel : 'pos', method: 'cash',
      customerId: cu ? cu.id : '', customerName: cu ? '' : clean_(g.name, 80), items: items,
      subtotal: sub, discount: Math.max(0, sub - total), shipFee: Math.max(0, total - sub), total: total,
      paid: st === 'done' ? total : 0, cashed: st === 'done', staffId: '', staffName: clean_(g.staff, 80) || 'Hệ thống cũ',
      branchId: br, branchName: brName, note: txt(g.note, 1000), rx: rx, imported: true,
      history: [{ t: date, by: 'Nhập từ phần mềm cũ', status: st }] };
    if (st === 'done') { o.paidAt = date; o.doneAt = date; }
    var rec = { code: o.code, id: o.id, created_at: now, staff_id: '', staff_name: o.staffName, channel: o.channel, status: o.status,
                customer_id: o.customerId, total: o.total, updated_at: now, json: JSON.stringify(o), branch: br };
    rows.push(head.map(function (h) { return rec[h] === undefined ? '' : String(rec[h]); }));
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
  posPutMany_(Object.keys(touched).map(function (k) { return touched[k]; }), nv, 'customer');
  return { added: rows.length, skipped: skip, newCustomers: newC, orders: posOrders_(nv), customers: posCustomersFor_(nv) };
};

API.posImportCustomers = function (r) {
  var nv = posAuth_(r, null);
  if (!posCan_(nv, 'kh_sua')) throw new Error('Bạn chưa được cấp quyền nhập danh sách khách hàng');
  var items = r.items || [];
  if (!items.length || items.length > 1000) throw new Error('Danh sách khách hàng không hợp lệ (tối đa 1000 dòng mỗi lần)');
  var sh = posSheet_('PosData'), head = SHEETS.PosData, n = sh.getLastRow() - 1;
  var vals = n > 0 ? sh.getRange(2, 1, n, head.length).getValues() : [];
  var ik = head.indexOf('kind'), ii = head.indexOf('id'), ij = head.indexOf('json'), iu = head.indexOf('updated_at'), ib = head.indexOf('updated_by');
  var byPhone = {}, now = now_(), add = [], upd = 0, same = 0, bad = 0, other = 0, dirty = false;
  var mineB = posMyBranches_(nv), impBr = mineB.indexOf(String(r.branch || '')) >= 0 || (posSeeAllCust_(nv) && r.branch && r.branch !== 'all') ? String(r.branch) : (mineB[0] || '');
  vals.forEach(function (v, i) {
    if (String(v[ik]) !== 'customer') return;
    try { var c = JSON.parse(v[ij]); if (c.phone) byPhone[c.phone] = { i: i, c: c }; } catch (e) {}
  });
  items.forEach(function (it) {
    var o; try { o = posCleanItem_('customer', it); } catch (e) { bad++; return; }
    var hit = byPhone[o.phone];
    if (hit) {
      var c = hit.c, before = JSON.stringify(c);
      if (!posCustOk_(nv, c)) { other++; return; }
      if (o.name) c.name = o.name;
      if (o.note) c.note = o.note;
      if (o.rx) c.rx = o.rx;
      if (JSON.stringify(c) === before) { same++; return; }
      var v = vals[hit.i]; v[ij] = JSON.stringify(c); v[iu] = now; v[ib] = nv.full_name; dirty = true; upd++;
    } else {
      o.createdAt = Date.now(); delete o.id; o.id = Utilities.getUuid().slice(0, 12); o.branchId = impBr;
      var row = head.map(function (h) { return { kind: 'customer', id: o.id, updated_at: now, updated_by: nv.full_name, json: JSON.stringify(o) }[h] || ''; });
      add.push(row); byPhone[o.phone] = { i: -1, c: o };
    }
  });
  if (dirty) sh.getRange(2, 1, vals.length, head.length).setValues(vals);
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, head.length).setValues(add);
  return { added: add.length, updated: upd, same: same, invalid: bad, otherBranch: other, customers: posCustomersFor_(nv) };
};
// Nhập / cập nhật hàng loạt sản phẩm lấy từ trang web (khớp theo webId, rồi theo SKU).
// Sản phẩm đã có: chỉ cập nhật giá bán (trừ khi keepPrice), tên, nhóm, thương hiệu; giữ giá vốn và tồn kho.
API.posImportProducts = function (r) {
  var nv = posAuth_(r, 'san_pham');
  var items = r.items || [];
  if (!items.length || items.length > 400) throw new Error('Danh sách sản phẩm không hợp lệ');
  var t = posTable_('PosData'), rows = t.all(), byWeb = {}, bySku = {};
  rows.forEach(function (row) {
    if (row.kind !== 'product') return;
    var p; try { p = JSON.parse(row.json); } catch (e) { return; }
    var e = { row: row, p: p };
    if (p.webId) byWeb[p.webId] = e;
    bySku[String(p.sku).toLowerCase()] = e;
  });
  var add = [], upd = 0, same = 0, now = now_();
  items.forEach(function (it) {
    var o = posCleanItem_('product', it);
    var e = (o.webId && byWeb[o.webId]) || bySku[String(o.sku).toLowerCase()];
    if (e) {
      var p = e.p, before = JSON.stringify(p);
      p.webId = o.webId; p.name = o.name; p.cat = o.cat; p.brand = o.brand; p.service = o.service;
      if (o.frameSize) p.frameSize = o.frameSize;   // thông số gọng lấy từ mục Kích thước trên web
      if (!(it.keepPrice && p.price > 0 && !p.pricePending)) { p.price = o.price; if (o.pricePending) p.pricePending = true; }
      posNormStock_(p);
      var json = JSON.stringify(p);
      if (json === before) { same++; return; }
      t.update(e.row, { updated_at: now, updated_by: nv.full_name, json: json }); upd++;
    } else {
      if (bySku[String(o.sku).toLowerCase()]) return;
      o.stocks = {}; o.stock = o.service ? null : 0; delete o.keepPrice;
      posNormStock_(o);
      add.push(['product', o.id, now, nv.full_name, JSON.stringify(o)].map(cell_));
      bySku[String(o.sku).toLowerCase()] = { p: o };
    }
  });
  if (add.length) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PosData');
    sh.getRange(sh.getLastRow() + 1, 1, add.length, SHEETS.PosData.length).setValues(add);
  }
  return { added: add.length, updated: upd, same: same, products: posData_('product') };
};

API.posDelete = function (r) {
  var need = { product: 'san_pham', ctv: 'cong_tac_vien', customer: null, contract: 'quan_tri' }[r.kind];
  if (need === undefined) throw new Error('Loại dữ liệu không hợp lệ');
  var nv = posAuth_(r, need);
  if (r.kind === 'customer') {
    if (!posCan_(nv, 'kh_xoa')) throw new Error('Bạn chưa được cấp quyền xóa khách hàng');
    var c = null; posData_('customer').forEach(function (x) { if (x.id === String(r.id || '')) c = x; });
    if (c && !posCustOk_(nv, c)) throw new Error('Khách hàng này thuộc chi nhánh khác');
  }
  posDel_(r.kind, String(r.id || ''));
  return true;
};

/* Giảm giá từng sản phẩm: price = giá sau giảm; giữ op (giá gốc 1 sp), dt ('vnd'|'pct'), dv (mức giảm) để in hóa đơn và sửa đơn */
function posItemDisc_(i, out) {
  var op = Math.round(num_(i.op));
  if (op > out.price) { out.op = op; out.dt = i.dt === 'pct' ? 'pct' : 'vnd'; out.dv = Math.max(0, num_(i.dv)); }
  return out;
}

API.posCreateOrder = function (r) {
  var nv = posAuth_(r, 'ban_hang');
  var o = JSON.parse(JSON.stringify(r.order || {}));
  if (!o.items || !o.items.length) throw new Error('Đơn chưa có sản phẩm');
  var dt = posTable_('PosDon');
  if (o.extCode && dt.all().some(function (x) { try { return JSON.parse(x.json).extCode === o.extCode; } catch (e) { return false; } }))
    return { duplicate: true };
  var br = String(o.branchId || ''); posCheckBranch_(nv, br);
  var draftRow = null, isDraft = o.status === 'draft';
  var depAdd = o.depAdd; delete o.depAdd; delete o.deps; delete o.dep; delete o.depBack;
  if (o.draftId) {
    draftRow = dt.find('id', String(o.draftId));
    if (!draftRow || draftRow.status !== 'draft') throw new Error('Đơn nháp không còn, có thể đã được chốt hoặc xóa');
    if (!posCan_(nv, 'don_tat_ca') && !posOrderMine_(nv, draftRow)) throw new Error('Đơn nháp này do nhân viên khác tạo');
    var dj = JSON.parse(draftRow.json);
    if (dj.deps && dj.deps.length) { o.deps = dj.deps; o.dep = posDepSum_(o); }   // tiền cọc đã nhận: chỉ tin dữ liệu máy chủ
  }
  var prods = {}; posData_('product').forEach(function (p) { prods[p.id] = p; });
  o.items = o.items.map(function (i) {
    var p = prods[i.pid]; if (!p) throw new Error('Sản phẩm "' + clean_(i.name, 80) + '" không còn trong danh mục');
    var L = posLine_(p, i), q = posBaseQty_(L);
    var have = p.service ? 0 : num_((p.stocks || {})[br]);
    if (!p.service && !isDraft && !r.allowNegative && have < q) throw new Error('"' + p.name + '" chỉ còn ' + have + ' tại chi nhánh ' + posBranchName_(br));
    return L;
  });
  o.subtotal = o.items.reduce(function (a, i) { return a + i.price * i.qty; }, 0);
  o.discount = Math.max(0, Math.min(o.subtotal, Math.round(num_(o.discount))));
  o.shipFee = Math.max(0, Math.round(num_(o.shipFee)));
  o.total = o.subtotal - o.discount + o.shipFee;
  depAdd = posDepCheck_(o, depAdd);
  o.channel = CHANNELS_OK_.indexOf(o.channel) >= 0 ? o.channel : 'pos';
  var want = String(o.status || '');
  o.status = ['draft', 'pending', 'pushed', 'shipping', 'done'].indexOf(want) >= 0 ? want : (o.channel === 'pos' ? 'done' : 'pending');
  if (['cash', 'bank', 'card', 'cod'].indexOf(o.method) < 0) o.method = 'cash';
  var paidNow = o.status === 'done' || o.paidNow === true; delete o.paidNow; delete o.draftId;
  if (draftRow) { o.id = draftRow.id; o.code = draftRow.code; } else { o.id = Utilities.getUuid().slice(0, 12); o.code = posNextCode_(); }
  o.date = Date.now();
  var pick = { sellerId: o.sellerId, careId: o.careId }; delete o.sellerId; delete o.careId;
  o.staffId = nv.id; o.staffName = nv.full_name; o.createdById = nv.id; o.createdByName = nv.full_name; o.branchId = br; o.branchName = posBranchName_(br);
  o.careId = ''; o.careName = ''; posOrderStaff_(o, pick);
  // Hoa hồng nhân viên bán hàng theo % của chi nhánh (tính trên tiền hàng sau giảm giá, không gồm phí giao)
  // % theo danh mục sản phẩm nếu chi nhánh có đặt riêng, không thì dùng % mặc định; giảm giá chia đều theo tỉ lệ tiền hàng
  posOrderCom_(o);
  o.history = [{ t: o.date, by: nv.full_name, status: o.status }];
  ['note', 'address'].forEach(function (k) { o[k] = clean_(o[k], 500); });
  posShipInfo_(o, o);
  var paidIn = Math.round(num_(o.paid));
  if (o.status === 'draft') { o.paid = 0; o.cashed = false; }
  else if (paidNow) { o.paid = Math.max(o.total, paidIn); o.paidAt = o.date; o.cashed = true; if (o.status === 'done') o.doneAt = o.date; }
  else { o.paid = 0; o.cashed = false; }
  var updated = o.status === 'draft' ? [] : posStock_(nv, posStockLines_(o.items), -1, 'ban', o.code, br);
  posDepAdd_(nv, o, depAdd);
  if (!o.cashed) o.paid = posDepSum_(o);
  var rec = { code: o.code, id: o.id, staff_id: o.staffId, staff_name: o.staffName, channel: o.channel,
              status: o.status, customer_id: o.customerId || '', total: o.total, updated_at: now_(), json: JSON.stringify(o), branch: br };
  if (draftRow) dt.update(draftRow, rec); else { rec.created_at = now_(); dt.insert(rec); }
  if (o.cashed) posCashForOrder_(nv, o, 'done');
  return { order: o, products: updated };
};
function posOrderCom_(o) {
  var bObj = {}; posBranches_().forEach(function (x) { if (x.id === o.branchId) bObj = x; });
  var byCat = bObj.commissionByCat || {}, keep = o.subtotal ? (o.subtotal - o.discount) / o.subtotal : 0, com = 0;
  o.items.forEach(function (i) {
    i.rate = byCat.hasOwnProperty(i.cat) ? num_(byCat[i.cat]) : num_(bObj.commissionRate);
    com += i.price * i.qty * keep * i.rate / 100;
  });
  o.staffRate = num_(bObj.commissionRate); o.staffCommission = Math.round(com);
}
var CHANNELS_OK_ = ['pos', 'facebook', 'zalo', 'chatbot', 'ctv', 'web', 'shopee'];

// Ghi nhận khách đã thanh toán (tiền mặt / chuyển khoản) trước khi giao xong
API.posOrderPay = function (r) {
  var nv = posAuth_(r, 'xu_ly_don');
  var t = posTable_('PosDon'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy đơn');
  posOrderBrCheck_(nv, row);
  if (!posCan_(nv, 'don_tat_ca') && !posOrderMine_(nv, row)) throw new Error('Đơn này do nhân viên khác phụ trách');
  var o = JSON.parse(row.json);
  if (o.status === 'cancelled' || o.status === 'draft') throw new Error('Đơn chưa chốt hoặc đã hủy');
  if (posCashed_(o)) throw new Error('Đơn đã ghi nhận thanh toán');
  if (['cash', 'bank', 'card', 'cod'].indexOf(r.method) >= 0) o.method = r.method;
  o.paid = o.total; o.paidAt = Date.now(); o.cashed = true;
  o.history = (o.history || []).concat([{ t: o.paidAt, by: nv.full_name, status: o.status, paid: true }]);
  t.update(row, { updated_at: now_(), json: JSON.stringify(o) });
  posCashForOrder_(nv, o, 'done');
  return { order: o };
};
// Admin xóa một khoản cọc nhập nhầm: hủy phiếu thu của khoản đó, giữ dấu vết trong sổ quỹ
API.posOrderDepDel = function (r) {
  var nv = posAuth_(r, 'quan_tri');
  var t = posTable_('PosDon'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy đơn');
  var o = JSON.parse(row.json), d = (o.deps || []).filter(function (x) { return x.id === String(r.depId || ''); })[0];
  if (!d) throw new Error('Không tìm thấy khoản cọc');
  if (posCashed_(o) || o.status === 'cancelled') throw new Error('Đơn đã thanh toán hoặc đã hủy, không xóa khoản cọc được');
  var q = posTable_('PosQuy'), c = q.find('id', d.cid);
  if (c && c.status !== 'void') q.update(c, { status: 'void', note: (c.note ? c.note + ' · ' : '') + 'Hủy bởi ' + nv.full_name + ': xóa khoản cọc nhập nhầm' });
  o.deps = o.deps.filter(function (x) { return x !== d; }); o.dep = posDepSum_(o); o.paid = o.dep;
  t.update(row, { updated_at: now_(), json: JSON.stringify(o) });
  return { order: o };
};
// Cài đặt kết nối SPX: lưu ở Script Properties, không trả lại khóa đầy đủ
var POS_SPX_KEYS = ['SPX_APP_ID', 'SPX_APP_SECRET', 'SPX_USER_ID', 'SPX_SHOP_ID', 'SPX_ENV'];
function posMask_(v) { v = String(v || ''); return !v ? '' : v.length <= 4 ? '••••' : '••••' + v.slice(-4); }
/* Kênh truy cập web (Fanpage, Instagram, TikTok, Threads…): Admin thêm/sửa, nhân viên có quyền báo cáo xem. Lưu ở PosData kind 'webkenh' */
API.posWebKenhGet = function (r) {
  posAuth_(r, 'bao_cao');
  return { list: ((posData_('webkenh')[0] || {}).list) || [] };
};
API.posWebKenhSave = function (r) {
  var nv = posAuth_(r, 'quan_tri');
  var seen = {}, list = (Array.isArray(r.list) ? r.list : []).slice(0, 60).map(function (k) {
    var ma = String((k || {}).ma || '').toLowerCase().replace(/[^a-z0-9\-_]/g, '').slice(0, 40);
    return { ma: ma, ten: clean_((k || {}).ten, 80), nenTang: clean_((k || {}).nenTang, 30), link: clean_((k || {}).link, 300) };
  }).filter(function (k) { if (!k.ma || !k.ten || seen[k.ma]) return false; seen[k.ma] = 1; return true; });
  posPut_('webkenh', { id: 'list', list: list }, nv);
  return { list: list };
};
API.posSpxGet = function (r) {
  posAuth_(r, 'quan_tri');
  var p = PropertiesService.getScriptProperties(), out = {};
  POS_SPX_KEYS.forEach(function (k) { var v = p.getProperty(k) || ''; out[k] = (k === 'SPX_ENV' || k === 'SPX_SHOP_ID' || k === 'SPX_USER_ID') ? v : posMask_(v); });
  out.saved = !!(p.getProperty('SPX_APP_ID') && p.getProperty('SPX_APP_SECRET'));
  return out;
};
API.posSpxSave = function (r) {
  posAuth_(r, 'quan_tri');
  var p = PropertiesService.getScriptProperties(), v = r.values || {};
  POS_SPX_KEYS.forEach(function (k) {
    if (v[k] === undefined || v[k] === null) return;
    var x = String(v[k]).trim().slice(0, 500);
    if (x.indexOf('••••') === 0) return;   // ô chưa sửa, giữ khóa cũ
    if (x) p.setProperty(k, x); else if (r.clear) p.deleteProperty(k);
  });
  return API.posSpxGet(r);
};

// Sửa đơn: đơn chưa thanh toán sửa được hàng và tiền (kho tự cộng/trừ phần chênh); đơn đã thanh toán chỉ sửa thông tin giao hàng
API.posOrderUpdate = function (r) {
  var nv = posAuth_(r, 'ban_hang');
  var t = posTable_('PosDon'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy đơn');
  posOrderBrCheck_(nv, row);
  if (!posCan_(nv, 'don_tat_ca') && !posOrderMine_(nv, row)) throw new Error('Đơn này do nhân viên khác phụ trách');
  var o = JSON.parse(row.json), n = r.order || {}, updated = [];
  if (o.status === 'cancelled' || o.status === 'draft') throw new Error('Đơn đã hủy hoặc là đơn nháp');
  ['note', 'address'].forEach(function (k) { if (n[k] !== undefined) o[k] = clean_(n[k], 500); });
  if (n.customerId !== undefined) o.customerId = n.customerId || null;
  if (n.rx !== undefined) o.rx = posCleanRx_(n.rx);   // toa kính chọn cho đơn (đặt tròng)
  // Đơn đã thanh toán/hoàn thành: chỉ Admin đổi nhân viên tạo đơn, nhân viên chốt sale
  if (posCan_(nv, 'quan_tri') || !(posCashed_(o) || o.status === 'done')) posOrderStaff_(o, { sellerId: n.sellerId, careId: n.careId });
  posShipInfo_(o, { carrier: n.carrier !== undefined ? n.carrier : o.carrier, trackingCode: n.trackingCode !== undefined ? n.trackingCode : o.trackingCode });
  var depAdd = null;
  if (!r.infoOnly) {
    var paidDone = posCashed_(o) || o.status === 'done', oldTotal = num_(o.total), oldMethod = o.method;
    if (paidDone && !posCan_(nv, 'quan_tri')) throw new Error('Đơn đã thanh toán, chỉ Admin sửa được sản phẩm và tiền');
    if (!n.items || !n.items.length) throw new Error('Đơn chưa có sản phẩm');
    var prods = {}; posData_('product').forEach(function (p) { prods[p.id] = p; });
    var items = n.items.map(function (i) {
      var p = prods[i.pid]; if (!p) throw new Error('Sản phẩm "' + clean_(i.name, 80) + '" không còn trong danh mục');
      return posLine_(p, i, o.items);
    });
    var d = {};
    o.items.forEach(function (i) { d[i.pid] = (d[i.pid] || 0) + posBaseQty_(i); });
    items.forEach(function (i) { d[i.pid] = (d[i.pid] || 0) - posBaseQty_(i); });
    var back = [], take = [];
    Object.keys(d).forEach(function (pid) { if (d[pid] > 0) back.push({ pid: pid, qty: d[pid] }); if (d[pid] < 0) take.push({ pid: pid, qty: -d[pid] }); });
    updated = posStock_(nv, back, 1, 'huy', 'Sửa đơn ' + o.code, o.branchId).concat(posStock_(nv, take, -1, 'ban', 'Sửa đơn ' + o.code, o.branchId));
    o.items = items;
    o.subtotal = items.reduce(function (a, i) { return a + i.price * i.qty; }, 0);
    o.discount = Math.max(0, Math.min(o.subtotal, Math.round(num_(n.discount))));
    o.shipFee = Math.max(0, Math.round(num_(n.shipFee)));
    o.total = o.subtotal - o.discount + o.shipFee;
    if (n.depAdd && paidDone) throw new Error('Đơn đã thanh toán, không nhận cọc nữa');
    depAdd = posDepCheck_(o, n.depAdd);
    if (['cash', 'bank', 'card', 'cod'].indexOf(n.method) >= 0 && !(paidDone && n.method === 'cod')) o.method = n.method;
    if (CHANNELS_OK_.indexOf(n.channel) >= 0) o.channel = n.channel;
    posOrderCom_(o);
    // Đơn đã thu tiền: ghi phần chênh lệch vào sổ quỹ
    // Đổi hình thức thanh toán (tiền mặt / chuyển khoản): chuyển tiền giữa hai quỹ
    if (posCashed_(o)) {
      var oldF = posFundFor_(oldMethod), newF = posFundFor_(o.method), diff = o.total - oldTotal, moved = oldTotal - posDepSum_(o);   // tiền cọc nằm ở quỹ đã nhận cọc, không chuyển
      try {
        if (oldF !== newF && moved > 0) {
          posCashInsert_(nv, { type: 'chi', fund: oldF, category: 'Chuyển quỹ', amount: moved, note: 'Đổi hình thức thanh toán đơn ' + o.code, ref: 'sang ' + newF, auto: true, branch: o.branchId });
          posCashInsert_(nv, { type: 'thu', fund: newF, category: 'Chuyển quỹ', amount: moved, note: 'Đổi hình thức thanh toán đơn ' + o.code, ref: 'từ ' + oldF, auto: true, branch: o.branchId });
        }
        if (diff) posCashInsert_(nv, { type: diff > 0 ? 'thu' : 'chi', fund: newF, category: diff > 0 ? 'Bán hàng' : 'Hoàn tiền khách', amount: Math.abs(diff),
          note: (diff > 0 ? 'Thu thêm' : 'Trả lại khách') + ' do sửa đơn ' + o.code, ref: o.code, auto: true, branch: o.branchId });
      } catch (e) { Logger.log('Không ghi được sổ quỹ: ' + e); }
      o.paid = o.total;
    }
    if (o.ctvId && o.commission) { var c = posData_('ctv').filter(function (x) { return x.id === o.ctvId; })[0]; if (c) o.commission = Math.round((o.subtotal - o.discount) * num_(c.rate) / 100); }
  }
  posDepAdd_(nv, o, depAdd);
  if (!posCashed_(o)) o.paid = posDepSum_(o);
  o.history = (o.history || []).concat([{ t: Date.now(), by: nv.full_name, status: o.status, edited: true }]);
  t.update(row, { total: o.total, channel: o.channel, customer_id: o.customerId || '', staff_id: o.staffId || row.staff_id, staff_name: o.staffName || row.staff_name, updated_at: now_(), json: JSON.stringify(o) });
  return { order: o, products: updated };
};

// Tài khoản ngân hàng in mã VietQR trên hóa đơn chuyển khoản (Admin cài đặt).
// Mỗi tài khoản: branches = chi nhánh dùng riêng; shared = dùng cho chi nhánh chưa có tài khoản riêng.
// Mỗi chi nhánh chỉ thuộc một tài khoản. Chưa có POS_BANKS thì lấy tài khoản cũ POS_BANK làm tài khoản dùng chung.
function posBanks_() {
  var p = PropertiesService.getScriptProperties(), l = null, old = null;
  try { l = JSON.parse(p.getProperty('POS_BANKS') || 'null'); } catch (e) {}
  if (l) return l;
  try { old = JSON.parse(p.getProperty('POS_BANK') || 'null'); } catch (e) {}
  return old ? [{ id: 'tk0', bin: old.bin, bankName: old.bankName, account: old.account, name: old.name, branches: [], shared: true }] : [];
}
function posBanksPut_(l) { PropertiesService.getScriptProperties().setProperty('POS_BANKS', JSON.stringify(l)); return l; }
// Tài khoản dùng chung: cho app bản cũ chưa biết nhiều tài khoản
function posBank_() { return posBanks_().filter(function (b) { return b.shared; })[0] || null; }
function posBankClean_(b) {
  var bin = String(b.bin || '').replace(/\D/g, ''), acc = String(b.account || '').replace(/[^0-9A-Za-z]/g, '');
  if (bin.length !== 6) throw new Error('Mã ngân hàng (BIN) phải gồm 6 số');
  if (acc.length < 4 || acc.length > 19) throw new Error('Số tài khoản không hợp lệ');
  return { bin: bin, bankName: clean_(b.bankName, 60), account: acc, name: clean_(b.name, 60).toUpperCase() };
}
API.posBankSet = function (r) {
  posAuth_(r, 'quan_tri');
  var b = r.bank || {}, v = posBankClean_(b), l = posBanks_(), ids = posBranches_().map(function (x) { return x.id; });
  v.branches = (Array.isArray(b.branches) ? b.branches : []).filter(function (x) { return ids.indexOf(x) >= 0; });
  v.shared = b.shared === true;
  if (!v.branches.length && !v.shared) throw new Error('Chọn ít nhất một chi nhánh áp dụng');
  var at = -1;
  l.forEach(function (x, i) { if (b.id && x.id === b.id) at = i; });
  if (b.id && at < 0) throw new Error('Tài khoản này đã bị xóa, hãy tải lại trang');
  if (at < 0 && l.length >= 20) throw new Error('Tối đa 20 tài khoản');
  v.id = at < 0 ? 'tk' + Utilities.getUuid().slice(0, 8) : b.id;
  l.forEach(function (x) {
    x.branches = (x.branches || []).filter(function (k) { return v.branches.indexOf(k) < 0; });
    if (v.shared) x.shared = false;
  });
  if (at < 0) l.push(v); else l[at] = v;
  return { banks: posBanksPut_(l) };
};
API.posBankDel = function (r) {
  posAuth_(r, 'quan_tri');
  return { banks: posBanksPut_(posBanks_().filter(function (x) { return x.id !== String(r.id || ''); })) };
};
// App bản cũ: chỉ sửa tài khoản dùng chung, giữ nguyên tài khoản riêng của chi nhánh
API.posBankSave = function (r) {
  posAuth_(r, 'quan_tri');
  var v = posBankClean_(r.bank || {}), l = posBanks_(), cur = l.filter(function (x) { return x.shared; })[0];
  if (!cur) { cur = { id: 'tk' + Utilities.getUuid().slice(0, 8), branches: [], shared: true }; l.push(cur); }
  Object.keys(v).forEach(function (k) { cur[k] = v[k]; });
  posBanksPut_(l);
  return { bank: cur };
};

// Xóa hẳn đơn: đơn nháp do người tạo xóa; đơn khác chỉ Admin. Hàng trả về kho, phiếu thu/chi tự động của đơn bị xóa khỏi sổ quỹ.
API.posOrderDelete = function (r) {
  var nv = posAuth_(r, 'ban_hang');
  var t = posTable_('PosDon'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy đơn');
  posOrderBrCheck_(nv, row);
  var o = JSON.parse(row.json), updated = [];
  if (o.status === 'draft' && posDepSum_(o) > 0 && !posCan_(nv, 'quan_tri')) throw new Error('Đơn nháp đã nhận cọc, hãy dùng Hủy đơn để ghi hoàn cọc');
  if (o.status === 'draft') { if (!posCan_(nv, 'don_tat_ca') && !posOrderMine_(nv, row)) throw new Error('Đơn nháp này do nhân viên khác tạo'); }
  else if (!posCan_(nv, 'quan_tri')) throw new Error('Chỉ Admin được xóa đơn đã chốt. Nhân viên dùng Hủy đơn.');
  if (o.status !== 'draft' && o.status !== 'cancelled')
    updated = posStock_(nv, posStockLines_(o.items), 1, 'huy', 'Xóa đơn ' + o.code, o.branchId);
  var q = posTable_('PosQuy'), removed = 0;
  q.all().slice().reverse().forEach(function (x) { if (x.ref === o.code && String(x.auto).toUpperCase() === 'TRUE') { q.remove(x); removed++; } });
  t.remove(row);
  return { id: o.id, products: updated, cashRemoved: removed };
};

/* ---------- Danh mục hàng theo kho: kho chính (chi nhánh đầu) có mọi sản phẩm; kho phụ chỉ có mã đã thêm (có khóa trong stocks) ---------- */
// Ghi nhiều sản phẩm một lần (đọc/ghi Sheet 1 lần cho nhanh)
function posPutMany_(objs, nv, kind) {
  if (!objs.length) return;
  kind = kind || 'product';
  var sh = posSheet_('PosData'), head = SHEETS.PosData, n = sh.getLastRow() - 1;
  var vals = n > 0 ? sh.getRange(2, 1, n, head.length).getValues() : [];
  var ik = head.indexOf('kind'), ii = head.indexOf('id'), ij = head.indexOf('json'), iu = head.indexOf('updated_at'), ib = head.indexOf('updated_by');
  var by = {}; objs.forEach(function (o) { by[o.id] = o; });
  var now = now_(), seen = {};
  var dirty = false;
  vals.forEach(function (v) { var o = String(v[ik]) === kind && by[String(v[ii])]; if (o) { v[ij] = JSON.stringify(o); v[iu] = now; v[ib] = nv.full_name; seen[o.id] = 1; dirty = true; } });
  if (dirty) sh.getRange(2, 1, vals.length, head.length).setValues(vals);
  var add = objs.filter(function (o) { return !seen[o.id]; }).map(function (o) {
    var x = { kind: kind, id: o.id, updated_at: now, updated_by: nv.full_name, json: JSON.stringify(o) };
    return head.map(function (h) { return x[h] === undefined ? '' : String(x[h]); });
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, head.length).setValues(add);
}
function posLogMany_(nv, logs) {
  if (!logs.length) return;
  var sh = posSheet_('PosKho'), head = SHEETS.PosKho, t = String(Date.now());
  var rows = logs.map(function (l) { var o = { id: Utilities.getUuid(), created_at: t, staff_id: nv.id, staff_name: nv.full_name, product_id: l.pid, qty: l.qty, type: l.type, note: clean_(l.note, 200), branch: l.br || '' };
    return head.map(function (h) { return o[h] === undefined ? '' : String(o[h]); }); });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
}
// Admin: đặt lại kho phụ về "chưa có sản phẩm" (bỏ mã khỏi kho, ghi phiếu kiểm nếu còn tồn); kho chính giữ đủ mọi mã
API.posBranchReset = function (r) {
  var nv = posAuth_(r, 'quan_tri'), main = posFirstBranch_();
  var list = (r.branches || []).map(String).filter(function (b) { return b && b !== main; });
  if (!list.length) throw new Error('Chọn kho phụ cần đặt lại');
  var changed = [], logs = [], removed = 0;
  posData_('product').forEach(function (p) {
    if (p.service) return; var ch = false;
    if (!(main in p.stocks)) { p.stocks[main] = 0; ch = true; }
    list.forEach(function (b) { if (b in p.stocks) { var q = Math.round(num_(p.stocks[b])); if (q) logs.push({ pid: p.id, qty: -q, type: 'kiem', note: 'Đặt lại kho phụ', br: b }); delete p.stocks[b]; removed++; ch = true; } });
    if (ch) { posNormStock_(p); changed.push(p); }
  });
  posPutMany_(changed, nv); posLogMany_(nv, logs);
  return { products: posData_('product'), removed: removed };
};
// Bỏ mã khỏi kho phụ (tồn còn lại ghi phiếu chỉnh kho); sản phẩm vẫn còn trong danh mục và kho chính
API.posBranchRemove = function (r) {
  var nv = posAuth_(r, 'kho'), br = String(r.branch || '');
  posCheckBranch_(nv, br);
  if (br === posFirstBranch_()) throw new Error('Kho chính luôn có đủ sản phẩm. Muốn bỏ hẳn mã, hãy xóa sản phẩm.');
  var set = {}; (r.pids || []).forEach(function (id) { set[String(id)] = 1; });
  var changed = [], logs = [];
  posData_('product').forEach(function (p) {
    if (p.service || !set[p.id] || !(br in p.stocks)) return;
    var q = Math.round(num_(p.stocks[br])); if (q) logs.push({ pid: p.id, qty: -q, type: 'kiem', note: 'Bỏ khỏi kho ' + posBranchName_(br), br: br });
    delete p.stocks[br]; posNormStock_(p); changed.push(p);
  });
  posPutMany_(changed, nv); posLogMany_(nv, logs);
  return { products: changed, removed: changed.length };
};
// Thêm sản phẩm vào kho phụ (chọn từ danh mục), kèm số lượng ban đầu
API.posBranchAdd = function (r) {
  var nv = posAuth_(r, 'kho'), br = String(r.branch || '');
  posCheckBranch_(nv, br);
  var want = {}; (r.lines || []).slice(0, 500).forEach(function (l) { want[String(l.pid)] = Math.max(0, Math.round(num_(l.qty))); });
  var changed = [], logs = [];
  posData_('product').forEach(function (p) {
    if (p.service || !(p.id in want) || (br in p.stocks)) return;
    p.stocks[br] = want[p.id]; posNormStock_(p); changed.push(p);
    if (want[p.id]) logs.push({ pid: p.id, qty: want[p.id], type: 'nhap', note: 'Thêm vào kho ' + posBranchName_(br), br: br });
  });
  posPutMany_(changed, nv); posLogMany_(nv, logs);
  return { products: changed, added: changed.length };
};

API.posOrderStatus = function (r) {
  var nv = posAuth_(r, 'xu_ly_don');
  if (POS_STATUS.indexOf(r.status) < 0) throw new Error('Trạng thái không hợp lệ');
  var t = posTable_('PosDon'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy đơn');
  posOrderBrCheck_(nv, row);
  if (!posCan_(nv, 'don_tat_ca') && !posOrderMine_(nv, row)) throw new Error('Đơn này do nhân viên khác phụ trách');
  var o = JSON.parse(row.json), updated = [], prev = o.status;
  if (o.status === 'cancelled') throw new Error('Đơn đã hủy');
  if (o.status === r.status) throw new Error('Đơn đã ở trạng thái này');
  if (r.status === 'draft') throw new Error('Không chuyển đơn về nháp được');
  if (prev === 'draft' && r.status !== 'cancelled') throw new Error('Mở đơn nháp ở màn Bán hàng để chốt đơn');
  var wasCashed = posCashed_(o);
  if (r.status === 'cancelled' && prev !== 'draft') updated = posStock_(nv, posStockLines_(o.items), 1, 'huy', 'Hủy ' + o.code, o.branchId);
  o.status = r.status;
  var cashNow = false;
  if (r.status === 'done') { o.doneAt = Date.now(); if (!wasCashed) { o.paid = o.total; o.paidAt = o.doneAt; o.cashed = true; cashNow = true; } }
  if (r.status === 'done' && wasCashed) o.cashed = true;
  var dep = posDepSum_(o);
  if (r.status === 'cancelled' && dep > 0) o.depBack = !r.keepDep;   // false: khách bỏ cọc, cửa hàng giữ tiền
  o.history = (o.history || []).concat([{ t: Date.now(), by: nv.full_name, status: r.status }]);
  t.update(row, { status: o.status, updated_at: now_(), json: JSON.stringify(o) });
  if (cashNow) posCashForOrder_(nv, o, 'done');
  if (r.status === 'cancelled' && (wasCashed || (dep > 0 && !r.keepDep))) posCashForOrder_(nv, o, 'refund', wasCashed);
  return { order: o, products: updated };
};

API.posStock = function (r) {
  var nv = posAuth_(r, 'kho');
  var lines = (r.lines || []).slice(0, 200), updated = [], br = String(r.branch || '');
  posCheckBranch_(nv, br);
  if (r.type === 'nhap') {
    var prods = {}; posData_('product').forEach(function (p) { prods[p.id] = p; });
    lines.forEach(function (l) { var p = prods[l.pid]; if (p && l.cost && Math.round(num_(l.cost)) !== p.cost) { p.cost = Math.round(num_(l.cost)); posPut_('product', p, nv); } });
    updated = posStock_(nv, lines, 1, 'nhap', r.note, br);
    var pay = lines.reduce(function (a, l) { var p = prods[l.pid]; return a + (num_(l.amt) > 0 ? Math.round(num_(l.amt)) : Math.max(0, Math.round(num_(l.qty))) * Math.round(num_(l.cost || (p && p.cost)))); }, 0);   // amt: thành tiền khi nhập theo hộp
    if (r.payFund && pay > 0) posCashInsert_(nv, { type: 'chi', fund: r.payFund, category: 'Nhập hàng', amount: pay, note: 'Tiền hàng nhập ' + posBranchName_(br) + (r.note ? ': ' + r.note : ''), auto: true, branch: br });
  } else if (r.type === 'kiem') {
    var cur = {}; posData_('product').forEach(function (p) { cur[p.id] = p; });
    updated = posStock_(nv, lines.map(function (l) { var p = cur[l.pid]; return { pid: l.pid, qty: p ? Math.round(num_(l.qty)) - Math.round(num_((p.stocks || {})[br])) : 0 }; }), 1, 'kiem', r.note, br);
  } else if (r.type === 'chuyen') {
    var to = String(r.toBranch || '');
    if (!posBranches_().some(function (b) { return b.id === to; }) || to === br) throw new Error('Chọn chi nhánh nhận khác chi nhánh chuyển');
    var cur2 = {}; posData_('product').forEach(function (p) { cur2[p.id] = p; });
    lines.forEach(function (l) { var p = cur2[l.pid]; if (p && num_((p.stocks || {})[br]) < num_(l.qty)) throw new Error('"' + p.name + '" chỉ còn ' + num_((p.stocks || {})[br]) + ' tại ' + posBranchName_(br)); });
    posStock_(nv, lines, -1, 'chuyen', 'Chuyển sang ' + posBranchName_(to) + (r.note ? ': ' + r.note : ''), br);
    posStock_(nv, lines, 1, 'chuyen', 'Nhận từ ' + posBranchName_(br) + (r.note ? ': ' + r.note : ''), to);
  } else throw new Error('Loại phiếu không hợp lệ');
  return { products: posData_('product'), at: Date.now() };
};

/* Khung thông báo: đơn cần xử lý + đơn CTV mới từ trang cộng tác viên */
API.posNotices = function (r) {
  var nv = posAuth_(r), all = posCan_(nv, 'don_tat_ca');
  var mineB = posMyBranches_(nv), allB = posCan_(nv, 'moi_chi_nhanh');
  var rows = posTable_('PosDon').all().filter(function (o) { return (all || posOrderMine_(nv, o)) && (allB || mineB.indexOf(o.branch) >= 0) && (!r.branch || o.branch === r.branch); });
  var out = { pending: 0, shipping: 0, today: 0, todayRevenue: 0, latest: [], ctvNew: 0, ctvConfirmed: 0, staffPending: 0, me: posPublic_(nv) };
  try { out.att = posAttState_(nv); } catch (e) {}
  var today = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  rows.forEach(function (o) {
    if (o.status === 'pending') out.pending++;
    if (o.status === 'shipping') out.shipping++;
    if (String(o.created_at).slice(0, 10) === today && o.status !== 'cancelled' && o.status !== 'draft') { out.today++; if (o.status === 'done') out.todayRevenue += num_(o.total); }
  });
  rows.slice(-8).reverse().forEach(function (o) {
    out.latest.push({ id: o.id, code: o.code, created_at: o.created_at, staff_name: o.staff_name, channel: o.channel, status: o.status, total: num_(o.total) });
  });
  // Đơn vừa lưu gần nhất (tạo, lưu nháp, cập nhật, chuyển trạng thái, hoàn thành) theo updated_at: máy khác tự cập nhật trạng thái mới
  rows.slice().sort(function (a, b) { return String(b.updated_at) < String(a.updated_at) ? -1 : String(b.updated_at) > String(a.updated_at) ? 1 : 0; })
    .slice(0, 30).forEach(function (o) {
      (out.recent = out.recent || []).push({ id: o.id, code: o.code, created_at: o.created_at, staff_name: o.staff_name, channel: o.channel, status: o.status, total: num_(o.total), upd: String(o.updated_at) + '|' + o.status + '|' + num_(o.total) });
    });
  if (!out.recent) out.recent = [];
  if (all) {
    try {
      posCtvRows_('DonHang').forEach(function (o) { if (o.status === 'new') out.ctvNew++; if (o.status === 'confirmed') out.ctvConfirmed++; });
    } catch (e) {}
  }
  if (posCan_(nv, 'hop_thu')) { try { out.inbox = posIbxNew_(nv); } catch (e) {} }
  if (posCan_(nv, 'khach_hang') || posCan_(nv, 'ban_hang')) { try { out.webOrders = posWebNew_(); } catch (e) {} }
  if (posCan_(nv, 'quan_tri')) out.staffPending = posTable_('NhanVien').all().filter(function (x) { return x.status === 'pending'; }).length;
  // Lịch làm việc nhân sự vừa đăng ký, chờ quản lý chi nhánh / Admin duyệt
  if (posCan_(nv, 'quan_tri') || (nv.role === 'quan_ly' && posCan_(nv, 'lich_lam'))) {
    var td = posToday_();
    out.shiftPend = posShiftScope_(nv, posData_('shift').filter(function (x) { return x.status === 'pending' && x.date >= td && x.staffId !== nv.id; }));
  }
  return out;
};

/* Tài khoản trên trang cộng tác viên (tab CTV): để khớp CTV trong phần mềm theo số điện thoại và lấy link bán hàng */
API.posCtvAccounts = function (r) {
  posAuth_(r, 'cong_tac_vien');
  return posCtvRows_('CTV').map(function (u) {
    return { name: u.full_name, phone: normPhone_(u.phone) || String(u.phone || ''), ref: String(u.ref_code || '').toUpperCase(), status: u.status, kind: u.kind };
  }).filter(function (u) { return u.ref; });
};
/* Đồng bộ danh sách CTV với tài khoản đăng ký trên trang cộng tác viên:
   CTV mới đăng ký được thêm vào (kèm SĐT, link bán hàng); CTV đã có khớp theo SĐT hoặc mã ref thì gắn link. */
API.posCtvSync = function (r) {
  var nv = posAuth_(r, 'cong_tac_vien');
  var accs = posCtvRows_('CTV'), list = posData_('ctv'), byPhone = {}, byRef = {}, added = 0, linked = 0;
  list.forEach(function (x) { if (x.phone) byPhone[normPhone_(x.phone) || x.phone] = x; if (x.ref) byRef[String(x.ref).toUpperCase()] = x; });
  accs.forEach(function (u) {
    var ref = String(u.ref_code || '').toUpperCase(), ph = normPhone_(u.phone) || String(u.phone || '');
    if (!ref || u.status === 'rejected' || u.status === 'locked') return;
    var link = 'https://eyemedi.vn/san-pham.html?ref=' + ref;
    var x = byRef[ref] || (ph && byPhone[ph]);
    if (x) {
      if (x.ref !== ref || !x.link) { x.ref = ref; x.link = link; if (!x.phone) x.phone = ph; posPut_('ctv', x, nv); linked++; }
      return;
    }
    x = { id: Utilities.getUuid().slice(0, 12), name: clean_(u.full_name || ref, 200), phone: ph, rate: 10, ref: ref, link: link, fromSite: true, siteId: String(u.id || '') };
    posPut_('ctv', x, nv); byRef[ref] = x; if (ph) byPhone[ph] = x; added++;
  });
  return { ctvs: posData_('ctv'), added: added, linked: linked, total: accs.length };
};
/* Đơn từ trang cộng tác viên (tab DonHang) để hiện trong phần mềm */
API.posCtvOrders = function (r) {
  posAuth_(r, 'don_tat_ca');
  var ctv = {}; posCtvRows_('CTV').forEach(function (u) { ctv[u.id] = u.full_name; });
  return posCtvRows_('DonHang').slice(-300).reverse().map(function (o) {
    return { order_code: o.order_code, created_at: o.created_at, ctv: ctv[o.ctv_id] || o.ref_code, customer_name: o.customer_name,
             customer_phone: o.customer_phone, items: o.items, total: num_(o.total), status: o.status, commission: num_(o.commission) };
  });
};

/* ---------- Đọc Google Sheet bên ngoài (Sheet cộng tác viên, Sheet đơn hàng) ----------
   Mã Sheet khai báo trong tệp riêng TaiKhoanAdmin.gs: POS_CTV_SHEET_ID, POS_ORDER_SHEET_ID, POS_ORDER_SHEET_GID. */
function posCfg_(name) {
  var c = { POS_CTV_SHEET_ID: typeof POS_CTV_SHEET_ID === 'undefined' ? '' : POS_CTV_SHEET_ID,
            POS_ORDER_SHEET_ID: typeof POS_ORDER_SHEET_ID === 'undefined' ? '' : POS_ORDER_SHEET_ID,
            POS_ORDER_SHEET_GID: typeof POS_ORDER_SHEET_GID === 'undefined' ? '' : POS_ORDER_SHEET_GID };
  return c[name] || '';
}
function posCtvRows_(name) {
  var id = posCfg_('POS_CTV_SHEET_ID'), ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) throw new Error('Chưa nối với Google Sheet của trang cộng tác viên (thiếu tab ' + name + ')');
  var v = sh.getDataRange().getDisplayValues(), head = v.shift() || [];
  return v.map(function (row) { var o = {}; head.forEach(function (h, j) { o[h] = row[j]; }); return o; });
}
// Sheet đơn hàng: trả về dòng tiêu đề + các dòng gần nhất dạng TSV để phần mềm tự nhận cột
API.posOrderSheet = function (r) {
  posAuth_(r, 'ban_hang');
  var id = posCfg_('POS_ORDER_SHEET_ID');
  if (!id) throw new Error('Chưa khai báo Sheet đơn hàng trong tệp TaiKhoanAdmin');
  var ss = SpreadsheetApp.openById(id), gid = String(posCfg_('POS_ORDER_SHEET_GID') || ''), sh = null;
  ss.getSheets().forEach(function (x) { if (gid && String(x.getSheetId()) === gid) sh = x; });
  sh = sh || ss.getSheets()[0];
  var v = sh.getDataRange().getDisplayValues();
  if (v.length < 2) return { name: sh.getName(), tsv: '', rows: 0 };
  var head = v[0], body = v.slice(1).filter(function (row) { return row.join('').trim(); });
  var limit = Math.min(Number(r.limit) || 300, 1000);
  body = body.slice(-limit);
  var cell = function (x) { return String(x).replace(/[\t\r\n]+/g, ' ').trim(); };
  return { name: sh.getName(), rows: body.length, tsv: [head].concat(body).map(function (row) { return row.map(cell).join('\t'); }).join('\n') };
};


/* ---------- Kết quả thực hành soi bóng (trang web thuc-hanh-khuc-xa-mat-kinh-soi-bong-dong-tu) ----------
   Người học bấm "Gửi kết quả thực hành": mỗi lần gửi thêm 1 dòng vào tab "Thực hành soi bóng" của Sheet này.
   Không cần đăng nhập nên chỉ ghi thêm, không trả lại dữ liệu nào, và giới hạn số lần gửi mỗi giờ. */
var TH_TAB = 'Thực hành soi bóng';
var TH_HEAD = ['Thời gian', 'Họ và tên', 'Số điện thoại', 'Số ca đã nộp', 'Số ca đạt', 'Bài lý thuyết đã xong', 'Ca luyện đã đạt', 'Điểm kiểm tra', 'Chi tiết từng ca', 'Trang'];
API.thucHanhGui = function (r) {
  var name = clean_(r.name, 80), phone = normPhone_(r.phone);
  if (name.length < 2) throw new Error('Vui lòng nhập họ tên');
  if (!phone) throw new Error('Số điện thoại không hợp lệ');
  var ca = (Array.isArray(r.cases) ? r.cases : []).slice(0, 100);
  if (!ca.length) throw new Error('Chưa có ca nào để gửi');
  var cache = CacheService.getScriptCache();
  [['th_' + phone, 20, 'Bạn đã gửi nhiều lần, vui lòng thử lại sau 1 giờ'], ['th_tat_ca', 200, 'Hệ thống đang bận, vui lòng thử lại sau']].forEach(function (x) {
    var n = Number(cache.get(x[0]) || 0);
    if (n >= x[1]) throw new Error(x[2]);
    cache.put(x[0], String(n + 1), 3600);
  });
  var dat = ca.filter(function (c) { return c && c.ok === true; }).length;
  var chiTiet = ca.map(function (c, i) {
    c = c || {};
    return (i + 1) + '. ' + clean_(c.title, 80) + ': ' + (c.ok === true ? 'Đạt' : 'Chưa đạt') + ' (ghi ' + String(c.ans || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 40) + ', đáp án ' + String(c.truth || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 40) + ')';
  }).join('\n').slice(0, 20000);
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(TH_TAB);
  if (!sh) {
    sh = ss.insertSheet(TH_TAB, ss.getSheets().length);
    sh.getRange(1, 1, 1, TH_HEAD.length).setValues([TH_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  var chu = function (v) { return "'" + v; };   // dấu ' đầu ô: giữ nguyên chữ (SĐT không mất số 0, "3/12" không thành ngày, không chạy công thức)
  sh.appendRow([chu(now_()), chu(name), chu(phone), ca.length, dat,
    chu(clean_(r.lessons, 20)), chu(clean_(r.passed, 20)), chu(clean_(r.test, 20)), chu(chiTiet), chu(clean_(r.page, 120))]);
  return { cases: ca.length, passed: dat };
};

/* ---------- Đơn đặt lịch đo mắt (Sheet đặt lịch của trang web) ----------
   Form đặt lịch trên eyemedi.vn và chatbot ghi vào Google Sheet (cột Họ và Tên, Số điện thoại, Loại = "Đặt lịch đo mắt",
   Ngày hẹn, Khung giờ, Ghi chú, Trang). Phần mềm đọc Sheet đó, nhân viên xác nhận lịch:
   khách tự thêm vào Khách hàng (khớp theo SĐT) và lịch hẹn lưu vào lịch sử đặt lịch của khách (c.bookings).
   Sheet đọc theo thứ tự: link Admin lưu trong app (Script Property POS_BOOKING_SHEET) → biến POS_BOOKING_SHEET_ID
   trong khối cấu hình → Sheet đơn hàng POS_ORDER_SHEET_ID. Trạng thái từng lịch lưu ở PosData kind "booking". */
var POS_BK_ST = { cho: 'Chờ xác nhận', xac_nhan: 'Đã xác nhận', den: 'Khách đã đến', huy: 'Đã hủy' };
function posBkNorm_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim(); }
function posBkSheetId_() {
  var p = PropertiesService.getScriptProperties().getProperty('POS_BOOKING_SHEET') || '';
  if (p) return { id: p, own: true };
  var v = typeof POS_BOOKING_SHEET_ID === 'undefined' ? '' : POS_BOOKING_SHEET_ID;
  if (v) return { id: v, own: true };
  return { id: posCfg_('POS_ORDER_SHEET_ID'), own: false };
}
function posBkCol_(head, names) {
  var h = head.map(posBkNorm_);
  for (var k = 0; k < names.length; k++) { var i = h.indexOf(names[k]); if (i >= 0) return i; }
  return -1;
}
function posBkDate_(s) {   // "18/12/2026" | "2026-12-18" | ngày giờ của Sheet → "2026-12-18"
  s = String(s || '').trim(); var m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
function posBkRows_() {
  var src = posBkSheetId_();
  if (!src.id) throw new Error('Chưa nối Sheet đặt lịch. Admin dán link Sheet đặt lịch ở nút "Nối Sheet đặt lịch".');
  var ss;
  try { ss = SpreadsheetApp.openById(src.id); } catch (e) { throw new Error('Không mở được Sheet đặt lịch. Chia sẻ Sheet cho tài khoản chạy phần mềm (quyền Người xem) rồi thử lại.'); }
  var out = [];
  ss.getSheets().forEach(function (sh) {
    var tabBk = /dat lich/.test(posBkNorm_(sh.getName()));
    var last = sh.getLastRow(), lc = sh.getLastColumn();
    if (last < 2 || lc < 2) return;
    var head = sh.getRange(1, 1, 1, lc).getDisplayValues()[0];
    var c = {
      name: posBkCol_(head, ['ho va ten', 'ho ten', 'ten khach', 'ten', 'khach hang', 'name', 'full name']),
      phone: posBkCol_(head, ['so dien thoai', 'sdt', 'dien thoai', 'phone', 'so dt']),
      type: posBkCol_(head, ['loai', 'loai don', 'type']),
      prod: posBkCol_(head, ['san pham', 'dich vu', 'noi dung']),
      date: posBkCol_(head, ['ngay hen', 'ngay dat lich', 'ngay kham', 'ngay']),
      time: posBkCol_(head, ['khung gio', 'gio hen', 'gio']),
      note: posBkCol_(head, ['ghi chu', 'note', 'loi nhan']),
      page: posBkCol_(head, ['trang', 'nguon', 'page']),
      ts: posBkCol_(head, ['timestamp', 'dau thoi gian', 'thoi gian', 'ngay tao', 'created_at', 'thoi gian gui'])
    };
    if (c.name < 0 || c.phone < 0) return;
    if (!tabBk && c.type < 0 && c.prod < 0) return;
    var from = Math.max(2, last - 799);
    var vals = sh.getRange(from, 1, last - from + 1, lc).getDisplayValues();
    vals.forEach(function (v, k) {
      var g = function (i) { return i >= 0 ? String(v[i] || '').trim() : ''; };
      var mark = posBkNorm_(g(c.type) + ' ' + g(c.prod));
      if (!tabBk && mark.indexOf('dat lich') < 0) return;
      var phoneRaw = g(c.phone), phone = normPhone_(phoneRaw) || phoneRaw.replace(/\s/g, '');
      if (!g(c.name) && !phone) return;
      var prodParts = g(c.prod).split('|').map(function (x) { return x.trim(); });
      var date = posBkDate_(g(c.date)) || posBkDate_(prodParts[1]);
      var time = (g(c.time) || prodParts[2] || '').match(/\d{1,2}:\d{2}/);
      time = time ? ('0' + time[0]).slice(-5) : '';
      var ts = g(c.ts);
      var key = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,
        [sh.getSheetId(), ts || (from + k), phone, date, time].join('|'))).slice(0, 16);
      out.push({ id: key, name: clean_(g(c.name), 80), phone: phone, date: date, time: time, note: clean_(g(c.note), 300),
                 type: clean_(g(c.type) || prodParts[0] || 'Đặt lịch', 60), page: clean_(g(c.page), 120), sent: clean_(ts, 40),
                 tab: sh.getName(), row: from + k });
    });
  });
  return out;
}
function posBkCanSee_(nv) { if (!posCan_(nv, 'khach_hang') && !posCan_(nv, 'ban_hang')) throw new Error('Bạn chưa được cấp quyền cho việc này'); }
API.posBookingList = function (r) {
  var nv = posAuth_(r); posBkCanSee_(nv);
  var st = {}; posData_('booking').forEach(function (b) { st[b.id] = b; });
  var all = posCan_(nv, 'moi_chi_nhanh'), mine = posMyBranches_(nv);
  var list = posBkRows_().map(function (b) {
    var s = st[b.id]; b.status = s ? s.status : 'cho';
    if (s) { if (s.date) b.date = s.date; if (s.time) b.time = s.time; b.branchId = s.branchId || ''; b.customerId = s.customerId || ''; b.leadId = s.leadId || ''; b.by = s.by || ''; b.at = s.at || 0; b.staffNote = s.staffNote || ''; }
    return b;
  }).filter(function (b) { return all || !b.branchId || mine.indexOf(b.branchId) >= 0; });
  list.sort(function (a, b) { return ((b.date || '') + (b.time || '')).localeCompare((a.date || '') + (a.time || '')) || b.row - a.row; });
  var src = posBkSheetId_();
  return { list: list.slice(0, 500), statuses: POS_BK_ST, sheet: src.id ? 'https://docs.google.com/spreadsheets/d/' + src.id + '/edit' : '', own: src.own, today: posToday_() };
};
// Đổi trạng thái lịch hẹn. Xác nhận / khách đã đến: tạo khách (nếu SĐT chưa có) và ghi vào lịch sử đặt lịch của khách.
API.posBookingSet = function (r) {
  var nv = posAuth_(r); posBkCanSee_(nv);
  var status = String(r.status || '');
  if (!POS_BK_ST[status]) throw new Error('Trạng thái không hợp lệ');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var b = null; posBkRows_().forEach(function (x) { if (x.id === String(r.id || '')) b = x; });
    if (!b) throw new Error('Không tìm thấy lịch hẹn trong Sheet đặt lịch (có thể dòng đã bị xóa)');
    var old = null; posData_('booking').forEach(function (x) { if (x.id === b.id) old = x; });
    if (old) { if (old.date) b.date = old.date; if (old.time) b.time = old.time; }
    if (r.date !== undefined && posBkDate_(r.date)) b.date = posBkDate_(r.date);
    if (r.time !== undefined && /^\d{1,2}:\d{2}$/.test(String(r.time))) b.time = ('0' + r.time).slice(-5);
    var note = r.staffNote !== undefined ? clean_(r.staffNote, 300) : (old && old.staffNote) || '';
    var mine = posMyBranches_(nv), want = String(r.branch || (old && old.branchId) || '');
    if (old && old.branchId && !posCan_(nv, 'moi_chi_nhanh') && mine.indexOf(old.branchId) < 0) throw new Error('Lịch hẹn này thuộc chi nhánh khác');
    var br = posBranches_().some(function (x) { return x.id === want; }) && (posCan_(nv, 'moi_chi_nhanh') || mine.indexOf(want) >= 0) ? want : (mine[0] || posFirstBranch_());
    var phone = normPhone_(b.phone), cust = null, created = false, other = false, lead = null;
    var exist = null; if (phone) posData_('customer').forEach(function (c) { if (c.phone === phone) exist = c; });
    // Xác nhận lịch của người chưa là khách: đưa vào Khách tiềm năng (trạng thái Đã hẹn, hẹn gọi lại = ngày hẹn).
    // Khách đã đến (hoặc SĐT đã là khách): ghi vào Khách hàng như cũ; khách tiềm năng cùng SĐT chuyển "Đã thành khách".
    if (status === 'xac_nhan' && !exist && !(old && old.customerId)) {
      if (!phone) throw new Error('Số điện thoại trong lịch hẹn không hợp lệ (' + b.phone + '), sửa trong Sheet rồi xác nhận lại');
      posData_('lead').forEach(function (x) { if (x.phone === phone) lead = x; });
      if (!lead) lead = { id: Utilities.getUuid().slice(0, 12), createdAt: Date.now(), createdBy: nv.full_name, name: b.name || phone, phone: phone, source: 'Đặt lịch web', interest: b.type || 'Đặt lịch đo mắt', note: b.note || '', branchId: br, log: [] };
      lead.status = 'hen'; lead.nextAt = b.date || lead.nextAt || ''; lead.bookingId = b.id; lead.bookDate = b.date || ''; lead.bookTime = b.time || ''; lead.updatedAt = Date.now(); lead.by = nv.full_name;
      lead.log = (lead.log || []).concat([{ at: Date.now(), by: nv.full_name, text: 'Xác nhận lịch hẹn ' + [b.date, b.time].filter(Boolean).join(' ') + (note ? ' · ' + note : '') }]).slice(-30);
      posPut_('lead', lead, nv);
    } else if (status === 'xac_nhan' || status === 'den' || (old && old.customerId)) {
      if (!phone) throw new Error('Số điện thoại trong lịch hẹn không hợp lệ (' + b.phone + '), sửa trong Sheet rồi xác nhận lại');
      cust = exist;
      if (!cust) {
        cust = { id: Utilities.getUuid().slice(0, 12), name: b.name || phone, phone: phone, note: '', branchId: br, createdAt: Date.now(), source: 'Đặt lịch web' };
        created = true;
      } else other = !posCustOk_(nv, cust);
      var h = (cust.bookings || []).filter(function (x) { return x.id !== b.id; });
      h.push({ id: b.id, date: b.date, time: b.time, type: b.type, note: b.note, page: b.page, sent: b.sent, status: status,
               branchId: br, by: nv.full_name, at: Date.now(), staffNote: note });
      h.sort(function (x, y) { return ((y.date || '') + (y.time || '')).localeCompare((x.date || '') + (x.time || '')); });
      cust.bookings = h.slice(0, 50);
      posPut_('customer', cust, nv);
      posData_('lead').forEach(function (x) {
        if (x.phone !== phone || x.status === 'chuyen') return;
        x.status = 'chuyen'; x.customerId = cust.id; x.updatedAt = Date.now(); x.by = nv.full_name;
        x.log = (x.log || []).concat([{ at: Date.now(), by: nv.full_name, text: status === 'den' ? 'Khách đã đến theo lịch hẹn' : 'Gắn với khách hàng ' + cust.name }]).slice(-30);
        posPut_('lead', x, nv);
      });
    }
    var rec = { id: b.id, status: status, branchId: br, customerId: cust && !lead ? cust.id : '', leadId: lead ? lead.id : '', by: nv.full_name, at: Date.now(),
                date: b.date, time: b.time, staffNote: note };
    posPut_('booking', rec, nv);
    b.status = status; b.branchId = br; b.customerId = rec.customerId; b.by = rec.by; b.at = rec.at; b.staffNote = rec.staffNote;
    if (lead) { b.leadId = lead.id; cust = null; }
    return { booking: b, customer: cust && !other ? cust : null, created: created, otherBranch: other, lead: lead };
  } finally { lock.releaseLock(); }
};
// Admin dán link Sheet đặt lịch (để trống = dùng Sheet đơn hàng như cũ)
API.posBookingSheetSave = function (r) {
  posAuth_(r, 'quan_tri');
  var url = String(r.url || '').trim(), m = url.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || url.match(/^([a-zA-Z0-9_-]{20,})$/);
  var p = PropertiesService.getScriptProperties();
  if (!url) { p.deleteProperty('POS_BOOKING_SHEET'); return { sheet: '' }; }
  if (!m) throw new Error('Link Google Sheet không hợp lệ');
  try { SpreadsheetApp.openById(m[1]).getName(); } catch (e) { throw new Error('Không mở được Sheet này. Chia sẻ Sheet cho tài khoản chạy phần mềm rồi thử lại.'); }
  p.setProperty('POS_BOOKING_SHEET', m[1]);
  return { sheet: 'https://docs.google.com/spreadsheets/d/' + m[1] + '/edit', rows: posBkRows_().length };
};
/* ---------- Đơn hàng web (mục "Đơn & lịch hẹn") ----------
   Đọc Sheet đơn hàng của trang web (POS_ORDER_SHEET_ID), chỉ các dòng là đơn hàng (Loại có "đơn hàng" hoặc có Mã đơn).
   Trạng thái đã xử lý dùng chung PosData kind "inbox" (mã "web:…" giống Hộp thư cũ, nên đơn đã đánh dấu trước đây vẫn giữ). */
function posWebOrders_(force) {
  var cache = CacheService.getScriptCache(), hit = !force && cache.get('web_all');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var src = posWebSheet_();
  if (!src.id) throw new Error('Chưa nối Sheet đơn hàng web. Admin bấm "Nối Sheet đơn web" và dán link Google Sheet nhận đơn của trang web.');
  var items;
  try { items = posIbxSheet_(src.id, '', src.gid).filter(function (x) { return x.src === 'web'; }); }
  catch (e) { throw new Error('Không mở được Sheet đơn hàng web. Chia sẻ Sheet cho tài khoản chạy phần mềm (' + Session.getEffectiveUser().getEmail() + ', quyền Người xem) rồi bấm Tải lại.'); }
  items.sort(function (a, b) { return (b.t || 0) - (a.t || 0) || (b.row || 0) - (a.row || 0); });
  items = items.slice(0, 300);
  try { var s = JSON.stringify(items); if (s.length < 95000) cache.put('web_all', s, 60); } catch (e) {}
  return items;
}
function posWebSheet_() {   // link Admin dán (Script Property POS_WEBORDER_SHEET) → Sheet đơn hàng trong khối cấu hình
  var p = PropertiesService.getScriptProperties().getProperty('POS_WEBORDER_SHEET') || '';
  if (p) return { id: p, gid: '', own: true };
  return { id: posCfg_('POS_ORDER_SHEET_ID'), gid: posCfg_('POS_ORDER_SHEET_GID'), own: false };
}
function posWebNew_() {   // số đơn web chưa xử lý cho khung thông báo
  var c = CacheService.getScriptCache(), n = c.get('web_new');
  if (n != null) return JSON.parse(n);
  if (c.get('web_busy') || c.get('web_bad')) return null;   // web_bad: Sheet không mở được. Google trả trang lỗi cho cả yêu cầu dù đã bắt lỗi, nên nghỉ 1 giờ rồi mới thử lại
  c.put('web_busy', '1', 30);
  try {
    var it = posIbxMerge_(posWebOrders_()).filter(function (x) { return !x.done; });
    var o = { n: it.length, top: it.slice(0, 3).map(function (x) { return { id: x.id, name: x.name, text: String(x.prod || x.text || '').slice(0, 80) }; }) };
    c.put('web_new', JSON.stringify(o), 60);
    return o;
  } catch (e) { c.put('web_bad', '1', 3600); return null; } finally { c.remove('web_busy'); }
}
API.posWebOrderList = function (r) {
  var nv = posAuth_(r); posBkCanSee_(nv);
  var items = posIbxMerge_(posWebOrders_(!!r.force));
  CacheService.getScriptCache().remove('web_bad');   // mở được rồi
  if (r.force) CacheService.getScriptCache().remove('web_new');
  var src = posWebSheet_();
  return { items: items, sheet: src.id ? 'https://docs.google.com/spreadsheets/d/' + src.id + '/edit' : '', own: src.own, at: Date.now() };
};
// Admin dán link Sheet nhận đơn hàng của trang web (để trống = dùng Sheet đơn hàng trong khối cấu hình)
API.posWebOrderSheetSave = function (r) {
  posAuth_(r, 'quan_tri');
  var url = String(r.url || '').trim(), m = url.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || url.match(/^([a-zA-Z0-9_-]{20,})$/);
  var p = PropertiesService.getScriptProperties(), c = CacheService.getScriptCache();
  c.removeAll(['web_all', 'web_new']);
  if (!url) { p.deleteProperty('POS_WEBORDER_SHEET'); return { sheet: '' }; }
  if (!m) throw new Error('Link Google Sheet không hợp lệ');
  try { SpreadsheetApp.openById(m[1]).getName(); } catch (e) { throw new Error('Không mở được Sheet này. Chia sẻ Sheet cho ' + Session.getEffectiveUser().getEmail() + ' (quyền Người xem) rồi thử lại.'); }
  p.setProperty('POS_WEBORDER_SHEET', m[1]);
  return { sheet: 'https://docs.google.com/spreadsheets/d/' + m[1] + '/edit', rows: posWebOrders_(true).length };
};
API.posWebOrderSet = function (r) {
  var nv = posAuth_(r); posBkCanSee_(nv);
  var id = String(r.id || '').slice(0, 200);
  if (!/^web:/.test(id)) throw new Error('Mã đơn web không hợp lệ');
  var rec = { id: id, t: Math.max(Number(r.t) || 0, Date.now()), by: nv.full_name, at: Date.now(), note: clean_(r.note, 300) };
  if (!r.done) rec.open = true;
  posPut_('inbox', rec, nv);
  CacheService.getScriptCache().remove('web_new');
  return { item: rec };
};
/* ---------- Khách hàng tiềm năng (PosData kind "lead") ----------
   Danh sách người có thể thành khách: nhập tay, từ file Excel/CSV (cả file danh bạ Google Contacts xuất ra .csv)
   hoặc từ link Google Sheet. Khớp trùng theo SĐT (không có SĐT thì theo email). Xem: quyền khach_hang;
   nhập file/Sheet: kh_sua; xóa: kh_xoa. Chi nhánh như khách hàng: chỉ moi_chi_nhanh thấy mọi chi nhánh.
   "Chuyển thành khách": tạo khách (trùng SĐT thì dùng khách cũ), lead chuyển trạng thái "chuyen". */
var POS_LEAD_ST = { moi: 'Mới', dang: 'Đang chăm sóc', hen: 'Đã hẹn', chuyen: 'Đã thành khách', bo: 'Không tiềm năng' };
function posLeadEmail_(s) { s = String(s || '').trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s.slice(0, 120) : ''; }
function posLeadDay_(s) { s = String(s || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : (posBkDate_(s) || ''); }
function posLeadBuys_(list) {   // lịch sử mua hàng nhập từ file / thêm tay: [{id, date, product, note, at}]
  var seen = {}, out = [];
  [].concat(list || []).forEach(function (b) {
    var d = posLeadDay_(b && b.date); if (!d) return;
    var o = { id: String(b.id || Utilities.getUuid().slice(0, 8)), date: d, product: clean_(b.product, 200), note: clean_(b.note, 200), at: Number(b.at) || Date.now() };
    var k = d + '|' + o.product; if (seen[k]) return; seen[k] = 1; out.push(o);
  });
  out.sort(function (a, b) { return b.date.localeCompare(a.date); });
  return out.slice(0, 60);
}
function posLeadClean_(it, old) {
  var o = old ? JSON.parse(JSON.stringify(old)) : { id: Utilities.getUuid().slice(0, 12), createdAt: Date.now(), status: 'moi', log: [] };
  var set = function (k, v) { if (v !== undefined && v !== null && String(v).trim() !== '') o[k] = v; };
  var phone = normPhone_(it.phone);
  if (it.phone !== undefined && String(it.phone).trim() && !phone) throw new Error('Số điện thoại không hợp lệ: ' + it.phone);
  set('phone', phone);
  set('name', clean_(it.name, 80));
  set('email', posLeadEmail_(it.email));
  set('addr', clean_(it.addr, 200));
  set('source', clean_(it.source, 60));
  set('interest', clean_(it.interest, 200));
  set('note', clean_(it.note, 500));
  set('birth', clean_(it.birth, 20));
  ['product', 'odPow', 'osPow'].forEach(function (k) { if (it[k] !== undefined) o[k] = clean_(it[k], k === 'product' ? 200 : 20); });   // sản phẩm quan tâm, độ MP, độ MT
  if (it.nextAt !== undefined) o.nextAt = posLeadDay_(it.nextAt);
  if (it.chans && typeof it.chans === 'object') { o.chans = {}; ['tel', 'sms', 'zalo', 'wa', 'tg'].forEach(function (k) { if (it.chans[k]) o.chans[k] = 1; }); }   // kênh khách đang dùng (NV đánh dấu)
  if (it.status !== undefined && POS_LEAD_ST[it.status]) o.status = it.status;
  if (it.buys) o.buys = posLeadBuys_((o.buys || []).concat(it.buys));
  if (!o.phone && !o.email) throw new Error('Cần số điện thoại hoặc email');
  if (!o.name) o.name = o.phone || o.email;
  return o;
}
function posLeadAuth_(r, extra) {
  var nv = posAuth_(r, 'tiem_nang');
  if (extra && !posCan_(nv, extra)) throw new Error('Bạn chưa được cấp quyền cho việc này');
  return nv;
}
function posLeadsFor_(nv) {
  var all = posSeeAllCust_(nv), mine = posMyBranches_(nv);
  return posData_('lead').filter(function (l) { return all || (l.branchId && mine.indexOf(l.branchId) >= 0); });
}
function posLeadPickBr_(nv, want) {
  var mine = posMyBranches_(nv);
  want = String(want || '');
  if (want && want !== 'all' && (mine.indexOf(want) >= 0 || posSeeAllCust_(nv)) && posBranches_().some(function (b) { return b.id === want; })) return want;
  return mine[0] || posFirstBranch_();
}
function posLeadFind_(nv, id) {
  var l = posData_('lead').filter(function (x) { return x.id === String(id || ''); })[0];
  if (!l) throw new Error('Không tìm thấy khách tiềm năng (có thể đã bị xóa)');
  if (!posSeeAllCust_(nv) && posMyBranches_(nv).indexOf(l.branchId) < 0) throw new Error('Khách tiềm năng này thuộc chi nhánh khác');
  return l;
}
API.posLeadList = function (r) {
  var nv = posLeadAuth_(r);
  return { list: posLeadsFor_(nv), statuses: POS_LEAD_ST, today: posToday_() };
};
API.posLeadSave = function (r) {
  var nv = posLeadAuth_(r);
  var it = r.item || {}, old = it.id ? posLeadFind_(nv, it.id) : null;
  var o = posLeadClean_(it, old);
  if (!old || (r.branch && posSeeAllCust_(nv))) o.branchId = posLeadPickBr_(nv, r.branch || (old && old.branchId));
  if (o.phone) posData_('lead').forEach(function (x) { if (x.phone === o.phone && x.id !== o.id) throw new Error('Số ' + o.phone + ' đã có trong danh sách tiềm năng (' + x.name + ')'); });
  if (it.addBuy) o.buys = posLeadBuys_((o.buys || []).concat([it.addBuy]));
  if (it.delBuy) o.buys = (o.buys || []).filter(function (b) { return b.id !== String(it.delBuy); });
  if (it.careKeys && it.careKeys.length) {   // mốc chăm sóc 7/30/60/90 ngày đã làm: "YYYY-MM-DD|7"
    o.care = o.care || {};
    [].concat(it.careKeys).slice(0, 8).forEach(function (k) { k = String(k); if (/^\d{4}-\d{2}-\d{2}\|(7|30|60|90)$/.test(k) && !o.care[k]) o.care[k] = Date.now(); });
  }
  if (it.logText) { o.log = (o.log || []).concat([{ at: Date.now(), by: nv.full_name, text: clean_(it.logText, 300) }]).slice(-30); o.lastAt = Date.now(); if (o.status === 'moi') o.status = 'dang'; }
  o.updatedAt = Date.now(); o.by = nv.full_name;
  if (!old) o.createdBy = nv.full_name;
  posPut_('lead', o, nv);
  return { lead: o };
};
API.posLeadDelete = function (r) {
  var nv = posLeadAuth_(r, 'kh_xoa');
  var ids = [].concat(r.ids || r.id || []).map(String), n = 0;
  ids.forEach(function (id) { var l; try { l = posLeadFind_(nv, id); } catch (e) { return; } if (posDel_('lead', l.id)) n++; });
  return { deleted: n };
};
// Nhập hàng loạt (tối đa 1000 dòng / lần). Trùng SĐT/email: chỉ điền thêm ô còn trống, ghi chú mới nối vào ghi chú cũ.
API.posLeadImport = function (r) {
  var nv = posLeadAuth_(r, 'kh_sua');
  var items = r.items || [];
  if (!items.length || items.length > 1000) throw new Error('Danh sách không hợp lệ (tối đa 1000 dòng mỗi lần)');
  var list = posData_('lead'), byKey = {}, cust = {}, br = posLeadPickBr_(nv, r.branch), add = 0, upd = 0, same = 0, bad = 0, other = 0, isCust = 0, touched = {};
  list.forEach(function (l) { if (l.phone) byKey[l.phone] = l; if (l.email) byKey[l.email] = byKey[l.email] || l; });
  posData_('customer').forEach(function (c) { if (c.phone) cust[c.phone] = c; });
  var src = clean_(r.source, 60);
  items.forEach(function (it) {
    if (src && !it.source) it.source = src;
    var o; try { o = posLeadClean_(it, null); } catch (e) { bad++; return; }
    var hit = (o.phone && byKey[o.phone]) || (!o.phone && o.email && byKey[o.email]);
    if (hit) {
      if (!posSeeAllCust_(nv) && posMyBranches_(nv).indexOf(hit.branchId) < 0) { other++; return; }
      var before = JSON.stringify(hit);
      ['name', 'email', 'addr', 'source', 'interest', 'product', 'odPow', 'osPow', 'birth'].forEach(function (k) { if (o[k] && !hit[k]) hit[k] = o[k]; });
      if (hit.name === hit.phone && o.name !== o.phone) hit.name = o.name;
      if (o.buys && o.buys.length) hit.buys = posLeadBuys_((hit.buys || []).concat(o.buys));
      if (o.note && String(hit.note || '').indexOf(o.note) < 0) hit.note = (hit.note ? hit.note + ' | ' : '') + o.note;
      if (JSON.stringify(hit) === before) { same++; return; }
      hit.updatedAt = Date.now(); touched[hit.id] = hit; upd++;
    } else {
      o.branchId = br; o.createdBy = nv.full_name; o.updatedAt = Date.now();
      if (o.phone && cust[o.phone]) { o.customerId = cust[o.phone].id; isCust++; }
      touched[o.id] = o; add++;
      if (o.phone) byKey[o.phone] = o; if (o.email) byKey[o.email] = byKey[o.email] || o;
    }
  });
  posPutMany_(Object.keys(touched).map(function (k) { return touched[k]; }), nv, 'lead');
  return { added: add, updated: upd, same: same, invalid: bad, otherBranch: other, alreadyCustomer: isCust, list: posLeadsFor_(nv) };
};
// Đọc 1 tab của Google Sheet theo link: Sheet chia sẻ cho tài khoản chạy phần mềm, hoặc Sheet "Bất kỳ ai có đường liên kết".
API.posLeadSheetRead = function (r) {
  posLeadAuth_(r, 'kh_sua');
  var url = String(r.url || '').trim(), m = url.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || url.match(/^([a-zA-Z0-9_-]{20,})$/);
  if (!m) throw new Error('Link Google Sheet không hợp lệ');
  var gid = (url.match(/[#&?]gid=(\d+)/) || [])[1] || '', ss = null;
  try { ss = SpreadsheetApp.openById(m[1]); } catch (e) {}
  if (ss) {
    var tabs = ss.getSheets(), sh = null;
    if (r.tab) sh = ss.getSheetByName(String(r.tab));
    if (!sh && gid) tabs.forEach(function (t) { if (String(t.getSheetId()) === gid) sh = t; });
    sh = sh || tabs[0];
    // Đọc theo trang 3.000 dòng: r.from = dòng bắt đầu (mặc định 2); luôn trả dòng tiêu đề ở rows[0]; next = dòng của trang sau
    var lr = sh.getLastRow(), lc = Math.min(sh.getLastColumn(), 40), from = Math.max(2, Number(r.from) || 2), n = Math.max(0, Math.min(3000, lr - from + 1));
    var head = lr && lc ? sh.getRange(1, 1, 1, lc).getDisplayValues() : [];
    var rows = head.concat(n && lc ? sh.getRange(from, 1, n, lc).getDisplayValues() : []);
    return { name: ss.getName(), tab: sh.getName(), tabs: tabs.map(function (t) { return t.getName(); }), rows: rows, total: Math.max(0, lr - 1), next: from + n <= lr ? from + n : 0, more: from + n <= lr };
  }
  var res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + m[1] + '/export?format=csv' + (gid ? '&gid=' + gid : ''), { muteHttpExceptions: true, followRedirects: true });
  var txt = res.getContentText('UTF-8');
  if (res.getResponseCode() !== 200 || /^\s*<(!doctype|html)/i.test(txt)) throw new Error('Không mở được Sheet. Chia sẻ Sheet cho tài khoản chạy phần mềm (quyền Người xem) hoặc đặt "Bất kỳ ai có đường liên kết" rồi thử lại.');
  var rows2 = Utilities.parseCsv(txt), f2 = Math.max(2, Number(r.from) || 2), end = Math.min(rows2.length, f2 - 1 + 3000);
  return { name: 'Google Sheet', tab: '', tabs: [], rows: rows2.slice(0, 1).concat(rows2.slice(f2 - 1, end)), total: Math.max(0, rows2.length - 1), next: end < rows2.length ? end + 1 : 0, more: end < rows2.length };
};
// Chuyển thành khách hàng: trùng SĐT thì dùng khách cũ (điền thêm tên/ghi chú nếu khách cũ chưa có)
API.posLeadConvert = function (r) {
  var nv = posLeadAuth_(r);
  var l = posLeadFind_(nv, r.id);
  if (!l.phone) throw new Error('Khách tiềm năng chưa có số điện thoại, thêm SĐT trước khi chuyển thành khách');
  var c = null, created = false;
  posData_('customer').forEach(function (x) { if (x.phone === l.phone) c = x; });
  if (!c) {
    c = { id: Utilities.getUuid().slice(0, 12), name: l.name || l.phone, phone: l.phone, note: [l.interest, l.note].filter(Boolean).join(' · ').slice(0, 500),
          branchId: l.branchId || posLeadPickBr_(nv, r.branch), createdAt: Date.now(), source: 'Khách tiềm năng' + (l.source ? ' (' + l.source + ')' : '') };
    created = true;
    posPut_('customer', c, nv);
  }
  l.status = 'chuyen'; l.customerId = c.id; l.updatedAt = Date.now(); l.by = nv.full_name;
  l.log = (l.log || []).concat([{ at: Date.now(), by: nv.full_name, text: created ? 'Chuyển thành khách hàng' : 'Gắn với khách hàng đã có ' + c.name }]).slice(-30);
  posPut_('lead', l, nv);
  return { lead: l, customer: posCustOk_(nv, c) ? c : null, created: created };
};
/* ---------- Meta Lead (danh sách xuất từ Trung tâm khách hàng tiềm năng của Meta) ----------
   File xuất chỉ có tên + ngày giờ, không có mã hội thoại. Nằm ở tab riêng LeadMess (không để trong PosData vì
   hàng chục nghìn dòng sẽ làm chậm mọi thao tác bán hàng). posMsgSync đọc danh sách hội thoại của Page đã nối ở
   Chát đa kênh, khớp theo tên, lưu tối đa 8 hội thoại gần ngày tạo lead nhất vào cột cands: [[link, lúc nhắn gần nhất], …]. */
SHEETS.LeadMess = ['id', 'page', 'ch', 'name', 'created', 'stage', 'labels', 'phone', 'br', 'status', 'cared_at', 'cared_by', 'cands', 'fb'];   // fb = link trang cá nhân nhân viên dán vào
// chua = chưa làm gì, tt = đã lưu link trang cá nhân, kb = đã kết bạn, da = đã nhắn tin, ca = kết bạn + nhắn tin, bo = bỏ qua. Đã thực hiện (xong) = tt, kb, da, ca
var POS_MSG_ST = { chua: 1, tt: 1, kb: 1, da: 1, ca: 1, bo: 1 }, POS_MSG_XONG = { tt: 1, kb: 1, da: 1, ca: 1 }, POS_MSG_STAGE = ['tiep', 'du', 'dang', 'mua'];
function posMsgSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('LeadMess'), head = SHEETS.LeadMess;
  if (!sh) {
    sh = ss.insertSheet('LeadMess');
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:Z').setNumberFormat('@');
  }
  return sh;
}
function posMsgFb_(s) {   // link trang cá nhân Facebook, bỏ trống = xóa link
  s = String(s || '').trim(); if (!s) return '';
  if (!/^https?:/i.test(s)) s = 'https://' + s;
  s = s.replace(/^http:/i, 'https:');
  if (s.length > 400 || /\s/.test(s) || !/^https:\/\/([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me)\/[^\/?#]/i.test(s) || /\.com\/search\b/i.test(s)) throw new Error('Link chưa đúng. Mở trang cá nhân của khách rồi sao chép link facebook.com/...');
  return s;
}
/* Link facebook.com/share/... (điện thoại hay chép ra) không có tên hay ID: theo chuyển hướng để lấy link trang thật.
   Facebook không cho thì giữ nguyên link chia sẻ. */
function posMsgShare_(u) {
  var x = u;
  try {
    for (var i = 0; i < 4 && /^https:\/\/([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me)\//i.test(x); i++) {
      if (!/\/share\/|\/\/fb\.me\//i.test(x)) return posMsgFb_(x.replace(/([?&])(rdid|share_url|mibextid|_rdr|_rdc)(=[^&]*)?(?=&|$)/g, '$1').replace(/[?&]+$/, ''));
      var h = UrlFetchApp.fetch(x, { followRedirects: false, muteHttpExceptions: true }).getHeaders(), to = String(h.Location || h.location || '');
      var nx = to.match(/\/login[^?]*\?(?:.*&)?next=([^&]+)/); if (nx) to = decodeURIComponent(nx[1]);
      if (!to) break;
      x = to.charAt(0) === '/' ? 'https://www.facebook.com' + to : to;
    }
  } catch (e) {}
  return u;
}
function posMsgCol_(k) { return SHEETS.LeadMess.indexOf(k) + 1; }
function posMsgRead_(sh, from, to) {   // đọc các cột from..to (tên cột) của mọi dòng
  var n = sh.getLastRow() - 1, a = posMsgCol_(from), b = posMsgCol_(to);
  return n > 0 ? sh.getRange(2, a, n, b - a + 1).getValues() : [];
}
function posMsgKey_(s) { return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim(); }
function posMsgCands_(s) { try { return JSON.parse(s || '[]') || []; } catch (e) { return []; } }
function posMsgPages_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('POS_MSG_PAGES') || '{}') || {}; } catch (e) { return {}; } }
function posMsgFind_(sh, id, hint) {   // hint: số dòng app đang giữ, đúng id thì khỏi quét cả danh sách
  hint = Number(hint) || 0;
  if (id && hint > 1 && hint <= sh.getLastRow() && String(sh.getRange(hint, 1).getValue()) === String(id)) return hint;
  var ids = posMsgRead_(sh, 'id', 'id');
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id || '')) return i + 2;
  throw new Error('Không tìm thấy lead (danh sách có thể đã bị xóa)');
}
function posMsgBrOk_(nv) {
  var all = posSeeAllCust_(nv), mine = posMyBranches_(nv);
  return function (br) { return all || mine.indexOf(String(br)) >= 0; };
}
API.posMsgList = function (r) {
  var nv = posLeadAuth_(r), sh = posMsgSheet_(), ok = posMsgBrOk_(nv), C = SHEETS.LeadMess, ix = {};
  C.forEach(function (k, i) { ix[k] = i; });
  var q = posBkNorm_(r.q), page = String(r.page || ''), stage = String(r.stage || ''), st = String(r.st || ''), br = String(r.br || '');
  var size = 100, off = Math.max(0, Number(r.off) || 0), pages = {}, n = { all: 0, chua: 0, tt: 0, kb: 0, da: 0, ca: 0, bo: 0 }, hit = [];
  posMsgRead_(sh, 'id', 'cared_by').forEach(function (v, i) {
    if (!ok(v[ix.br]) || (br && br !== 'all' && String(v[ix.br]) !== br)) return;
    pages[v[ix.page]] = (pages[v[ix.page]] || 0) + 1;
    if (page && String(v[ix.page]) !== page) return;
    if (stage && String(v[ix.stage]) !== stage) return;
    if (q && posBkNorm_(v[ix.name] + ' ' + v[ix.phone]).indexOf(q) < 0) return;
    var s = String(v[ix.status] || 'chua'); n.all++; n[s] = (n[s] || 0) + 1;
    if (st && (st === 'xong' ? !POS_MSG_XONG[s] : s !== st)) return;
    hit.push({ v: v, row: i + 2, t: Number(v[ix.created]) || 0, c: st === 'xong' ? Number(v[ix.cared_at]) || 0 : 0 });
  });
  hit.sort(function (a, b) { return b.c - a.c || b.t - a.t; });   // phần đã thực hiện: vừa làm xong nằm trên
  var out = hit.slice(off, off + size), cs = {};
  if (out.length) {
    var lo = Math.min.apply(null, out.map(function (x) { return x.row; })), hi = Math.max.apply(null, out.map(function (x) { return x.row; }));
    sh.getRange(lo, posMsgCol_('cands'), hi - lo + 1, 2).getValues().forEach(function (v, i) { cs[lo + i] = v; });
  }
  var conn = posIbxPages_(posIbxCfg_()).map(function (p) { return { id: p.id, name: p.name }; });
  return { total: hit.length, off: off, size: size, n: n, pages: pages, conn: conn, map: posMsgPages_(),
    list: out.map(function (x) { var o = {}; C.forEach(function (k, i) { if (k !== 'cands' && k !== 'fb') o[k] = String(x.v[i] == null ? '' : x.v[i]); });
      o.created = x.t; o.cared_at = Number(o.cared_at) || 0; o.status = o.status || 'chua'; o.cands = posMsgCands_(cs[x.row][0]); o.fb = String(cs[x.row][1] || ''); o.row = x.row; return o; }) };
};
// Nhập tối đa 2.000 dòng mỗi lần. Trùng (cùng danh sách, tên, ngày giờ tạo): bỏ qua, giữ nguyên trạng thái đã chăm sóc.
API.posMsgImport = function (r) {
  var nv = posLeadAuth_(r, 'kh_sua'), items = r.items || [], page = clean_(r.page, 60);
  if (!page) throw new Error('Nhập tên Page của danh sách');
  if (!items.length || items.length > 2000) throw new Error('Danh sách không hợp lệ (tối đa 2.000 dòng mỗi lần)');
  var sh = posMsgSheet_(), br = posLeadPickBr_(nv, r.branch), seen = {}, add = [], same = 0, bad = 0;
  var key = function (pg, nm, t, ph) { return pg + '|' + posMsgKey_(nm) + '|' + (Number(t) || 'sdt' + (ph || '')); };   // không có ngày tạo thì phân biệt theo SĐT
  posMsgRead_(sh, 'page', 'phone').forEach(function (v) { seen[key(v[0], v[2], v[3], v[6])] = 1; });
  items.forEach(function (it) {
    var name = clean_(it.name, 80), t = Number(it.created) || 0, link = String(it.link || '').trim(); if (!name) { bad++; return; }
    var k = key(page, name, t, normPhone_(it.phone)); if (seen[k]) { same++; return; } seen[k] = 1;
    add.push([Utilities.getUuid().slice(0, 13), page, it.ch === 'ig' ? 'ig' : 'fb', name, t, POS_MSG_STAGE.indexOf(it.stage) >= 0 ? it.stage : 'tiep',
      clean_(it.labels, 120), normPhone_(it.phone), br, 'chua', '', '',
      link.length < 500 && /^https:\/\/([a-z0-9-]+\.)*(facebook\.com|messenger\.com|m\.me)\//i.test(link) ? JSON.stringify([[link, 0, 1]]) : '', ''].map(cell_));
  });
  if (add.length) {
    var at = sh.getLastRow() + 1, need = at + add.length - 1 - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
    sh.getRange(at, 1, add.length, add[0].length).setNumberFormat('@').setValues(add);
  }
  return { added: add.length, same: same, invalid: bad };
};
// Ghi đã kết bạn / đã nhắn / cả hai / bỏ qua / chưa làm; r.pick = link hội thoại nhân viên chọn khi có nhiều người trùng tên; r.fb = link trang cá nhân
API.posMsgSet = function (r) {
  var nv = posLeadAuth_(r), sh = posMsgSheet_(), row = posMsgFind_(sh, r.id, r.row), ok = posMsgBrOk_(nv);
  if (!ok(sh.getRange(row, posMsgCol_('br')).getValue())) throw new Error('Lead này thuộc chi nhánh khác');
  var cc = sh.getRange(row, posMsgCol_('cands')), cands = posMsgCands_(cc.getValue());
  if (r.pick) { var one = cands.filter(function (c) { return c[0] === String(r.pick); }); if (one.length) { cands = [[one[0][0], one[0][1], 1]]; cc.setValue(JSON.stringify(cands)); } }
  var fb = null;
  if (r.fb !== undefined) {
    fb = posMsgFb_(r.fb); if (/\/share\/|\/\/fb\.me\//i.test(fb)) fb = posMsgShare_(fb);
    var h = sh.getRange(1, posMsgCol_('fb')); if (!h.getValue()) h.setValue('fb');   // tab tạo từ bản trước chưa có cột này
    sh.getRange(row, posMsgCol_('fb')).setValue(cell_(fb));
  }
  var st = POS_MSG_ST[r.status] ? r.status : 'da', at = st === 'chua' ? '' : Date.now();
  sh.getRange(row, posMsgCol_('status'), 1, 3).setValues([[st, String(at), st === 'chua' ? '' : cell_(nv.full_name)]]);
  var out = { id: r.id, status: st, cared_at: at || 0, cared_by: st === 'chua' ? '' : nv.full_name, cands: cands };
  if (fb !== null) out.fb = fb;
  return out;
};
// Xóa cả một danh sách (nhập nhầm file)
API.posMsgDelete = function (r) {
  var nv = posLeadAuth_(r, 'kh_xoa'), sh = posMsgSheet_(), ok = posMsgBrOk_(nv), C = SHEETS.LeadMess, page = String(r.page || '');
  if (!page) throw new Error('Chọn danh sách cần xóa');
  var all = posMsgRead_(sh, 'id', 'fb');
  var keep = all.filter(function (v) { return String(v[1]) !== page || !ok(v[C.indexOf('br')]); });
  if (keep.length < all.length) {
    if (keep.length) sh.getRange(2, 1, keep.length, C.length).setValues(keep.map(function (v) { return v.map(cell_); }));
    sh.getRange(2 + keep.length, 1, all.length - keep.length, C.length).clearContent();
  }
  return { deleted: all.length - keep.length };
};
/* Tìm hội thoại, chạy từng đợt nhỏ: mỗi lần tối đa 300 hội thoại, trả next để gọi tiếp. Không giữ khóa máy chủ trong lúc
   chờ Facebook (POS_NOLOCK), chỉ khóa lúc ghi, nên cửa hàng vẫn bán hàng bình thường. */
API.posMsgSync = function (r) {
  posLeadAuth_(r, 'kh_sua');
  var cfg = posIbxCfg_(), pg = posIbxPage_(cfg, r.pageId), page = String(r.page || ''), after = String(r.after || ''), conv = [], t0 = Date.now();
  if (!pg) throw new Error('Page này chưa nối ở Chát đa kênh');
  if (!page) throw new Error('Chọn danh sách lead');
  for (var i = 0; i < 3 && Date.now() - t0 < 15000; i++) {
    var j = posIbxGet_('https://graph.facebook.com/' + cfg.gv + '/' + encodeURIComponent(pg.id) + '/conversations?platform=messenger&fields=' +
      encodeURIComponent('id,link,updated_time,participants') + '&limit=100' + (after ? '&after=' + encodeURIComponent(after) : '') + '&access_token=' + encodeURIComponent(pg.token));
    (j.data || []).forEach(function (cv) {
      var who = ((cv.participants || {}).data || []).filter(function (p) { return String(p.id) !== String(pg.id); })[0];
      if (who && who.name && cv.link) conv.push([posMsgKey_(who.name), String(cv.link), Date.parse(cv.updated_time) || 0]);
    });
    after = j.paging && j.paging.next && j.paging.cursors ? String(j.paging.cursors.after || '') : '';
    if (!after) break;
  }
  var lock = LockService.getScriptLock(), hit = 0;
  lock.waitLock(20000);
  try {
    var sh = posMsgSheet_(), base = posMsgRead_(sh, 'page', 'created'), by = {}, lo = 1e9, hi = -1;
    base.forEach(function (v, i) { if (String(v[0]) === page && String(v[1]) !== 'ig') { var k = posMsgKey_(v[2]); (by[k] = by[k] || []).push(i); } });
    if (!Object.keys(by).length) throw new Error('Danh sách này chưa có lead Messenger nào');
    conv = conv.filter(function (c) { return by[c[0]]; });
    if (conv.length) {
      var col = sh.getRange(2, posMsgCol_('cands'), base.length, 1), vals = col.getValues();
      conv.forEach(function (c) {
        by[c[0]].forEach(function (i) {
          var t = Number(base[i][3]) || 0, l = posMsgCands_(vals[i][0]);
          if (l.length && l[0][2]) return;   // nhân viên đã chọn đúng người
          l = l.filter(function (x) { return x[0] !== c[1]; });
          if (t && c[2] && c[2] < t - 864e5) return;   // hội thoại kết thúc trước khi có lead: người khác trùng tên
          if (!l.length && !vals[i][0]) hit++;
          l.push([c[1], c[2]]);
          l.sort(function (a, b) { return t ? Math.abs(a[1] - t) - Math.abs(b[1] - t) : b[1] - a[1]; });
          vals[i][0] = JSON.stringify(l.slice(0, 8)); lo = Math.min(lo, i); hi = Math.max(hi, i);
        });
      });
      if (hi >= 0) sh.getRange(lo + 2, posMsgCol_('cands'), hi - lo + 1, 1).setValues(vals.slice(lo, hi + 1));
    }
    var m = posMsgPages_(); if (m[page] !== pg.id) { m[page] = pg.id; PropertiesService.getScriptProperties().setProperty('POS_MSG_PAGES', JSON.stringify(m)); }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return { next: after, matched: hit };
};
/* ---------- Quản lý nhân viên (quyền quan_tri) ---------- */
API.posStaffList = function (r) {
  posAuth_(r, 'quan_tri');
  var cache = CacheService.getScriptCache();
  var staff = posTable_('NhanVien').all().map(function (x) {
    var p = posPublic_(x), c = null;
    try { c = cache.get('sn_' + x.id); if (c) { c = JSON.parse(c); p.seen = Number(c.t) || 0; p.seenBr = c.b || ''; } } catch (e) {}
    return p;
  });
  return { staff: staff, perms: POS_PERMS, roles: POS_ROLES, branches: posBranches_(), now: Date.now() };
};

API.posStaffSet = function (r) {
  var me = posAuth_(r, 'quan_tri');
  var t = posTable_('NhanVien'), nv = t.find('id', String(r.id || ''));
  if (!nv) throw new Error('Không tìm thấy nhân viên');
  var ch = {};
  if (r.role !== undefined) { if (!POS_ROLES[r.role]) throw new Error('Vai trò không hợp lệ'); ch.role = r.role; }
  if (r.perms !== undefined) ch.perms = (r.perms || []).filter(function (p) { return p !== 'quan_tri' && POS_PERMS.indexOf(p) >= 0; }).join(',');
  if (r.status !== undefined) { if (['pending', 'active', 'locked'].indexOf(r.status) < 0) throw new Error('Trạng thái không hợp lệ'); ch.status = r.status; }
  if (r.note !== undefined) ch.note = clean_(r.note, 200);
  if (r.branches !== undefined) { var okB = posBranches_().map(function (b) { return b.id; }); ch.branches = (r.branches || []).map(String).filter(function (b) { return okB.indexOf(b) >= 0; }).join(','); }
  if (r.full_name) ch.full_name = clean_(r.full_name, 80);
  if (nv.id === me.id && ((ch.role && ch.role !== 'admin') || (ch.status && ch.status !== 'active')))
    throw new Error('Không thể tự hạ quyền hoặc khóa chính mình');
  if (nv.role === 'admin' && ((ch.role && ch.role !== 'admin') || (ch.status && ch.status !== 'active'))) {
    var admins = t.all().filter(function (x) { return x.role === 'admin' && x.status === 'active'; });
    if (admins.length <= 1) throw new Error('Cần giữ ít nhất 1 tài khoản Admin');
  }
  t.update(nv, ch);
  if (ch.status === 'locked') posKill_(nv.id);
  return posPublic_(t.find('id', nv.id));
};

// Admin tạo tài khoản nhân viên (đăng nhập bằng số điện thoại hoặc tên đăng nhập)
API.posStaffCreate = function (r) {
  posAuth_(r, 'quan_tri');
  var t = posTable_('NhanVien'), name = clean_(r.full_name, 80);
  if (name.length < 2) throw new Error('Vui lòng nhập họ tên');
  var phone = r.phone ? normPhone_(r.phone) : '';
  if (r.phone && !phone) throw new Error('Số điện thoại không hợp lệ');
  var user = String(r.username || '').trim().toLowerCase();
  if (user && !/^[a-z0-9._@-]{3,60}$/.test(user)) throw new Error('Tên đăng nhập chỉ gồm chữ không dấu, số và . _ @ -');
  if (!phone && !user) throw new Error('Cần số điện thoại hoặc tên đăng nhập');
  if (phone && t.find('phone', phone)) throw new Error('Số điện thoại này đã có tài khoản');
  if (user && t.all().some(function (x) { return String(x.username).toLowerCase() === user; })) throw new Error('Tên đăng nhập đã có người dùng');
  if (String(r.password || '').length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự');
  if (!POS_ROLES[r.role]) throw new Error('Vai trò không hợp lệ');
  var okB = posBranches_().map(function (b) { return b.id; });
  var salt = Utilities.getUuid(), row = { id: Utilities.getUuid(), created_at: now_(), full_name: name, phone: phone, username: user,
    role: r.role, perms: r.role === 'admin' ? '' : (r.perms || []).filter(function (p) { return p !== 'quan_tri' && POS_PERMS.indexOf(p) >= 0; }).join(','),
    status: 'active', pw_salt: salt, pw_hash: hash_(salt, r.password), note: clean_(r.note, 200),
    branches: (r.branches || []).map(String).filter(function (b) { return okB.indexOf(b) >= 0; }).join(',') };
  t.insert(row);
  return posPublic_(posTable_('NhanVien').find('id', row.id));
};

API.posStaffDelete = function (r) {
  var me = posAuth_(r, 'quan_tri');
  var t = posTable_('NhanVien'), nv = t.find('id', String(r.id || ''));
  if (!nv) throw new Error('Không tìm thấy nhân viên');
  if (nv.id === me.id) throw new Error('Không thể tự xóa tài khoản của mình');
  if (nv.role === 'admin' && t.all().filter(function (x) { return x.role === 'admin' && x.status === 'active'; }).length <= 1)
    throw new Error('Cần giữ ít nhất 1 tài khoản Admin');
  posKill_(nv.id);
  t.remove(nv);
  return true;
};

API.posStaffResetPw = function (r) {
  posAuth_(r, 'quan_tri');
  var t = posTable_('NhanVien'), nv = t.find('id', String(r.id || ''));
  if (!nv) throw new Error('Không tìm thấy nhân viên');
  var pw = Math.random().toString(36).slice(2, 6) + Math.floor(1000 + Math.random() * 9000);
  var salt = Utilities.getUuid();
  t.update(nv, { pw_salt: salt, pw_hash: hash_(salt, pw) });
  posKill_(nv.id);
  return { password: pw };
};

/* ---------------- SỔ QUỸ: phiếu thu, phiếu chi, quỹ ---------------- */
SHEETS.PosQuy = ['id', 'code', 'created_at', 'date', 'type', 'fund', 'category', 'amount', 'note', 'ref',
                 'staff_id', 'staff_name', 'status', 'auto', 'branch'];
POS_PERMS.push('so_quy');
POS_PERMS.push('kh_sua', 'kh_xoa', 'kh_tai');
POS_PERMS.push('kien_thuc', 'lich_lam', 'tiem_nang');   // tiem_nang: xem Khách tiềm năng, mặc định tắt, Admin cấp riêng
POS_PERMS.push('cong_tac_vien');   // xem, thêm, sửa, xóa Cộng tác viên: Admin chọn hoặc bỏ cho từng nhân viên
POS_ROLES.quan_ly.push('cong_tac_vien'); POS_ROLES.ban_hang.push('cong_tac_vien');
/* Chuyển đổi 1 lần: trước đây quyền Khách hàng gồm cả Cộng tác viên. Nhân viên đang có khach_hang được thêm cong_tac_vien
   để không mất quyền; sau đó Admin bỏ tích riêng nếu muốn. */
POS_PERMS.push('so_thue');   // Sổ báo cáo thuế: số liệu chung mọi chi nhánh, mặc định tắt, Admin cấp riêng
POS_PERMS.push('soi_bong');   // Luyện soi bóng đồng tử: Admin chọn hoặc bỏ cho từng nhân viên
/* Chuyển đổi 1 lần: trước đây quyền Kiến thức khúc xạ gồm cả Luyện soi bóng. Nhân viên đang có kien_thuc được thêm soi_bong. */
function posMigSoiBong_() {
  if (posMigSoiBong_.done) return; posMigSoiBong_.done = true;
  var pr = PropertiesService.getScriptProperties();
  if (pr.getProperty('POS_MIG_SOI_BONG')) return;
  var t = posTable_('NhanVien');
  t.all().forEach(function (nv) {
    var a = String(nv.perms || '').split(',').map(function (x) { return x.trim(); }).filter(String);
    if (a.indexOf('kien_thuc') >= 0 && a.indexOf('soi_bong') < 0) { a.push('soi_bong'); t.update(nv, { perms: a.join(',') }); }
  });
  pr.setProperty('POS_MIG_SOI_BONG', String(Date.now()));
}
function posMigCtvPerm_() {
  if (posMigCtvPerm_.done) return; posMigCtvPerm_.done = true;
  var pr = PropertiesService.getScriptProperties();
  if (pr.getProperty('POS_MIG_CTV_PERM')) return;
  var t = posTable_('NhanVien');
  t.all().forEach(function (nv) {
    var a = String(nv.perms || '').split(',').map(function (x) { return x.trim(); }).filter(String);
    if (a.indexOf('khach_hang') >= 0 && a.indexOf('cong_tac_vien') < 0) { a.push('cong_tac_vien'); t.update(nv, { perms: a.join(',') }); }
  });
  pr.setProperty('POS_MIG_CTV_PERM', String(Date.now()));
}
   // xem mục Kiến thức khúc xạ: Admin cấp riêng cho từng nhân viên   // sửa / xóa / tải danh sách khách hàng: Admin cấp riêng cho từng nhân viên
POS_ROLES.quan_ly.push('so_quy');
var CASH_DEFAULT_FUNDS = [{ id: 'tien_mat', name: 'Tiền mặt', opening: 0 }, { id: 'ngan_hang', name: 'Ngân hàng', opening: 0 }];

function posFunds_() {
  var f = posData_('fund');
  return f.length ? f : CASH_DEFAULT_FUNDS.slice();
}
function posCashNo_(type) {
  var p = PropertiesService.getScriptProperties(), k = type === 'thu' ? 'POS_PT' : 'POS_PC';
  var n = Number(p.getProperty(k) || 0) + 1; p.setProperty(k, String(n));
  return (type === 'thu' ? 'PT' : 'PC') + ('00000' + n).slice(-5);
}
function posCashInsert_(nv, e) {
  var row = { id: Utilities.getUuid().slice(0, 12), code: posCashNo_(e.type), created_at: now_(), date: String(e.date || Date.now()),
    type: e.type, fund: e.fund, category: clean_(e.category, 60), amount: Math.round(num_(e.amount)), note: clean_(e.note, 300),
    ref: clean_(e.ref, 40), staff_id: nv.id, staff_name: nv.full_name, status: 'ok', auto: e.auto ? 'TRUE' : '', branch: e.branch || '' };
  posTable_('PosQuy').insert(row);
  return posCashOut_(row);
}
function posCashOut_(x) {
  return { id: x.id, code: x.code, date: Number(x.date), type: x.type, fund: x.fund, category: x.category, amount: num_(x.amount),
           note: x.note, ref: x.ref, staff: x.staff_name, status: x.status, auto: x.auto === 'TRUE', branch: x.branch };
}
function posFundFor_(method) { return method === 'cash' ? 'tien_mat' : 'ngan_hang'; }
// Ghi thu khi đơn hoàn thành (trừ tiền đã cọc); hoàn tiền khi hủy đơn đã thu hoặc đã cọc: cọc nhận ở quỹ nào trả từ quỹ đó
function posCashForOrder_(nv, o, ev, full) {
  var dep = posDepSum_(o), rest = o.total - dep, ch = o.channel && o.channel !== 'pos' ? ' (' + o.channel + ')' : '';
  var put = function (type, method, category, amount, note) {
    if (amount > 0) posCashInsert_(nv, { type: type, fund: posFundFor_(method), category: category, amount: amount, note: note, ref: o.code, auto: true, branch: o.branchId });
  };
  try {
    if (ev === 'done') {
      put('thu', o.method, 'Bán hàng', rest, (dep ? 'Thu nốt tiền đơn ' : 'Thu tiền đơn ') + o.code + ch);
      put('chi', o.method, 'Hoàn tiền khách', -rest, 'Trả lại tiền cọc thừa đơn ' + o.code);
    }
    if (ev === 'refund') {
      var by = {}; (o.deps || []).forEach(function (d) { by[d.method] = (by[d.method] || 0) + num_(d.amount); });
      if (o.depBack !== false) Object.keys(by).forEach(function (m) { put('chi', m, 'Hoàn tiền khách', by[m], 'Hoàn cọc đơn hủy ' + o.code); });
      if (full) { put('chi', o.method, 'Hoàn tiền khách', rest, 'Hoàn tiền đơn hủy ' + o.code); put('thu', o.method, 'Bán hàng', -rest, 'Bù phần cọc thừa đã trả, đơn hủy ' + o.code); }
    }
  } catch (e) { Logger.log('Không ghi được sổ quỹ: ' + e); }
}
// Phiếu cọc gắn với đơn: không sửa tiền hay hủy ở sổ quỹ, để số cọc trong đơn luôn khớp quỹ
function posCashDepLock_(row) {
  if (row.auto === 'TRUE' && row.category === 'Đặt cọc') throw new Error('Phiếu cọc gắn với đơn ' + row.ref + ': Admin mở đơn đó, xóa khoản cọc rồi nhập lại');
}

API.posCashList = function (r) {
  var nv = posAuth_(r, 'so_quy');
  var rows = posTable_('PosQuy').all();
  if (!posCan_(nv, 'moi_chi_nhanh')) { var mine = posMyBranches_(nv); rows = rows.filter(function (x) { return mine.indexOf(x.branch) >= 0; }); }
  return { funds: posFunds_(), entries: rows.slice(Math.max(0, rows.length - 5000)).map(posCashOut_) };
};

API.posCashAdd = function (r) {
  var nv = posAuth_(r, 'so_quy');
  var funds = posFunds_().map(function (f) { return f.id; });
  var amt = Math.round(num_(r.amount));
  if (amt <= 0) throw new Error('Số tiền phải lớn hơn 0');
  if (funds.indexOf(r.fund) < 0) throw new Error('Chưa chọn quỹ');
  var date = Number(r.date) || Date.now(), out = [], br = String(r.branch || '');
  if (br || !posCan_(nv, 'moi_chi_nhanh')) posCheckBranch_(nv, br);
  if (r.type === 'chuyen') {
    if (funds.indexOf(r.toFund) < 0 || r.toFund === r.fund) throw new Error('Chọn quỹ nhận khác quỹ chuyển');
    out.push(posCashInsert_(nv, { type: 'chi', fund: r.fund, category: 'Chuyển quỹ', amount: amt, note: r.note, date: date, ref: 'sang ' + r.toFund, branch: br }));
    out.push(posCashInsert_(nv, { type: 'thu', fund: r.toFund, category: 'Chuyển quỹ', amount: amt, note: r.note, date: date, ref: 'từ ' + r.fund, branch: br }));
  } else if (r.type === 'thu' || r.type === 'chi') {
    if (!clean_(r.category, 60)) throw new Error('Chưa chọn khoản mục');
    out.push(posCashInsert_(nv, { type: r.type, fund: r.fund, category: r.category, amount: amt, note: r.note, date: date, ref: r.ref, branch: br }));
  } else throw new Error('Loại phiếu không hợp lệ');
  return out;
};

API.posCashVoid = function (r) {
  var nv = posAuth_(r, 'so_quy');
  if (nv.role !== 'admin') throw new Error('Chỉ Admin được hủy phiếu thu chi');
  var t = posTable_('PosQuy'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy phiếu');
  if (row.status === 'void') throw new Error('Phiếu đã hủy');
  posCashDepLock_(row);
  t.update(row, { status: 'void', note: (row.note ? row.note + ' · ' : '') + 'Hủy bởi ' + nv.full_name + (r.reason ? ': ' + clean_(r.reason, 120) : '') });
  return posCashOut_(t.find('id', row.id));
};

// Sửa phiếu thu chi: nhân viên có quyền sổ quỹ (hủy phiếu: chỉ Admin)
API.posCashEdit = function (r) {
  var nv = posAuth_(r, 'so_quy');
  var t = posTable_('PosQuy'), row = t.find('id', String(r.id || ''));
  if (!row) throw new Error('Không tìm thấy phiếu');
  if (row.status === 'void') throw new Error('Phiếu đã hủy, không sửa được');
  if (!posCan_(nv, 'moi_chi_nhanh')) posCheckBranch_(nv, row.branch);
  var funds = posFunds_().map(function (f) { return f.id; });
  var amt = Math.round(num_(r.amount));
  if (amt <= 0) throw new Error('Số tiền phải lớn hơn 0');
  if (funds.indexOf(r.fund) < 0) throw new Error('Chưa chọn quỹ');
  var cat = clean_(r.category, 60);
  if (!cat) throw new Error('Chưa chọn khoản mục');
  if (amt !== num_(row.amount) || r.fund !== row.fund || cat !== row.category) posCashDepLock_(row);
  var ch = { fund: r.fund, category: cat, amount: amt, note: clean_(r.note, 300), date: String(Number(r.date) || row.date) };
  var diff = [];
  if (num_(row.amount) !== amt) diff.push('số tiền ' + num_(row.amount));
  if (row.fund !== ch.fund) diff.push('quỹ ' + row.fund);
  if (row.category !== cat) diff.push('khoản mục ' + row.category);
  if (String(row.date) !== ch.date) diff.push('ngày');
  if (String(row.note || '') !== ch.note) diff.push('nội dung');
  if (!diff.length) return posCashOut_(row);
  Logger.log(nv.full_name + ' sửa phiếu ' + row.code + ' (trước: ' + diff.join(', ') + ')');
  t.update(row, ch);
  return posCashOut_(t.find('id', row.id));
};

/* ---------------- HỢP ĐỒNG KHOÁN VIỆC: nhân sự tự điền + ký; Admin lưu thông tin Bên A ---------------- */
function posSigOk_(d) { d = String(d || ''); if (d.length > 30000 || !/^[ML0-9 ]*$/.test(d)) throw new Error('Chữ ký không hợp lệ'); return d; }
API.posWkCfgSave = function (r) {
  var nv = posAuth_(r, 'quan_tri'), c = r.cfg || {}, o = { id: 'cfg' };
  ['hkd', 'xung', 'daidien', 'diachi', 'dt', 'mst', 'stk', 'nganhang', 'luong', 'luongchu', 'songay'].forEach(function (k) { o[k] = clean_(c[k], 200); });
  o.sigA = posSigOk_(c.sigA);
  posPut_('wkcfg', o, nv);
  return o;
};
/* Doanh thu ngoài phần mềm cho Sổ báo cáo thuế (CHỈ Admin), dùng chung mọi máy. 1 dòng PosData kind taxrev:
   { id, m: { 'yyyy-MM': { shopee, tiktok, amazon, affiliate, khac } }, y: { 'yyyy': số tiền cả năm nhập gộp } }.
   Set chỉ gửi ô đã đổi, số 0 là xóa ô. */
var POS_TAX_CH = ['shopee', 'tiktok', 'amazon', 'affiliate', 'khac'];
function posTaxRev_() { var d = posData_('taxrev')[0] || {}; return { id: 'taxrev', m: d.m || {}, y: d.y || {} }; }
API.posTaxRevGet = function (r) { posAuth_(r, 'so_thue'); return posTaxRev_(); };
API.posTaxRevSet = function (r) {
  var nv = posAuth_(r, 'so_thue'), d = posTaxRev_(), m = r.m || {}, y = r.y || {};
  function amt(v) { v = Math.round(Number(v)); if (!isFinite(v) || v < 0 || v > 1e13) throw new Error('Số tiền không hợp lệ'); return v; }
  Object.keys(m).forEach(function (k) {
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(k)) throw new Error('Tháng không hợp lệ: ' + k);
    var o = d.m[k] || {};
    Object.keys(m[k] || {}).forEach(function (c) {
      if (POS_TAX_CH.indexOf(c) < 0) throw new Error('Kênh không hợp lệ: ' + c);
      var v = amt(m[k][c]); if (v) o[c] = v; else delete o[c];
    });
    if (Object.keys(o).length) d.m[k] = o; else delete d.m[k];
  });
  Object.keys(y).forEach(function (k) {
    if (!/^20\d\d$/.test(k)) throw new Error('Năm không hợp lệ: ' + k);
    var v = amt(y[k]); if (v) d.y[k] = v; else delete d.y[k];
  });
  posPut_('taxrev', d, nv);
  return d;
};
/* Số liệu cho Sổ báo cáo thuế, mọi chi nhánh. Chỉ trả các trường sổ cần, không có thông tin khách hàng; posDataExport vẫn chỉ Admin */
API.posTaxData = function (r) {
  posAuth_(r, 'so_thue');
  var tab = String(r.tab || ''); if (tab === 'fund') return { rows: posFunds_().map(function (f) { return { id: f.id, name: f.name, branch: f.branch || '', opening: Number(f.opening) || 0 }; }), next: 0 };
  if (['PosDon', 'PosKho', 'PosQuy'].indexOf(tab) < 0) throw new Error('Không có dữ liệu này');
  var sh = posSheet_(tab), head = SHEETS[tab], lr = sh.getLastRow(), from = Math.max(2, Number(r.from) || 2), n = Math.max(0, Math.min(2000, lr - from + 1)), rows = [];
  (n ? sh.getRange(from, 1, n, head.length).getValues() : []).forEach(function (v) {
    var x = {}; head.forEach(function (h, j) { x[h] = v[j] === null ? '' : v[j]; });
    if (tab === 'PosDon') {
      var o; try { o = JSON.parse(x.json); } catch (e) { return; }
      if (!o || o.status !== 'done') return;
      rows.push({ id: o.id, code: o.code, date: o.date, doneAt: o.doneAt, status: o.status, channel: o.channel, branchId: o.branchId, total: o.total,
        items: (o.items || []).map(function (i) { return { pid: i.pid, name: i.name, cat: i.cat, price: i.price, cost: i.cost, qty: i.qty }; }) });
    } else if (tab === 'PosKho') rows.push({ id: String(x.id), date: Number(x.created_at), pid: String(x.product_id), qty: Number(x.qty) || 0, type: String(x.type), note: String(x.note), branch: String(x.branch) });
    else rows.push({ code: String(x.code), date: Number(x.date), type: String(x.type), fund: String(x.fund), category: String(x.category), amount: Number(x.amount) || 0, note: String(x.note), status: String(x.status), branch: String(x.branch) });
  });
  return { rows: rows, next: from + n <= lr ? from + n : 0 };
};
API.posWkSign = function (r) {
  var nv = posAuth_(r, null), f0 = r.f || {}, f = {}, sid = nv.id, sname = nv.full_name;
  if (r.forStaff != null && posCan_(nv, 'quan_tri')) {
    var fs = String(r.forStaff || '');
    if (fs) { var st = posTable_('NhanVien').find('id', fs); if (!st) throw new Error('Không tìm thấy nhân sự'); sid = st.id; sname = st.full_name; }
    else { sid = 'x-' + Utilities.getUuid().slice(0, 8); sname = ''; }
  }
  // Loại hợp đồng: kv = khoán việc (hợp đồng cũ không có type), htcm = hợp tác chuyên môn. Mỗi nhân sự ký mỗi loại 1 lần.
  var TY = { kv: ['hợp đồng khoán việc', 'HĐKV'], htcm: ['hợp đồng hợp tác chuyên môn', 'HĐHTCM'], th: ['hợp đồng thực tập', 'HĐTH'] };
  var type = TY[r.type] ? String(r.type) : 'kv', tname = TY[type][0];
  if (posData_('wkc').some(function (c) { return c.staffId === sid && (c.type || 'kv') === type; })) throw new Error(sid === nv.id ? 'Bạn đã ký ' + tname + '. Cần ký lại thì nhờ Admin xóa hợp đồng cũ.' : 'Nhân sự này đã có ' + tname + '. Xóa hợp đồng cũ nếu cần ký lại.');
  var keys = type === 'htcm' ? ['xung', 'ten', 'ngaysinh', 'dt', 'diachi', 'cccd', 'noicap', 'ngaycap', 'trinhdo', 'cchn', 'cchn_noi', 'cchn_ngay', 'cchn_loai'] : type === 'th' ? ['xung', 'ten', 'ngaysinh', 'cccd', 'ngaycap', 'noicap', 'diachi', 'dt', 'email', 'chuongtrinh', 'thoiluong', 'kinhphi', 'kinhphichu', 'thoidiemtt', 'batdau'] : ['ten', 'ngaysinh', 'dt', 'diachi', 'cccd', 'noicap', 'ngaycap', 'stk', 'nganhang', 'noilam'];
  keys.forEach(function (k) { f[k] = clean_(f0[k], 200); });
  if (type !== 'kv' && f.xung !== 'Bà') f.xung = 'Ông';
  (type === 'htcm' ? ['ten', 'ngaysinh', 'diachi', 'cccd', 'noicap', 'ngaycap', 'trinhdo'] : type === 'th' ? ['ten', 'ngaysinh', 'cccd', 'ngaycap', 'noicap', 'diachi', 'dt'] : ['ten', 'ngaysinh', 'diachi', 'cccd', 'noicap', 'ngaycap']).forEach(function (k) { if (!f[k]) throw new Error('Điền đủ thông tin Bên B'); });
  var sig = posSigOk_(r.sig); if (!sig) throw new Error('Chưa có chữ ký');
  var p = PropertiesService.getScriptProperties(), pk = 'POS_' + TY[type][1].replace('Đ', 'D'), n = Number(p.getProperty(pk) || 0) + 1; p.setProperty(pk, String(n));
  var a = posData_('wkcfg')[0] || {};
  var so = type === 'kv' ? ('000' + n).slice(-3) + '/HĐKV' : ('000' + n).slice(-3) + '/' + new Date().getFullYear() + '/' + TY[type][1] + '/EYEMEDI';
  var o = { id: Utilities.getUuid().slice(0, 12), type: type, so: so, date: Date.now(), staffId: sid, staffName: sname || f.ten, f: f, sig: sig, a: a };
  posPut_('wkc', o, nv);
  return o;
};
// Lịch làm việc: mỗi ngày của mỗi nhân viên là một bản ghi kind 'shift' (id = staffId_yyyy-MM-dd)
function posToday_() { return Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd'); }
// Giờ vào ca, ra ca của Ca 1, 2, 3 (Admin đặt). Lịch chọn "Theo giờ" thì tự chọn giờ vào, giờ ra.
var SHIFT_CA_DEFAULT = { '1': { 'in': '08:30', out: '13:00' }, '2': { 'in': '13:00', out: '17:30' }, '3': { 'in': '17:30', out: '21:30' } };
function posShiftCa_() {
  var c = posData0_('shiftca')[0] || {}, out = {};
  ['1', '2', '3'].forEach(function (k) { out[k] = c[k] && c[k]['in'] && c[k].out ? { 'in': c[k]['in'], out: c[k].out } : SHIFT_CA_DEFAULT[k]; });
  return out;
}
API.posShiftCaSave = function (r) {
  var nv = posAuth_(r, 'quan_tri'), o = { id: 'ca' }, re = /^([01]\d|2[0-3]):[0-5]\d$/;
  ['1', '2', '3'].forEach(function (k) {
    var x = (r.ca || {})[k] || {}, a = String(x['in'] || ''), b = String(x.out || '');
    if (!re.test(a) || !re.test(b) || b <= a) throw new Error('Ca ' + k + ': giờ ra ca phải sau giờ vào ca');
    o[k] = { 'in': a, out: b };
  });
  posPut_('shiftca', o, nv);
  // cập nhật giờ cho lịch từ hôm nay trở đi đang theo ca
  var today = posToday_();
  posData_('shift').forEach(function (x) {
    var t = o[x.ca]; if (!t || x.date < today || (x['in'] === t['in'] && x.out === t.out)) return;
    x['in'] = t['in']; x.out = t.out; posPut_('shift', x, nv);
  });
  return { shiftCa: posShiftCa_(), shifts: posShifts_(nv) };
};
// Phút đi trễ / về sớm so với lịch đã duyệt: vào sau giờ vào ca là trễ, ra trước giờ ra ca là về sớm
function posHm_(t) { var m = String(t || '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/); return m ? (+m[1]) * 60 + (+m[2]) + (+(m[3] || 0)) / 60 : null; }
function posLate_(sh, firstIn, lastOut) {
  var a = posHm_(sh['in']), b = posHm_(sh.out), i = posHm_(firstIn), o = posHm_(lastOut);
  return { late: a != null && i != null ? Math.max(0, Math.floor(i - a)) : 0, early: b != null && o != null ? Math.max(0, Math.ceil(b - o)) : 0 };
}
function posShiftMap_(from, to) {
  var m = {}; posData_('shift').forEach(function (x) { if (x.status === 'ok' && x.date >= from && x.date <= to) m[x.staffId + '_' + x.date] = x; });
  return m;
}
// Quản lý chi nhánh (vai trò quan_ly) duyệt/sửa lịch nhân sự cùng chi nhánh; Admin duyệt/sửa tất cả
function posShiftMgr_(nv, st) {
  if (posCan_(nv, 'quan_tri')) return true;
  if (nv.role !== 'quan_ly' || !posCan_(nv, 'lich_lam') || !st || st.id === nv.id) return false;
  var a = posMyBranches_(nv);
  return String(st.branches || '').split(',').some(function (b) { return b && a.indexOf(b) >= 0; });
}
function posShiftScope_(nv, list) {
  if (posCan_(nv, 'quan_tri')) return list;
  var staff = {}; if (nv.role === 'quan_ly') posTable_('NhanVien').all().forEach(function (x) { staff[x.id] = x; });
  return list.filter(function (x) { return x.staffId === nv.id || posShiftMgr_(nv, staff[x.staffId]); });
}
function posShifts_(nv) {
  if (!posCan_(nv, 'lich_lam')) return [];
  var from = Utilities.formatDate(new Date(Date.now() - 100 * 864e5), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  return posShiftScope_(nv, posData_('shift').filter(function (x) { return x.date >= from; }));
}
function posShiftTarget_(nv, r) {
  if (!posCan_(nv, 'lich_lam')) throw new Error('Bạn chưa được cấp quyền Lịch làm việc');
  var sid = String(r.staffId || nv.id);
  var st = sid === nv.id ? nv : posTable_('NhanVien').find('id', sid);
  if (!st) throw new Error('Không tìm thấy nhân viên');
  if (st.role === 'admin') throw new Error('Tài khoản Admin chỉ duyệt và sửa lịch, không đăng ký lịch trực');
  var adm = posShiftMgr_(nv, st);
  if (sid !== nv.id && !adm) throw new Error('Chỉ quản lý chi nhánh hoặc Admin sửa lịch của nhân sự khác');
  if (sid === nv.id && !posCan_(nv, 'quan_tri')) adm = false;
  var today = posToday_(), dates = (r.dates || []).map(String).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); });
  if (!dates.length) throw new Error('Chưa chọn ngày');
  if (dates.length > 62) throw new Error('Chọn tối đa 62 ngày một lần');
  if (!adm && dates.some(function (d) { return d < today; })) throw new Error('Không sửa được ngày đã qua');
  return { st: st, dates: dates, mgr: adm };
}
API.posShiftSave = function (r) {
  var nv = posAuth_(r, null), t = posShiftTarget_(nv, r);
  var ca = ['1', '2', '3'].indexOf(String(r.ca || '')) >= 0 ? String(r.ca) : 'gio', tpl = posShiftCa_()[ca];
  var ok = function (x) { return /^([01]\d|2[0-3]):(00|30)$/.test(x); }, a = tpl ? tpl['in'] : String(r['in'] || ''), b = tpl ? tpl.out : String(r.out || '');
  if (!tpl) {
    if (!ok(a) || !ok(b) || b <= a) throw new Error('Giờ ra ca phải sau giờ vào ca');
    if (a < '08:30' || b > '21:30') throw new Error('Giờ làm việc của cửa hàng từ 08:30 đến 21:30');
  }
  // Nhân sự tự đăng ký: không đăng ký giờ đã qua trong ngày hôm nay
  if (t.st.id === nv.id && !posCan_(nv, 'quan_tri') && t.dates.indexOf(posToday_()) >= 0) {
    var nowHM = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'HH:mm');
    if (a < nowHM) throw new Error('Hôm nay đã qua ' + a + ', chọn giờ vào ca từ ' + nowHM + ' trở đi');
  }
  var out = t.dates.map(function (d) {
    var o = { id: t.st.id + '_' + d, staffId: t.st.id, staffName: t.st.full_name, date: d, ca: ca, 'in': a, out: b, by: nv.full_name, at: Date.now(),
              status: t.mgr ? 'ok' : 'pending', approvedBy: t.mgr ? nv.full_name : '' };
    posPut_('shift', o, nv); return o;
  });
  return { shifts: out };
};
API.posShiftApprove = function (r) {
  var nv = posAuth_(r, null), ids = (r.ids || []).map(String), all = posData_('shift'), staff = {}, out = [];
  posTable_('NhanVien').all().forEach(function (x) { staff[x.id] = x; });
  ids.forEach(function (id) {
    var o = all.filter(function (x) { return x.id === id; })[0]; if (!o) return;
    if (!posShiftMgr_(nv, staff[o.staffId])) throw new Error('Bạn không có quyền duyệt lịch của ' + o.staffName);
    o.status = 'ok'; o.approvedBy = nv.full_name; o.approvedAt = Date.now(); posPut_('shift', o, nv); out.push(o);
  });
  return { shifts: out };
};
API.posShiftList = function (r) {
  var nv = posAuth_(r, null);
  if (!posCan_(nv, 'quan_tri') && !(nv.role === 'quan_ly' && posCan_(nv, 'lich_lam'))) throw new Error('Chỉ quản lý chi nhánh hoặc Admin xem tổng hợp');
  var re = /^\d{4}-\d{2}-\d{2}$/, from = String(r.from || ''), to = String(r.to || '');
  if (!re.test(from) || !re.test(to)) throw new Error('Chọn khoảng ngày');
  return { shifts: posShiftScope_(nv, posData_('shift').filter(function (x) { return x.date >= from && x.date <= to; })) };
};
API.posShiftDelete = function (r) {
  var nv = posAuth_(r, null), t = posShiftTarget_(nv, r);
  t.dates.forEach(function (d) { posDel_('shift', t.st.id + '_' + d); });
  return { shifts: [] };
};
API.posWkDelete = function (r) {
  posAuth_(r, 'quan_tri');
  posDel_('wkc', String(r.id || ''));
  return true;
};

API.posFundSave = function (r) {
  var nv = posAuth_(r, 'so_quy');
  var f = r.fund || {}, list = posFunds_();
  var name = clean_(f.name, 60);
  if (!name) throw new Error('Nhập tên quỹ');
  var item = { id: f.id || ('q' + Utilities.getUuid().slice(0, 8)), name: name, opening: Math.round(num_(f.opening)), branch: clean_(f.branch, 40) };
  if (!posData_('fund').length) CASH_DEFAULT_FUNDS.forEach(function (d) { if (d.id !== item.id) posPut_('fund', d, nv); });
  posPut_('fund', item, nv);
  return posFunds_();
};

/* ---------------- CHI NHÁNH: kho riêng, đơn và sổ quỹ theo chi nhánh ---------------- */
POS_PERMS.push('moi_chi_nhanh');
// Quản lý chi nhánh chỉ thấy chi nhánh được phân công; xem mọi chi nhánh: Admin hoặc cấp riêng quyền moi_chi_nhanh
var DEFAULT_BRANCHES = [
  { id: 'cn1', name: '63C Lạc Long Quân', address: '63C Lạc Long Quân, P. Hòa Bình, TP.HCM', phone: '0967 190 005', active: true },
  { id: 'cn2', name: '169 Nguyễn Đức Thiệu', address: '169 Nguyễn Đức Thiệu, P. Dĩ An, TP.HCM', phone: '0967 190 005', active: true },
  { id: 'cn3', name: '19C Đường số 5D', address: '19C Đường số 5D, P. Bình Hưng Hòa A, TP.HCM', phone: '0967 190 005', active: true },
  { id: 'cn4', name: '111 Trần Khắc Chân', address: '111 Trần Khắc Chân, P. Tân Định, Quận 1, TP.HCM', phone: '0967 190 005', active: true },
  { id: 'cn5', name: '169 Nghĩa Lộ, Hà Nội', address: '169 Nghĩa Lộ, P. Yên Nghĩa, Hà Nội', phone: '0967 190 005', active: true }
];
var _posBr = null;
function posBranches_() {
  if (_posBr) return _posBr;
  _posBr = posBranchesAll_().filter(function (x) { return !x.deleted; });
  return _posBr;
}
// gồm cả chi nhánh đã xóa (để đơn, phiếu cũ vẫn hiện đúng tên)
function posBranchesAll_() {
  var b = posData0_('branch');
  return b.length ? b : JSON.parse(JSON.stringify(DEFAULT_BRANCHES));
}
function posFirstBranch_() { return posBranches_()[0].id; }
function posBranchName_(id) { var b = posBranchesAll_().filter(function (x) { return x.id === id; })[0]; return b ? b.name : (id || 'chưa rõ'); }
function posMyBranches_(nv) {
  var all = posBranches_().filter(function (b) { return b.active !== false; }).map(function (b) { return b.id; });
  if (posCan_(nv, 'moi_chi_nhanh')) return all;
  return String(nv.branches || '').split(',').filter(function (x) { return all.indexOf(x) >= 0; });
}
function posCheckBranch_(nv, br) {
  if (!br) throw new Error('Chưa chọn chi nhánh');
  if (posMyBranches_(nv).indexOf(br) < 0) throw new Error('Bạn chưa được phân công ở chi nhánh ' + posBranchName_(br));
}
function posNormStock_(p) {
  if (p.service) { p.stocks = null; p.stock = null; return p; }
  if (!p.stocks || typeof p.stocks !== 'object') { p.stocks = {}; p.stocks[posFirstBranch_()] = Math.round(num_(p.stock)); }
  var sum = 0; Object.keys(p.stocks).forEach(function (k) { p.stocks[k] = Math.round(num_(p.stocks[k])); sum += p.stocks[k]; });
  p.stock = sum; return p;
}

function posPct_(v) { return Math.max(0, Math.min(100, Math.round(num_(v) * 100) / 100)); }
API.posBranchSave = function (r) {
  var nv = posAuth_(r, 'quan_tri');
  var b = r.branch || {}, name = clean_(b.name, 80);
  if (!name) throw new Error('Nhập tên chi nhánh');
  var list = posBranches_();
  var item = { id: b.id || ('cn' + Utilities.getUuid().slice(0, 6)), name: name, address: clean_(b.address, 200), phone: clean_(b.phone, 30), active: b.active !== false,
    commissionRate: posPct_(b.commissionRate), commissionByCat: {},
    // danh mục được bán tại chi nhánh (rỗng = bán tất cả), chỉ Admin (quyền quản trị) đặt được
    sellCats: (nv.role !== 'admin' ? ((posBranches_().filter(function (x) { return x.id === b.id; })[0] || {}).sellCats || []) : Array.isArray(b.sellCats) ? b.sellCats : []).slice(0, 60).map(function (c) { return clean_(c, 60); }).filter(String) };
  // % hoa hồng riêng theo danh mục sản phẩm (để trống = dùng % mặc định của chi nhánh)
  var bc = b.commissionByCat || {};
  Object.keys(bc).slice(0, 50).forEach(function (k) {
    var v = bc[k]; if (v === '' || v === null || v === undefined || isNaN(Number(v))) return;
    item.commissionByCat[clean_(k, 60)] = posPct_(v);
  });
  if (item.active === false && list.filter(function (x) { return x.active !== false && x.id !== item.id; }).length === 0) throw new Error('Cần giữ ít nhất 1 chi nhánh đang hoạt động');
  if (!posData0_('branch').length) list.forEach(function (x) { if (x.id !== item.id) posPut_('branch', x, nv); });
  posPut_('branch', item, nv);
  _posBr = null;
  return posBranches_();
};
// Admin xóa chi nhánh: chỉ khi hết tồn kho và không còn đơn đang xử lý. Đơn, sổ quỹ, lịch cũ giữ nguyên (vẫn hiện tên chi nhánh).
API.posBranchDelete = function (r) {
  var nv = posAuth_(r, 'quan_tri');
  if (nv.role !== 'admin') throw new Error('Chỉ Admin được xóa chi nhánh');
  var id = String(r.id || ''), list = posBranches_(), b = list.filter(function (x) { return x.id === id; })[0];
  if (!b) throw new Error('Không tìm thấy chi nhánh');
  if (id === posFirstBranch_()) throw new Error('Không xóa được kho chính ' + b.name);
  if (!list.some(function (x) { return x.id !== id && x.active !== false; })) throw new Error('Cần giữ ít nhất 1 chi nhánh đang hoạt động');
  var prods = posData_('product'), left = prods.filter(function (p) { return !p.service && num_((p.stocks || {})[id]) > 0; });
  if (left.length) throw new Error('Chi nhánh ' + b.name + ' còn tồn kho ' + left.length + ' mã sản phẩm. Hãy chuyển kho hoặc bỏ mã khỏi kho trước khi xóa.');
  var open = posTable_('PosDon').all().filter(function (o) { return o.branch === id && ['pending', 'pushed', 'shipping'].indexOf(o.status) >= 0; });
  if (open.length) throw new Error('Chi nhánh ' + b.name + ' còn ' + open.length + ' đơn đang xử lý (chờ xác nhận/đang giao). Hãy hoàn thành hoặc hủy trước khi xóa.');
  // bỏ mã (tồn 0 hoặc âm) khỏi kho này
  var changed = [], logs = [];
  prods.forEach(function (p) {
    if (p.service || !p.stocks || !(id in p.stocks)) return;
    var q = Math.round(num_(p.stocks[id])); if (q) logs.push({ pid: p.id, qty: -q, type: 'kiem', note: 'Xóa chi nhánh ' + b.name, br: id });
    delete p.stocks[id]; posNormStock_(p); changed.push(p);
  });
  posPutMany_(changed, nv); posLogMany_(nv, logs);
  // bỏ chi nhánh khỏi phân công nhân viên
  var t = posTable_('NhanVien'), nvs = 0;
  t.all().forEach(function (x) {
    var arr = String(x.branches || '').split(',').filter(String);
    if (arr.indexOf(id) >= 0) { t.update(x, { branches: arr.filter(function (y) { return y !== id; }).join(',') }); nvs++; }
  });
  if (!posData0_('branch').length) list.forEach(function (x) { if (x.id !== id) posPut_('branch', x, nv); });
  b.deleted = true; b.active = false; b.deletedAt = now_(); b.deletedBy = nv.full_name;
  posPut_('branch', b, nv);
  _posBr = null;
  return { branches: posBranches_(), staff: nvs, products: changed.length };
};

/* ---------------- CHẤM CÔNG: check-in / check-out bằng ảnh selfie ----------------
   Mỗi lần bấm là 1 dòng ở tab ChamCong (dòng ghi theo thứ tự thời gian). Ảnh gốc lưu Google Drive,
   thư mục "EYEMEDI - Cham cong" / yyyy-MM (chỉ tài khoản chủ Apps Script mở được); ảnh nhỏ lưu luôn ở cột thumb để xem trong phần mềm.
   Trạng thái nút tính theo ngày (giờ Việt Nam): lần cuối hôm nay là check-in thì nút là Check-out, ngược lại là Check-in. */
SHEETS.ChamCong = ['id', 'created_at', 'date', 'time', 'staff_id', 'staff_name', 'type', 'branch', 'file_id', 'file_url', 'user_agent', 'thumb'];
var ATT_THUMB_COL = 12;   // cột thumb để cuối, đọc danh sách không cần cột này
function posAttFolder_(month) {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('ATT_FOLDER_ID'), root = null;
  if (id) { try { root = DriveApp.getFolderById(id); } catch (e) {} }
  if (!root) { root = DriveApp.createFolder('EYEMEDI - Cham cong'); props.setProperty('ATT_FOLDER_ID', root.getId()); }
  var it = root.getFoldersByName(month);
  return it.hasNext() ? it.next() : root.createFolder(month);
}
// Đọc các dòng ChamCong (không gồm ảnh nhỏ) từ cuối lên, dừng khi gặp ngày < from
function posAttRows_(from, withThumb) {
  var sh = posSheet_('ChamCong'), h = SHEETS.ChamCong, n = sh.getLastRow() - 1, out = [];
  if (n <= 0) return out;
  if (sh.getLastColumn() < h.length) sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
  var dates = sh.getRange(2, 3, n, 1).getValues(), first = n;
  for (var i = n - 1; i >= 0; i--) { if (String(dates[i][0]) < from) break; first = i; }
  if (first >= n) return out;
  var cols = withThumb ? h.length : ATT_THUMB_COL - 1;
  var vals = sh.getRange(first + 2, 1, n - first, cols).getValues();
  return vals.map(function (v) { var o = {}; for (var j = 0; j < cols; j++) o[h[j]] = v[j] === null ? '' : String(v[j]); o.at = Number(o.created_at); return o; });
}
function posAttState_(nv) {
  var today = posToday_(), mine = posAttRows_(today).filter(function (x) { return x.staff_id === nv.id; });
  var last = mine[mine.length - 1];
  return { date: today, last: last ? { type: last.type, at: last.at, time: last.time } : null, next: last && last.type === 'in' ? 'out' : 'in', count: mine.length };
}
API.posAttState = function (r) { return posAttState_(posAuth_(r)); };
API.posAttCheck = function (r) {
  var nv = posAuth_(r), st = posAttState_(nv), type = st.next;
  if (r.type && r.type !== type) throw new Error(type === 'in' ? 'Bạn đã check-out rồi, tải lại trang để check-in' : 'Bạn đã check-in rồi, tải lại trang để check-out');
  var photo = String(r.photo || ''), thumb = String(r.thumb || '');
  if (photo.indexOf('data:image/jpeg;base64,') !== 0 || photo.length < 3000) throw new Error('Chưa có ảnh selfie, vui lòng chụp lại');
  if (photo.length > 3000000) throw new Error('Ảnh quá lớn');
  if (thumb && (thumb.indexOf('data:image/jpeg;base64,') !== 0 || thumb.length > 40000)) thumb = '';
  var d = new Date(), date = Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd'), time = Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'HH:mm:ss');
  var label = type === 'in' ? 'Check-in' : 'Check-out', br = clean_(r.branch, 40);
  var name = date + ' ' + time.replace(/:/g, '-') + ' ' + label + ' - ' + nv.full_name + '.jpg';
  var file = posAttFolder_(date.slice(0, 7)).createFile(Utilities.newBlob(Utilities.base64Decode(photo.split(',')[1]), 'image/jpeg', name));
  var o = { id: Utilities.getUuid().slice(0, 12), created_at: String(d.getTime()), date: date, time: time, staff_id: nv.id, staff_name: nv.full_name,
            type: type, branch: br, file_id: file.getId(), file_url: file.getUrl(), user_agent: clean_(r.user_agent, 200), thumb: thumb };
  var h = SHEETS.ChamCong, sh = posSheet_('ChamCong');
  sh.getRange(sh.getLastRow() + 1, 1, 1, h.length).setValues([h.map(function (k) { return o[k] === undefined ? '' : String(o[k]); })]);
  var shT = posShiftMap_(date, date)[nv.id + '_' + date], lt = null;
  if (shT) {
    if (type === 'in') { var firstIn = posAttRows_(date).filter(function (x) { return x.staff_id === nv.id && x.type === 'in'; })[0]; lt = { late: posLate_(shT, firstIn ? firstIn.time : time, '').late }; }
    else lt = { early: posLate_(shT, '', time).early };
    lt.shift = { ca: shT.ca || 'gio', 'in': shT['in'], out: shT.out };
  }
  return { type: type, at: d.getTime(), time: time, date: date, late: lt, state: { date: date, last: { type: type, at: d.getTime(), time: time }, next: type === 'in' ? 'out' : 'in', count: st.count + 1 } };
};
// Xem lịch sử: nhân viên xem của mình; quản lý chi nhánh xem nhân sự chi nhánh mình; Admin xem tất cả
API.posAttList = function (r) {
  var nv = posAuth_(r), re = /^\d{4}-\d{2}-\d{2}$/, from = String(r.from || ''), to = String(r.to || from);
  if (!re.test(from) || !re.test(to) || to < from) throw new Error('Chọn khoảng ngày');
  var admin = posCan_(nv, 'quan_tri'), staff = {}, mb = posMyBranches_(nv);
  if (!admin && nv.role === 'quan_ly') posTable_('NhanVien').all().forEach(function (x) { staff[x.id] = x; });
  var ok = function (x) {
    if (admin || x.staff_id === nv.id) return true;
    var st = staff[x.staff_id];
    return !!st && st.role !== 'admin' && String(st.branches || '').split(',').some(function (b) { return b && mb.indexOf(b) >= 0; });
  };
  var rows = posAttRows_(from, true).filter(function (x) { return x.date <= to && ok(x); }).slice(-400);
  return { rows: rows.map(function (x) { return { id: x.id, at: x.at, date: x.date, time: x.time, staffId: x.staff_id, staffName: x.staff_name, type: x.type, branch: x.branch, thumb: x.thumb, url: admin ? x.file_url : '' }; }),
           shifts: (function () { var m = posShiftMap_(from, to), o = {}; Object.keys(m).forEach(function (k) { o[k] = { ca: m[k].ca || 'gio', 'in': m[k]['in'], out: m[k].out }; }); return o; })(),
           all: admin || nv.role === 'quan_ly',
           // danh sách nhân sự được xem (Admin: tất cả; quản lý: cùng chi nhánh, không gồm Admin) để chọn xem từng người
           staff: admin || nv.role === 'quan_ly' ? posTable_('NhanVien').all().filter(function (x) {
             if (x.ctv_id || x.status !== 'active') return false;
             if (admin || x.id === nv.id) return true;
             return x.role !== 'admin' && String(x.branches || '').split(',').some(function (b) { return b && mb.indexOf(b) >= 0; });
           }).map(function (x) { return { id: x.id, name: x.full_name }; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'vi'); }) : [] };
};

/* ---------------- TÍNH LƯƠNG theo bảng chấm công ----------------
   Lương cơ bản (tab LuongNV, mỗi nhân viên 1 dòng): kiểu 'gio' (theo giờ) hoặc 'thang' (cố định theo tháng) và mức lương.
   - Theo giờ:  mức lương/giờ × tổng giờ làm trong tháng (cộng các cặp check-in → check-out trong cùng ngày).
   - Cố định:   lương tháng ÷ số ngày công chuẩn của tháng × số ngày công thực tế (ngày có check-in).
   Thu nhập thêm từng tháng (tab LuongThang): hoa hồng (tự tính theo 10 mức doanh thu hoặc nhập tay), thưởng, phạt, ứng lương.
   Có doanh thu mục tiêu (LuongNV.target, sửa riêng từng tháng ở LuongThang.target): hoa hồng theo mốc % mục tiêu (PAY_RULE), thưởng KPI khi đạt 100%.
   Thưởng chuyên cần (PAY_RULE.cc, mặc định 100.000): mọi ngày có lịch đã duyệt đều vào đúng/sớm, ra đúng/muộn; thiếu chấm công ngày có lịch là không đạt.
   Thực nhận = lương cơ bản + hoa hồng + thưởng KPI + chuyên cần + thưởng − phạt − ứng lương − trừ đi trễ/về sớm (theo lịch ca đã duyệt).
   Doanh thu lấy như Báo cáo doanh thu: tổng tiền các đơn hoàn thành do nhân viên tạo, theo ngày tạo đơn.
   Số ngày công chuẩn từng tháng và 10 mức hoa hồng lưu ở Script Properties (PAY_STD_DAYS, PAY_TIERS).
   Chỉ Admin (quyền quản trị) đặt lương và xem bảng lương cả công ty; nhân viên chỉ xem lương của mình. */
SHEETS.LuongNV = ['staff_id', 'type', 'rate', 'updated_at', 'updated_by', 'target'];
SHEETS.LuongThang = ['id', 'month', 'staff_id', 'com_mode', 'com_amount', 'bonus', 'bonus_note', 'penalty', 'penalty_note', 'advance', 'advance_note', 'updated_at', 'updated_by', 'target'];
var PAY_STD_DEFAULT = 26;
function posPayProp_(k) { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || 'null'); } catch (e) { return null; } }
function posPayStd_(month) { var m = posPayProp_('PAY_STD_DAYS') || {}, v = Number(m[month]); return v > 0 ? v : PAY_STD_DEFAULT; }
// 10 mức: [{from: doanh thu từ (đồng), pct: % hoa hồng}], sắp tăng dần; đạt mức nào thì cả doanh thu hưởng % mức đó
function posPayTiers_() {
  var t = posPayProp_('PAY_TIERS');
  return Array.isArray(t) ? t.map(function (x) { return { from: Math.max(0, Math.round(num_(x.from))), pct: posPct_(x.pct) }; }).sort(function (a, b) { return a.from - b.from; }) : [];
}
function posPayTierOf_(tiers, rev) {
  var hit = null; tiers.forEach(function (t, i) { if (rev >= t.from && (t.from > 0 || t.pct > 0)) hit = { level: i + 1, from: t.from, pct: t.pct }; });
  return hit;
}
// Tổng giờ, số ngày công của từng nhân viên trong tháng (yyyy-MM)
function posPaySum_(month) {
  var rows = posAttRows_(month + '-01').filter(function (x) { return x.date.slice(0, 7) === month; }).sort(function (a, b) { return a.at - b.at; });
  var by = {};
  rows.forEach(function (x) {
    var s = by[x.staff_id] || (by[x.staff_id] = { days: {}, first: {}, last: {}, ms: 0, open: 0, st: null, stDate: '' });
    if (x.type === 'in' && !s.first[x.date]) s.first[x.date] = x.time;
    if (x.type === 'out') s.last[x.date] = x.time;
    if (x.type === 'in') { s.days[x.date] = 1; if (s.st) s.open++; s.st = x.at; s.stDate = x.date; }
    else if (s.st && s.stDate === x.date) { s.ms += x.at - s.st; s.st = null; }
  });
  Object.keys(by).forEach(function (k) { if (by[k].st) by[k].open++; by[k].st = null; });
  return by;
}
// Doanh thu đơn hoàn thành theo nhân viên tạo đơn trong tháng
function posPayRev_(month) { return posPayRevM_([month])[month]; }
// Doanh thu nhiều tháng trong 1 lượt đọc: { 'yyyy-MM': { staffId: {rev, n} } }
function posPayRevM_(months) {
  var out = {}; months.forEach(function (m) { out[m] = {}; });
  posTable_('PosDon').all().forEach(function (row) {
    if (row.status !== 'done' || !row.staff_id) return;
    var o; try { o = JSON.parse(row.json); } catch (e) { return; }
    var t = Number(o.date) || 0; if (!t) return;
    var m = Utilities.formatDate(new Date(t), 'Asia/Ho_Chi_Minh', 'yyyy-MM'); if (!out[m]) return;
    var x = out[m][row.staff_id] || (out[m][row.staff_id] = { rev: 0, n: 0 }); x.rev += num_(o.total); x.n++;
  });
  return out;
}
function posPrevMonth_(m, k) { var y = +m.slice(0, 4), mo = +m.slice(5, 7) - k; while (mo < 1) { mo += 12; y--; } return y + '-' + ('0' + mo).slice(-2); }
// Quy chế theo doanh thu mục tiêu (PAY_RULE): các mốc % mục tiêu → % hoa hồng (áp mức cao nhất đạt được, không cộng dồn, trên toàn doanh thu),
// over = true nghĩa là phải VƯỢT mốc; thưởng KPI kpi% doanh thu khi đạt từ 100% mục tiêu, không đạt thì 0.
var PAY_RULE_DEFAULT = { kpi: 1, cc: 100000, steps: [{ ratio: 0, pct: 2 }, { ratio: 33.33, pct: 3 }, { ratio: 50, pct: 4 }, { ratio: 50, over: true, pct: 5 }, { ratio: 100, pct: 7 }] };
function posPayRule_() {
  var r = posPayProp_('PAY_RULE') || PAY_RULE_DEFAULT;
  // 2026-12-14: thêm mức dưới 1/3 mục tiêu = 2% cho quy chế đã lưu trước đó (v<2)
  if (!(r.v >= 2) && r.steps && !r.steps.some(function (x) { return !num_(x.ratio); })) r.steps = [{ ratio: 0, pct: 2 }].concat(r.steps);
  return { kpi: posPct_(r.kpi), cc: r.cc === undefined ? PAY_RULE_DEFAULT.cc : Math.max(0, Math.round(num_(r.cc))), steps: (r.steps || []).map(function (x) { return { ratio: Math.max(0, Math.min(1000, num_(x.ratio))), over: !!x.over, pct: posPct_(x.pct) }; })
    .sort(function (a, b) { return a.ratio - b.ratio || (a.over ? 1 : 0) - (b.over ? 1 : 0); }) };
}
function posPayStepOf_(rule, rev, target) {
  if (!(target > 0)) return null;
  var ratio = rev / target * 100, hit = null;
  rule.steps.forEach(function (st, i) { if (st.over ? ratio > st.ratio : ratio >= st.ratio - 1e-9) hit = { level: i + 1, ratio: st.ratio, over: st.over, pct: st.pct }; });
  return hit;
}
API.posPayroll = function (r) {
  var nv = posAuth_(r), month = String(r.month || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Chọn tháng');
  var admin = posCan_(nv, 'quan_tri'), std = posPayStd_(month), shm = posShiftMap_(month + '-01', month + '-31'), tiers = posPayTiers_(), rule = posPayRule_(), sum = posPaySum_(month), cfg = {}, adj = {};
  var p1 = posPrevMonth_(month, 1), p2 = posPrevMonth_(month, 2), revs = posPayRevM_([month, p1, p2]), rev = revs[month];
  // người bán tốt nhất từng tháng (doanh thu cao nhất)
  var topOf = function (m) { var best = '', v = 0; Object.keys(revs[m]).forEach(function (k) { if (revs[m][k].rev > v) { v = revs[m][k].rev; best = k; } }); return best; };
  var top0 = topOf(month), top3 = top0 && top0 === topOf(p1) && top0 === topOf(p2) ? top0 : '';
  posTable_('LuongNV').all().forEach(function (x) { cfg[x.staff_id] = x; });
  posTable_('LuongThang').all().forEach(function (x) { if (x.month === month) adj[x.staff_id] = x; });
  var staff = posTable_('NhanVien').all().filter(function (x) { return !x.ctv_id && (admin ? (x.status === 'active' || sum[x.id] || adj[x.id]) : x.id === nv.id); });
  var list = staff.map(function (x) {
    var c = cfg[x.id] || {}, s = sum[x.id] || { days: {}, first: {}, last: {}, ms: 0, open: 0 }, a = adj[x.id] || {}, rv = rev[x.id] || { rev: 0, n: 0 };
    var type = c.type === 'gio' || c.type === 'thang' ? c.type : '', rate = num_(c.rate), days = Object.keys(s.days).length, base = 0;
    // lịch làm việc đã duyệt trong tháng: số ngày + số giờ đã xếp. Lương cố định chia cho số ngày có lịch (nếu có), chưa xếp lịch thì dùng ngày công chuẩn
    // lương theo giờ: nhân số giờ ca đã duyệt của những ngày có đi làm (có check-in); chưa xếp lịch thì theo giờ chấm công
    var schDays = 0, schMin = 0, paidMin = 0;
    Object.keys(shm).forEach(function (k) { if (k.indexOf(x.id + '_') !== 0) return; var mi = Math.max(0, posHm_(shm[k].out) - posHm_(shm[k]['in'])); schDays++; schMin += mi; if (s.days[k.slice(x.id.length + 1)]) paidMin += mi; });
    var stdX = schDays > 0 ? schDays : std, bySch = type === 'gio' && schDays > 0;
    if (type === 'gio') base = Math.round(bySch ? rate * paidMin / 60 : rate * s.ms / 36e5);
    else if (type === 'thang') base = Math.round(rate / stdX * Math.min(days, stdX));
    // đi trễ / về sớm theo lịch đã duyệt; lương cố định trừ theo lương 1 giờ của ca hôm đó (lương ngày ÷ số giờ ca),
    // lương theo giờ đã không tính giờ đi trễ / về sớm nên không trừ thêm
    var lateMin = 0, earlyMin = 0, lateDays = [], deduct = 0;
    Object.keys(s.first).sort().forEach(function (d) {
      var sh = shm[x.id + '_' + d]; if (!sh) return;
      var l = posLate_(sh, s.first[d], s.last[d] || ''); if (!l.late && !l.early) return;
      lateMin += l.late; earlyMin += l.early; lateDays.push({ date: d, late: l.late, early: l.early, 'in': sh['in'], out: sh.out, ca: sh.ca || 'gio' });
      var hrs = (posHm_(sh.out) - posHm_(sh['in'])) / 60;
      if (type === 'thang' && hrs > 0) deduct += rate / stdX / hrs * (l.late + l.early) / 60;
      else if (bySch) deduct += rate * (l.late + l.early) / 60;
    });
    deduct = Math.round(deduct);
    // thưởng chuyên cần: mọi ngày có lịch đã duyệt trong tháng (tới hôm nay) đều có check-in đúng/sớm hơn giờ vào ca và check-out đúng/sau giờ ra ca
    var today = posToday_(), ccDays = 0, ccMiss = [];
    Object.keys(shm).forEach(function (k) {
      if (k.indexOf(x.id + '_') !== 0) return;
      var d = k.slice(x.id.length + 1); if (d > today) return; ccDays++;
      var fi = s.first[d], lo = s.last[d];
      if (!fi || !lo) { ccMiss.push({ date: d, why: !fi ? 'không chấm công' : 'thiếu check-out' }); return; }
      var l = posLate_(shm[k], fi, lo); if (l.late || l.early) ccMiss.push({ date: d, why: l.late ? 'trễ ' + l.late + ' phút' : 'về sớm ' + l.early + ' phút' });
    });
    var cc = ccDays && !ccMiss.length ? rule.cc : 0;
    // có doanh thu mục tiêu: hoa hồng theo quy chế mốc % mục tiêu + thưởng KPI; chưa có mục tiêu: dùng 10 mức doanh thu (nếu có)
    var target = String(a.target || '') !== '' ? num_(a.target) : num_(c.target), step = posPayStepOf_(rule, rv.rev, target);
    var tier = target > 0 ? null : posPayTierOf_(tiers, rv.rev), manual = a.com_mode === 'tay';
    var com = manual ? Math.round(num_(a.com_amount)) : step ? Math.round(rv.rev * step.pct / 100) : tier ? Math.round(rv.rev * tier.pct / 100) : 0;
    var kpi = target > 0 && rv.rev >= target ? Math.round(rv.rev * rule.kpi / 100) : 0;
    var bonus = Math.round(num_(a.bonus)), pen = Math.round(num_(a.penalty)), adv = Math.round(num_(a.advance));
    return { staffId: x.id, name: x.full_name, role: x.role, type: type, rate: rate, hours: Math.round(s.ms / 36e3) / 100, days: days, open: s.open, base: base, schDays: schDays, schHours: Math.round(schMin / 0.6) / 100, stdX: stdX, bySch: bySch, paidHours: Math.round(paidMin / 0.6) / 100,
             rev: rv.rev, orders: rv.n, target: target, targetMonth: String(a.target || '') !== '', ratio: target > 0 ? Math.round(rv.rev / target * 1000) / 10 : null,
             step: step, kpi: kpi, cc: cc, ccDays: ccDays, ccMiss: ccMiss.slice(0, 5), ccMissN: ccMiss.length, top: !!top0 && x.id === top0, top3: !!top3 && x.id === top3, tier: tier, comMode: manual ? 'tay' : 'auto', com: com, bonus: bonus, bonusNote: a.bonus_note || '', penalty: pen, penaltyNote: a.penalty_note || '', advance: adv, advanceNote: a.advance_note || '',
             lateMin: lateMin, earlyMin: earlyMin, lateDays: lateDays, deduct: deduct,
             pay: base + com + kpi + cc + bonus - pen - adv - deduct };
  }).sort(function (a, b) { return a.name.localeCompare(b.name, 'vi'); });
  var tot = function (k) { return list.reduce(function (t, x) { return t + x[k]; }, 0); };
  if (!admin) list.forEach(function (x) { delete x.top; delete x.top3; });
  return { month: month, std: std, tiers: tiers, rule: rule, rows: list, admin: admin,
           total: { base: tot('base'), com: tot('com'), kpi: tot('kpi'), cc: tot('cc'), bonus: tot('bonus'), penalty: tot('penalty'), advance: tot('advance'), deduct: tot('deduct'), pay: tot('pay') } };
};
// Admin đặt lương cơ bản (kiểu + mức) và thu nhập tháng (hoa hồng tay/tự động, thưởng, phạt, ứng lương) cho 1 nhân viên
API.posPaySet = function (r) {
  var me = posAuth_(r, 'quan_tri');
  var nv = posTable_('NhanVien').find('id', String(r.staffId || ''));
  if (!nv) throw new Error('Không tìm thấy nhân viên');
  var money = function (v, lb) { var n = Math.round(num_(v)); if (n < 0 || n > 1e10) throw new Error(lb + ' không hợp lệ'); return n; };
  if (r.type !== undefined) {
    var type = String(r.type || '');
    if (['gio', 'thang', ''].indexOf(type) < 0) throw new Error('Kiểu lương không hợp lệ');
    var rate = money(r.rate, 'Mức lương');
    if (type && !rate) throw new Error('Nhập mức lương');
    var t = posTable_('LuongNV'), row = t.find('staff_id', nv.id), ch = { type: type, rate: type ? rate : '', target: r.target ? money(r.target, 'Doanh thu mục tiêu') : '', updated_at: now_(), updated_by: me.full_name };
    if (row) t.update(row, ch); else { ch.staff_id = nv.id; t.insert(ch); }
  }
  if (r.month !== undefined) {
    var month = String(r.month || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Chọn tháng');
    var t2 = posTable_('LuongThang'), id = nv.id + '_' + month, row2 = t2.find('id', id);
    var ch2 = { com_mode: r.comMode === 'tay' ? 'tay' : 'auto', com_amount: r.comMode === 'tay' ? money(r.comAmount, 'Hoa hồng') : '',
                bonus: money(r.bonus, 'Thưởng'), bonus_note: clean_(r.bonusNote, 200), penalty: money(r.penalty, 'Phạt'), penalty_note: clean_(r.penaltyNote, 200),
                advance: money(r.advance, 'Ứng lương'), advance_note: clean_(r.advanceNote, 200),
                target: r.monthTarget === '' || r.monthTarget === null || r.monthTarget === undefined ? '' : money(r.monthTarget, 'Doanh thu mục tiêu'),
                updated_at: now_(), updated_by: me.full_name };
    if (row2) t2.update(row2, ch2); else { ch2.id = id; ch2.month = month; ch2.staff_id = nv.id; t2.insert(ch2); }
  }
  return true;
};
// Admin đặt ngày công chuẩn của tháng và/hoặc 10 mức hoa hồng theo doanh thu
API.posPayConfig = function (r) {
  posAuth_(r, 'quan_tri');
  var p = PropertiesService.getScriptProperties();
  if (r.std !== undefined) {
    var month = String(r.month || '').slice(0, 7), d = Number(r.std);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Chọn tháng');
    if (!(d >= 1 && d <= 31)) throw new Error('Số ngày công chuẩn từ 1 đến 31');
    var m = posPayProp_('PAY_STD_DAYS') || {}; m[month] = Math.round(d * 2) / 2; p.setProperty('PAY_STD_DAYS', JSON.stringify(m));
  }
  if (r.tiers !== undefined) {
    if (!Array.isArray(r.tiers) || r.tiers.length > 10) throw new Error('Tối đa 10 mức hoa hồng');
    var tiers = r.tiers.map(function (x) { return { from: Math.max(0, Math.round(num_(x.from))), pct: posPct_(x.pct) }; })
      .filter(function (x) { return x.from > 0 || x.pct > 0; }).sort(function (a, b) { return a.from - b.from; });
    p.setProperty('PAY_TIERS', JSON.stringify(tiers));
  }
  if (r.rule !== undefined) {
    var ru = r.rule || {}, steps = Array.isArray(ru.steps) ? ru.steps : [];
    if (steps.length > 10) throw new Error('Tối đa 10 mốc hoa hồng');
    var clean = steps.map(function (x) { return { ratio: Math.max(0, Math.min(1000, num_(x.ratio))), over: !!x.over, pct: posPct_(x.pct) }; }).filter(function (x) { return x.ratio > 0 || x.pct > 0; });
    var cc0 = Math.round(num_(ru.cc)); if (cc0 < 0 || cc0 > 1e9) throw new Error('Thưởng chuyên cần không hợp lệ');
    p.setProperty('PAY_RULE', JSON.stringify({ v: 2, kpi: posPct_(ru.kpi), cc: cc0, steps: clean }));
  }
  return { std: posPayStd_(String(r.month || '').slice(0, 7)), tiers: posPayTiers_(), rule: posPayRule_() };
};
// KPI doanh thu mục tiêu: Admin nhập cho mọi nhân viên; quản lý chi nhánh (vai trò quan_ly) nhập cho nhân sự cùng chi nhánh (không gồm chính mình, Admin).
// Nhân viên chỉ xem mục tiêu của mình trong "Lương của tôi".
function posPayTgtScope_(nv) {
  var all = posTable_('NhanVien').all().filter(function (x) { return !x.ctv_id && x.status === 'active'; });
  if (posCan_(nv, 'quan_tri')) return all;
  if (nv.role !== 'quan_ly') throw new Error('Chỉ quản lý hoặc Admin được nhập KPI mục tiêu');
  var mb = posMyBranches_(nv);
  return all.filter(function (x) { return x.id !== nv.id && x.role !== 'admin' && String(x.branches || '').split(',').some(function (b) { return b && mb.indexOf(b) >= 0; }); });
}
// Quy chế lương thưởng: mọi nhân viên đăng nhập được xem; chỉ Admin sửa. Nội dung lưu ở PosData (kind paydoc), không để trong mã nguồn.
API.posPayDoc = function (r) {
  posAuth_(r);
  // Nội dung mặc định (nếu Admin chưa lưu) đặt ở khối CẤU HÌNH RIÊNG trong trình soạn Apps Script: var POS_PAYDOC_SEED = { text: '...', link: '...' };
  var d = posData0_('paydoc')[0] || (typeof POS_PAYDOC_SEED === 'object' && POS_PAYDOC_SEED) || {};
  return { doc: { title: d.title || 'Quy chế lương thưởng', text: d.text || '', link: d.link || '', at: d.at || 0, by: d.by || '' } };
};
API.posPayDocSave = function (r) {
  var nv = posAuth_(r, 'quan_tri'), text = String(r.text || '').replace(/\r\n?/g, '\n').trim(), link = String(r.link || '').trim();
  if (text.length > 40000) throw new Error('Nội dung quá dài (tối đa 40.000 ký tự)');
  if (link && !/^https:\/\//.test(link)) throw new Error('Liên kết phải bắt đầu bằng https://');
  posPut_('paydoc', { id: 'qc', title: String(r.title || '').trim().slice(0, 120) || 'Quy chế lương thưởng', text: text, link: link.slice(0, 500), at: Date.now(), by: nv.full_name || '' }, nv);
  return API.posPayDoc(r);
};
API.posPayTargets = function (r) {
  var nv = posAuth_(r), month = String(r.month || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Chọn tháng');
  var staff = posPayTgtScope_(nv), cfg = {}, adj = {}, rev = posPayRev_(month);
  posTable_('LuongNV').all().forEach(function (x) { cfg[x.staff_id] = x; });
  posTable_('LuongThang').all().forEach(function (x) { if (x.month === month) adj[x.staff_id] = x; });
  return { month: month, rows: staff.map(function (x) {
    var c = cfg[x.id] || {}, a = adj[x.id] || {}, def = num_(c.target), mt = String(a.target || '') !== '' ? num_(a.target) : null, rv = rev[x.id] || { rev: 0, n: 0 };
    return { staffId: x.id, name: x.full_name, branches: String(x.branches || '').split(',').filter(String), def: def, month: mt, target: mt != null ? mt : def, rev: rv.rev, orders: rv.n };
  }).sort(function (a, b) { return a.name.localeCompare(b.name, 'vi'); }) };
};
API.posPayTargetSet = function (r) {
  var me = posAuth_(r), month = String(r.month || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Chọn tháng');
  var ok = {}; posPayTgtScope_(me).forEach(function (x) { ok[x.id] = 1; });
  var money = function (v) { var n = Math.round(num_(v)); if (n < 0 || n > 1e12) throw new Error('Doanh thu mục tiêu không hợp lệ'); return n; };
  var t1 = posTable_('LuongNV'), t2 = posTable_('LuongThang'), n = 0;
  (r.items || []).slice(0, 200).forEach(function (it) {
    var sid = String(it.staffId || ''); if (!ok[sid]) throw new Error('Bạn không được nhập KPI cho nhân viên này');
    if (it.def !== undefined) {
      var row = t1.find('staff_id', sid), v = it.def === '' || it.def === null ? '' : money(it.def);
      if (row) t1.update(row, { target: v, updated_at: now_(), updated_by: me.full_name }); else t1.insert({ staff_id: sid, type: '', rate: '', target: v, updated_at: now_(), updated_by: me.full_name });
    }
    if (it.month !== undefined) {
      var id = sid + '_' + month, row2 = t2.find('id', id), v2 = it.month === '' || it.month === null ? '' : money(it.month);
      if (row2) t2.update(row2, { target: v2, updated_at: now_(), updated_by: me.full_name });
      else if (v2 !== '') t2.insert({ id: id, month: month, staff_id: sid, com_mode: 'auto', target: v2, updated_at: now_(), updated_by: me.full_name });
    }
    n++;
  });
  return { saved: n };
};

/* ---------------- HỘP THƯ: gom đơn web, chatbot, form web, Facebook, Instagram, Threads về một chỗ ----------------
   Nguồn:
   - Đơn hàng web: Sheet đơn hàng (POS_ORDER_SHEET_ID), các dòng có cột tên + SĐT.
   - Form web (đặt lịch, bảo hành, tư vấn…): Sheet đặt lịch (posBkSheetId_), mọi tab.
   - Chatbot: Sheet lịch sử chat (Admin dán link), gom theo Mã khách.
   - Facebook Page + Instagram: Graph API /{page}/conversations (Page access token), trả lời qua /{page}/messages.
   - Threads: Threads API, bình luận trả lời bài viết của trang (replies) + lượt nhắc tên (mentions).
   - TikTok: chưa có API tin nhắn công khai, chỉ có nút mở hộp thư TikTok.
   Cấu hình ở Script Property POS_INBOX_CFG (JSON, chỉ Admin sửa; mã truy cập không trả về máy khách).
   Trạng thái "đã xử lý" từng mục lưu ở PosData kind "inbox" {id, t (thời điểm tin đã xử lý), by, at}.
   Dòng Sheet có trước lần đầu bật Hộp thư coi như đã xử lý (mốc số dòng POS_INBOX_BASE), tin mạng xã hội trước mốc POS_INBOX_FROM cũng vậy. */
POS_PERMS.push('hop_thu');   // xem, xử lý Hộp thư khách nhắn: Admin cấp riêng cho từng nhân viên
var POS_IBX_SRC = { web: 'Đơn hàng web', form: 'Form web', chat: 'Chatbot', fb: 'Facebook', ig: 'Instagram', th: 'Threads' };
function posIbxCfg_() {
  var p = PropertiesService.getScriptProperties(), c = {};
  try { c = JSON.parse(p.getProperty('POS_INBOX_CFG') || '{}') || {}; } catch (e) { c = {}; }
  if (!p.getProperty('POS_INBOX_FROM')) p.setProperty('POS_INBOX_FROM', String(Date.now()));
  c.from = Number(p.getProperty('POS_INBOX_FROM')) || 0;
  c.gv = c.gv || 'v23.0';
  return c;
}
function posIbxBase_(key, last) {   // mốc số dòng của từng tab Sheet khi Hộp thư thấy lần đầu
  var p = PropertiesService.getScriptProperties(), b = {};
  try { b = JSON.parse(p.getProperty('POS_INBOX_BASE') || '{}') || {}; } catch (e) { b = {}; }
  if (b[key] == null) { b[key] = last; p.setProperty('POS_INBOX_BASE', JSON.stringify(b)); }
  return b[key];
}
function posIbxTime_(v) {   // ô thời gian của Sheet → mili giây (0 nếu không đọc được)
  if (v instanceof Date) return v.getTime();
  var s = String(v || '').trim(), m;
  if (!s) return 0;
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)))
    return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  var t = Date.parse(s); return isFinite(t) ? t : 0;
}
function posIbxFmt_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm') : String(v == null ? '' : v).trim(); }
/* Đọc các tab có cột tên + SĐT của một Sheet, mỗi tab tối đa 300 dòng cuối */
function posIbxSheet_(id, src, gid) {
  var ss = SpreadsheetApp.openById(id), out = [];
  ss.getSheets().forEach(function (sh) {
    if (gid && String(sh.getSheetId()) !== String(gid)) return;
    if (/_truoc_|sao luu|backup/i.test(posBkNorm_(sh.getName()))) return;
    var last = sh.getLastRow(), lc = sh.getLastColumn();
    if (last < 2 || lc < 2) return;
    var head = sh.getRange(1, 1, 1, lc).getDisplayValues()[0], col = function (n) { return posBkCol_(head, n); };
    var c = {
      name: col(['ho va ten', 'ho ten', 'ten khach', 'ten khach hang', 'khach hang', 'ten', 'name', 'full name']),
      phone: col(['so dien thoai', 'sdt', 'dien thoai', 'phone', 'so dt']),
      type: col(['loai', 'loai don', 'type']),
      code: col(['ma don', 'ma don hang', 'order code']),
      prod: col(['chi tiet don hang', 'san pham', 'san pham / noi dung', 'san pham/noi dung', 'dich vu', 'noi dung', 'tom tat don hang']),
      total: col(['tong tien', 'tong cong', 'tam tinh', 'tong', 'total']),
      addr: col(['dia chi nhan hang', 'dia chi', 'address']),
      note: col(['ghi chu', 'note', 'loi nhan']),
      page: col(['trang', 'nguon', 'page']),
      ts: col(['timestamp', 'dau thoi gian', 'thoi gian', 'ngay tao', 'created_at', 'thoi gian gui', 'ngay gui']),
      date: col(['ngay hen']), time: col(['khung gio', 'gio hen'])
    };
    if (c.name < 0 || c.phone < 0) return;
    var key = id.slice(0, 10) + ':' + sh.getSheetId(), base = posIbxBase_(key, last);
    var from = Math.max(2, last - 299), vals = sh.getRange(from, 1, last - from + 1, lc).getValues();
    vals.forEach(function (v, k) {
      var g = function (i) { return i >= 0 ? posIbxFmt_(v[i]) : ''; }, row = from + k;
      if (!g(c.name) && !g(c.phone)) return;
      var phone = normPhone_(g(c.phone)) || g(c.phone).replace(/\s/g, ''), type = g(c.type);
      var codeM = !g(c.code) && g(c.prod).match(/M[aã] đơn:\s*([A-Z0-9-]{4,})/i), code = g(c.code) || (codeM ? codeM[1] : '');
      var s = src || (/don hang/.test(posBkNorm_(type)) || code ? 'web' : 'form');
      var lines = [g(c.prod), g(c.date) ? 'Ngày hẹn: ' + g(c.date) + (g(c.time) ? ' ' + g(c.time) : '') : '', g(c.addr) ? 'Địa chỉ: ' + g(c.addr) : '', g(c.total) ? 'Tổng: ' + g(c.total) : '', g(c.note) ? 'Ghi chú: ' + g(c.note) : ''].filter(String);
      out.push({ id: s + ':' + key + ':' + row, src: s, name: clean_(g(c.name), 80), phone: phone, title: clean_(type || POS_IBX_SRC[s], 60) + (code ? ' ' + clean_(code, 30) : ''),
                 text: clean_(lines.join('\n'), 1500).replace(/ {2,}/g, ' '), t: posIbxTime_(c.ts >= 0 ? v[c.ts] : '') || 0, when: g(c.ts), page: clean_(g(c.page), 120),
                 old: row <= base, row: row, tab: sh.getName(),
                 code: clean_(code, 30), addr: clean_(g(c.addr), 300), total: clean_(g(c.total), 40), prod: clean_(g(c.prod), 1000), note: clean_(g(c.note), 300) });
    });
  });
  return out;
}
/* Chatbot: Sheet lịch sử chat (Mã khách, Khách hỏi, Bot trả lời, Trang, Thiết bị). Gom theo Mã khách + ngày. */
function posIbxChat_(id, full) {
  var ss = SpreadsheetApp.openById(id), conv = {}, list = [];
  ss.getSheets().forEach(function (sh) {
    var last = sh.getLastRow(), lc = sh.getLastColumn();
    if (last < 2 || lc < 2) return;
    var head = sh.getRange(1, 1, 1, lc).getDisplayValues()[0], col = function (n) { return posBkCol_(head, n); };
    var c = { uid: col(['ma khach', 'ma khach hang', 'uid']), q: col(['khach hoi', 'cau hoi', 'question']), a: col(['bot tra loi', 'tra loi', 'answer']),
              page: col(['trang', 'page']), dev: col(['thiet bi', 'device']), ts: col(['timestamp', 'dau thoi gian', 'thoi gian', 'ngay tao', 'created_at']) };
    if (c.uid < 0 || c.q < 0) return;
    var key = id.slice(0, 10) + ':' + sh.getSheetId(), base = posIbxBase_(key, last);
    var from = Math.max(2, last - (full ? 2999 : 799)), vals = sh.getRange(from, 1, last - from + 1, lc).getValues();
    vals.forEach(function (v, k) {
      var g = function (i) { return i >= 0 ? posIbxFmt_(v[i]) : ''; }, uid = g(c.uid), row = from + k;
      if (!uid || !g(c.q)) return;
      var t = posIbxTime_(c.ts >= 0 ? v[c.ts] : ''), day = t ? Utilities.formatDate(new Date(t), 'Asia/Ho_Chi_Minh', 'yyyyMMdd') : '';
      var ck = 'chat:' + uid + ':' + day, x = conv[ck];
      if (!x) { x = conv[ck] = { id: ck, src: 'chat', name: uid, phone: '', title: 'Chatbot', text: '', t: 0, when: '', page: '', n: 0, old: true, row: 0, msgs: [] }; list.push(x); }
      x.n++; x.text = clean_(g(c.q), 300); x.page = clean_(g(c.page), 120); x.dev = clean_(g(c.dev), 60);
      if (t >= x.t) { x.t = t; x.when = g(c.ts); }
      if (row > x.row) x.row = row;
      if (row > base) x.old = false;
      var ph = String(g(c.q)).match(/0\d{9}\b/); if (ph && !x.phone) x.phone = ph[0];
      x.msgs.push({ q: clean_(g(c.q), 500), a: clean_(g(c.a), 1500), when: g(c.ts) });
    });
  });
  list.forEach(function (x) { x.msgs = x.msgs.slice(-40); x.title = 'Chatbot · ' + x.n + ' câu hỏi'; if (!full) delete x.msgs; });
  return list;
}
function posIbxGet_(url) {
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true }), body = res.getContentText(), j = {};
  try { j = JSON.parse(body); } catch (e) { throw new Error('Máy chủ mạng xã hội trả lời không hợp lệ (' + res.getResponseCode() + ')'); }
  if (j.error) throw new Error((j.error.message || 'Lỗi API') + (j.error.code ? ' (mã ' + j.error.code + ')' : ''));
  return j;
}
function posIbxPost_(url, payload) {
  var res = UrlFetchApp.fetch(url, { method: 'post', payload: payload, muteHttpExceptions: true }), j = {};
  try { j = JSON.parse(res.getContentText()); } catch (e) { throw new Error('Gửi không thành công (' + res.getResponseCode() + ')'); }
  if (j.error) throw new Error((j.error.message || 'Lỗi API') + (j.error.code ? ' (mã ' + j.error.code + ')' : ''));
  return j;
}
/* Facebook Page (platform messenger) hoặc Instagram (platform instagram, tài khoản IG nối với Page) */
/* Danh sách Page đã nối (nhiều Page: Eyemedi Optic, Eyemedi Lens…). Bản cũ chỉ có 1 Page ở pageId/pageToken. */
function posIbxPages_(cfg) {
  var l = (cfg.pages || []).filter(function (x) { return x && x.id && x.token; });
  if (!l.length && cfg.pageId && cfg.pageToken) l = [{ id: cfg.pageId, name: cfg.pageName || cfg.pageId, token: cfg.pageToken, igId: cfg.igId || '', igUser: cfg.igUser || '', on: true }];
  return l;
}
function posIbxPage_(cfg, id) { return posIbxPages_(cfg).filter(function (x) { return x.id === String(id); })[0] || null; }
/* Facebook Page (platform messenger) hoặc Instagram (platform instagram, tài khoản IG nối với Page). Mã tin: fb:<pageId>:<conversationId> */
function posIbxMeta_(cfg, pg, plat) {
  var src = plat === 'instagram' ? 'ig' : 'fb';
  var url = 'https://graph.facebook.com/' + cfg.gv + '/' + encodeURIComponent(pg.id) + '/conversations?platform=' + plat +
    '&fields=' + encodeURIComponent('id,updated_time,unread_count,link,participants,messages.limit(1){message,from,created_time}') + '&limit=30&access_token=' + encodeURIComponent(pg.token);
  var j = posIbxGet_(url);
  return (j.data || []).map(function (cv) {
    var m = ((cv.messages || {}).data || [])[0] || {}, who = ((cv.participants || {}).data || []).filter(function (p) { return p.id !== pg.id && p.id !== pg.igId; })[0] || {};
    var t = Date.parse(m.created_time || cv.updated_time) || 0, fromPage = m.from && (m.from.id === pg.id || m.from.id === pg.igId);
    return { id: src + ':' + pg.id + ':' + cv.id, src: src, pg: pg.id, conv: cv.id, uid: who.id || '', name: clean_(who.name || who.username || (m.from && (m.from.name || m.from.username)) || 'Khách', 80), phone: '',
             title: src === 'ig' ? 'Instagram' + (pg.igUser ? ' @' + pg.igUser : '') : 'Facebook · ' + (pg.name || pg.id), text: clean_((fromPage ? 'Trang: ' : '') + (m.message || '[Ảnh / tệp đính kèm]'), 400), t: t, when: posIbxFmt_(new Date(t)),
             link: cv.link ? (/^https?:/.test(cv.link) ? cv.link : 'https://business.facebook.com' + cv.link) : '', unread: Number(cv.unread_count) || 0, mine: !!fromPage, old: t < cfg.from };
  });
}
/* Threads: bình luận trả lời 10 bài mới nhất + lượt nhắc tên trang */
function posIbxThreads_(cfg) {
  var api = 'https://graph.threads.net/v1.0/', tk = '&access_token=' + encodeURIComponent(cfg.thToken), out = [];
  var me = posIbxGet_(api + 'me?fields=id,username' + tk);
  var posts = posIbxGet_(api + 'me/threads?fields=id,text,timestamp,permalink&limit=10' + tk).data || [];
  posts.forEach(function (p) {
    var rep = [];
    try { rep = posIbxGet_(api + p.id + '/replies?fields=id,text,username,timestamp,permalink&limit=25' + tk).data || []; } catch (e) { return; }
    rep.forEach(function (x) {
      if (x.username === me.username) return;
      var t = Date.parse(x.timestamp) || 0;
      out.push({ id: 'th:' + x.id, src: 'th', mid: x.id, name: '@' + clean_(x.username || 'khach', 60), phone: '', title: 'Threads · trả lời bài viết',
                 text: clean_(x.text || '[Ảnh / video]', 400), post: clean_(p.text || '', 120), t: t, when: posIbxFmt_(new Date(t)), link: x.permalink || p.permalink || '', old: t < cfg.from });
    });
  });
  try {
    (posIbxGet_(api + 'me/mentions?fields=id,text,username,timestamp,permalink&limit=25' + tk).data || []).forEach(function (x) {
      var t = Date.parse(x.timestamp) || 0;
      out.push({ id: 'th:' + x.id, src: 'th', mid: x.id, name: '@' + clean_(x.username || 'khach', 60), phone: '', title: 'Threads · nhắc tên trang',
                 text: clean_(x.text || '', 400), t: t, when: posIbxFmt_(new Date(t)), link: x.permalink || '', old: t < cfg.from });
    });
  } catch (e) {}
  return out;
}
/* Gom mọi nguồn. Kết quả lưu bộ nhớ đệm 60 giây cho mọi máy (khung thông báo hỏi 15 giây/lần). */
function posIbxCollect_(force) {
  var cache = CacheService.getScriptCache(), hit = !force && cache.get('ibx_all');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var cfg = posIbxCfg_(), items = [], errs = {}, seen = {};
  var run = function (k, f) { try { f().forEach(function (x) { if (!seen[x.id]) { seen[x.id] = 1; items.push(x); } }); } catch (e) { errs[k] = String(e.message || e).slice(0, 200); } };
  var oid = posCfg_('POS_ORDER_SHEET_ID'), bk = posBkSheetId_();
  // Đơn hàng web đã chuyển sang mục "Đơn & lịch hẹn" (posWebOrderList); Hộp thư chỉ còn các dòng form trong Sheet đơn hàng
  if (oid) run('form', function () { return posIbxSheet_(oid, '', posCfg_('POS_ORDER_SHEET_GID')).filter(function (x) { return x.src !== 'web'; }); });
  if (bk.id && bk.id !== oid) run('form', function () { return posIbxSheet_(bk.id, ''); });
  if (cfg.chatSheet) run('chat', function () { return posIbxChat_(cfg.chatSheet); });
  posIbxPages_(cfg).forEach(function (pg) {
    if (pg.on === false) return;
    if (cfg.fbOn !== false) run('fb', function () { return posIbxMeta_(cfg, pg, 'messenger'); });
    if (cfg.igOn !== false && pg.igId) run('ig', function () { return posIbxMeta_(cfg, pg, 'instagram'); });
  });
  if (cfg.thToken) run('th', function () { return posIbxThreads_(posIbxThRefresh_(cfg)); });
  items.sort(function (a, b) { return (b.t || 0) - (a.t || 0) || (b.row || 0) - (a.row || 0); });
  items = items.slice(0, 400);
  var out = { items: items, errs: errs, at: Date.now() };
  try { var s = JSON.stringify(out); if (s.length < 95000) cache.put('ibx_all', s, 60); } catch (e) {}
  return out;
}
function posIbxMerge_(items) {   // gắn trạng thái đã xử lý; tin mới sau lúc đánh dấu thì lại thành chưa xử lý
  var st = {}; posData_('inbox').forEach(function (x) { st[x.id] = x; });
  items.forEach(function (x) {
    var s = st[x.id];
    x.done = s ? (s.open ? false : !(x.t && s.t && x.t > s.t && !x.mine)) : !!x.old || !!x.mine;
    if (s) { x.by = s.by; x.at = s.at; x.staffNote = s.note || ''; }
  });
  return items;
}
function posIbxNew_(nv) {   // số tin chưa xử lý, dùng cho khung thông báo (lỗi thì bỏ qua)
  var c = CacheService.getScriptCache(), n = c.get('ibx_new');
  if (n != null) return JSON.parse(n);
  if (c.get('ibx_busy')) return null;   // máy khác đang gom tin (không dùng khóa chung để không làm chậm lưu đơn)
  c.put('ibx_busy', '1', 30);
  try {
    var it = posIbxMerge_(posIbxCollect_().items).filter(function (x) { return !x.done; });
    var o = { n: it.length, top: it.slice(0, 3).map(function (x) { return { id: x.id, src: x.src, name: x.name, text: String(x.text || '').slice(0, 80) }; }) };
    c.put('ibx_new', JSON.stringify(o), 60);
    return o;
  } catch (e) { return null; } finally { c.remove('ibx_busy'); }
}
API.posInboxList = function (r) {
  var nv = posAuth_(r, 'hop_thu'), cfg = posIbxCfg_();
  var d = posIbxCollect_(!!r.force), items = posIbxMerge_(d.items);
  if (r.force) CacheService.getScriptCache().remove('ibx_new');
  return { items: items, errs: d.errs, at: d.at,
           on: { form: !!posBkSheetId_().id, chat: !!cfg.chatSheet, fb: posIbxPages_(cfg).length > 0 && cfg.fbOn !== false, ig: posIbxPages_(cfg).some(function (x) { return x.igId; }) && cfg.igOn !== false, th: !!cfg.thToken },
           tiktok: cfg.tiktokUrl || 'https://www.tiktok.com/messages', admin: posCan_(nv, 'quan_tri') };
};
API.posInboxSet = function (r) {
  var nv = posAuth_(r, 'hop_thu'), id = String(r.id || '').slice(0, 200);
  if (!id) throw new Error('Thiếu mã tin');
  var rec = { id: id, t: Math.max(Number(r.t) || 0, Date.now()), by: nv.full_name, at: Date.now(), note: clean_(r.note, 300) };
  if (!r.done) rec.open = true;   // mở lại: chưa xử lý cho tới khi đánh dấu lại
  posPut_('inbox', rec, nv);
  CacheService.getScriptCache().remove('ibx_new');
  return { item: rec };
};
/* Xem cả cuộc trò chuyện */
API.posInboxThread = function (r) {
  posAuth_(r, 'hop_thu');
  var cfg = posIbxCfg_(), id = String(r.id || ''), src = id.split(':')[0];
  if (src === 'fb' || src === 'ig') {
    var pp = id.split(':'), pg = pp.length > 2 ? posIbxPage_(cfg, pp[1]) : posIbxPages_(cfg)[0];
    if (!pg) throw new Error('Page của tin này chưa nối hoặc đã gỡ');
    var j = posIbxGet_('https://graph.facebook.com/' + cfg.gv + '/' + encodeURIComponent(pp[pp.length - 1]) + '?fields=' + encodeURIComponent('messages.limit(30){message,from,created_time,attachments{image_data,file_url,name}}') + '&access_token=' + encodeURIComponent(pg.token));
    return { msgs: ((j.messages || {}).data || []).reverse().map(function (m) {
      var at = ((m.attachments || {}).data || []).map(function (a) { return (a.image_data && a.image_data.url) || a.file_url || ''; }).filter(String);
      return { me: !!(m.from && (m.from.id === pg.id || m.from.id === pg.igId)), who: (m.from && (m.from.name || m.from.username)) || '', text: m.message || '', when: posIbxFmt_(new Date(Date.parse(m.created_time))), files: at };
    }) };
  }
  if (src === 'chat') {
    var x = null; posIbxChat_(cfg.chatSheet, true).forEach(function (c) { if (c.id === id) x = c; });
    if (!x) throw new Error('Không tìm thấy cuộc trò chuyện chatbot');
    var msgs = []; x.msgs.forEach(function (m) { msgs.push({ me: false, text: m.q, when: m.when }); if (m.a) msgs.push({ me: true, who: 'Chatbot', text: m.a }); });
    return { msgs: msgs, page: x.page, dev: x.dev };
  }
  throw new Error('Nguồn này không có cuộc trò chuyện');
};
/* Trả lời khách từ phần mềm: Facebook / Instagram (trong 24 giờ kể từ tin cuối của khách) và Threads (trả lời bình luận) */
API.posInboxReply = function (r) {
  var nv = posAuth_(r, 'hop_thu'), cfg = posIbxCfg_(), id = String(r.id || ''), src = id.split(':')[0], text = String(r.text || '').trim().slice(0, 1900);
  if (!text) throw new Error('Nhập nội dung trả lời');
  if (src === 'fb' || src === 'ig') {
    if (!r.uid) throw new Error('Không rõ người nhận');
    var rp = id.split(':'), rpg = rp.length > 2 ? posIbxPage_(cfg, rp[1]) : posIbxPages_(cfg)[0];
    if (!rpg) throw new Error('Page của tin này chưa nối hoặc đã gỡ');
    posIbxPost_('https://graph.facebook.com/' + cfg.gv + '/' + encodeURIComponent(rpg.id) + '/messages?access_token=' + encodeURIComponent(rpg.token),
      { recipient: JSON.stringify({ id: String(r.uid) }), messaging_type: 'RESPONSE', message: JSON.stringify({ text: text }) });
  } else if (src === 'th') {
    var api = 'https://graph.threads.net/v1.0/', tk = encodeURIComponent(cfg.thToken);
    var c = posIbxPost_(api + 'me/threads?access_token=' + tk, { media_type: 'TEXT', text: text, reply_to_id: id.slice(3) });
    Utilities.sleep(1500);
    posIbxPost_(api + 'me/threads_publish?access_token=' + tk, { creation_id: c.id });
  } else throw new Error('Nguồn này không trả lời được từ phần mềm, hãy gọi hoặc nhắn Zalo cho khách');
  posPut_('inbox', { id: id, t: Date.now(), by: nv.full_name, at: Date.now(), note: 'Đã trả lời: ' + clean_(text, 200) }, nv);
  var cache = CacheService.getScriptCache(); cache.remove('ibx_all'); cache.remove('ibx_new');
  return { ok: true };
};
/* Admin nối kênh. Mã truy cập để trống = giữ mã cũ; gõ "xoa" = bỏ. */
API.posInboxCfg = function (r) {
  posAuth_(r, 'quan_tri');
  var c = posIbxCfg_(), mask = function (s) { return s ? '••••' + String(s).slice(-4) : ''; };
  return { chatSheet: c.chatSheet ? 'https://docs.google.com/spreadsheets/d/' + c.chatSheet + '/edit' : '', pageId: c.pageId || '', igId: c.igId || '', pageToken: mask(c.pageToken),
           fbOn: c.fbOn !== false, igOn: !!c.igOn, thToken: mask(c.thToken), tiktokUrl: c.tiktokUrl || '', gv: c.gv,
           fbAppId: c.fbAppId || '', fbSecret: mask(c.fbSecret), fbConfigId: c.fbConfigId || '', thAppId: c.thAppId || '', thSecret: mask(c.thSecret),
           pages: posIbxPages_(c).map(function (x) { return { id: x.id, name: x.name, igUser: x.igUser || '', ig: !!x.igId, on: x.on !== false }; }),
           pageName: c.pageName || '', igUser: c.igUser || '', thUser: c.thUser || '', thExp: c.thExp || 0, redirect: POS_IBX_REDIRECT };
};
API.posInboxCfgSave = function (r) {
  posAuth_(r, 'quan_tri');
  var p = PropertiesService.getScriptProperties(), c = {};
  try { c = JSON.parse(p.getProperty('POS_INBOX_CFG') || '{}') || {}; } catch (e) {}
  var u = String(r.chatSheet || '').trim(), m = u.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || u.match(/^([a-zA-Z0-9_-]{20,})$/);
  if (u && !m) throw new Error('Link Sheet chatbot không hợp lệ');
  if (m) { try { SpreadsheetApp.openById(m[1]).getName(); } catch (e) { throw new Error('Không mở được Sheet chatbot. Chia sẻ Sheet cho tài khoản chạy phần mềm rồi thử lại.'); } }
  c.chatSheet = m ? m[1] : '';
  var oldPage = c.pageId;
  c.pageId = String(r.pageId || '').replace(/\D/g, '').slice(0, 30);
  c.igId = String(r.igId || '').replace(/\D/g, '').slice(0, 30) || (c.pageId === oldPage ? c.igId || '' : '');
  var tok = function (v, old) { v = String(v || '').trim(); if (/^xoa$/i.test(v)) return ''; if (!v || /^•/.test(v)) return old || ''; return v.replace(/\s/g, '').slice(0, 600); };
  c.pageToken = tok(r.pageToken, c.pageToken); c.thToken = tok(r.thToken, c.thToken);
  c.fbOn = r.fbOn !== false; c.igOn = !!r.igOn;
  c.tiktokUrl = /^https:\/\//.test(String(r.tiktokUrl || '')) ? String(r.tiktokUrl).slice(0, 300) : '';
  if (/^v\d{2}\.0$/.test(String(r.gv || ''))) c.gv = String(r.gv);
  var test = {};
  if (c.pageId && c.pageToken && String(r.pageToken || '').trim() && !/^•/.test(String(r.pageToken).trim())) {   // vừa dán mã Page mới
    try { var pg = posIbxGet_('https://graph.facebook.com/' + (c.gv || 'v23.0') + '/' + c.pageId + '?fields=name,instagram_business_account{id,username}&access_token=' + encodeURIComponent(c.pageToken));
      var ia = pg.instagram_business_account || {};
      c.pages = posIbxPages_(c).filter(function (x) { return x.id !== c.pageId; }).concat([{ id: c.pageId, name: pg.name, token: c.pageToken, igId: ia.id || '', igUser: ia.username || '', on: true }]);
      test.fb = 'Đã nối Page ' + pg.name; if (ia.id) test.ig = 'Instagram @' + (ia.username || ia.id); }
    catch (e) { test.fb = 'Lỗi: ' + e.message; }
  }
  if (c.thToken) { try { test.th = 'Đã nối Threads @' + posIbxGet_('https://graph.threads.net/v1.0/me?fields=username&access_token=' + encodeURIComponent(c.thToken)).username; } catch (e) { test.th = 'Lỗi: ' + e.message; } }
  p.setProperty('POS_INBOX_CFG', JSON.stringify(c));
  var cache = CacheService.getScriptCache(); cache.remove('ibx_all'); cache.remove('ibx_new');
  return { test: test };
};

/* ---------- Hộp thư: nút "Đăng nhập Facebook" / "Đăng nhập Threads" (OAuth) ----------
   Admin nhập 1 lần App ID + App Secret của ứng dụng Meta (Facebook) và của Threads (trong cùng ứng dụng, mã riêng).
   Bấm nút → trang đăng nhập của Meta → quay về https://eyemedi.vn/app/?code=…&state=… → phần mềm gửi code lên đây,
   máy chủ đổi lấy mã dài hạn: Facebook = Page token không hết hạn (từ mã người dùng dài hạn), Threads = mã 60 ngày, tự làm mới. */
var POS_IBX_REDIRECT = 'https://eyemedi.vn/app/';
var POS_IBX_FB_SCOPE = 'pages_show_list,pages_messaging,pages_read_engagement,pages_manage_metadata,business_management,instagram_basic,instagram_manage_messages';
var POS_IBX_TH_SCOPE = 'threads_basic,threads_read_replies,threads_manage_replies,threads_manage_mentions';
function posIbxCfgPut_(c) {
  var keep = {}; Object.keys(c).forEach(function (k) { if (k !== 'from') keep[k] = c[k]; });
  PropertiesService.getScriptProperties().setProperty('POS_INBOX_CFG', JSON.stringify(keep));
  var cache = CacheService.getScriptCache(); cache.remove('ibx_all'); cache.remove('ibx_new');
}
API.posInboxAppSave = function (r) {   // App ID / App Secret: để trống = giữ, "xoa" = bỏ
  posAuth_(r, 'quan_tri');
  var c = posIbxCfg_(), id = function (v, o) { v = String(v || '').trim(); if (/^xoa$/i.test(v)) return ''; v = v.replace(/\D/g, ''); return v || o || ''; };
  var sec = function (v, o) { v = String(v || '').trim(); if (/^xoa$/i.test(v)) return ''; if (!v || /^•/.test(v)) return o || ''; return v.replace(/\s/g, '').slice(0, 100); };
  c.fbAppId = id(r.fbAppId, c.fbAppId); c.fbSecret = sec(r.fbSecret, c.fbSecret);
  c.thAppId = id(r.thAppId, c.thAppId); c.thSecret = sec(r.thSecret, c.thSecret);
  c.fbConfigId = r.fbConfigId === undefined ? (c.fbConfigId || '') : String(r.fbConfigId || '').replace(/\D/g, '');
  posIbxCfgPut_(c);
  return { ok: true };
};
API.posInboxOAuthStart = function (r) {
  var nv = posAuth_(r, 'quan_tri'), c = posIbxCfg_(), kind = r.kind === 'th' ? 'th' : 'fb';
  var state = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('ibx_st_' + state, JSON.stringify({ kind: kind, nv: nv.id }), 900);
  var ru = encodeURIComponent(POS_IBX_REDIRECT);
  if (kind === 'fb') {
    if (!c.fbAppId || !c.fbSecret) throw new Error('Nhập App ID và App Secret của ứng dụng Facebook trước');
    return { url: 'https://www.facebook.com/' + c.gv + '/dialog/oauth?client_id=' + c.fbAppId + '&redirect_uri=' + ru + '&state=' + state + '&response_type=code' +
      (c.fbConfigId ? '&config_id=' + c.fbConfigId + '&override_default_response_type=true' : '&scope=' + encodeURIComponent(POS_IBX_FB_SCOPE)) };
  }
  if (!c.thAppId || !c.thSecret) throw new Error('Nhập Threads App ID và Threads App Secret trước');
  return { url: 'https://threads.net/oauth/authorize?client_id=' + c.thAppId + '&redirect_uri=' + ru + '&scope=' + encodeURIComponent(POS_IBX_TH_SCOPE) + '&response_type=code&state=' + state };
};
API.posInboxOAuthDone = function (r) {
  var nv = posAuth_(r, 'quan_tri'), cache = CacheService.getScriptCache(), state = String(r.state || '');
  var st = null; try { st = JSON.parse(cache.get('ibx_st_' + state) || 'null'); } catch (e) {}
  if (!st || st.nv !== nv.id) throw new Error('Phiên đăng nhập mạng xã hội đã hết hạn, bấm nút đăng nhập lại');
  cache.remove('ibx_st_' + state);
  var c = posIbxCfg_(), code = String(r.code || '').replace(/#_$/, '');
  if (!code) throw new Error('Chưa được cho phép');
  if (st.kind === 'th') {
    var s = posIbxPost_('https://graph.threads.net/oauth/access_token', { client_id: c.thAppId, client_secret: c.thSecret, grant_type: 'authorization_code', redirect_uri: POS_IBX_REDIRECT, code: code });
    var l = posIbxGet_('https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=' + encodeURIComponent(c.thSecret) + '&access_token=' + encodeURIComponent(s.access_token));
    c.thToken = l.access_token; c.thAt = Date.now(); c.thExp = Date.now() + (Number(l.expires_in) || 5184000) * 1000;
    var me = posIbxGet_('https://graph.threads.net/v1.0/me?fields=username&access_token=' + encodeURIComponent(c.thToken));
    c.thUser = me.username || ''; posIbxCfgPut_(c);
    return { kind: 'th', done: 'Đã nối Threads @' + c.thUser };
  }
  var g = 'https://graph.facebook.com/' + c.gv + '/';
  var t1 = posIbxGet_(g + 'oauth/access_token?client_id=' + c.fbAppId + '&redirect_uri=' + encodeURIComponent(POS_IBX_REDIRECT) + '&client_secret=' + encodeURIComponent(c.fbSecret) + '&code=' + encodeURIComponent(code));
  var t2 = posIbxGet_(g + 'oauth/access_token?grant_type=fb_exchange_token&client_id=' + c.fbAppId + '&client_secret=' + encodeURIComponent(c.fbSecret) + '&fb_exchange_token=' + encodeURIComponent(t1.access_token));
  var pages = (posIbxGet_(g + 'me/accounts?fields=' + encodeURIComponent('id,name,access_token,instagram_business_account{id,username}') + '&limit=50&access_token=' + encodeURIComponent(t2.access_token)).data || [])
    .filter(function (p) { return p.access_token; });
  if (!pages.length) throw new Error('Tài khoản Facebook này chưa quản trị Page nào, hoặc chưa tích chọn Page khi cho phép');
  cache.put('ibx_pg_' + nv.id, JSON.stringify(pages), 900);
  var list = pages.map(function (p) { return { id: p.id, name: p.name, ig: p.instagram_business_account ? (p.instagram_business_account.username || p.instagram_business_account.id) : '' }; });
  return { kind: 'fb', pages: list };
};
API.posInboxPickPage = function (r) {   // r.pageIds: các Page muốn nối (bản cũ gửi r.pageId)
  var nv = posAuth_(r, 'quan_tri'), cache = CacheService.getScriptCache(), pages = [];
  try { pages = JSON.parse(cache.get('ibx_pg_' + nv.id) || '[]'); } catch (e) {}
  var want = [].concat(r.pageIds || r.pageId || []).map(String);
  var pick = pages.filter(function (x) { return want.indexOf(x.id) >= 0; });
  if (!pick.length) throw new Error(pages.length ? 'Chọn ít nhất 1 Page' : 'Phiên chọn Page đã hết hạn, bấm Đăng nhập Facebook lại');
  cache.remove('ibx_pg_' + nv.id);
  var c = posIbxCfg_(), list = posIbxPages_(c), names = [];
  pick.forEach(function (p) {
    var ia = p.instagram_business_account || {};
    list = list.filter(function (x) { return x.id !== p.id; }).concat([{ id: p.id, name: p.name, token: p.access_token, igId: ia.id || '', igUser: ia.username || '', on: true, at: Date.now() }]);
    posIbxSub_(c, p.id, p.access_token);
    names.push(p.name + (ia.id ? ' (IG @' + (ia.username || ia.id) + ')' : ''));
  });
  c.pages = list; c.fbOn = true; if (c.igOn === undefined) c.igOn = true;
  delete c.pageToken;   // chuyển hẳn sang danh sách Page
  c.pageId = list[0].id; c.pageName = list[0].name;
  posIbxCfgPut_(c);
  return { kind: 'fb', done: 'Đã nối ' + names.join(', ') };
};
/* Đăng ký nhận tin nhắn, bình luận của Page cho ứng dụng (subscribed_apps). Lỗi thì trả về lỗi để hiện ở Tình trạng kết nối. */
function posIbxSub_(c, pageId, token) {
  try { posIbxPost_('https://graph.facebook.com/' + c.gv + '/' + pageId + '/subscribed_apps?access_token=' + encodeURIComponent(token), { subscribed_fields: 'messages,messaging_postbacks,feed' }); return ''; }
  catch (e) { return String(e.message || e); }
}
/* Tình trạng kết nối: cấp quyền từng Page / Instagram / Threads / Sheet, và đăng ký theo dõi tin nhắn từng Page */
API.posInboxStatus = function (r) {
  posAuth_(r, 'quan_tri');
  var c = posIbxCfg_(), g = 'https://graph.facebook.com/' + c.gv + '/', perm = [], sub = [];
  var sheet = function (kind, name, id) {
    if (!id) { perm.push({ kind: kind, name: name, sub: 'Chưa nối', ok: false, off: true }); return; }
    try { perm.push({ kind: kind, name: name, sub: SpreadsheetApp.openById(id).getName(), ok: true }); } catch (e) { perm.push({ kind: kind, name: name, sub: id, ok: false, err: 'Không mở được Sheet, cần chia sẻ cho tài khoản chạy phần mềm' }); }
  };
  sheet('chat', 'Chatbot trên web', c.chatSheet);
  sheet('form', 'Form đặt lịch, bảo hành', posBkSheetId_().id);
  posIbxPages_(c).forEach(function (p) {
    var ok = true, err = '', name = p.name;
    try { var j = posIbxGet_(g + p.id + '?fields=name&access_token=' + encodeURIComponent(p.token)); name = j.name || name; } catch (e) { ok = false; err = e.message; }
    perm.push({ kind: 'fb', id: p.id, name: name, sub: p.id, ok: ok, err: err, on: p.on !== false });
    if (p.igId) perm.push({ kind: 'ig', id: p.igId, page: p.id, name: p.igUser ? '@' + p.igUser : 'Instagram', sub: 'Nối với ' + name, ok: ok, err: err, on: p.on !== false });
    var s = false, serr = '';
    if (ok) { try { s = (posIbxGet_(g + p.id + '/subscribed_apps?access_token=' + encodeURIComponent(p.token)).data || []).some(function (a) { return !c.fbAppId || String(a.id) === String(c.fbAppId); }); } catch (e) { serr = e.message; } }
    sub.push({ kind: 'fb', id: p.id, name: name, sub: p.id, ok: s, err: serr });
  });
  if (c.thToken) {
    var tok = true, terr = '', tu = c.thUser || '';
    try { tu = posIbxGet_('https://graph.threads.net/v1.0/me?fields=username&access_token=' + encodeURIComponent(c.thToken)).username || tu; } catch (e) { tok = false; terr = e.message; }
    perm.push({ kind: 'th', name: tu ? '@' + tu : 'Threads', sub: c.thExp ? 'Mã còn ' + Math.max(0, Math.round((c.thExp - Date.now()) / 864e5)) + ' ngày, tự gia hạn' : '', ok: tok, err: terr });
  } else perm.push({ kind: 'th', name: 'Threads', sub: 'Chưa nối', ok: false, off: true });
  perm.push({ kind: 'tt', name: 'TikTok', sub: 'TikTok chưa mở API tin nhắn cho phần mềm ngoài, dùng nút mở hộp thư TikTok', ok: false, off: true });
  var allOk = perm.every(function (x) { return x.ok || x.off; }) && sub.every(function (x) { return x.ok; });
  return { perm: perm, sub: sub, allOk: allOk, app: !!(c.fbAppId && c.fbSecret), thApp: !!(c.thAppId && c.thSecret) };
};
API.posInboxResub = function (r) {
  posAuth_(r, 'quan_tri');
  var c = posIbxCfg_(), p = posIbxPage_(c, r.pageId);
  if (!p) throw new Error('Không tìm thấy Page');
  var e = posIbxSub_(c, p.id, p.token);
  if (e) throw new Error('Đăng ký lại không được: ' + e);
  CacheService.getScriptCache().remove('ibx_all');
  return { ok: true };
};
API.posInboxPageSet = function (r) {   // bật / tắt / gỡ 1 Page
  posAuth_(r, 'quan_tri');
  var c = posIbxCfg_(), l = posIbxPages_(c), id = String(r.pageId || '');
  if (r.remove) l = l.filter(function (x) { return x.id !== id; });
  else l.forEach(function (x) { if (x.id === id) x.on = !!r.on; });
  c.pages = l; delete c.pageToken; if (l[0]) { c.pageId = l[0].id; c.pageName = l[0].name; } else { c.pageId = ''; c.pageName = ''; }
  posIbxCfgPut_(c);
  return { ok: true };
};
// Mã Threads 60 ngày: tự làm mới khi đã quá 20 ngày (gọi khi gom tin)
function posIbxThRefresh_(c) {
  if (!c.thToken || !c.thAt || Date.now() - c.thAt < 20 * 864e5) return c;
  try {
    var j = posIbxGet_('https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=' + encodeURIComponent(c.thToken));
    if (j.access_token) { c.thToken = j.access_token; c.thAt = Date.now(); c.thExp = Date.now() + (Number(j.expires_in) || 5184000) * 1000; posIbxCfgPut_(c); }
  } catch (e) {}
  return c;
}

/* ==========================================================================
 * DỮ LIỆU PHẦN MỀM (trang Tổng quan, CHỈ Admin): tải toàn bộ, tải lên, xóa toàn bộ.
 * Trước khi xóa hoặc ghi đè, phần mềm luôn chép các tab dữ liệu sang một Google Sheet mới (posDataBackup_).
 * Không đụng tới: tài khoản nhân viên (NhanVien), phiên đăng nhập, Script Properties, các Sheet bên ngoài.
 * ========================================================================== */
var POS_DATA_TABS = ['PosData', 'PosDon', 'PosKho', 'PosQuy', 'ChamCong', 'LuongNV', 'LuongThang'];
var POS_DATA_WIPE = ['PosData', 'PosDon', 'PosKho', 'PosQuy', 'ChamCong', 'LuongThang'];   // LuongNV (mức lương) đi theo tài khoản nhân viên nên giữ
// Loại dữ liệu trong PosData được phép tải lên
var POS_DATA_KINDS = ['product', 'customer', 'lead', 'ctv', 'contract', 'wkc', 'shift', 'fund', 'branch', 'shiftca', 'paydoc', 'wkcfg', 'webkenh', 'booking', 'inbox', 'taxrev'];
// Giữ lại khi xóa toàn bộ: chi nhánh, cài đặt, dấu "đã xử lý" của đơn web / lịch hẹn / tin nhắn (nguồn nằm ở Sheet khác, xóa dấu thì mọi tin cũ hiện lại)
var POS_DATA_KEEP = ['branch', 'shiftca', 'paydoc', 'wkcfg', 'webkenh', 'booking', 'inbox'];

function posDataAdmin_(r) {
  var nv = posAuth_(r, 'quan_tri');
  if (nv.role !== 'admin') throw new Error('Chỉ Admin được dùng mục Dữ liệu phần mềm');
  return nv;
}
function posDataRows_(tab) {
  var sh = posSheet_(tab), head = SHEETS[tab], n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, head.length).getValues().map(function (v) { return v.map(function (x) { return x === null || x === undefined ? '' : String(x); }); }) : [];
}
function posDataBackups_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('POS_BACKUPS') || '[]'); } catch (e) { return []; } }
/* Chép các tab dữ liệu sang Google Sheet mới (chỉ tài khoản chủ mở được). Thiếu dòng nào là báo lỗi, bước xóa / ghi đè sau đó không chạy. */
function posDataBackup_(nv, why) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), at = now_(), name = 'EYEMEDI POS - sao lưu ' + at.slice(0, 16) + ' (' + why + ')';
  var to = SpreadsheetApp.create(name), first = to.getSheets()[0], rows = 0;
  POS_DATA_TABS.forEach(function (t) {
    var sh = ss.getSheetByName(t); if (!sh) return;
    var c = sh.copyTo(to); c.setName(t);
    if (c.getLastRow() !== sh.getLastRow()) throw new Error('Sao lưu chưa đủ tab ' + t + ', đã dừng, chưa thay đổi dữ liệu');
    rows += Math.max(0, sh.getLastRow() - 1);
  });
  if (to.getSheets().length > 1) to.deleteSheet(first);
  SpreadsheetApp.flush();
  var b = { at: at, by: nv.full_name, why: why, rows: rows, name: name, url: to.getUrl() };
  PropertiesService.getScriptProperties().setProperty('POS_BACKUPS', JSON.stringify([b].concat(posDataBackups_()).slice(0, 10)));
  return b;
}
API.posDataBackup = function (r) { return posDataBackup_(posDataAdmin_(r), clean_(r.why, 40) || 'tự lưu'); };

API.posDataInfo = function (r) {
  posDataAdmin_(r);
  var out = { tabs: {}, kinds: {}, keep: POS_DATA_KEEP, wipe: POS_DATA_WIPE, backups: posDataBackups_(), branches: posBranchesAll_().map(function (b) { return { id: b.id, name: b.name, deleted: !!b.deleted }; }) };
  POS_DATA_TABS.forEach(function (t) { out.tabs[t] = Math.max(0, posSheet_(t).getLastRow() - 1); });
  var n = out.tabs.PosData;
  if (n) posSheet_('PosData').getRange(2, SHEETS.PosData.indexOf('kind') + 1, n, 1).getValues().forEach(function (v) { out.kinds[v[0]] = (out.kinds[v[0]] || 0) + 1; });
  out.staff = posTable_('NhanVien').all().filter(function (x) { return !x.ctv_id; }).map(posPublic_);   // không có mật khẩu
  return out;
};
// Đọc nguyên 1 tab theo trang 2.000 dòng. Ảnh nhỏ chấm công không đưa ra file (vẫn có trong bản sao lưu)
API.posDataExport = function (r) {
  posDataAdmin_(r);
  var tab = String(r.tab || ''); if (POS_DATA_TABS.indexOf(tab) < 0) throw new Error('Không có dữ liệu này');
  var sh = posSheet_(tab), head = SHEETS[tab], lr = sh.getLastRow(), from = Math.max(2, Number(r.from) || 2), n = Math.max(0, Math.min(2000, lr - from + 1)), th = head.indexOf('thumb');
  var rows = n ? sh.getRange(from, 1, n, head.length).getValues().map(function (v) { return v.map(function (x, j) { return x === null || j === th ? '' : String(x); }); }) : [];
  return { head: head, rows: rows, next: from + n <= lr ? from + n : 0 };
};

API.posDataWipe = function (r) {
  var nv = posDataAdmin_(r);
  if (String(r.confirm || '').trim().toUpperCase() !== 'XOA') throw new Error('Gõ XOA để xác nhận');
  var cache = CacheService.getScriptCache(), key = 'wipe_' + nv.id, fails = Number(cache.get(key) || 0);
  if (fails >= 5) throw new Error('Bạn nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút');
  if (!pwOk_(nv, r.password)) { cache.put(key, String(fails + 1), 900); throw new Error('Mật khẩu không đúng, chưa xóa gì'); }
  cache.remove(key);
  var b = posDataBackup_(nv, 'trước khi xóa toàn bộ'), removed = 0;
  // Đặt trước khi xóa: máy khác mở lúc này không tự nạp lại sản phẩm từ trang web
  PropertiesService.getScriptProperties().setProperty('POS_NO_AUTOWEB', '1');
  POS_DATA_WIPE.forEach(function (t) {
    var sh = posSheet_(t), head = SHEETS[t], rows = posDataRows_(t); if (!rows.length) return;
    var keep = t === 'PosData' ? rows.filter(function (v) { return POS_DATA_KEEP.indexOf(v[head.indexOf('kind')]) >= 0; }) : [];
    if (keep.length) sh.getRange(2, 1, keep.length, head.length).setValues(keep);
    if (rows.length > keep.length) sh.getRange(2 + keep.length, 1, rows.length - keep.length, head.length).clearContent();
    removed += rows.length - keep.length;
  });
  SpreadsheetApp.flush();
  return { removed: removed, backup: b };
};

// Khóa phụ để nhận ra bản ghi trùng khi khác id: SKU, số điện thoại, mã đơn, mã phiếu
function posDataNk_(tab, kind, o) {
  if (tab === 'PosDon' || tab === 'PosQuy') return String(o.code || '').trim();
  if (tab !== 'PosData') return '';
  if (kind === 'product') return String(o.sku || '').trim().toLowerCase();
  if (kind === 'customer' || kind === 'ctv') return normPhone_(o.phone) || String(o.phone || '').trim();
  if (kind === 'lead') return normPhone_(o.phone) || String(o.email || '').trim().toLowerCase();
  return '';
}
/* Tải lên theo lô. r.rows: [{cột: giá trị}] theo đúng cột của tab r.tab.
   mode 'add' chỉ thêm dòng chưa có; 'over' cập nhật cả dòng đã có. dry = chỉ đếm (dòng gồm kind, id, nk).
   Tồn kho của sản phẩm đã có giữ nguyên, trừ khi r.stock. Không trừ kho, không tự ghi sổ quỹ.
   map: id trong file → id đang có trên phần mềm (trùng SKU / số điện thoại) để phần mềm nối lại đơn, phiếu kho. */
API.posDataPut = function (r) {
  var nv = posDataAdmin_(r), tab = String(r.tab || ''), over = r.mode === 'over', dry = !!r.dry;
  if (POS_DATA_TABS.indexOf(tab) < 0) throw new Error('Không nhận loại dữ liệu này');
  var list = r.rows || [];
  if (!list.length || list.length > (dry ? 20000 : 1000)) throw new Error('Danh sách tải lên không hợp lệ');
  var head = SHEETS[tab], isD = tab === 'PosData', idc = tab === 'LuongNV' ? 'staff_id' : 'id', ii = head.indexOf(idc), ij = head.indexOf('json'), now = now_();
  // Chưa lưu chi nhánh nào thì phần mềm đang dùng danh sách mặc định: ghi ra trước để không bị danh sách trong file thay mất
  if (isD && list.some(function (x) { return x.kind === 'branch'; }) && !posData0_('branch').length) {
    if (!dry) DEFAULT_BRANCHES.forEach(function (b) { posPut_('branch', b, nv); });
  }
  var rows = posDataRows_(tab), byId = {}, byNk = {}, cnt = {}, map = {}, add = [], lo = -1, hi = -1;
  function put(k, id, nk, e) { byId[k + '|' + id] = e; if (nk) byNk[k + '|' + nk] = e; }
  rows.forEach(function (v, i) {
    var k = isD ? v[0] : tab, o = {};
    if (isD) { if (['product', 'customer', 'ctv', 'lead'].indexOf(k) >= 0) try { o = JSON.parse(v[ij]) || {}; } catch (e) {} }
    else if (tab !== 'PosKho') head.forEach(function (h, j) { o[h] = v[j]; });
    put(k, v[ii], posDataNk_(tab, k, o), { v: v, i: i });
  });
  if (isD && dry && !rows.some(function (v) { return v[0] === 'branch'; })) DEFAULT_BRANCHES.forEach(function (b) { put('branch', b.id, '', {}); });
  list.forEach(function (x) {
    var k = isD ? String(x.kind || '') : tab, c = cnt[k] = cnt[k] || { add: 0, upd: 0, same: 0, old: 0, bad: 0 };
    var id = String(x[idc] || '').trim(), o = null, nk;
    if (!id || (isD && POS_DATA_KINDS.indexOf(k) < 0)) { c.bad++; return; }
    if (dry) nk = String(x.nk || '');
    else {
      if (ij >= 0) { try { o = JSON.parse(x.json); } catch (e) {} if (!o || typeof o !== 'object' || Array.isArray(o)) { c.bad++; return; } }
      if (k === 'product' && (!o.name || !o.sku) || k === 'customer' && (!o.name || !o.phone) || k === 'lead' && !o.phone && !o.email || tab === 'PosDon' && (!o.code || !Array.isArray(o.items))) { c.bad++; return; }
      nk = posDataNk_(tab, k, tab === 'PosDon' ? o : o || x);
    }
    var hId = byId[k + '|' + id], hNk = nk ? byNk[k + '|' + nk] : null, hit = hId || hNk;
    if (hId && hNk && hId !== hNk) { c.bad++; return; }        // id của dòng này nhưng SKU / SĐT của dòng khác
    if (dry) { if (hit) c.old++; else { c.add++; put(k, id, nk, {}); } return; }
    var oid = hit ? hit.v[ii] : id;
    if (oid !== id) (map[k] = map[k] || {})[id] = oid;
    if (hit && !over) { c.old++; return; }
    if (o) {
      o.id = oid;
      if (isD && hit && ['product', 'customer', 'ctv', 'lead'].indexOf(k) >= 0) {   // file có thể thiếu cột: phần không có trong file giữ nguyên
        var was = {}; try { was = JSON.parse(hit.v[ij]) || {}; } catch (e) {}
        if (k === 'product') {
          posNormStock_(was);
          var st = {}; Object.keys(was.stocks || {}).forEach(function (b) { st[b] = was.stocks[b]; });
          if (r.stock) Object.keys(o.stocks || {}).forEach(function (b) { st[b] = o.stocks[b]; });
          o.stocks = st; delete o.stock;
        }
        Object.keys(o).forEach(function (f) { was[f] = o[f]; }); o = was;
      }
      if (!hit && (k === 'customer' || k === 'lead')) {      // dòng mới từ bảng tự làm: bổ sung ngày tạo, chi nhánh
        if (!o.createdAt) o.createdAt = Date.now();
        if (!o.branchId && x.fresh) o.branchId = posLeadPickBr_(nv, r.branch);
        if (k === 'lead' && !o.status) o.status = 'moi';
      }
      if (!hit && k === 'product') { o.brand = o.brand || ''; o.barcode = o.barcode || ''; o.cat = o.cat || 'Khác'; }
      if (k === 'product') { o.price = Math.round(num_(o.price)); o.cost = Math.round(num_(o.cost)); posNormStock_(o); }
      var js = JSON.stringify(o);
      if (js.length > 49000) { c.bad++; return; }
      if (hit && js === hit.v[ij]) { c.same++; return; }
      x.json = js;
    }
    x[idc] = oid;
    if (isD) { x.updated_at = now; x.updated_by = nv.full_name; }
    var v = head.map(function (h) { return x[h] === undefined || x[h] === null ? '' : String(x[h]).replace(/^=+/, ''); });
    if (hit) {
      var th = head.indexOf('thumb'); if (th >= 0 && !v[th]) v[th] = hit.v[th];
      if (v.join('\u0001') === hit.v.join('\u0001')) { c.same++; return; }
      for (var j = 0; j < v.length; j++) hit.v[j] = v[j];
      if (hit.i >= 0) { if (lo < 0 || hit.i < lo) lo = hit.i; if (hit.i > hi) hi = hit.i; }
      c.upd++;
    } else { add.push(v); put(k, id, nk, { v: v, i: -1 }); c.add++; }
  });
  if (!dry) {
    var sh = posSheet_(tab);
    if (lo >= 0) sh.getRange(lo + 2, 1, hi - lo + 1, head.length).setValues(rows.slice(lo, hi + 1));
    if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, head.length).setValues(add);
    if (tab === 'PosDon') posDataSeq_('POS_SEQ', /^DH(\d+)$/, list, 1000);
    if (tab === 'PosQuy') { posDataSeq_('POS_PT', /^PT(\d+)$/, list, 0); posDataSeq_('POS_PC', /^PC(\d+)$/, list, 0); }
    _posBr = null;
  }
  return { count: cnt, map: map };
};
// Số thứ tự đơn / phiếu phải lớn hơn mọi mã vừa tải lên, để đơn mới không trùng mã
function posDataSeq_(key, re, list, base) {
  var p = PropertiesService.getScriptProperties(), cur = Number(p.getProperty(key) || base), n = cur;
  list.forEach(function (x) { var m = String(x.code || '').match(re); if (m && +m[1] > n && +m[1] < 1e9) n = +m[1]; });
  if (n > cur) p.setProperty(key, String(n));
}
