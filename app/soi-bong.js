/* Luyện soi bóng đồng tử: lý thuyết, mô phỏng vệt sáng, ca luyện tập, kiểm tra.
   Dùng ở hai nơi: phần mềm (retinoTrain trong index.html) và trang web thuc-hanh-khuc-xa-mat-kinh-soi-bong-dong-tu.html. Sửa tệp này thì tăng ?v= ở cả hai. Tiến độ chỉ lưu trên máy đang dùng.

   Quang học: độ mắt ở kinh tuyến m là P(m) = S + C·sin²(m − trục).
   Độ còn lại trước kính thử L ở khoảng cách làm việc d: M = P + 1/d − L.
   M > 0 bóng thuận chuyển, M < 0 nghịch chuyển, M = 0 trung hòa.
   Vệt sáng có pháp tuyến n thì vệt phản xạ có pháp tuyến M·n: chưa đúng trục loạn thì hai vệt lệch nhau. */
(function(){
'use strict';
const RAD=Math.PI/180;
const norm180=a=>((a%180)+180)%180||180;
const perp=a=>norm180(a+90);
const axDiff=(a,b)=>{const d=Math.abs(norm180(a)-norm180(b));return Math.min(d,180-d)};
const fx=n=>{n=Math.round(n*100)/100;return n===0?'0.00':(n>0?'+':'')+n.toFixed(2)};
const WD=[[50,2],[67,1.5],[100,1]];
const wdD=cm=>(WD.find(x=>x[0]===cm)||[0,100/cm])[1];
const minusForm=r=>r.c>0?{s:r.s+r.c,c:-r.c,a:perp(r.a||180)}:{s:r.s,c:r.c||0,a:r.c?norm180(r.a):0};
const rxTxt=r=>`${r.s===0?'Plano':fx(r.s)}${r.c?` / ${fx(r.c)} x ${norm180(r.a)}`:''}`;
const powAt=(r,m)=>r.s+(r.c||0)*Math.pow(Math.sin((m-(r.a||0))*RAD),2);
/* Ma trận độ [xx, xy, yy], trục y hướng lên như thang TABO */
const mat=r=>{const t=((r.a||0)+90)*RAD,x=Math.cos(t),y=Math.sin(t),c=r.c||0;return [r.s+c*x*x,c*x*y,r.s+c*y*y]};
/* Bóng khi vệt sáng nằm theo hướng beam (độ). add: phần độ cầu thay đổi theo thời gian */
function reflex(eye,lens,cm,beam,add){
  const p=mat(eye),l=mat(lens),w=wdD(cm)+(add||0),t=(beam+90)*RAD,nx=Math.cos(t),ny=Math.sin(t);
  const a=p[0]-l[0]+w,b=p[1]-l[1],d=p[2]-l[2]+w,qx=a*nx+b*ny,qy=b*nx+d*ny;
  return {qx,qy,mag:Math.hypot(qx,qy),along:nx*qx+ny*qy,cross:nx*qy-ny*qx};
}
/* Đọc bóng thành lời: 'trung' | 'lech' | 'thuan' | 'nghich' */
function readReflex(r){
  if(r.mag<0.13)return 'trung';
  if(Math.abs(r.cross)>0.12&&Math.abs(r.cross)/r.mag>0.12)return 'lech';
  return r.along>0?'thuan':'nghich';
}
/* Chấm kết quả so với độ thật; cm để nhận ra lỗi quên trừ khoảng cách */
function grade(eye,ans,cm){
  const t=minusForm(eye),u=minusForm(ans),ds=u.s-t.s,dc=u.c-t.c,w=wdD(cm),near=(x,y)=>Math.abs(x-y)<0.13;
  const okS=Math.abs(ds)<=0.25,okC=Math.abs(dc)<=0.25;
  const tol=Math.abs(t.c)>1?5:10,da=t.c&&u.c?axDiff(t.a,u.a):null,okA=da==null?okC:da<=tol;
  const tips=[];
  if(!okS){
    if(near(ds,w))tips.push(`Độ cầu dư đúng ${fx(w)}: anh/chị quên trừ khoảng cách làm việc ${cm} cm.`);
    else if(near(ds,-w))tips.push(`Độ cầu thiếu đúng ${fx(w)}: có thể đã trừ khoảng cách làm việc hai lần.`);
    else if(t.s&&near(u.s,-t.s))tips.push('Độ cầu đúng số nhưng ngược dấu. Xem lại: thuận chuyển thêm kính cộng, nghịch chuyển thêm kính trừ.');
    else tips.push(`Độ cầu lệch ${fx(ds)}. Khi bóng gần đứng yên, thử thêm rồi bớt 0.25 để chắc đã trung hòa.`);
  }
  if(!okC)tips.push(t.c&&!u.c?'Mắt này có loạn thị. Xoay vệt sáng xem bóng có khác nhau giữa các hướng không.':!t.c&&u.c?'Mắt này không loạn thị: mọi hướng trung hòa cùng một độ.':`Độ loạn lệch ${fx(dc)}. Độ loạn là hiệu độ trung hòa của hai kinh tuyến chính.`);
  if(!okA&&da!=null)tips.push(da>=80?'Trục lệch khoảng 90 độ. Viết trụ âm thì trục là kinh tuyến có độ dương hơn.':`Trục lệch ${da}°. Xoay đến khi vệt phản xạ thẳng hàng với vệt sáng rồi mới đọc trục.`);
  return {ok:okS&&okC&&okA,okS,okC,okA,tol,tips,truth:t,ans:u};
}

/* ===== Ca luyện tập ===== */
const BASIC=[
  {id:'b1',t:'Bóng thuận chuyển',d:'Mắt chỉ có độ cầu.',eye:{s:1,c:0,a:0}},
  {id:'b2',t:'Bóng nghịch chuyển',d:'Mắt chỉ có độ cầu.',eye:{s:-2.5,c:0,a:0}},
  {id:'b3',t:'Khách nói nhìn xa rất rõ',d:'Chú ý phần bù khoảng cách làm việc.',eye:{s:0,c:0,a:0}},
  {id:'b4',t:'Hai kinh tuyến khác nhau',d:'Loạn thị, trục ngang hoặc đứng.',eye:{s:-1,c:-1,a:180}},
  {id:'b5',t:'Một hướng thuận, một hướng nghịch',d:'Loạn thị, trục ngang hoặc đứng.',eye:{s:-0.5,c:-2,a:90}}];
const ADV=[
  {id:'a1',t:'Loạn thị trục xiên',d:'Tìm trục theo hướng vệt phản xạ.',eye:{s:-1.5,c:-1.75,a:35}},
  {id:'a2',t:'Đồng tử nhỏ',d:'Khách lớn tuổi, vùng quan sát hẹp.',eye:{s:1.25,c:-0.75,a:10},pup:0.5},
  {id:'a3',t:'Ánh phản xạ mờ',d:'Khách lớn tuổi, nhìn mờ tăng dần.',eye:{s:-5,c:-1,a:170},dim:0.24,unsure:1,why:'Ánh mờ ở mọi độ kính thường do môi trường trong mắt bị đục, ví dụ đục thủy tinh thể. Ghi rõ là không chắc và mời khách khám bác sĩ nhãn khoa.'},
  {id:'a4',t:'Trẻ 7 tuổi, bóng lúc thuận lúc nghịch',d:'Bé hay nhìn vào đèn soi.',eye:{s:2.5,c:0,a:0},acc:2,unsure:1,why:'Bóng đổi chiều dù không đổi kính là do điều tiết dao động. Nhắc bé nhìn xa; nếu vẫn dao động thì cần bác sĩ nhãn khoa khám có liệt điều tiết.'},
  {id:'a5',t:'Khách nhìn không yên',d:'Mắt liên tục đảo khỏi điểm nhìn.',eye:{s:0.5,c:-1,a:90},fix:1,unsure:1,why:'Soi lệch khỏi trục nhìn sẽ sai cả độ cầu và độ loạn. Cho khách nghỉ, nhắc nhìn điểm xa rồi soi lại, chưa dùng số này để cho toa.'},
  {id:'a6',t:'Hai vệt sáng khép mở như lưỡi kéo',d:'Khách tăng loạn nhanh trong một năm.',eye:{s:-3,c:-2.5,a:60},sci:1,unsure:1,why:'Bóng cắt kéo cho thấy giác mạc không đều, trong đó có giác mạc chóp. Ghi không chắc và mời khách khám bác sĩ, chụp bản đồ giác mạc.'}];
const pick=a=>a[Math.floor(Math.random()*a.length)];
const rnd=(lo,hi,st)=>lo+st*Math.floor(Math.random()*(Math.round((hi-lo)/st)+1));
const LV=[['de','Cơ bản','Chỉ độ cầu'],['vua','Trung bình','Loạn trục 90 hoặc 180'],['kho','Nâng cao','Loạn trục bất kỳ từ 1 đến 180, có khi đồng tử nhỏ']];
function randCase(lv){
  if(lv==='de')return {lv,eye:{s:rnd(-4,3,0.5),c:0,a:0}};
  if(lv==='vua')return {lv,eye:{s:rnd(-4,3,0.5),c:rnd(-2.5,-0.75,0.25),a:pick([90,180])}};
  return {lv,eye:{s:rnd(-4,3,0.25),c:rnd(-3,-1,0.25),a:rnd(1,180,1)},pup:Math.random()<0.3?0.6:1};
}

/* ===== Lý thuyết ===== */
const LESSONS=[
 {t:'Soi bóng đồng tử là gì, dùng khi nào',h:`<p>Người soi chiếu một vệt sáng qua đồng tử và nhìn ánh sáng dội lại từ đáy mắt. Khi lia vệt sáng, ánh dội lại cũng chuyển động. Hướng chuyển động cho biết mắt cần kính cộng hay kính trừ.</p>
 <p>Đây là cách đo <b>khách quan</b>: khách không phải trả lời. Nên soi bóng khi:</p><ul><li>Khách là trẻ em, người lớn tuổi hoặc người khó diễn đạt.</li><li>Máy đo tự động ra số bất thường, hoặc chênh nhiều so với kính cũ.</li><li>Cần điểm xuất phát tốt cho bước khúc xạ chủ quan.</li></ul>`,
  q:'Vì sao soi bóng hợp với trẻ nhỏ?',o:['Vì không cần trẻ trả lời','Vì không cần phòng tối','Vì bỏ được bước thử kính'],a:0,w:'Người soi tự đọc kết quả qua ánh phản xạ. Sau đó vẫn cần thử kính chủ quan nếu trẻ hợp tác được.'},
 {t:'Chuẩn bị và tư thế soi',h:`<ul><li>Phòng tối vừa, máy soi vệt sáng, hộp kính thử hoặc thước soi bóng.</li><li>Khách mở cả hai mắt, nhìn một điểm ở xa để mắt không điều tiết. Đầu người soi không che điểm nhìn đó.</li><li>Soi mắt phải của khách bằng mắt phải của mình, mắt trái bằng mắt trái.</li><li>Ngồi ngang tầm, soi gần trục nhìn của khách. Soi lệch nhiều sẽ sinh ra độ loạn giả.</li><li>Giữ đúng một khoảng cách từ đầu đến cuối.</li></ul>`,
  q:'Khách nên nhìn vào đâu khi soi?',o:['Vào đèn soi','Một điểm ở xa','Vào mũi người soi'],a:1,w:'Nhìn gần làm mắt điều tiết, kết quả nghiêng về phía cận.'},
 {t:'Khoảng cách làm việc',h:`<p>Bóng đứng yên khi ánh sáng từ mắt khách hội tụ đúng tại mắt người soi, không phải ở vô cực. Vì vậy phải trừ đi phần độ của khoảng cách:</p><p><b>Phần bù = 1 ÷ khoảng cách (m)</b></p>
 <table class="rx num"><thead><tr><th>Khoảng cách</th><th>Trừ đi</th></tr></thead><tbody><tr><td>50 cm</td><td>2.00</td></tr><tr><td>67 cm</td><td>1.50</td></tr><tr><td>100 cm</td><td>1.00</td></tr></tbody></table>
 <p>Ví dụ soi ở 67 cm, trung hòa bằng kính +2.25 thì độ của mắt là 2.25 − 1.50 = <b>+0.75</b>.</p>`,
  q:'Soi ở 50 cm, trung hòa bằng kính +1.00. Độ của mắt là?',o:['+3.00','+1.00','-1.00'],a:2,w:'1.00 − 2.00 = -1.00.',demo:{s:0,c:0,a:0},dl:'Soi mắt không có độ'},
 {t:'Thuận chuyển và nghịch chuyển',h:`<ul><li><b>Thuận chuyển:</b> bóng trong đồng tử đi cùng chiều vệt sáng. Thêm kính <b>cộng</b>.</li><li><b>Nghịch chuyển:</b> bóng đi ngược chiều vệt sáng. Thêm kính <b>trừ</b>.</li><li><b>Trung hòa:</b> cả đồng tử sáng lên rồi tắt, không thấy bóng chạy.</li></ul>
 <p>Khi chưa đặt kính, bóng thuận chưa chắc là viễn thị. Soi ở 67 cm, mắt cận dưới 1.50 vẫn cho bóng thuận.</p>`,
  q:'Bóng chạy ngược chiều vệt sáng thì làm gì?',o:['Thêm kính cộng','Thêm kính trừ','Xoay trục 90 độ'],a:1,w:'Nghịch chuyển nghĩa là đang dư độ cộng, nên thêm kính trừ.',demo:{s:-3,c:0,a:0},dl:'Xem bóng nghịch chuyển'},
 {t:'Đọc tốc độ, độ rộng và độ sáng',h:`<p>Ngoài hướng chạy, ba dấu hiệu này cho biết còn xa điểm trung hòa hay không:</p>
 <table class="rx"><thead><tr><th></th><th>Còn xa</th><th>Đã gần</th></tr></thead><tbody><tr><td>Tốc độ</td><td>Chậm</td><td>Nhanh</td></tr><tr><td>Độ rộng</td><td>Hẹp</td><td>Rộng</td></tr><tr><td>Độ sáng</td><td>Mờ</td><td>Sáng</td></tr></tbody></table>
 <p>Bóng chậm và mờ thì đổi kính bước lớn 1.00. Bóng nhanh và rộng thì đổi bước 0.25. Bóng quá mờ, không rõ hướng thì thử kính +3.00 rồi -3.00 xem bên nào sáng lên.</p>`,
  q:'Bóng rộng, sáng và chạy rất nhanh nghĩa là?',o:['Gần điểm trung hòa','Mắt có độ rất cao','Đang soi sai mắt'],a:0,w:'Càng gần trung hòa bóng càng rộng, sáng, nhanh.',demo:{s:3,c:0,a:0},dl:'So sánh khi đổi kính'},
 {t:'Xác nhận điểm trung hòa',h:`<p>Mắt người khó nhận ra bóng đứng yên, nhưng dễ thấy bóng đổi chiều. Vì vậy nên kiểm tra hai phía:</p><ul><li>Thêm +0.25: bóng phải chuyển sang nghịch.</li><li>Bớt 0.25: bóng phải chuyển sang thuận.</li><li>Hoặc giữ nguyên kính, đưa đầu lại gần thì bóng thuận, lùi ra thì bóng nghịch.</li></ul><p>Ghi độ kính nằm giữa hai lần đổi chiều.</p>`,
  q:'Đang trung hòa, thêm kính +0.25 thì bóng sẽ?',o:['Thuận chuyển','Nghịch chuyển','Không đổi'],a:1,w:'Dư độ cộng nên bóng chạy ngược.',demo:{s:-0.5,c:0,a:0},dl:'Thử đổi chiều quanh điểm trung hòa'},
 {t:'Tính độ mắt chỉ có độ cầu',h:`<p>Nếu mọi hướng của vệt sáng đều trung hòa cùng một độ kính, mắt không có loạn thị.</p><p><b>Độ mắt = kính trung hòa − phần bù khoảng cách</b></p><ul><li>67 cm, trung hòa +3.00: độ mắt +1.50.</li><li>67 cm, trung hòa +1.50: mắt không có độ.</li><li>67 cm, trung hòa -1.00: độ mắt -2.50.</li></ul><p>Luôn soi ít nhất hai hướng vuông góc trước khi kết luận không có loạn.</p>`,
  q:'Soi ở 67 cm, trung hòa bằng kính -0.50. Độ mắt là?',o:['-2.00','+1.00','-0.50'],a:0,w:'-0.50 − 1.50 = -2.00.',demo:{s:-2,c:0,a:0},dl:'Soi mắt này'},
 {t:'Loạn thị: tìm hai kinh tuyến chính',h:`<p>Mắt loạn thị có hai kinh tuyến chính, thường vuông góc nhau, mỗi kinh tuyến trung hòa bằng một độ kính khác.</p><p>Dấu hiệu nhận ra loạn thị:</p><ul><li>Xoay vệt sáng thì bóng đổi tốc độ, độ rộng hoặc đổi chiều.</li><li>Vệt phản xạ trong đồng tử <b>nằm lệch</b> so với vệt sáng bên ngoài. Khi hai vệt thẳng hàng là đã đúng một kinh tuyến chính.</li></ul>
 <p><b>Nhớ:</b> vệt sáng dựng đứng (90°) lia ngang là đang xem kinh tuyến <b>180</b>. Vệt sáng nằm ngang (180°) lia dọc là đang xem kinh tuyến <b>90</b>.</p>`,
  q:'Vệt sáng dựng đứng, lia sang ngang. Đang xem kinh tuyến nào?',o:['90','180','45'],a:1,w:'Kinh tuyến được xem là hướng lia, vuông góc với vệt sáng.',demo:{s:-0.5,c:-2,a:90},dl:'Xoay vệt sáng trên mắt loạn'},
 {t:'Trung hòa từng kinh tuyến và viết toa',h:`<p>Ví dụ soi ở 67 cm:</p><ul><li>Kinh tuyến 180 trung hòa +0.50, trừ 1.50 còn <b>-1.00</b>.</li><li>Kinh tuyến 90 trung hòa -0.50, trừ 1.50 còn <b>-2.00</b>.</li></ul><p>Viết toa trụ âm:</p><ul><li>SPH là kinh tuyến dương hơn: -1.00.</li><li>CYL là hiệu hai kinh tuyến: -2.00 − (-1.00) = -1.00.</li><li>Trục là kinh tuyến dương hơn: 180.</li></ul><p>Toa: <b>-1.00 / -1.00 x 180</b>.</p>
 <p>Có thể kiểm tra bằng kính trụ: trung hòa kinh tuyến dương hơn bằng kính cầu, giữ nguyên kính đó rồi thêm kính trụ âm để trung hòa kinh tuyến còn lại. Đúng toa thì mọi hướng đều trung hòa.</p>`,
  q:'Sau khi trừ khoảng cách: kinh tuyến 90 là +1.00, kinh tuyến 180 là -0.50. Toa trụ âm là?',o:['+1.00 / -1.50 x 90','-0.50 / -1.50 x 180','+1.00 / -0.50 x 180'],a:0,w:'SPH và trục lấy theo kinh tuyến dương hơn (90), CYL = -0.50 − 1.00 = -1.50.',demo:{s:-1,c:-1,a:180},dl:'Soi mắt trong ví dụ'},
 {t:'Loạn thị trục xiên',h:`<ol><li>Đặt vệt sáng ở 90° rồi lia. Nếu vệt phản xạ nghiêng so với vệt sáng thì trục không nằm ở 90 hoặc 180.</li><li>Xoay vệt sáng theo hướng vệt phản xạ đến khi hai vệt thẳng hàng. Đọc góc.</li><li>Trung hòa kinh tuyến đó, sau đó xoay đúng 90 độ và trung hòa kinh tuyến còn lại.</li></ol><p>Độ loạn thấp rất khó thấy vệt lệch. Hãy trung hòa gần xong một kinh tuyến rồi xoay lại, lúc này độ lệch hiện rõ hơn.</p>`,
  q:'Vệt phản xạ nghiêng so với vệt sáng thì nên?',o:['Thêm kính trừ','Xoay vệt sáng đến khi thẳng hàng','Lùi ra xa'],a:1,w:'Hai vệt thẳng hàng mới là kinh tuyến chính, khi đó độ trung hòa mới đúng.',demo:{s:-1,c:-2,a:30},dl:'Tìm trục xiên'},
 {t:'Ca khó: khi nào phải ghi "không chắc"',h:`<ul><li><b>Đồng tử nhỏ:</b> giảm ánh sáng phòng, chỉ đọc phần giữa đồng tử.</li><li><b>Ánh mờ ở mọi độ kính:</b> có thể đục thủy tinh thể hoặc môi trường mắt đục.</li><li><b>Bóng lúc thuận lúc nghịch:</b> mắt đang điều tiết, hay gặp ở trẻ em.</li><li><b>Mắt đảo liên tục:</b> soi lệch trục, số đo không ổn định.</li><li><b>Bóng cắt kéo:</b> hai vệt khép mở ngược chiều nhau, gặp khi giác mạc không đều hoặc giác mạc chóp.</li></ul><p>Gặp bốn trường hợp cuối trong danh sách thì ghi rõ là <b>không chắc</b>, không đoán số để cho toa, và mời khách khám bác sĩ nhãn khoa. Riêng trẻ em có đồng tử trắng hoặc ánh phản xạ hai mắt khác hẳn nhau thì cần khám bác sĩ <b>ngay</b>.</p>`,
  q:'Không đổi kính mà bóng lúc thuận lúc nghịch, nhiều khả năng do?',o:['Điều tiết dao động','Loạn thị cao','Kính thử bẩn'],a:0,w:'Độ của mắt đang thay đổi. Nhắc khách nhìn xa; nếu vẫn vậy thì cần bác sĩ khám có liệt điều tiết.'},
 {t:'Lỗi thường gặp và bước tiếp theo',h:`<ul><li>Quên trừ khoảng cách làm việc: kết quả dư độ cộng.</li><li>Nhích dần lại gần khách mà vẫn trừ theo khoảng cách cũ.</li><li>Chỉ soi một hướng nên bỏ sót loạn thị.</li><li>Nhầm hướng vệt sáng với kinh tuyến đang xem, trục lệch 90 độ.</li><li>Đọc phần rìa đồng tử thay vì phần giữa.</li></ul><p>Kết quả soi bóng là <b>điểm xuất phát</b>. Đặt độ đó vào gọng thử rồi làm khúc xạ chủ quan trước khi cho toa.</p>`,
  q:'Có kết quả soi bóng rồi thì làm gì tiếp?',o:['Cắt kính theo số đó','Thử kính chủ quan','Cộng thêm 1.50'],a:1,w:'Toa cuối cùng dựa trên khúc xạ chủ quan và cảm nhận khi đeo thử.'}];

/* ===== Lưu tiến độ trên máy, riêng từng tài khoản ===== */
let WHO='';
const KEY=()=>{let id=WHO;try{id=id||(typeof ME!=='undefined'&&ME&&ME.id)||''}catch(e){}return 'eyemedi_soi_bong'+(id?'_'+id:'')};
const load=()=>{try{return Object.assign({les:{},done:{},best:null},JSON.parse(localStorage.getItem(KEY())||'{}'))}catch(e){return {les:{},done:{},best:null}}};
const save=p=>{try{localStorage.setItem(KEY(),JSON.stringify(p))}catch(e){}};

const CSS=`.sb p{margin:0 0 8px}.sb ul,.sb ol{margin:0 0 8px 18px;padding:0}.sb table{margin:0 0 8px}
.sb-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px}.sb-tabs button{border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:9px 4px;cursor:pointer;font-weight:600;font-size:13px}
.sb-tabs button.on{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.sb-sim{display:grid;grid-template-columns:minmax(0,340px) minmax(0,1fr);gap:16px;align-items:start}
.sb-cv{width:100%;max-width:340px;aspect-ratio:1;display:block;margin:0 auto;border-radius:12px;background:#070b0d;touch-action:none;cursor:grab}
.sb-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.sb-row .btn{padding:7px 10px;min-width:44px}
.sb-lb{font-size:12px;color:var(--muted);font-weight:600;margin:10px 0 4px}.sb-val{min-width:74px;text-align:center;font-weight:700;font-size:18px}
.sb-box{padding:10px 12px;border-radius:10px;background:var(--accent-soft);margin-top:10px}.sb-box.ok{background:var(--good-soft)}.sb-box.no{background:var(--bad-soft)}.sb-box.un{background:var(--warn-soft)}
.sb input[type=range]{padding:0;border:0;box-shadow:none;accent-color:var(--accent);height:28px;background:none}
.sb-list{display:grid;gap:8px}.sb-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--line);background:var(--surface);border-radius:10px;padding:11px 12px;cursor:pointer}
.sb-item:hover{border-color:var(--accent)}.sb-item .t{flex:1;min-width:0}.sb-no{width:26px;height:26px;border-radius:50%;background:var(--surface-2);display:grid;place-items:center;font-size:12px;font-weight:700;flex:none}.sb-no.ok{background:var(--good-soft);color:var(--good)}
.sb-opt{display:block;width:100%;text-align:left;border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:9px 12px;margin-top:6px;cursor:pointer}.sb-opt.ok{border-color:var(--good);background:var(--good-soft)}.sb-opt.no{border-color:var(--bad);background:var(--bad-soft)}
@media(max-width:700px){.sb-sim{grid-template-columns:minmax(0,1fr)}.sb-lens{flex-wrap:nowrap;gap:4px}.sb-lens .btn{flex:1;padding:9px 2px;min-width:0}.sb-lens .sb-val{min-width:62px}}`;

/* ===== Vẽ mắt, vệt sáng và bóng ===== */
const PR=60,K=0.75,B=0.55;
function drawEye(g,o){
  const {c,beam,sweep,cm,lens,time}=o,z=Math.PI*2;
  let ex=0,ey=0,add=0;
  if(c.fix){ex=20*Math.sin(time*0.9)+9*Math.sin(time*2.7);ey=9*Math.sin(time*1.3+1);add=0.5*Math.sin(time*0.9)}
  if(c.acc)add-=c.acc*(0.5+0.5*Math.sin(time*0.8));
  const th=(beam+90)*RAD,nx=Math.cos(th),ny=Math.sin(th);      // hướng lia, y hướng lên
  g.save();g.clearRect(0,0,360,360);g.translate(180,180);
  g.fillStyle='#070b0d';g.fillRect(-180,-180,360,360);
  // vòng gọng thử chia độ TABO
  g.strokeStyle='#4a5a60';g.lineWidth=1;g.beginPath();g.arc(0,0,146,0,z);g.stroke();
  g.font='600 11px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';
  // vạch từng 1°, vạch dài hơn ở 5° và 10°, số mỗi 10° ở cả hai nửa (nửa dưới cùng trục với nửa trên)
  for(let a=0;a<360;a++){const x=Math.cos(a*RAD),y=-Math.sin(a*RAD),ten=a%10===0,five=a%5===0,r=ten?156:five?153:150;
    g.strokeStyle=ten?'#c3d2d6':five?'#8fa3a9':'#5f7278';g.lineWidth=ten?1.4:0.7;g.beginPath();g.moveTo(x*146,y*146);g.lineTo(x*r,y*r);g.stroke();
    if(ten){g.fillStyle=a%30===0?'#ffffff':'#b4c4c9';g.fillText(String(a>180?a-180:a),x*167,y*167)}}
  // mắt trong vòng
  g.save();g.beginPath();g.arc(0,0,143,0,z);g.clip();
  g.fillStyle='#2a1d18';g.fillRect(-150,-150,300,300);
  g.save();g.translate(ex,-ey);
  g.save();g.beginPath();g.moveTo(-138,4);g.quadraticCurveTo(0,-172,138,4);g.quadraticCurveTo(0,158,-138,4);g.closePath();g.fillStyle='#6f6a66';g.fill();g.clip();
  const ir=g.createRadialGradient(0,0,PR*0.5,0,0,98);ir.addColorStop(0,'#3b2415');ir.addColorStop(0.75,'#5a3820');ir.addColorStop(1,'#22140b');g.fillStyle=ir;g.beginPath();g.arc(0,0,98,0,z);g.fill();
  g.strokeStyle='rgba(160,110,70,.22)';g.lineWidth=1;for(let i=0;i<72;i++){const a=i*z/72,r=96-(i%3)*7;g.beginPath();g.moveTo(Math.cos(a)*40,Math.sin(a)*40);g.lineTo(Math.cos(a)*r,Math.sin(a)*r);g.stroke()}
  g.restore();g.restore();
  // vệt sáng trên mặt
  g.save();g.rotate(-th);g.globalCompositeOperation='screen';const x0=sweep*PR,hw=21,lg=g.createLinearGradient(x0-hw,0,x0+hw,0);
  lg.addColorStop(0,'rgba(255,226,170,0)');lg.addColorStop(0.25,'rgba(255,226,170,.6)');lg.addColorStop(0.75,'rgba(255,226,170,.6)');lg.addColorStop(1,'rgba(255,226,170,0)');
  g.fillStyle=lg;g.fillRect(x0-hw,-150,hw*2,300);g.restore();
  // đồng tử và bóng phản xạ
  const pr=PR*(c.pup||1),rel=sweep-(ex*nx+ey*ny)/PR,pu=pr/PR;
  g.save();g.translate(ex,-ey);g.beginPath();g.arc(0,0,pr,0,z);g.clip();g.fillStyle='#120404';g.fillRect(-pr,-pr,pr*2,pr*2);
  const enter=Math.max(0,Math.min(1,(pu+0.4-Math.abs(rel))/0.25)),dim=c.dim||1;
  const band=(r,amp)=>{const mag=Math.max(r.mag,0.02),half=Math.max(B/mag,0.14),t0=K*rel/mag,br=amp*dim*enter*(0.35+0.65/(1+0.16*mag*mag));
    g.save();g.rotate(-Math.atan2(r.qy,r.qx));const h=g.createLinearGradient(-pr,0,pr,0);
    for(let i=0;i<=40;i++){const u=(i/20-1)*pu,x=(u-t0)/half,v=br*Math.exp(-Math.abs(x*x*x));h.addColorStop(i/40,`rgba(255,${Math.round(120+90*v)},${Math.round(50+70*v)},${v.toFixed(3)})`)}
    g.globalCompositeOperation='lighter';g.fillStyle=h;g.fillRect(-pr,-pr,pr*2,pr*2);g.restore()};
  if(c.sci){band(reflex(c.eye,lens,cm,beam,1.1),0.75);band(reflex(c.eye,lens,cm,beam,-1.1),0.75)}
  else band(reflex(c.eye,lens,cm,beam,add),1);
  g.restore();
  g.strokeStyle='rgba(0,0,0,.6)';g.lineWidth=1.5;g.beginPath();g.arc(ex,-ey,pr,0,z);g.stroke();
  g.restore();
  // mốc hướng vệt sáng trên vòng
  g.fillStyle='#ffd58a';[beam,beam+180].forEach(a=>{g.beginPath();g.arc(Math.cos(a*RAD)*146,-Math.sin(a*RAD)*146,5,0,z);g.fill()});
  g.restore();
}

/* ===== Màn mô phỏng =====
   opt: {c: ca, title, desc, hint: hiện gợi ý trực tiếp, onDone(kết quả), next:{label,go}, back} */
function simulator(el,opt){
  const c=opt.c,st={beam:90,sweep:0,cm:opt.cm||67,s:0,cy:0,ax:180,auto:false,rec:[],hint:!!opt.hint,sent:false};
  const lens=()=>({s:st.s,c:st.cy,a:st.ax});
  const sel=(id,from,to,step,fmt,cur)=>{let h='';for(let v=from;v<=to+1e-9;v+=step)h+=`<option value="${v}"${v===cur?' selected':''}>${fmt(v)}</option>`;return `<select id="${id}">${h}</select>`};
  el.innerHTML=`<div class="sb-row" style="margin-bottom:10px"><button type="button" class="btn sm" data-x="back">← Quay lại</button><div style="flex:1;min-width:160px"><b>${opt.title}</b>${opt.desc?`<div class="small muted">${opt.desc}</div>`:''}</div></div>
  <div class="sb-sim"><div><canvas class="sb-cv" width="720" height="720" role="img" aria-label="Mắt mô phỏng, kéo để lia vệt sáng"></canvas>
    <div class="sb-row" style="justify-content:center;margin-top:8px"><span class="small muted">Kéo trong mắt để lia, kéo trên vòng số để xoay</span><button type="button" class="btn sm" data-x="auto" aria-pressed="false">Tự lia</button></div>
    <div data-o="hint"></div></div>
  <div>
    <div class="sb-lb" style="margin-top:0">Khoảng cách làm việc</div><div class="chips">${WD.map(([v])=>`<button type="button" class="chip" data-wd="${v}">${v} cm</button>`).join('')}</div>
    <div class="sb-lb">Hướng vệt sáng: <span class="num" data-o="beam" style="color:var(--fg)"></span></div>
    <input type="range" min="1" max="180" step="1" data-x="beam" aria-label="Hướng vệt sáng">
    <div class="sb-row"><button type="button" class="btn" data-tb="-5">−5°</button><button type="button" class="btn" data-tb="-1">−1°</button><button type="button" class="btn" data-tb="1">+1°</button><button type="button" class="btn" data-tb="5">+5°</button><button type="button" class="btn" data-tb="90">Xoay 90°</button></div>
    <div class="sb-lb">Kính cầu đặt trước mắt</div>
    <div class="sb-row sb-lens"><button type="button" class="btn" data-ts="-1">−1.00</button><button type="button" class="btn" data-ts="-0.25">−0.25</button><span class="sb-val num" data-o="s"></span><button type="button" class="btn" data-ts="0.25">+0.25</button><button type="button" class="btn" data-ts="1">+1.00</button></div>
    <details style="margin-top:8px"><summary class="small" style="cursor:pointer;font-weight:600">Thêm kính trụ âm (không bắt buộc)</summary>
      <div class="sb-row" style="margin-top:6px"><button type="button" class="btn" data-tc="-0.25" aria-label="Tăng độ trụ âm">−0.25</button><span class="sb-val num" data-o="c"></span><button type="button" class="btn" data-tc="0.25" aria-label="Giảm độ trụ âm">+0.25</button></div>
      <div class="sb-lb">Trục kính trụ</div><div class="sb-row sb-lens"><button type="button" class="btn" data-ta="-5">−5</button><button type="button" class="btn" data-ta="-1">−1</button><span class="sb-val num" data-o="a"></span><button type="button" class="btn" data-ta="1">+1</button><button type="button" class="btn" data-ta="5">+5</button></div></details>
    <button type="button" class="btn" data-x="rec" style="width:100%;margin-top:12px;white-space:normal"></button>
    <div data-o="rec"></div></div></div>
  <div class="card" style="margin-top:14px;padding:12px"><b>Kết quả của anh/chị</b><div class="small muted" style="margin-bottom:8px">Ghi độ thật của mắt, đã trừ khoảng cách làm việc.</div>
    <div class="grid3" style="gap:8px"><label class="f">SPH${sel('sb_s',-10,10,0.25,fx,0)}</label><label class="f">CYL${sel('sb_c',-5,5,0.25,fx,0)}</label><label class="f">Trục<input id="sb_a" type="text" inputmode="numeric" maxlength="3" placeholder="1 đến 180"></label></div>
    <label style="display:flex;gap:8px;align-items:flex-start;margin-top:10px;cursor:pointer"><input type="checkbox" id="sb_u" style="width:18px;height:18px;flex:none;margin-top:1px"><span>Bóng không đáng tin, ghi <b>không chắc</b> và cần kiểm tra lại</span></label>
    <div class="sb-row" style="margin-top:10px"><button type="button" class="btn pri" data-x="send">Nộp kết quả</button>${opt.hint?'<button type="button" class="btn" data-x="show">Xem đáp án</button>':''}</div>
    <div data-o="res" aria-live="polite"></div></div>`;
  const $1=s=>el.querySelector(s),O=k=>$1(`[data-o="${k}"]`),X=k=>$1(`[data-x="${k}"]`);
  const cv=$1('canvas'),g=cv.getContext('2d');g.scale(2,2);
  const hintHtml=()=>{if(!st.hint)return '';const m=perp(st.beam),r=reflex(c.eye,lens(),st.cm,st.beam,0),k=readReflex(r);
    const far=r.mag>2?'Bóng chậm và hẹp: còn xa, đổi kính bước 1.00.':'Bóng nhanh và rộng: đã gần, đổi kính bước 0.25.';
    return `<div class="sb-box small"><b>${{trung:`Kinh tuyến ${m}: trung hòa`,lech:'Vệt phản xạ lệch so với vệt sáng',thuan:`Kinh tuyến ${m}: thuận chuyển`,nghich:`Kinh tuyến ${m}: nghịch chuyển`}[k]}</b><br>${{trung:'Đồng tử sáng đều rồi tắt. Bấm ghi độ, sau đó xoay 90° để xem hướng còn lại.',lech:'Chưa đúng kinh tuyến chính. Xoay vệt sáng đến khi hai vệt thẳng hàng.',thuan:'Thêm kính cộng. '+far,nghich:'Thêm kính trừ. '+far}[k]}</div>`};
  const paint=()=>{
    el.querySelectorAll('[data-wd]').forEach(b=>b.classList.toggle('on',+b.dataset.wd===st.cm));
    O('beam').textContent=`${st.beam}° (đang xem kinh tuyến ${perp(st.beam)})`;X('beam').value=st.beam;
    O('s').textContent=fx(st.s);O('c').textContent=fx(st.cy);O('a').textContent=st.ax+'°';
    X('rec').textContent=`Ghi: kinh tuyến ${perp(st.beam)} trung hòa ở ${fx(powAt(lens(),perp(st.beam)))}`;
    O('rec').innerHTML=st.rec.length?`<table class="num" style="margin-top:8px"><thead><tr><th>Kinh tuyến</th><th>Kính trung hòa</th><th>Soi ở</th></tr></thead><tbody>${st.rec.map(r=>`<tr><td>${r.m}</td><td><b>${fx(r.v)}</b></td><td>${r.cm} cm</td></tr>`).join('')}</tbody></table>${st.rec.some(r=>r.cm!==st.rec[0].cm)?'<div class="small" style="color:var(--warn)">Hai lần ghi ở hai khoảng cách khác nhau, nhớ trừ đúng phần bù của từng lần.</div>':''}`:'';
    O('hint').innerHTML=hintHtml()};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  el.querySelectorAll('[data-wd]').forEach(b=>b.onclick=()=>{st.cm=+b.dataset.wd;paint()});
  el.querySelectorAll('[data-tb]').forEach(b=>b.onclick=()=>{st.beam=norm180(st.beam+ +b.dataset.tb);paint()});
  el.querySelectorAll('[data-ts]').forEach(b=>b.onclick=()=>{st.s=clamp(st.s+ +b.dataset.ts,-12,12);paint()});
  el.querySelectorAll('[data-tc]').forEach(b=>b.onclick=()=>{st.cy=clamp(st.cy+ +b.dataset.tc,-5,0);paint()});
  el.querySelectorAll('[data-ta]').forEach(b=>b.onclick=()=>{st.ax=norm180(st.ax+ +b.dataset.ta);paint()});
  X('beam').oninput=e=>{st.beam=+e.target.value;paint()};
  const setAuto=v=>{st.auto=v;X('auto').textContent=v?'Dừng lia':'Tự lia';X('auto').setAttribute('aria-pressed',v)};
  X('auto').onclick=()=>setAuto(!st.auto);
  X('rec').onclick=()=>{const m=perp(st.beam);st.rec=st.rec.filter(r=>r.m!==m);st.rec.push({m,v:powAt(lens(),m),cm:st.cm});if(st.rec.length>2)st.rec.shift();paint()};
  const move=e=>{const b=cv.getBoundingClientRect(),x=(e.clientX-b.left)/b.width*360-180,y=180-(e.clientY-b.top)/b.height*360,t=(st.beam+90)*RAD;st.sweep=clamp((x*Math.cos(t)+y*Math.sin(t))/PR,-2.2,2.2)};
  // kéo trong mắt: lia vệt sáng; kéo trên vòng chia độ: xoay vệt sáng
  const pol=e=>{const b=cv.getBoundingClientRect(),x=(e.clientX-b.left)/b.width*360-180,y=180-(e.clientY-b.top)/b.height*360;return {r:Math.hypot(x,y),a:Math.atan2(y,x)/RAD}};
  const turn=e=>{st.beam=norm180(Math.round(pol(e).a));paint()};
  cv.onpointerdown=e=>{try{cv.setPointerCapture(e.pointerId)}catch(_){}st.drag=pol(e).r>128?'turn':'move';if(st.drag==='turn')turn(e);else{setAuto(false);move(e)}};
  cv.onpointermove=e=>{if(st.drag==='turn')turn(e);else if(st.drag)move(e)};cv.onpointerup=cv.onpointercancel=()=>{st.drag=''};
  const solution=()=>{const t=minusForm(c.eye),w=wdD(st.cm),ms=t.c?[t.a,perp(t.a)]:null;
    return `<div class="small" style="margin-top:8px"><b>Cách tính ở ${st.cm} cm (trừ ${w.toFixed(2)})</b>${ms?ms.map(m=>`<div class="num">Kinh tuyến ${m}: trung hòa ${fx(powAt(t,m)+w)}, trừ ${w.toFixed(2)} còn ${fx(powAt(t,m))}</div>`).join(''):`<div class="num">Mọi hướng trung hòa ${fx(t.s+w)}, trừ ${w.toFixed(2)} còn ${fx(t.s)}</div>`}</div>`};
  const finish=ok=>{st.sent=true;X('send').disabled=true;if(X('show'))X('show').disabled=true;
    if(opt.next){const b=document.createElement('button');b.type='button';b.className='btn pri';b.style.marginTop='10px';b.textContent=opt.next.label;b.onclick=opt.next.go;O('res').appendChild(b)}
    else if(!ok){const b=document.createElement('button');b.type='button';b.className='btn';b.style.marginTop='10px';b.textContent='Làm lại ca này';b.onclick=()=>simulator(el,opt);O('res').appendChild(b)}
    O('res').scrollIntoView({block:'nearest'})};
  X('send').onclick=()=>{if(st.sent)return;const ans={s:+$1('#sb_s').value,c:+$1('#sb_c').value,a:+$1('#sb_a').value},un=$1('#sb_u').checked;
    if(!un&&ans.c&&!(Number.isInteger(ans.a)&&ans.a>=1&&ans.a<=180)){O('res').innerHTML='<div class="sb-box un small">Có CYL thì cần nhập trục, số nguyên từ 1 đến 180.</div>';return}
    const r=grade(c.eye,ans,st.cm),u=!!c.unsure,ok=u?un:(!un&&r.ok);
    let h;
    if(u)h=`<div class="sb-box ${ok?'ok':'no'}"><b>${ok?'Đúng: ca này phải ghi không chắc':'Ca này cần ghi "không chắc"'}</b><div class="small">${c.why}</div><div class="small" style="margin-top:6px">Độ đặt sẵn của ca để tham khảo: <b class="num">${rxTxt(r.truth)}</b></div></div>`;
    else if(un)h=`<div class="sb-box no"><b>Bóng của ca này đọc được</b><div class="small">Đáp án: <b class="num">${rxTxt(r.truth)}</b></div>${solution()}</div>`;
    else h=`<div class="sb-box ${ok?'ok':'no'}"><b>${ok?'Đạt':'Chưa đạt'}</b><div class="small num">Anh/chị ghi ${rxTxt(r.ans)} · Đáp án <b>${rxTxt(r.truth)}</b></div>${r.tips.length?`<ul class="small" style="margin-top:6px">${r.tips.map(x=>`<li>${x}</li>`).join('')}</ul>`:''}${solution()}<div class="small muted" style="margin-top:6px">Đạt khi SPH và CYL lệch không quá 0.25${r.truth.c?`, trục lệch không quá ${r.tol}°`:''}.</div></div>`;
    O('res').innerHTML=h;opt.onDone&&opt.onDone(ok);
    el.dispatchEvent(new CustomEvent('soibong:nop',{bubbles:true,detail:{title:opt.title,ok,ans:un?'Không chắc':rxTxt(ans),truth:u?'Không chắc':rxTxt(r.truth)}}));
    finish(ok)};
  if(X('show'))X('show').onclick=()=>{O('res').innerHTML=`<div class="sb-box"><b>Đáp án: <span class="num">${rxTxt(minusForm(c.eye))}</span></b>${solution()}</div>`;finish(false)};
  X('back').onclick=opt.back;
  paint();
  let t0=null;const loop=ts=>{if(!cv.isConnected)return;if(t0==null)t0=ts;const time=(ts-t0)/1000;if(st.auto)st.sweep=1.5*Math.sin(time*1.7);
    drawEye(g,{c,beam:st.beam,sweep:st.sweep,cm:st.cm,lens:lens(),time});requestAnimationFrame(loop)};requestAnimationFrame(loop);
}

/* ===== Khung mục ===== */
/* opt.who: mã người học trên trang web, để mỗi người có tiến độ riêng. Mỗi ca nộp phát sự kiện 'soibong:nop' lên root. */
function mount(root,opt){
  WHO=(opt&&opt.who)||'';
  if(!document.getElementById('sbCss')){const s=document.createElement('style');s.id='sbCss';s.textContent=CSS;document.head.appendChild(s)}
  root.innerHTML=`<div class="sb"><div class="sb-tabs" role="tablist">${[['ly','Lý thuyết'],['tap','Tập soi'],['ca','Luyện ca'],['kt','Kiểm tra']].map(([k,l])=>`<button type="button" role="tab" data-tab="${k}">${l}</button>`).join('')}</div><div data-body></div>
    <p class="small muted" style="margin-top:14px">Mô phỏng dùng để học, không thay cho soi trên mắt thật. Tiến độ lưu trên máy này.</p></div>`;
  const body=root.querySelector('[data-body]'),P=load();
  /* trong phần mềm: cuộn hộp thoại lên đầu; trên trang web: cuộn về đầu công cụ nếu đã trôi qua */
  const top=()=>{const ov=root.closest('.ov');if(ov)ov.scrollTop=0;else if(root.getBoundingClientRect().top<0)root.scrollIntoView()};
  const T={ly:lessons,tap:free,ca:cases,kt:test};
  const go=k=>{root.querySelectorAll('[data-tab]').forEach(b=>{const on=b.dataset.tab===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',on)});T[k]();top()};
  root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>go(b.dataset.tab));
  const no=(i,ok)=>`<span class="sb-no${ok?' ok':''}">${ok?'✓':i}</span>`;

  function lessons(){const n=LESSONS.filter((_,i)=>P.les[i]).length;
    body.innerHTML=`<div class="small muted" style="margin-bottom:8px">${LESSONS.length} bài ngắn, mỗi bài có một câu hỏi. Đã xong ${n}/${LESSONS.length}.</div><div class="sb-list">${LESSONS.map((l,i)=>`<button type="button" class="sb-item" data-l="${i}">${no(i+1,P.les[i])}<span class="t"><b>${l.t}</b></span><span class="muted">›</span></button>`).join('')}</div>`;
    body.querySelectorAll('[data-l]').forEach(b=>b.onclick=()=>lesson(+b.dataset.l))}
  function lesson(i){const l=LESSONS[i];
    body.innerHTML=`<button type="button" class="btn sm" data-b>← Danh sách bài</button><h2 style="margin:12px 0 8px">Bài ${i+1}. ${l.t}</h2><div style="line-height:1.6">${l.h}</div>
      ${l.demo?`<button type="button" class="btn" data-d style="white-space:normal">${l.dl} trên mô phỏng</button>`:''}
      <div class="card" style="margin-top:14px;padding:12px"><b>${l.q}</b>${l.o.map((o,k)=>`<button type="button" class="sb-opt" data-o1="${k}">${o}</button>`).join('')}<div data-w aria-live="polite"></div></div>
      <div class="sb-row" style="margin-top:12px;justify-content:flex-end">${i<LESSONS.length-1?'<button type="button" class="btn pri" data-n>Bài tiếp theo</button>':'<button type="button" class="btn pri" data-p>Sang luyện ca</button>'}</div>`;
    const q=s=>body.querySelector(s);q('[data-b]').onclick=()=>{lessons();top()};
    if(q('[data-n]'))q('[data-n]').onclick=()=>lesson(i+1);if(q('[data-p]'))q('[data-p]').onclick=()=>go('ca');
    if(l.demo)q('[data-d]').onclick=()=>{simulator(body,{c:{eye:l.demo},title:l.dl,desc:`Bài ${i+1}`,hint:true,back:()=>lesson(i)});top()};
    body.querySelectorAll('[data-o1]').forEach(b=>b.onclick=()=>{const ok=+b.dataset.o1===l.a;body.querySelectorAll('.sb-opt').forEach(x=>x.classList.remove('ok','no'));b.classList.add(ok?'ok':'no');
      q('[data-w]').innerHTML=`<div class="small" style="margin-top:8px">${ok?'<b>Đúng.</b> '+l.w:'<b>Chưa đúng,</b> chọn lại nhé.'}</div>`;if(ok){P.les[i]=1;save(P)}});
    top()}

  function free(){
    body.innerHTML=`<div class="small muted" style="margin-bottom:8px">Ca ngẫu nhiên có gợi ý trực tiếp khi lia vệt sáng. Chọn mức:</div><div class="sb-list">${LV.map(([k,l,d],i)=>`<button type="button" class="sb-item" data-lv="${k}">${no(i+1)}<span class="t"><b>${l}</b><span class="small muted" style="display:block">${d}</span></span><span class="muted">›</span></button>`).join('')}</div>`;
    const run=k=>{const l=LV.find(x=>x[0]===k);simulator(body,{c:randCase(k),title:`Ca ngẫu nhiên: ${l[1]}`,desc:l[2],hint:true,back:()=>{free();top()},next:{label:'Ca khác',go:()=>run(k)}});top()};
    body.querySelectorAll('[data-lv]').forEach(b=>b.onclick=()=>run(b.dataset.lv))}

  function cases(){const all=BASIC.concat(ADV),n=all.filter(c=>P.done[c.id]).length;
    const list=(a,off)=>`<div class="sb-list">${a.map((c,i)=>`<button type="button" class="sb-item" data-c="${c.id}">${no(i+1+off,P.done[c.id])}<span class="t"><b>${c.t}</b><span class="small muted" style="display:block">${c.d}</span></span><span class="muted">›</span></button>`).join('')}</div>`;
    body.innerHTML=`<div class="small muted" style="margin-bottom:8px">Không có gợi ý, nộp xong mới xem đáp án. Đã đạt ${n}/${all.length} ca.</div><h2>Ca cơ bản</h2>${list(BASIC,0)}<h2 style="margin-top:16px">Ca nâng cao</h2><div class="small muted" style="margin-bottom:8px">Có ca bóng không đáng tin. Khi đó ghi "không chắc", đừng đoán số.</div>${list(ADV,BASIC.length)}`;
    const run=i=>{const c=all[i];simulator(body,{c,title:`Ca ${i+1}. ${c.t}`,desc:c.d,back:()=>{cases();top()},onDone:ok=>{if(ok){P.done[c.id]=1;save(P)}},next:i<all.length-1?{label:'Ca tiếp theo',go:()=>run(i+1)}:{label:'Về danh sách ca',go:()=>{cases();top()}}});top()};
    body.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>run(all.findIndex(c=>c.id===b.dataset.c)))}

  function test(){
    body.innerHTML=`<h2>Kiểm tra 5 ca</h2><ul><li>2 ca chỉ có độ cầu, 1 ca loạn trục thẳng, 1 ca loạn trục xiên, 1 ca khó.</li><li>Không có gợi ý, mỗi ca nộp một lần.</li><li>Đạt từ 4/5 ca.</li></ul>${P.best!=null?`<div class="sb-box">Điểm cao nhất trên máy này: <b class="num">${P.best}/5</b></div>`:''}<button type="button" class="btn pri" data-s style="margin-top:12px">Bắt đầu</button>`;
    body.querySelector('[data-s]').onclick=()=>{
      const obl=randCase('kho');obl.pup=1;if(obl.eye.a%90===0)obl.eye.a=35;
      const cs=[randCase('de'),randCase('de'),randCase('vua'),obl,pick(ADV.slice(1))],rs=[];
      const run=i=>{simulator(body,{c:cs[i],title:`Ca ${i+1}/5`,desc:cs[i].d||'',back:()=>{test();top()},onDone:ok=>{rs[i]=ok},next:{label:i<4?'Ca tiếp theo':'Xem điểm',go:()=>i<4?run(i+1):end()}});top()};
      const end=()=>{const n=rs.filter(Boolean).length;if(P.best==null||n>P.best){P.best=n;save(P)}
        body.innerHTML=`<div class="sb-box ${n>=4?'ok':'un'}"><h2 style="margin:0 0 4px">${n>=4?'Đạt':'Chưa đạt'}: ${n}/5 ca</h2><div class="small">${n>=4?'Có thể chuyển sang soi trên mắt thật có người hướng dẫn.':'Xem lại bài lý thuyết và tập thêm các ca chưa đạt.'}</div></div><table style="margin-top:12px"><thead><tr><th>Ca</th><th>Độ của mắt</th><th>Kết quả</th></tr></thead><tbody>${cs.map((c,i)=>`<tr><td>${i+1}${c.t?'. '+c.t:''}</td><td class="num">${rxTxt(minusForm(c.eye))}</td><td><span class="pill ${rs[i]?'good':'bad'}">${rs[i]?'Đạt':'Chưa đạt'}</span></td></tr>`).join('')}</tbody></table><button type="button" class="btn pri" data-r>Làm bài mới</button>`;
        body.querySelector('[data-r]').onclick=()=>{test();top()};top()};
      run(0)}}
  go('ly');
}
/* Tiến độ hiện tại, dạng chữ để gửi kèm kết quả */
const progress=()=>{const p=load(),all=BASIC.concat(ADV);return {lessons:`${LESSONS.filter((_,i)=>p.les[i]).length}/${LESSONS.length}`,passed:`${all.filter(c=>p.done[c.id]).length}/${all.length}`,test:p.best==null?'Chưa làm':`${p.best}/5`}};
const API={mount,progress,_t:{reflex,readReflex,grade,minusForm,powAt,randCase,BASIC,ADV,LESSONS,wdD}};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else window.SoiBong=API;
})();
