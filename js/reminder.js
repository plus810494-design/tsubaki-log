// お知らせ予定(.ics)の生成。同じUIDでSEQUENCEを上げて入れ直すと、カレンダー側で上書きされる
(function (root) {
  var BYD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']; // days: 0=日 … 6=土
  var CRLF = String.fromCharCode(13, 10);
  var NL = String.fromCharCode(92) + 'n'; // DESCRIPTION 内の改行（バックスラッシュ＋n）

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()); }

  function buildIcs(rem, now, appUrl) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    while (rem.days.indexOf(d.getDay()) < 0) d.setDate(d.getDate() + 1);
    var u = new Date(now.getFullYear(), now.getMonth() + rem.months, now.getDate());
    var hm = rem.time.replace(':', '');
    var endH = +rem.time.slice(0, 2), endM = +rem.time.slice(3) + 10;
    if (endM >= 60) { endM -= 60; endH += 1; }
    var stamp = now.getUTCFullYear() + p2(now.getUTCMonth() + 1) + p2(now.getUTCDate()) + 'T' + p2(now.getUTCHours()) + p2(now.getUTCMinutes()) + '00Z';
    // 並びは SA,SU のように曜日コードを出す（入力順を保つ）
    var byday = rem.days.map(function (i) { return BYD[i]; }).join(',');
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//tsubaki-sagyo-kiroku//JA', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      'UID:tsubaki-' + rem.id + '@sagyo-kiroku', 'SEQUENCE:' + rem.seq, 'DTSTAMP:' + stamp,
      'DTSTART:' + ymd(d) + 'T' + hm + '00', 'DTEND:' + ymd(d) + 'T' + p2(endH) + p2(endM) + '00',
      'RRULE:FREQ=WEEKLY;BYDAY=' + byday + ';UNTIL=' + ymd(u) + 'T235959',
      'SUMMARY:作業記録をつけましょう', 'URL:' + appUrl, 'LOCATION:' + appUrl,
      'DESCRIPTION:今日の作業を記録してください' + NL + '▼ここを押すと記録アプリが開きます' + NL + appUrl,
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:作業記録をつけましょう', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'
    ].join(CRLF);
  }

  function nextSeq(rem) { return rem ? rem.seq + 1 : 1; }

  var api = { buildIcs: buildIcs, nextSeq: nextSeq };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmReminder = api;
})(typeof window !== 'undefined' ? window : this);
