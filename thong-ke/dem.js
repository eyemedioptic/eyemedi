/* EYEMEDI – bộ đếm truy cập: lượt xem, khách, phiên, thời gian xem trang, lượt bấm mua/liên hệ.
   Gửi về Google Sheet qua Apps Script (xem /thong-ke/DemTruyCap.gs). Không thu thông tin cá nhân.
   Gắn vào trang:  <script src="/thong-ke/dem.js" defer></script>
   Tắt đếm trên máy nhân viên: mở web với ?khongdem=1 (bật lại: ?khongdem=0). */
(function(){
  var API='https://script.google.com/macros/s/DAN_LINK_EXEC_VAO_DAY/exec';
  if(API.indexOf('DAN_LINK')>=0)return;
  if(!/(^|\.)eyemedi\.vn$/i.test(location.hostname))return;
  if(navigator.webdriver||/bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit|zalo.*bot/i.test(navigator.userAgent||''))return;
  var ls=window.localStorage,ss=window.sessionStorage;
  function get(s,k){try{return s.getItem(k)}catch(e){return null}}
  function set(s,k,v){try{s.setItem(k,v)}catch(e){}}
  var qs=location.search;
  if(/[?&]khongdem=1/.test(qs))set(ls,'em_khongdem','1');
  if(/[?&]khongdem=0/.test(qs))try{ls.removeItem('em_khongdem')}catch(e){}
  if(get(ls,'em_khongdem')==='1')return;

  function rid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}
  function homNay(){var d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()}
  var now=Date.now(),hn=homNay();
  // Khách (ẩn danh, ngẫu nhiên, lưu trên trình duyệt)
  var vid=get(ls,'em_vid'),khachMoi=0;
  if(!vid){vid=rid();set(ls,'em_vid',vid);khachMoi=1}
  var khachHomNay=get(ls,'em_ngay')!==hn?1:0;set(ls,'em_ngay',hn);
  // Phiên: nghỉ quá 30 phút = phiên mới
  var sid=get(ls,'em_sid'),last=+get(ls,'em_last')||0,phienMoi=0;
  if(!sid||now-last>30*60e3){sid=rid();phienMoi=1}
  set(ls,'em_sid',sid);set(ls,'em_last',String(now));

  function nguon(){
    var m=qs.match(/[?&]utm_source=([^&]+)/);if(m)return decodeURIComponent(m[1]);
    if(/[?&]fbclid=/.test(qs))return 'facebook';
    if(/[?&]gclid=/.test(qs))return 'google ads';
    if(/[?&]ref=/.test(qs))return 'ctv';
    var r=document.referrer||'';if(!r)return 'truc tiep';
    try{var h=new URL(r).hostname.replace(/^www\.|^m\.|^l\./,'');if(/eyemedi\.vn$/.test(h))return 'noi bo';return h}catch(e){return 'khac'}
  }
  var thietBi=/iPad|Tablet/i.test(navigator.userAgent)?'tablet':(/Mobi|Android|iPhone/i.test(navigator.userAgent)?'dien thoai':'may tinh');
  var trang=location.pathname||'/';
  var base={vid:vid,sid:sid,trang:trang,tieude:(document.title||'').slice(0,120),nguon:nguon(),thietbi:thietBi};

  var hang=[];
  function them(loai,ex){var o={loai:loai,t:Date.now()};for(var k in ex)o[k]=ex[k];hang.push(o)}
  function gui(){
    if(!hang.length)return;
    var body=JSON.stringify({base:base,su_kien:hang});hang=[];
    try{
      if(navigator.sendBeacon&&navigator.sendBeacon(API,new Blob([body],{type:'text/plain;charset=utf-8'})))return;
    }catch(e){}
    try{fetch(API,{method:'POST',mode:'no-cors',keepalive:true,headers:{'Content-Type':'text/plain;charset=utf-8'},body:body})}catch(e){}
  }

  // Lượt xem trang
  them('xem',{khach_moi:khachMoi,khach_hom_nay:khachHomNay,phien_moi:phienMoi});
  gui();

  // Thời gian xem (chỉ tính lúc trang đang hiển thị, tối đa 30 phút mỗi lần)
  var batDau=document.visibilityState==='visible'?Date.now():0;
  function chotGio(){
    if(!batDau)return;
    var g=Math.round((Date.now()-batDau)/1000);batDau=0;
    if(g>0)them('thoi_gian',{giay:Math.min(g,1800)});
  }
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState==='hidden'){chotGio();set(ls,'em_last',String(Date.now()));gui()}
    else{batDau=Date.now();set(ls,'em_last',String(Date.now()))}
  });
  window.addEventListener('pagehide',function(){chotGio();gui()});

  // Lượt bấm mua / liên hệ
  function tenSP(s){var m=String(s||'').match(/(?:quickAdd|addToCart|openDetail)\('([^']+)'/);return m?m[1]:''}
  document.addEventListener('click',function(e){
    var el=e.target&&e.target.closest?e.target.closest('a,button,[onclick]'):null;if(!el)return;
    var oc=el.getAttribute('onclick')||'',href=el.getAttribute('href')||'',loai='',ct='';
    if(/quickAdd\(|addToCart\(/.test(oc)){loai='them_gio';ct=tenSP(oc)}
    else if(/openCart\(/.test(oc))loai='mo_gio';
    else if(/openDetail\(/.test(oc)){loai='xem_sp';ct=tenSP(oc)}
    else if(/^tel:/i.test(href))loai='goi_dien';
    else if(/zalo\.me/i.test(href))loai='zalo';
    else if(/m\.me\/|messenger/i.test(href))loai='messenger';
    else if(el.id==='uuDaiDat'||/dat-lich-do-mat/.test(href))loai='mo_dat_lich';
    if(!loai)return;
    them(loai,{chi_tiet:ct});
    set(ls,'em_last',String(Date.now()));
    if(loai==='goi_dien'||loai==='zalo'||loai==='messenger')gui();
  },true);
  document.addEventListener('submit',function(e){
    var f=e.target;if(!f||!f.querySelector)return;
    var loai=f.id==='orderForm'?'dat_hang':(f.querySelector('[name="Ngày"]')?'dat_lich':'gui_form');
    them(loai,{});gui();
  },true);
})();
