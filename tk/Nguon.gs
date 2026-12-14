/** Phân loại nguồn vào. ref có thể là: referrer (https://...), 'utm:<utm_source>|<utm_campaign>' hoặc 'app:<ứng dụng>' (do /tk/dem.js gửi).
 *  Kết quả: tên nền tảng (Facebook, Instagram, TikTok, Threads…), kèm " · <mã kênh>" khi link có utm_campaign. */
function nguon_(ref) {
  ref = String(ref || '');
  if (!ref) return 'Trực tiếp';
  var m = ref.match(/^(utm|app):([^|]*)\|?(.*)$/i);
  var s = (m ? m[2] : ref.split(' · ')[0]).toLowerCase();
  var k = /instagram|^ig$/.test(s) ? 'Instagram' : /threads|barcelona/.test(s) ? 'Threads'
    : /tiktok|^tt$|bytedance|musical/.test(s) ? 'TikTok' : /facebook|fanpage|^fb$|fb\.|messenger/.test(s) ? 'Facebook'
    : /zalo/.test(s) ? 'Zalo' : /youtube|youtu\.be/.test(s) ? 'YouTube' : /google/.test(s) ? 'Google'
    : /bing\.|coccoc|yahoo/.test(s) ? 'Tìm kiếm khác' : s === 'trực tiếp' ? 'Trực tiếp'
    : m ? cut_(m[2], 60) : cut_(ref.split(' · ')[0].replace(/^https?:\/\//, '').split('/')[0], 80);
  var cd = m && m[3] ? String(m[3]).toLowerCase().replace(/[^a-z0-9\-_]/g, '').slice(0, 60) : '';
  return cd ? k + ' · ' + cd : k;
}
