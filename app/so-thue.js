/* Sổ báo cáo thuế hộ kinh doanh theo Thông tư 152/2025/TT-BTC. Tải khi mở (loadSoThue trong index.html).
   Nhóm 1: doanh thu 12 tháng đến 1 tỷ            -> S1a
   Nhóm 2: trên 1 tỷ đến 10 tỷ                    -> S2a (theo % doanh thu) hoặc S2b-S2e (theo thu nhập)
   Nhóm 3: trên 10 tỷ                             -> S2b, S2c, S2d, S2e (thuế TNCN theo thu nhập)
   Mốc 1 tỷ: NĐ 141/2026; mốc 10 tỷ: Luật 33/2026/QH16 (từ 01/01/2027). Quy định đổi thì sửa các hằng số ngay dưới đây.
   Phần tính (calc) không đụng giao diện để thử được bằng Node. */
(function(){
const FREE=1e9,CAP=1e10;
const RATE={hang:{name:'Phân phối, cung cấp hàng hóa',vat:.01,pit:.005},dv:{name:'Dịch vụ',vat:.05,pit:.02}};
const TIERS={1:{name:'Đến 1 tỷ',books:'S1a'},2:{name:'Trên 1 tỷ đến 10 tỷ',books:'S2a'},3:{name:'Trên 10 tỷ',books:'S2b, S2c, S2d, S2e'}};
const tierOf=rev=>rev<=FREE?1:rev<=CAP?2:3;
const incomeRate=rev=>rev<=3e9?.15:rev<=5e10?.17:.2;
const pct=x=>String(Math.round(x*1000)/10).replace('.',',')+'%';
const TITLES={S1a:'SỔ DOANH THU BÁN HÀNG HÓA, DỊCH VỤ',S2a:'SỔ DOANH THU BÁN HÀNG HÓA, DỊCH VỤ',S2b:'SỔ DOANH THU BÁN HÀNG HÓA, DỊCH VỤ',S2c:'SỔ CHI TIẾT DOANH THU, CHI PHÍ',S2d:'SỔ CHI TIẾT VẬT LIỆU, DỤNG CỤ, SẢN PHẨM, HÀNG HÓA',S2e:'SỔ CHI TIẾT TIỀN'};
/* Khoản mục phiếu chi -> dòng chi phí của S2c. Nhập hàng và công nợ nhà cung cấp không vào đây vì đã nằm trong giá vốn (dòng a) */
const COST=[['a','Chi phí nguyên liệu, vật liệu, nhiên liệu, năng lượng, hàng hóa sử dụng vào sản xuất, kinh doanh'],['b','Chi phí tiền lương, tiền công, phụ cấp, bảo hiểm bắt buộc và các khoản chi trả cho người lao động'],['c','Chi phí khấu hao tài sản cố định'],['d','Chi phí dịch vụ mua ngoài (điện, nước, điện thoại, internet, vận chuyển, thuê tài sản, sửa chữa, bảo dưỡng…)'],['đ','Chi phí trả lãi tiền vay vốn sản xuất, kinh doanh'],['e','Các khoản chi khác phục vụ trực tiếp sản xuất, kinh doanh']];
const plain=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
function costKey(cat){const c=plain(cat);
  if(/luong|bao hiem|phu cap|tien cong/.test(c))return 'b';
  if(/khau hao/.test(c))return 'c';
  if(/lai vay|tra lai|tien lai/.test(c))return 'đ';
  if(/mat bang|thue nha|dien|nuoc|internet|quang cao|marketing|van chuyen|sua chua/.test(c))return 'd';
  return 'e'}
/* Kênh bán ngoài phần mềm, đều là bán hàng hóa. Affiliate = tiền bán qua cộng tác viên (chủ hộ xác nhận 31/12/2026), cùng kênh "ctv" của đơn trong phần mềm (pos) */
const CH={shopee:{name:'Shopee',k:'hang',re:/shopee/},tiktok:{name:'TikTok',k:'hang',re:/tik ?tok/},amazon:{name:'Amazon',k:'hang',re:/amazon/},affiliate:{name:'Affiliate (CTV)',k:'hang',pos:'ctv',re:/affil|tiep thi lien ket|(^|[^a-z])ctv([^a-z]|$)|cong tac vien/},khac:{name:'Kênh khác',k:'hang',re:/^(kenh )?khac$/}};
const chOf=s=>{const n=plain(s);return Object.keys(CH).find(k=>CH[k].re.test(n))||''};
/* m = {'2026-12':{shopee:…}} -> đơn giả ghi vào ngày cuối tháng (tháng đang chạy: hôm nay) */
const extOrders=(m,now)=>Object.keys(m||{}).sort().flatMap(k=>{const [y,mo]=k.split('-').map(Number),t=Math.min(+new Date(y,mo,0,12),now);if(+new Date(y,mo-1,1)>now)return [];
  return Object.keys(CH).filter(c=>Number(m[k][c])>0).map(c=>({ext:c,code:'',status:'done',date:t,total:Number(m[k][c]),items:[],label:`Doanh thu ${CH[c].name} tháng ${mo}/${y}`}))});
/* Đọc 1 bảng (Excel, CSV, Google Sheet) thành doanh thu theo tháng và kênh. Nhận 2 kiểu:
   - bảng ngang: cột Tháng (hoặc Ngày) + mỗi kênh 1 cột;
   - bảng dọc / file đơn hàng tải từ sàn: cột ngày + cột doanh thu, có hoặc không có cột kênh (không có thì dùng opt.ch).
   opt={year: năm dùng khi ô chỉ ghi "Tháng 5", ch: kênh mặc định, seen: mã đơn đã đọc ở file khác trong cùng lần nhập} */
function parseRev(rows,opt){
  const cell=v=>String(v==null?'':v).trim(),H=/^(thang|ky|month)$|^thang\b|ngay|thoi gian|\bdate\b|created time|\btime\b/;
  const money=v=>{if(typeof v==='number')return Math.round(v);let s=cell(v);if(!s)return 0;if(/\$|usd|€|eur/i.test(s))return NaN;const neg=/^\(.*\)$|^-/.test(s);s=s.replace(/[^\d.,]/g,'').replace(/[.,]\d{1,2}$/,'').replace(/[.,]/g,'');return s?(neg?-1:1)*Number(s):NaN};
  const month=(v,isM)=>{const mk=(y,m)=>y>=2000&&y<2100&&m>=1&&m<=12?y+'-'+z(m):'';
    if(typeof v==='number'||/^\d{5}(\.\d+)?$/.test(cell(v))){const n=Number(v);if(n>=36526&&n<73050){const d=new Date(Math.round((n-25569)*864e5));return mk(d.getUTCFullYear(),d.getUTCMonth()+1)}return isM?mk(opt.year,n):''}
    const s=plain(cell(v));let a;
    if(a=s.match(/^(20\d\d)[-\/.](\d{1,2})(?!\d)/))return mk(+a[1],+a[2]);
    if(a=s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d\d|\d\d)(?!\d)/)){const y=+a[3]<100?2000+ +a[3]:+a[3];return +a[2]>12?mk(y,+a[1]):mk(y,+a[2])}
    if(a=s.match(/^(?:thang|t|month)?\s*(\d{1,2})\s*(?:[-\/.]|nam|\s)\s*(20\d\d)$/))return mk(+a[2],+a[1]);
    if(a=s.match(/^(?:thang|t|month)\s*(\d{1,2})$/))return mk(opt.year,+a[1]);
    if(isM&&(a=s.match(/^(\d{1,2})$/)))return mk(opt.year,+a[1]);
    if(/^[a-z]{3}/.test(s)&&/20\d\d/.test(s)&&/jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/.test(s)){const d=new Date(cell(v).replace(/ (PST|PDT|UTC|GMT).*$/i,''));if(!isNaN(d))return mk(d.getFullYear(),d.getMonth()+1)}
    return ''};
  for(let hi=0;hi<Math.min(rows.length,20);hi++){
    const h=(rows[hi]||[]).map(v=>plain(cell(v))),find=(...rs)=>{for(const re of rs){const i=h.findIndex(x=>x&&re.test(x));if(i>=0)return i}return -1};
    const di=find(/^thang\b|^month$|^ky$/,/ngay dat|order creat|created time|ngay tao/,H);if(di<0)continue;const isM=/^(thang|month|ky)\b/.test(h[di]);
    const cols=h.map((x,i)=>i!==di&&x.length<40&&!/phi|thue|fee|tax|ma don|so don|hoa hong|commission|^(ten|ma|sdt|so dien thoai|link|email) /.test(x)&&(isM||!/^(ctv|cong tac vien|affiliate)$/.test(x))?[i,chOf(x)]:[i,'']).filter(x=>x[1]);
    const ci=find(/^kenh|^san$|^san tmdt|^san thuong mai|^nguon|channel|platform|nen tang/),wide=cols.length>0&&ci<0;
    const ai=find(/^doanh thu/,/doanh thu|revenue/,/tong gia tri don hang|order amount|tong thanh toan|tong tien|thanh tien/,/so tien|^tong( cong)?$|amount|total/);
    if(!wide&&ai<0)continue;
    const si=find(/trang thai don|order status/,/trang thai|status/),oi=find(/ma don|order id|order.?(number|no)/),once=!wide&&oi>=0&&/tong|order amount|total/.test(h[ai])&&!/san pham|sku|product/.test(h[ai]);
    if(!wide&&ci<0&&!opt.ch)return {need:'ch'};
    const m={},seen=opt.seen||new Set();let ok=0,bad=0,cancel=0,noCh=0;
    const add=(k,c,v)=>{const o=m[k]=m[k]||{};o[c]=(o[c]||0)+v};
    rows.slice(hi+1).forEach(r=>{if(!r||!r.some(v=>cell(v)))return;const k=month(r[di],isM);if(!k){if(!/^(tong|total)/.test(plain(cell(r[di])||cell(r[0]))))bad++;return}
      if(si>=0&&/huy|cancel|hoan tien|tra hang|refund/.test(plain(cell(r[si])))){cancel++;return}
      if(wide){let any=false,err=false;cols.forEach(([i,c])=>{const v=money(r[i]);if(isNaN(v))err=true;else if(v){add(k,c,v);any=true}});if(err)bad++;else if(any)ok++;return}
      if(once){const id=(ci>=0?cell(r[ci]):opt.ch)+'|'+cell(r[oi]);if(cell(r[oi])&&seen.has(id))return;seen.add(id)}
      const c=ci>=0?chOf(r[ci])||(cell(r[ci])?'':opt.ch||''):opt.ch;if(!c){noCh++;return}
      const v=money(r[ai]);if(isNaN(v)){bad++;return}add(k,c,v);ok++});
    Object.keys(m).forEach(k=>Object.keys(m[k]).forEach(c=>{if(m[k][c]<0)m[k][c]=0}));
    return {m,ok,bad,cancel,noCh,used:wide?cols.map(([i])=>cell(rows[hi][i])).join(', '):cell(rows[hi][ai]),date:cell(rows[hi][di])}}
  return {need:'head'}}
const z=x=>('0'+x).slice(-2),dstr=t=>{const d=new Date(t);return z(d.getDate())+'/'+z(d.getMonth()+1)+'/'+d.getFullYear()};
const soldAt=o=>Number(o.doneAt||o.date)||0;

function periodOf(year,p){
  if(/^q/.test(p)){const q=+p.slice(1);return {from:+new Date(year,q*3-3,1),to:+new Date(year,q*3,1),label:'Quý '+q+' năm '+year}}
  if(/^m/.test(p)){const m=+p.slice(1);return {from:+new Date(year,m-1,1),to:+new Date(year,m,1),label:'Tháng '+m+' năm '+year}}
  return {from:+new Date(year,0,1),to:+new Date(year+1,0,1),label:'Năm '+year}}
/* 12 tháng để xét mốc: năm đã qua = trọn năm đó; năm đang chạy = 12 tháng gần nhất tính tới hôm nay */
function window12(year,now){const n=new Date(now);if(year!==n.getFullYear())return {from:+new Date(year,0,1),to:+new Date(year+1,0,1)};
  const to=new Date(n.getFullYear(),n.getMonth(),n.getDate()+1);return {from:+new Date(to.getFullYear()-1,to.getMonth(),to.getDate()),to:+to}}
/* Thuế TNCN theo % doanh thu: chỉ tính phần vượt 1 tỷ của cả năm, trừ vào nhóm thuế suất cao trước */
function pitCum(c){const dv=Math.max(0,c.dv-FREE),left=Math.max(0,FREE-c.dv),hang=Math.max(0,c.hang-left);return {hang:hang*RATE.hang.pit,dv:dv*RATE.dv.pit}}

/* D={orders,log,cash,funds,products}; q={year,period,scope('all'|mã chi nhánh),basis('all'|'one'),method('pct'|'income'),force(0..3),extra,now,firstBr} */
function calc(D,q){
  const now=q.now||Date.now(),P=periodOf(q.year,q.period),W=window12(q.year,now),extra=Math.max(0,Number(q.extra)||0);
  const prods=new Map(D.products.map(p=>[p.id,p])),br=o=>o.branchId||q.firstBr;
  const inScope=b=>q.scope==='all'||b===q.scope;
  const done=D.orders.filter(o=>o&&o.status==='done'&&soldAt(o)).sort((a,b)=>soldAt(a)-soldAt(b));
  const isSvc=i=>{const p=prods.get(i.pid);return p?!!p.service||p.cat==='Dịch vụ':i.cat==='Dịch vụ'};
  const split=o=>{if(o.ext){const t=o.total;return CH[o.ext].k==='dv'?{hang:0,dv:t}:{hang:t,dv:0}}let s=0,all=0;(o.items||[]).forEach(i=>{const v=(Number(i.price)||0)*(Number(i.qty)||0);all+=v;if(isSvc(i))s+=v});const t=Number(o.total)||0,dv=all>0?Math.round(t*s/all):0;return {hang:t-dv,dv}};
  const ext=extOrders(q.ext,now),withExt=l=>[...l,...ext].sort((a,b)=>soldAt(a)-soldAt(b));   // kênh ngoài là của cả hộ, không thuộc chi nhánh nào
  const sum=(os)=>os.reduce((a,o)=>a+(Number(o.total)||0),0);
  const whole=q.scope==='all'||q.basis!=='one';
  const base=whole?withExt(done):done.filter(o=>inScope(br(o)));
  const rev12=sum(base.filter(o=>soldAt(o)>=W.from&&soldAt(o)<W.to))+extra;
  const auto=tierOf(rev12),tier=q.force||auto;
  const income=tier===3||(tier===2&&q.method==='income');
  const mine=q.scope==='all'?base:done.filter(o=>inScope(br(o))),inP=mine.filter(o=>soldAt(o)>=P.from&&soldAt(o)<P.to);
  const g={hang:[],dv:[]},tot={hang:0,dv:0};
  inP.forEach(o=>{const s=split(o);['hang','dv'].forEach(k=>{if(s[k]){g[k].push([o,s[k]]);tot[k]+=s[k]}})});
  const rev=tot.hang+tot.dv,vat={hang:Math.round(tot.hang*RATE.hang.vat),dv:Math.round(tot.dv*RATE.dv.vat)};
  /* TNCN theo % doanh thu cần lũy kế cả năm của toàn hộ; xem riêng 1 chi nhánh mà mốc tính chung thì không tách được */
  const canPit=q.scope==='all'||q.basis==='one';let pit={hang:0,dv:0};
  if(canPit){const cum=t=>{const c={hang:extra,dv:0};base.forEach(o=>{const d=soldAt(o);if(d>=+new Date(q.year,0,1)&&d<t){const s=split(o);c.hang+=s.hang;c.dv+=s.dv}});return pitCum(c)};
    const a=cum(P.from),b=cum(P.to);pit={hang:Math.round(b.hang-a.hang),dv:Math.round(b.dv-a.dv)}}
  const first=done.length?soldAt(done[0]):0;
  const R={P,W,rev12,auto,tier,income,rev,tot,vat,pit,canPit,rate:incomeRate(rev12),n:inP.filter(o=>!o.ext).length,extP:sum(inP.filter(o=>o.ext)),ext12:sum(base.filter(o=>o.ext&&soldAt(o)>=W.from&&soldAt(o)<W.to)),first,books:[],notes:[]};
  const names=o=>{if(o.ext)return o.label;const s=(o.items||[]).map(i=>i.name).filter(Boolean).join(', ');return 'Bán hàng'+(s?': '+(s.length>90?s.slice(0,88)+'…':s):'')};
  const CT=[{h:'Chứng từ',span:2}],DG={h:'Diễn giải'},TIEN={h:'Số tiền'};
  const row=(...c)=>({t:'row',c}),head=(...c)=>({t:'grp',c}),line=(...c)=>({t:'sum',c});
  const book=(id,top,sub,letters,w,num,rows)=>R.books.push({id,title:TITLES[id],top,sub,letters,w,num,rows});

  if(tier===1){
    const days=new Map();inP.filter(o=>!o.ext).forEach(o=>{const k=dstr(soldAt(o)),x=days.get(k)||{n:0,v:0};x.n++;x.v+=Number(o.total)||0;days.set(k,x)});
    book('S1a',[{h:'Ngày tháng'},DG,TIEN],null,['A','B','1'],[14,60,18],[2],[...[...days].map(([k,x])=>row(k,`Doanh thu bán hàng trong ngày (${x.n} đơn)`,x.v)),...inP.filter(o=>o.ext).map(o=>row(dstr(soldAt(o)),o.label,o.total)),line('','Tổng cộng',rev)]);
    return R}

  const revBook=(id,withPit)=>{const rows=[];let n=0;
    ['hang','dv'].forEach(k=>{if(!g[k].length)return;n++;const r=RATE[k];
      rows.push(head('','',`${n}. Ngành nghề: ${r.name}`,''));g[k].forEach(([o,v])=>rows.push(row(o.code||'',dstr(soldAt(o)),names(o),v)));
      rows.push(line('','',`Tổng cộng (${n})`,tot[k]),line('','',`Thuế GTGT (${pct(r.vat)})`,vat[k]));
      if(withPit)rows.push(line('','',`Thuế TNCN (${pct(r.pit)} phần doanh thu năm vượt 1 tỷ)`,canPit?pit[k]:'Xem sổ chung'))});
    rows.push(line('','','Tổng số thuế GTGT phải nộp',vat.hang+vat.dv));
    if(withPit)rows.push(line('','','Tổng số thuế TNCN phải nộp',canPit?pit.hang+pit.dv:'Xem sổ chung'));
    book(id,[...CT,DG,TIEN],['Số hiệu','Ngày, tháng'],['A','B','C','1'],[16,14,62,18],[3],rows)};
  if(!income){revBook('S2a',true);return R}
  revBook('S2b',false);

  /* S2c */
  const cash=D.cash.filter(e=>e.status!=='void'&&(q.scope==='all'||(e.branch||'')===q.scope)).sort((a,b)=>a.date-b.date),cashP=cash.filter(e=>e.date>=P.from&&e.date<P.to);
  const cogs=Math.round(inP.reduce((a,o)=>a+(o.items||[]).reduce((b,i)=>b+(Number(i.cost)||0)*(Number(i.qty)||0),0),0));
  R.noCost=inP.reduce((a,o)=>a+(o.items||[]).filter(i=>!(Number(i.cost)>0)&&!isSvc(i)).length,0);
  const by={};cashP.filter(e=>e.type==='chi'&&!(q.notExpense||[]).includes(e.category)).forEach(e=>{const k=costKey(e.category);(by[k]=by[k]||[]).push(e)});
  let cost=0;const cr=[];
  COST.forEach(([k,n])=>{const l=by[k]||[],v=l.reduce((a,e)=>a+e.amount,0)+(k==='a'?cogs:0);cost+=v;cr.push(head('','',k+') '+n,v));
    if(k==='a'&&cogs)cr.push(row('','','Giá vốn hàng đã bán trong kỳ',cogs));
    l.forEach(e=>cr.push(row(e.code||'',dstr(e.date),e.category+(e.note?': '+e.note:''),e.amount)))});
  const diff=rev-cost;R.cost=cost;R.diff=diff;R.pitIncome=Math.round(Math.max(0,diff)*R.rate);
  book('S2c',[...CT,DG,TIEN],['Số hiệu','Ngày, tháng'],['A','B','C','1'],[16,14,62,18],[3],[line('','','1. Doanh thu bán hàng hóa, dịch vụ',rev),line('','','2. Chi phí hợp lý',cost),...cr,line('','','3. Chênh lệch (3) = (1) - (2)',diff),line('','',`4. Tổng số thuế TNCN phải nộp (4) = (3) x ${pct(R.rate)}`,R.pitIncome)]);

  /* S2d: phiếu kho không lưu giá nên mọi dòng tính theo giá vốn hiện tại; tồn đầu kỳ = tồn hiện tại trừ biến động từ đầu kỳ tới nay */
  const LT={nhap:'Nhập kho',kiem:'Kiểm kê, chỉnh kho',ban:'Xuất bán',huy:'Nhập lại do hủy, sửa đơn',chuyen:'Chuyển kho'};
  const mv=new Map();let gone=0;
  D.log.forEach(l=>{if(q.scope==='all'?l.type==='chuyen':(l.branch||q.firstBr)!==q.scope)return;if(l.date<P.from)return;
    if(!prods.has(l.pid)){gone++;return}const a=mv.get(l.pid)||[];a.push(l);mv.set(l.pid,a)});
  const dr=[];R.items=0;let sumEnd=0;
  D.products.filter(p=>!p.service).forEach(p=>{
    const st=p.stocks&&typeof p.stocks==='object'?p.stocks:{},nowQ=q.scope==='all'?Object.values(st).reduce((a,b)=>a+(Number(b)||0),0):Number(st[q.scope])||0;
    const ms=(mv.get(p.id)||[]).sort((a,b)=>a.date-b.date);let bal=nowQ-ms.reduce((a,l)=>a+l.qty,0);const inR=ms.filter(l=>l.date<P.to);
    if(!bal&&!inR.length)return;R.items++;const c=Number(p.cost)||0,u=/tròng/i.test(p.cat||'')?'Cặp':'Cái';
    dr.push(head('','',`${p.name}${p.sku?' ('+p.sku+')':''}`,'','','','','','','','',''),line('','','Số dư đầu kỳ',u,c,'','','','',bal,bal*c,''));
    let ni=0,nx=0;inR.forEach(l=>{bal+=l.qty;const i=l.qty>0?l.qty:0,x=l.qty<0?-l.qty:0;ni+=i;nx+=x;const m=String(l.note||'').match(/\bDH\d+\b/);
      dr.push(row(m?m[0]:'',dstr(l.date),(LT[l.type]||l.type)+(l.note?': '+l.note:''),u,c,i||'',i?i*c:'',x||'',x?x*c:'',bal,bal*c,''))});
    dr.push(line('','','Cộng phát sinh trong kỳ',u,'',ni,ni*c,nx,nx*c,'','',''),line('','','Số dư cuối kỳ',u,c,'','','','',bal,bal*c,''));sumEnd+=bal*c});
  R.gone=gone;R.stockEnd=sumEnd;
  book('S2d',[...CT,DG,{h:'Đơn vị tính'},{h:'Đơn giá'},{h:'Nhập',span:2},{h:'Xuất',span:2},{h:'Tồn',span:2},{h:'Ghi chú'}],['Số hiệu','Ngày, tháng','Số lượng','Thành tiền','Số lượng','Thành tiền','Số lượng','Thành tiền'],['A','B','C','D','1','2','3','4','5','6','7','8'],[14,12,46,9,12,9,14,9,14,9,14,12],[4,5,6,7,8,9,10],dr);

  /* S2e */
  const er=[];const isCash=f=>f.id==='tien_mat'||/tien mat/.test(plain(f.name));
  const funds=D.funds.filter(f=>q.scope==='all'||!f.branch||f.branch===q.scope);
  [...funds.filter(isCash),...funds.filter(f=>!isCash(f))].forEach(f=>{const k=isCash(f),sg=e=>e.type==='thu'?e.amount:-e.amount,own=cash.filter(e=>e.fund===f.id);
    const open=(q.scope==='all'||f.branch===q.scope?Number(f.opening)||0:0)+own.filter(e=>e.date<P.from).reduce((a,e)=>a+sg(e),0);let i=0,x=0;
    er.push(head('','',k?'Tiền mặt'+(plain(f.name)==='tien mat'?'':': '+f.name):'Tiền gửi không kỳ hạn: '+f.name,'',''),line('','',k?'Tiền mặt đầu kỳ':'Tiền gửi đầu kỳ',open,''));
    own.filter(e=>e.date>=P.from&&e.date<P.to).forEach(e=>{const t=e.type==='thu';if(t)i+=e.amount;else x+=e.amount;er.push(row(e.code||'',dstr(e.date),e.category+(e.note?': '+e.note:''),t?e.amount:'',t?'':e.amount))});
    er.push(line('','',k?'Tổng tiền thu vào trong kỳ':'Tổng tiền gửi vào trong kỳ',i,''),line('','',k?'Tổng tiền chi ra trong kỳ':'Tổng tiền rút ra trong kỳ','',x),line('','',k?'Tiền mặt tồn cuối kỳ':'Tiền gửi cuối kỳ',open+i-x,''))});
  book('S2e',[...CT,DG,{h:'Số tiền',span:2}],['Số hiệu','Ngày, tháng','Thu / Gửi vào','Chi / Rút ra'],['A','B','C','1','2'],[14,12,56,18,18],[3,4],er);
  return R;
}

/* ---------- Nhắc hạn khai báo thuế (Tổng quan) ----------
   Ngày nhắc theo yêu cầu của anh Trọng 31/12/2026: đến 1 tỷ = 1/1 và 1/7; trên 1 đến 10 tỷ = ngày 1 hằng tháng cho tháng trước; trên 10 tỷ = ngày 30 hằng tháng (tháng 2: ngày cuối tháng).
   legal = hạn theo quy định, để hiện kèm: đến 1 tỷ là 31/1 và 31/7, đến 50 tỷ khai theo quý, trên 50 tỷ khai theo tháng (ngày 20). Hạn trùng thứ Bảy, Chủ nhật lùi sang thứ Hai; chưa tính ngày lễ. */
const workday=d=>{while(d.getDay()===0||d.getDay()===6)d.setDate(d.getDate()+1);return d};
function remind(rev,now){
  const tier=tierOf(rev),n=new Date(now),Y=n.getFullYear(),M=n.getMonth(),L=[];
  if(tier===1)for(let y=Y-1;y<=Y+1;y++)[0,6].forEach(m=>L.push({at:new Date(y,m,1),legal:workday(new Date(y,m+1,0)),what:m?'6 tháng đầu năm '+y:'năm '+(y-1),year:m?y:y-1,period:'y'}));
  else for(let i=-2;i<=2;i++){const last=new Date(Y,M+i+1,0).getDate(),at=tier===2?new Date(Y,M+i,1):new Date(Y,M+i,Math.min(30,last)),r=tier===2?new Date(Y,M+i-1,1):new Date(Y,M+i,1),ry=r.getFullYear(),rm=r.getMonth(),q=Math.floor(rm/3)+1;
    L.push({at,legal:workday(rev>5e10?new Date(ry,rm+1,20):new Date(ry,q*3+1,0)),legalFor:rev>5e10?'':'quý '+q+'/'+ry,what:'tháng '+(rm+1)+'/'+ry,year:ry,period:'m'+(rm+1)})}
  const i=L.reduce((a,x,j)=>+x.at<=now?j:a,-1),cur=L[i],end=cur&&(tier===1?new Date(cur.legal.getFullYear(),cur.legal.getMonth(),cur.legal.getDate()+1):L[i+1].at);
  return {tier,cur:cur&&now<+end?{...cur,key:tier+'-'+dstr(cur.at)}:null,next:L[i+1]}}

/* ---------- Trình bày: cùng một nội dung cho màn hình, bản in và Excel ---------- */
const E=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const N=v=>typeof v==='number'?v.toLocaleString('vi-VN'):E(v);
const headLines=(h,b,label)=>[['HỘ, CÁ NHÂN KINH DOANH: '+(h.name||'……………………'),'Mẫu số '+b.id+'-HKD'],['Địa chỉ: '+(h.addr||'……………………'),'(Kèm theo Thông tư số 152/2025/TT-BTC'],['Mã số thuế: '+(h.mst||'……………………'),'của Bộ Tài chính)'],['Địa điểm kinh doanh: '+h.place,'']];
function bookHtml(b,h,label,max){
  const cut=max&&b.rows.length>max,rows=cut?b.rows.slice(0,max):b.rows,num=new Set(b.num),L=headLines(h,b,label);
  const top=b.top.map(c=>c.span?`<th colspan="${c.span}">${c.h}</th>`:`<th${b.sub?' rowspan="2"':''}>${c.h}</th>`).join('');
  return `<div class="taxdoc${b.id==='S2d'?' wide':''}"><div class="txh"><div>${L.map(x=>E(x[0])).join('<br>')}</div><div class="c">${L.map(x=>E(x[1])).join('<br>')}</div></div>
    <h3>${b.title}</h3><div class="c">Kỳ kê khai: ${E(label)}</div><div class="r"><i>Đơn vị tính: đồng</i></div>
    <div class="tbl-wrap"><table><thead><tr>${top}</tr>${b.sub?`<tr>${b.sub.map(x=>`<th>${x}</th>`).join('')}</tr>`:''}<tr class="lt">${b.letters.map(x=>`<th>${x}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r=>`<tr class="${r.t}">${r.c.map((v,i)=>`<td${num.has(i)?' class="r num"':''}>${N(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${cut?`<div class="small muted" style="margin-top:8px">Đang xem ${max} trên ${b.rows.length.toLocaleString('vi-VN')} dòng. Bản in, PDF và Excel có đủ. <button type="button" class="btn sm" id="txAll">Xem tất cả</button></div>`:`<div class="txs"><div>Ngày … tháng … năm ……</div><b>NGƯỜI ĐẠI DIỆN HỘ KINH DOANH/<br>CÁ NHÂN KINH DOANH</b><div><i>(Ký, ghi rõ họ tên, đóng dấu nếu có)</i></div><div class="gap"></div><b>${E(h.rep)}</b></div>`}</div>`}
function bookSheet(X,b,h,label){
  const n=b.letters.length,pad=(a,l)=>{const r=a.slice();while(r.length<l)r.push('');return r},aoa=[],mg=[];
  const mid=Math.max(1,n-(n>5?4:n>3?1:1));headLines(h,b,label).forEach(x=>{const r=pad([x[0]],n);r[mid]=x[1];aoa.push(r);if(mid>1)mg.push({s:{r:aoa.length-1,c:0},e:{r:aoa.length-1,c:mid-1}})});
  aoa.push(pad([],n));[b.title,'Kỳ kê khai: '+label,'Đơn vị tính: đồng'].forEach(s=>{aoa.push(pad([s],n));mg.push({s:{r:aoa.length-1,c:0},e:{r:aoa.length-1,c:n-1}})});
  const r0=aoa.length,t=[],s=[];let c=0,k=0;b.top.forEach(x=>{const w=x.span||1;t.push(...pad([x.h],w));if(x.span)for(let i=0;i<w;i++)s.push(b.sub[k++]);else s.push('');
    if(x.span)mg.push({s:{r:r0,c},e:{r:r0,c:c+w-1}});else if(b.sub)mg.push({s:{r:r0,c},e:{r:r0+1,c}});c+=w});
  aoa.push(t);if(b.sub)aoa.push(s);aoa.push(b.letters);b.rows.forEach(r=>aoa.push(r.c));
  aoa.push(pad([],n));['Ngày … tháng … năm ……','NGƯỜI ĐẠI DIỆN HỘ KINH DOANH/CÁ NHÂN KINH DOANH','(Ký, ghi rõ họ tên, đóng dấu nếu có)','','',h.rep||''].forEach(x=>{const r=pad([],n);r[Math.min(2,n-1)]=x;aoa.push(r)});
  const ws=X.utils.aoa_to_sheet(aoa);ws['!cols']=b.w.map(w=>({wch:w}));ws['!merges']=mg;
  Object.keys(ws).forEach(a=>{if(a[0]!=='!'&&ws[a].t==='n')ws[a].z='#,##0'});return ws}
function workbook(X,R,h){const wb=X.utils.book_new();R.books.forEach(b=>X.utils.book_append_sheet(wb,bookSheet(X,b,h,R.P.label),b.id+'-HKD'));return wb}

/* PDF: mọi sổ của kỳ trong 1 file, mỗi sổ sang trang mới, S2d nằm ngang. J = window.jspdf.jsPDF đã gắn autoTable, font = {n,b} base64 */
async function pdf(J,R,h,font,say){
  const doc=new J({unit:'mm',format:'a4',orientation:R.books[0].id==='S2d'?'l':'p',compress:true}),F='BVP',M=12;
  [['n','normal'],['b','bold']].forEach(([k,s])=>{doc.addFileToVFS(F+k+'.ttf',font[k]);doc.addFont(F+k+'.ttf',F,s)});
  const T=(s,x,y,o)=>doc.text(String(s).normalize('NFC'),x,y,o),f=(s,z)=>{doc.setFont(F,s);doc.setFontSize(z)};
  for(let k=0;k<R.books.length;k++){const b=R.books[k],wide=b.id==='S2d';say&&say(`Đang tạo ${b.id}…`);await new Promise(r=>setTimeout(r,20));
    if(k)doc.addPage('a4',wide?'l':'p');const p0=doc.getNumberOfPages(),W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight(),usable=W-2*M;let y=M+3;
    f('normal',9);const L=headLines(h,b,R.P.label);let yl=y,yr=y;L.forEach(x=>{const t=doc.splitTextToSize(x[0].normalize('NFC'),usable*.6);doc.text(t,M,yl);yl+=t.length*4.6;if(x[1]){T(x[1],W-M-36,yr,{align:'center'});yr+=4.6}});
    y=Math.max(yl,yr)+5;f('bold',13);T(b.title,W/2,y,{align:'center'});f('normal',9);T('Kỳ kê khai: '+R.P.label,W/2,y+5.5,{align:'center'});T('Đơn vị tính: đồng',W-M,y+10,{align:'right'});
    let c=0;const top=b.top.map(x=>x.span?{content:x.h,colSpan:x.span}:{content:x.h,rowSpan:b.sub?2:1}),sw=b.w.reduce((a,x)=>a+x,0),cs={};b.w.forEach((w,i)=>{cs[i]={cellWidth:usable*w/sw,halign:b.num.includes(i)?'right':'left'}});
    const cell=v=>typeof v==='number'?v.toLocaleString('vi-VN'):String(v==null?'':v).normalize('NFC');
    doc.autoTable({startY:y+12,margin:{left:M,right:M,top:M,bottom:M+4},theme:'grid',rowPageBreak:'avoid',head:[top,...(b.sub?[b.sub]:[]),b.letters],body:b.rows.map(r=>r.c.map(cell)),columnStyles:cs,
      styles:{font:F,fontStyle:'normal',fontSize:wide?7:8.5,cellPadding:wide?1:1.4,lineColor:40,lineWidth:.15,textColor:0,overflow:'linebreak',valign:'top'},headStyles:{fillColor:[238,242,243],textColor:0,fontStyle:'bold',halign:'center',valign:'middle'},
      didParseCell:d=>{if(d.section==='body'){const t=b.rows[d.row.index].t;if(t!=='row')d.cell.styles.fontStyle='bold';if(t==='grp')d.cell.styles.fillColor=[246,248,248]}else if(d.row.index===(b.sub?2:1))d.cell.styles.fontStyle='normal'}});
    let e=doc.lastAutoTable.finalY+9;if(e+38>H-M){doc.addPage('a4',wide?'l':'p');e=M+6}
    const X=W-M-38;f('normal',9);T('Ngày … tháng … năm ……',X,e,{align:'center'});f('bold',9);T('NGƯỜI ĐẠI DIỆN HỘ KINH DOANH/',X,e+5,{align:'center'});T('CÁ NHÂN KINH DOANH',X,e+9.5,{align:'center'});f('normal',8);T('(Ký, ghi rõ họ tên, đóng dấu nếu có)',X,e+14,{align:'center'});f('bold',9);if(h.rep)T(h.rep,X,e+36,{align:'center'});
    const p1=doc.getNumberOfPages();f('normal',8);for(let i=p0;i<=p1;i++){doc.setPage(i);T(`${b.id}-HKD · Trang ${i-p0+1}/${p1-p0+1}`,W/2,H-6,{align:'center'})}}
  return doc}

const CSS=`.trt th,.trt td{padding:5px 6px}.trt th:first-child,.trt td:first-child{position:sticky;left:0;z-index:1;background:var(--surface)}.trt th:first-child{background:var(--surface-2)}.taxdoc{font-size:13px}.taxdoc .txh{display:flex;justify-content:space-between;gap:16px;line-height:1.6}.taxdoc .c{text-align:center}.taxdoc .r{text-align:right}.taxdoc h3{text-align:center;margin:16px 0 2px;font-size:16px}
.taxdoc table{width:100%;border-collapse:collapse;margin-top:6px}.taxdoc th,.taxdoc td{border:1px solid var(--line);padding:5px 7px;vertical-align:top}.taxdoc th{text-align:center;white-space:normal}.taxdoc .lt th{font-weight:400;font-style:italic}.taxdoc td.num{white-space:nowrap}
.taxdoc tr.grp td,.taxdoc tr.sum td{font-weight:600}.taxdoc tr.grp td{background:var(--surface-2)}.taxdoc .txs{margin:18px 0 0 auto;width:300px;max-width:100%;text-align:center;line-height:1.6}.taxdoc .gap{height:60px}
.txf{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.txt{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px}.txt>div{border:1px solid var(--line);border-radius:8px;padding:10px 12px}.txt>div.on{border-color:var(--accent);background:var(--accent-soft)}
@media (max-width:700px){.txt{grid-template-columns:1fr}.taxdoc .txh{flex-direction:column;gap:6px}.taxdoc .txh .c{text-align:left}}
@media print{body.printing #prOut .taxdoc{padding:6mm;font-size:11.5px}body.printing #prOut .taxdoc.wide{font-size:9px}body.printing #prOut .taxdoc .txh{flex-direction:row}body.printing #prOut .taxdoc .tbl-wrap{overflow:visible}body.printing #prOut .taxdoc th,body.printing #prOut .taxdoc td{border:1px solid #000!important;background:none!important}body.printing #prOut .taxdoc .txs{break-inside:avoid}}`;
window.SoThue={calc,CH,parseRev,chOf,pdf,remind,dstr,bookHtml,workbook,TIERS,RATE,CSS,pct,tierOf};
})();
