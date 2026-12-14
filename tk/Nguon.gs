/** Phân loại nguồn vào. ref có thể là: referrer (https://...), 'utm:<utm_source>|<utm_campaign>' hoặc 'app:<ứng dụng>' (do /tk/dem.js gửi).
 *  Dùng chung cho cột "Nguồn vào" và cho báo cáo theo kênh. */
function nguon_(ref) {
  ref = String(ref || '');
  if (!ref) return 'Trực tiếp';
  var m = ref.match(/^(utm|app):([^|]*)/i);
  var s = (m ? m[2] : ref).toLowerCase();
  if (/instagram|^ig$/.test(s)) return 'Instagram';
  if (/threads|barcelona/.test(s)) return 'Threads';
  if (/tiktok|^tt$|bytedance|musical/.test(s)) return 'TikTok';
  if (/facebook|fanpage|^fb$|fb\.|messenger/.test(s)) return 'Facebook';
  if (/zalo/.test(s)) return 'Zalo';
  if (/youtube|youtu\.be/.test(s)) return 'YouTube';
  if (/google/.test(s)) return 'Google';
  if (/bing\.|coccoc|yahoo/.test(s)) return 'Tìm kiếm khác';
  if (s === 'trực tiếp') return 'Trực tiếp';
  if (m) return cut_(m[2], 80);
  return cut_(ref.replace(/^https?:\/\//, '').split('/')[0], 80);
}
