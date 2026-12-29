/*
 * CUMIE Darat spoken and shown navigation phrases in the 7 CUMIE app languages (2.9.0):
 * id, en, ms, tl, vi, th, zh. The language is the one chosen in the CUMIE app (meiko:v1:settings.lang).
 * Steps carry a language-free code (geo.js: step.code, step.name, step.exit); Indonesian keeps the original step text.
 * Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.lang = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var LOCALE = { id: 'id-ID', en: 'en-GB', ms: 'ms-MY', tl: 'fil-PH', vi: 'vi-VN', th: 'th-TH', zh: 'zh-CN' };
  var REPORT_TYPES = ['accident', 'police', 'jam', 'flood', 'closed', 'works', 'hazard'];
  var L = {
    id: {
      on: ' ke {r}', along: ' di {r}', ord: ['pertama', 'kedua', 'ketiga', 'keempat', 'kelima', 'keenam'],
      steps: { depart: 'Mulai{along}', arrive: 'Tiba di tujuan', arriveR: 'Tujuan ada di sebelah kanan', arriveL: 'Tujuan ada di sebelah kiri', straight: 'Lurus terus{along}',
        slightR: 'Serong kanan{on}', right: 'Belok kanan{on}', sharpR: 'Belok tajam ke kanan{on}', uturn: 'Putar balik{on}', sharpL: 'Belok tajam ke kiri{on}', left: 'Belok kiri{on}', slightL: 'Serong kiri{on}',
        ramp: 'Masuk jalur{on}', rampR: 'Ambil jalur kanan{on}', rampL: 'Ambil jalur kiri{on}', exitR: 'Keluar di kanan{on}', exitL: 'Keluar di kiri{on}', offRamp: 'Keluar{on}',
        keepR: 'Tetap di kanan{on}', keepL: 'Tetap di kiri{on}', merge: 'Bergabung{on}', roundabout: 'Masuk bundaran dan ambil keluar {n}{on}', roundabout0: 'Masuk bundaran{on}',
        exitRoundabout: 'Keluar bundaran{on}', ferry: 'Naik kapal ferry{on}', ferryOff: 'Turun dari kapal ferry{on}', stop: 'Tempat singgah: {r}', ship: '⛴️ Naik kapal: {r}', cont: 'Lanjutkan{on}' },
      inD: 'Dalam {d}, {i}', then: '{a}, lalu {b}', follow: 'Ikuti jalan ini sejauh {d}', start: 'Memulai navigasi ke {name}.', follow2: 'Ikuti rute yang ditampilkan.',
      noNet: 'Tidak ada sinyal. Kembali ke rute di peta', reroute: 'Menghitung ulang rute', arrived: 'Anda sudah tiba di tujuan', voiceOn: 'Suara navigasi menyala', m: 'meter', km: 'kilometer', dec: ',', sp: ' ',
      types: { accident: 'kecelakaan', police: 'pemeriksaan polisi', jam: 'kemacetan', flood: 'banjir', closed: 'jalan ditutup', works: 'perbaikan jalan', hazard: 'bahaya di jalan' },
      stopArrived: 'Tiba di tempat singgah. Navigasi lanjut ke tujuan', rain: 'Perkiraan hujan sekitar {d} lagi',
      rptAhead: 'Hati-hati, ada {t} dilaporkan {d} di depan', rptThanks: 'Terima kasih, laporan terkirim', rptStill: 'Apakah {t} masih ada?', closedReroute: 'Jalan ditutup di depan. Mencari rute lain'
    },
    en: {
      on: ' onto {r}', along: ' on {r}', ord: ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'],
      steps: { depart: 'Head out{along}', arrive: 'You have arrived', arriveR: 'Your destination is on the right', arriveL: 'Your destination is on the left', straight: 'Continue straight{along}',
        slightR: 'Bear right{on}', right: 'Turn right{on}', sharpR: 'Turn sharp right{on}', uturn: 'Make a U-turn{on}', sharpL: 'Turn sharp left{on}', left: 'Turn left{on}', slightL: 'Bear left{on}',
        ramp: 'Take the ramp{on}', rampR: 'Take the ramp on the right{on}', rampL: 'Take the ramp on the left{on}', exitR: 'Take the exit on the right{on}', exitL: 'Take the exit on the left{on}', offRamp: 'Take the exit{on}',
        keepR: 'Keep right{on}', keepL: 'Keep left{on}', merge: 'Merge{on}', roundabout: 'At the roundabout, take the {n} exit{on}', roundabout0: 'Enter the roundabout{on}',
        exitRoundabout: 'Exit the roundabout{on}', ferry: 'Board the ferry{on}', ferryOff: 'Leave the ferry{on}', stop: 'Your stop: {r}', ship: '⛴️ Take a ship: {r}', cont: 'Continue{on}' },
      inD: 'In {d}, {i}', then: '{a}, then {b}', follow: 'Continue on this road for {d}', start: 'Starting navigation to {name}.', follow2: 'Follow the route shown.',
      noNet: 'No signal. Go back to the route on the map', reroute: 'Recalculating the route', arrived: 'You have arrived at your destination', voiceOn: 'Voice guidance on', m: 'metres', km: 'kilometres', dec: '.', sp: ' ',
      types: { accident: 'an accident', police: 'a police check', jam: 'a traffic jam', flood: 'flooding', closed: 'a road closure', works: 'roadworks', hazard: 'a road hazard' },
      stopArrived: 'You have reached your stop. Navigation continues to your destination', rain: 'Rain expected in about {d}',
      rptAhead: 'Caution, {t} reported {d} ahead', rptThanks: 'Thank you, your report was sent', rptStill: 'Is {t} still there?', closedReroute: 'Road closed ahead. Finding another route'
    },
    ms: {
      on: ' ke {r}', along: ' di {r}', ord: ['pertama', 'kedua', 'ketiga', 'keempat', 'kelima', 'keenam'],
      steps: { depart: 'Mulakan perjalanan{along}', arrive: 'Anda telah tiba', arriveR: 'Destinasi anda di sebelah kanan', arriveL: 'Destinasi anda di sebelah kiri', straight: 'Terus lurus{along}',
        slightR: 'Condong ke kanan{on}', right: 'Belok kanan{on}', sharpR: 'Belok tajam ke kanan{on}', uturn: 'Buat pusingan U{on}', sharpL: 'Belok tajam ke kiri{on}', left: 'Belok kiri{on}', slightL: 'Condong ke kiri{on}',
        ramp: 'Ambil susur{on}', rampR: 'Ambil susur di sebelah kanan{on}', rampL: 'Ambil susur di sebelah kiri{on}', exitR: 'Ambil jalan keluar di sebelah kanan{on}', exitL: 'Ambil jalan keluar di sebelah kiri{on}', offRamp: 'Ambil jalan keluar{on}',
        keepR: 'Kekal di sebelah kanan{on}', keepL: 'Kekal di sebelah kiri{on}', merge: 'Bergabung{on}', roundabout: 'Masuk bulatan dan ambil jalan keluar {n}{on}', roundabout0: 'Masuk bulatan{on}',
        exitRoundabout: 'Keluar dari bulatan{on}', ferry: 'Naik feri{on}', ferryOff: 'Turun dari feri{on}', stop: 'Tempat singgah: {r}', ship: '⛴️ Naik kapal: {r}', cont: 'Teruskan{on}' },
      inD: 'Dalam {d}, {i}', then: '{a}, kemudian {b}', follow: 'Ikut jalan ini sejauh {d}', start: 'Memulakan navigasi ke {name}.', follow2: 'Ikut laluan yang ditunjukkan.',
      noNet: 'Tiada isyarat. Kembali ke laluan di peta', reroute: 'Mengira semula laluan', arrived: 'Anda telah tiba di destinasi', voiceOn: 'Suara navigasi dihidupkan', m: 'meter', km: 'kilometer', dec: '.', sp: ' ',
      types: { accident: 'kemalangan', police: 'sekatan polis', jam: 'kesesakan lalu lintas', flood: 'banjir', closed: 'jalan ditutup', works: 'kerja-kerja jalan', hazard: 'bahaya di jalan' },
      stopArrived: 'Tiba di tempat singgah. Navigasi diteruskan ke destinasi', rain: 'Hujan dijangka kira-kira {d} lagi',
      rptAhead: 'Berhati-hati, {t} dilaporkan {d} di hadapan', rptThanks: 'Terima kasih, laporan telah dihantar', rptStill: 'Adakah {t} masih ada?', closedReroute: 'Jalan ditutup di hadapan. Mencari laluan lain'
    },
    tl: {
      on: ' papunta sa {r}', along: ' sa {r}', ord: ['1', '2', '3', '4', '5', '6'],
      steps: { depart: 'Magsimula{along}', arrive: 'Nakarating ka na', arriveR: 'Ang iyong destinasyon ay nasa kanan', arriveL: 'Ang iyong destinasyon ay nasa kaliwa', straight: 'Dumiretso{along}',
        slightR: 'Bahagyang kumanan{on}', right: 'Kumanan{on}', sharpR: 'Kumanan nang matalim{on}', uturn: 'Mag-U-turn{on}', sharpL: 'Kumaliwa nang matalim{on}', left: 'Kumaliwa{on}', slightL: 'Bahagyang kumaliwa{on}',
        ramp: 'Pumasok sa rampa{on}', rampR: 'Pumasok sa rampa sa kanan{on}', rampL: 'Pumasok sa rampa sa kaliwa{on}', exitR: 'Lumabas sa exit sa kanan{on}', exitL: 'Lumabas sa exit sa kaliwa{on}', offRamp: 'Lumabas sa exit{on}',
        keepR: 'Manatili sa kanan{on}', keepL: 'Manatili sa kaliwa{on}', merge: 'Sumama sa daloy ng trapiko{on}', roundabout: 'Pumasok sa rotonda at kunin ang labasan bilang {n}{on}', roundabout0: 'Pumasok sa rotonda{on}',
        exitRoundabout: 'Lumabas sa rotonda{on}', ferry: 'Sumakay sa ferry{on}', ferryOff: 'Bumaba sa ferry{on}', stop: 'Hintuan: {r}', ship: '⛴️ Sumakay ng barko: {r}', cont: 'Magpatuloy{on}' },
      inD: 'Pagkalipas ng {d}, {i}', then: '{a}, pagkatapos ay {b}', follow: 'Sundan ang daang ito nang {d}', start: 'Sinisimulan ang nabigasyon papunta sa {name}.', follow2: 'Sundan ang ipinapakitang ruta.',
      noNet: 'Walang signal. Bumalik sa ruta sa mapa', reroute: 'Kinakalkula muli ang ruta', arrived: 'Nakarating ka na sa iyong destinasyon', voiceOn: 'Naka-on ang boses ng nabigasyon', m: 'metro', km: 'kilometro', dec: '.', sp: ' ',
      types: { accident: 'aksidente', police: 'checkpoint ng pulis', jam: 'trapik', flood: 'baha', closed: 'saradong daan', works: 'ginagawang daan', hazard: 'panganib sa daan' },
      stopArrived: 'Nasa hintuan ka na. Magpapatuloy ang nabigasyon sa destinasyon', rain: 'Inaasahan ang ulan pagkalipas ng mga {d}',
      rptAhead: 'Mag-ingat, may iniulat na {t} {d} sa unahan', rptThanks: 'Salamat, naipadala ang ulat', rptStill: 'Naroon pa ba ang {t}?', closedReroute: 'Sarado ang daan sa unahan. Naghahanap ng ibang ruta'
    },
    vi: {
      on: ' vào {r}', along: ' trên {r}', ord: ['nhất', 'hai', 'ba', 'tư', 'năm', 'sáu'],
      steps: { depart: 'Bắt đầu{along}', arrive: 'Bạn đã đến nơi', arriveR: 'Điểm đến ở bên phải', arriveL: 'Điểm đến ở bên trái', straight: 'Đi thẳng{along}',
        slightR: 'Chếch sang phải{on}', right: 'Rẽ phải{on}', sharpR: 'Rẽ gắt sang phải{on}', uturn: 'Quay đầu{on}', sharpL: 'Rẽ gắt sang trái{on}', left: 'Rẽ trái{on}', slightL: 'Chếch sang trái{on}',
        ramp: 'Đi vào đường nhánh{on}', rampR: 'Đi vào đường nhánh bên phải{on}', rampL: 'Đi vào đường nhánh bên trái{on}', exitR: 'Đi theo lối ra bên phải{on}', exitL: 'Đi theo lối ra bên trái{on}', offRamp: 'Đi theo lối ra{on}',
        keepR: 'Giữ bên phải{on}', keepL: 'Giữ bên trái{on}', merge: 'Nhập làn{on}', roundabout: 'Vào vòng xuyến và đi theo lối ra thứ {n}{on}', roundabout0: 'Vào vòng xuyến{on}',
        exitRoundabout: 'Ra khỏi vòng xuyến{on}', ferry: 'Lên phà{on}', ferryOff: 'Rời phà{on}', stop: 'Điểm dừng: {r}', ship: '⛴️ Đi tàu biển: {r}', cont: 'Tiếp tục{on}' },
      inD: 'Sau {d}, {i}', then: '{a}, sau đó {b}', follow: 'Đi tiếp trên đường này {d}', start: 'Bắt đầu dẫn đường đến {name}.', follow2: 'Hãy đi theo tuyến đường hiển thị.',
      noNet: 'Không có tín hiệu. Hãy quay lại tuyến đường trên bản đồ', reroute: 'Đang tính lại tuyến đường', arrived: 'Bạn đã đến nơi', voiceOn: 'Đã bật giọng dẫn đường', m: 'mét', km: 'ki-lô-mét', dec: ',', sp: ' ',
      types: { accident: 'tai nạn', police: 'chốt kiểm tra của cảnh sát', jam: 'ùn tắc giao thông', flood: 'ngập nước', closed: 'đường bị chặn', works: 'đường đang sửa chữa', hazard: 'nguy hiểm trên đường' },
      stopArrived: 'Bạn đã đến điểm dừng. Tiếp tục dẫn đường đến điểm đến', rain: 'Dự báo có mưa sau khoảng {d}',
      rptAhead: 'Chú ý, có báo cáo {t} cách {d} phía trước', rptThanks: 'Cảm ơn, báo cáo đã được gửi', rptStill: 'Vẫn còn {t} không?', closedReroute: 'Đường phía trước bị chặn. Đang tìm tuyến khác'
    },
    th: {
      on: ' เข้าสู่ {r}', along: ' บน {r}', ord: ['1', '2', '3', '4', '5', '6'],
      steps: { depart: 'เริ่มต้น{along}', arrive: 'ถึงที่หมายแล้ว', arriveR: 'จุดหมายอยู่ทางขวา', arriveL: 'จุดหมายอยู่ทางซ้าย', straight: 'ตรงไป{along}',
        slightR: 'เบี่ยงขวา{on}', right: 'เลี้ยวขวา{on}', sharpR: 'เลี้ยวขวาหักศอก{on}', uturn: 'กลับรถ{on}', sharpL: 'เลี้ยวซ้ายหักศอก{on}', left: 'เลี้ยวซ้าย{on}', slightL: 'เบี่ยงซ้าย{on}',
        ramp: 'ขึ้นทางลาด{on}', rampR: 'ขึ้นทางลาดด้านขวา{on}', rampL: 'ขึ้นทางลาดด้านซ้าย{on}', exitR: 'ออกทางออกด้านขวา{on}', exitL: 'ออกทางออกด้านซ้าย{on}', offRamp: 'ออกทางออก{on}',
        keepR: 'ชิดขวา{on}', keepL: 'ชิดซ้าย{on}', merge: 'รวมเลน{on}', roundabout: 'เข้าวงเวียนแล้วออกทางออกที่ {n}{on}', roundabout0: 'เข้าวงเวียน{on}',
        exitRoundabout: 'ออกจากวงเวียน{on}', ferry: 'ขึ้นเรือข้ามฟาก{on}', ferryOff: 'ลงจากเรือข้ามฟาก{on}', stop: 'จุดแวะ: {r}', ship: '⛴️ ขึ้นเรือโดยสาร: {r}', cont: 'ไปต่อ{on}' },
      inD: 'อีก {d} {i}', then: '{a} จากนั้น{b}', follow: 'ไปตามถนนนี้อีก {d}', start: 'เริ่มนำทางไปยัง {name}', follow2: 'ไปตามเส้นทางที่แสดง',
      noNet: 'ไม่มีสัญญาณ กลับไปยังเส้นทางบนแผนที่', reroute: 'กำลังคำนวณเส้นทางใหม่', arrived: 'คุณถึงที่หมายแล้ว', voiceOn: 'เปิดเสียงนำทางแล้ว', m: 'เมตร', km: 'กิโลเมตร', dec: '.', sp: ' ',
      types: { accident: 'อุบัติเหตุ', police: 'ด่านตรวจตำรวจ', jam: 'รถติด', flood: 'น้ำท่วม', closed: 'ถนนปิด', works: 'งานซ่อมถนน', hazard: 'อันตรายบนถนน' },
      stopArrived: 'ถึงจุดแวะแล้ว นำทางต่อไปยังจุดหมาย', rain: 'คาดว่าจะมีฝนในอีกประมาณ {d}',
      rptAhead: 'ระวัง มีรายงาน{t} อีก {d} ข้างหน้า', rptThanks: 'ขอบคุณ ส่งรายงานแล้ว', rptStill: 'ยังมี{t}อยู่หรือไม่', closedReroute: 'ถนนข้างหน้าปิด กำลังหาเส้นทางอื่น'
    },
    zh: {
      on: '进入{r}', along: '，沿{r}行驶', ord: ['1', '2', '3', '4', '5', '6'],
      steps: { depart: '出发{along}', arrive: '您已到达', arriveR: '目的地在右侧', arriveL: '目的地在左侧', straight: '继续直行{along}',
        slightR: '向右前方行驶{on}', right: '右转{on}', sharpR: '向右急转{on}', uturn: '掉头{on}', sharpL: '向左急转{on}', left: '左转{on}', slightL: '向左前方行驶{on}',
        ramp: '驶入匝道{on}', rampR: '驶入右侧匝道{on}', rampL: '驶入左侧匝道{on}', exitR: '从右侧出口驶出{on}', exitL: '从左侧出口驶出{on}', offRamp: '从出口驶出{on}',
        keepR: '靠右行驶{on}', keepL: '靠左行驶{on}', merge: '汇入车流{on}', roundabout: '进入环岛，从第{n}个出口驶出{on}', roundabout0: '进入环岛{on}',
        exitRoundabout: '驶出环岛{on}', ferry: '乘坐渡轮{on}', ferryOff: '下渡轮{on}', stop: '途经点：{r}', ship: '⛴️ 乘船：{r}', cont: '继续行驶{on}' },
      inD: '{d}后，{i}', then: '{a}，然后{b}', follow: '沿当前道路行驶{d}', start: '开始导航前往{name}。', follow2: '请按显示的路线行驶。',
      noNet: '没有信号，请回到地图上的路线', reroute: '正在重新规划路线', arrived: '您已到达目的地', voiceOn: '导航语音已开启', m: '米', km: '公里', dec: '.', sp: '',
      types: { accident: '交通事故', police: '警察检查', jam: '交通拥堵', flood: '积水', closed: '道路封闭', works: '道路施工', hazard: '道路危险' },
      stopArrived: '已到达途经点，继续导航前往目的地', rain: '预计约{d}后有雨',
      rptAhead: '注意，前方{d}处有人报告{t}', rptThanks: '谢谢，报告已发送', rptStill: '{t}还在吗？', closedReroute: '前方道路封闭，正在寻找其他路线'
    }
  };
  function pack(lang) { return L[lang] || L.id; }
  function fill(t, o) { return String(t).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : ''; }); }
  /** Lower-case the first letter (Latin scripts) for "In 300 m, turn left". */
  function lower(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  /** Text of one step in a language. Indonesian keeps the step's own text when it has one. */
  function stepText(lang, step) {
    if (!step) return '';
    if ((lang === 'id' || !L[lang]) && step.text) return step.text;
    var P = pack(lang), code = step.code || 'cont', r = step.name || '';
    if (code === 'roundabout' && !(step.exit > 0)) code = 'roundabout0';
    var t = P.steps[code] || P.steps.cont;
    var n = step.exit > 0 ? (P.ord[step.exit - 1] || String(step.exit)) : '';
    return fill(t, { on: r ? fill(P.on, { r: r }) : '', along: r ? fill(P.along, { r: r }) : '', n: n, r: r }).replace(/^\s+/, '');
  }
  /** "300 metres", "1.5 kilometres", "500米". */
  function distWords(m, lang) {
    var P = pack(lang), v, u;
    if (m < 1000) { var r = m < 200 ? 50 : 100; v = String(Math.max(r, Math.round(m / r) * r)); u = P.m; }
    else if (m < 10000) { v = String(Math.round(m / 500) / 2).replace('.', P.dec); u = P.km; }
    else { v = String(Math.round(m / 1000)); u = P.km; }
    return v + P.sp + u;
  }
  function phrase(lang, key, o) { var P = pack(lang); return fill(P[key] || L.id[key] || '', o || {}); }
  function reportName(lang, type) { var P = pack(lang); return (P.types && P.types[type]) || L.id.types[type] || type; }
  var MODCODE = { uturn: 'uturn', 'sharp right': 'sharpR', right: 'right', 'slight right': 'slightR', straight: 'straight', 'slight left': 'slightL', left: 'left', 'sharp left': 'sharpL' };
  /** Code for one OSRM step. */
  function osrmCode(step) {
    var m = (step && step.maneuver) || {}, mod = m.modifier || '';
    switch (m.type) {
      case 'depart': return 'depart';
      case 'arrive': return mod === 'left' ? 'arriveL' : mod === 'right' ? 'arriveR' : 'arrive';
      case 'roundabout': case 'rotary': case 'roundabout turn': return 'roundabout';
      case 'exit roundabout': case 'exit rotary': return 'exitRoundabout';
      case 'merge': return 'merge';
      case 'on ramp': return 'ramp';
      case 'off ramp': return mod.indexOf('left') >= 0 ? 'exitL' : mod.indexOf('right') >= 0 ? 'exitR' : 'offRamp';
      case 'fork': return mod.indexOf('left') >= 0 ? 'keepL' : mod.indexOf('right') >= 0 ? 'keepR' : 'cont';
      case 'continue': case 'new name': case 'notification': return !mod || mod === 'straight' ? 'straight' : MODCODE[mod] || 'cont';
      default: return MODCODE[mod] || 'cont';
    }
  }
  return { LOCALE: LOCALE, LANGS: Object.keys(L), REPORT_TYPES: REPORT_TYPES, stepText: stepText, distWords: distWords, phrase: phrase, reportName: reportName, lower: lower, osrmCode: osrmCode, has: function (l) { return !!L[l]; } };
});
