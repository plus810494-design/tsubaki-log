// 使い捨て試作：話した文を「日付・作業・時間・kg・人数・機械」に読み取る（ルールのみ・AI不使用）
(function (root) {
  var KAN = { '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };

  function kan2num(s) {
    var total = 0, cur = 0, i, c;
    if (!/[十百]/.test(s)) return +s.split('').map(function (x) { return KAN[x]; }).join('');
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (c === '百') { total += (cur || 1) * 100; cur = 0; }
      else if (c === '十') { total += (cur || 1) * 10; cur = 0; }
      else cur = KAN[c];
    }
    return total + cur;
  }

  function normalize(t) {
    t = t.replace(/[０-９．]/g, function (c) { return c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    t = t.replace(/([〇一二三四五六七八九十百]+)(?=時間|分|キロ|きろ|kg|月|日|人|番|から|の\s*[〇一二三四五六七八九十百\d]|ー|－|-)/g, function (m) { return String(kan2num(m)); });
    return t;
  }

  var TASKS = [
    ['草刈', /草刈|くさかり|草を刈|下草/],
    ['収穫', /収穫|しゅうかく|拾|ひろ|採取|採り/],
    ['片付', /片付|かたづけ|片づけ|残渣|ざんさ|後片/],
    ['選別', /選別|せんべつ|選果/],
    ['計量', /計量|けいりょう|量り|はかり|計り|検量/]
  ];
  var MACHINES = [
    ['草刈機', /草刈機|刈払|刈り払い|草刈り機/], ['ブロア', /ブロア|ブロワ|送風機/], ['収穫機', /収穫機/],
    ['その他', /(?:その他|そのほか|ほか)の?機械|機械は?(?:その他|そのほか|ほか)/]
  ];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function parseDate(t, now) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate()), m;
    if (/おととい|一昨日|おとつい/.test(t)) { d.setDate(d.getDate() - 2); return { v: ymd(d), heard: true }; }
    if (/昨日|きのう/.test(t)) { d.setDate(d.getDate() - 1); return { v: ymd(d), heard: true }; }
    if (/今日|きょう|本日/.test(t)) { return { v: ymd(d), heard: true }; }
    if ((m = t.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/))) {
      var dd = new Date(now.getFullYear(), +m[1] - 1, +m[2]);
      if (dd > now) dd.setFullYear(dd.getFullYear() - 1);
      return { v: ymd(dd), heard: true };
    }
    if ((m = t.match(/(\d{1,2})\s*日/))) {
      var d2 = new Date(now.getFullYear(), now.getMonth(), +m[1]);
      if (d2 > now) {
        // 前月に倒す。前月にその日が無ければ前月末日（JSの繰り上げに頼らない）
        var last = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
        d2 = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(+m[1], last));
      }
      return { v: ymd(d2), heard: true };
    }
    return { v: ymd(d), heard: false };
  }

  function parseMinutes(t) {
    var m, min = null;
    if ((m = t.match(/(\d+(?:\.\d+)?)\s*時間\s*半/))) min = +m[1] * 60 + 30;
    else if ((m = t.match(/(\d+)\s*時間\s*(\d+)\s*分/))) min = +m[1] * 60 + +m[2];
    else if ((m = t.match(/(\d+(?:\.\d+)?)\s*時間/))) min = Math.round(+m[1] * 60);
    else if ((m = t.match(/(\d+)\s*分/))) min = +m[1];
    if (min === null) return null;
    var r = Math.round(min / 15) * 15;
    return r === 0 && min > 0 ? 15 : r;
  }

  // 圃場：「1の5」「11から13」「1-5」「31番」「31番地」を拾い、登録済みグループ（例 "1-5"）に当てる
  var UNIT = '(?!\\d)(?!\\s*(?:時間|分|キロ|kg|人|月|日))';
  var RANGE = new RegExp('(\\d+)' + UNIT + '\\s*番?\\s*(?:-|－|ー|−|の|から|〜|~|～)\\s*(\\d+)' + UNIT + '\\s*番?(?:地)?', 'ig');
  var SINGLE = /(\d+)\s*番(?:地)?/g;

  function expand(s) {
    var p = String(s).split('-'), a = +p[0], b = p.length > 1 ? +p[1] : a, out = [], i;
    if (b < a) { var x = a; a = b; b = x; }
    for (i = a; i <= b; i++) out.push(i);
    return out;
  }

  function parseField(t, fields) {
    var nums = [], heard = false;
    t = t.replace(RANGE, function (m, a, b) { heard = true; nums = nums.concat(expand(a + '-' + b)); return ' '; });
    t = t.replace(SINGLE, function (m, a) { heard = true; nums.push(+a); return ' '; });
    var groups = (fields || []).filter(function (f) {
      var set = expand(f);
      return nums.some(function (n) { return set.indexOf(n) >= 0; });
    });
    return { heard: heard, nums: nums, groups: groups, rest: t };
  }

  function parse(raw, now, fields) {
    now = now || new Date();
    var t = normalize(raw || '');
    var f = parseField(t, fields);
    t = f.rest;
    var out = { raw: raw, text: t, fieldSpoken: f.heard, fieldNums: f.nums, fields: f.groups };
    out.date = parseDate(t, now);
    // 機械名（草刈機・収穫機）は作業に数えない
    var noMach = t;
    MACHINES.forEach(function (x) { noMach = noMach.replace(new RegExp(x[1].source, 'g'), ' '); });
    out.tasks = TASKS.filter(function (x) { return x[1].test(noMach); }).map(function (x) { return x[0]; });
    out.minutes = parseMinutes(t);
    var k = t.match(/(\d+(?:\.\d+)?)\s*(?:キロ|きろ|kg|キログラム)/i);
    out.kg = k ? +k[1] : null;
    var hn = t.match(/手伝[いって]*\s*(?:は|が|を|に)?\s*(?:人数\s*)?(\d+)\s*人/) || t.match(/(\d+)\s*人\s*(?:に|で|が)?\s*手伝/);
    var hz = /手伝[いって]*\s*(?:は|が|を)?\s*(?:なし|無し|ない|いない|ゼロ|0)|(?:1人|ひとり|一人)で(?:やった|作業|しました|した)?|自分(?:だけ|一人|ひとり)/.test(t);
    out.helpers = hn ? +hn[1] : (hz ? 0 : null);
    out.machines = MACHINES.filter(function (x) { return x[1].test(t); }).map(function (x) { return x[0]; });
    if (!out.machines.length && /機械\s*(?:は|を|も)?\s*(?:なし|無し|無|ない|使わ|つかわ|使って(?:い)?ない)/.test(t)) out.machines = ['なし'];
    return out;
  }

  function fmtMinutes(m) {
    if (m === null || m === undefined) return '';
    var h = Math.floor(m / 60), r = m % 60;
    return (h ? h + '時間' : '') + (r ? r + '分' : (h ? '' : '0分'));
  }

  var api = { parse: parse, normalize: normalize, fmtMinutes: fmtMinutes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmParse = api;
})(typeof window !== 'undefined' ? window : this);
