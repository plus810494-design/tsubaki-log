// 圃場グループ（例 "1-5" "11-13" "31"）の正規化・追加・削除・並べ替え
(function (root) {
  function toHalf(s) {
    return String(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  }

  function expand(group) {
    var p = String(group).split('-'), a = +p[0], b = p.length > 1 ? +p[1] : a, out = [], i;
    for (i = a; i <= b; i++) out.push(i);
    return out;
  }

  function normalizeGroup(input) {
    var s = toHalf(input).replace(/\s+/g, '');
    var m = s.match(/^(\d+)(?:(?:-|－|ー|−|の|から|〜|~|～)(\d+))?$/);
    if (!m) return null;
    var a = +m[1], b = m[2] === undefined ? a : +m[2], t;
    if (a < 1 || b < 1 || a > 999 || b > 999) return null;
    if (b < a) { t = a; a = b; b = t; }
    return a === b ? String(a) : a + '-' + b;
  }

  function first(g) { return +String(g).split('-')[0]; }
  function byNumber(x, y) { return first(x) - first(y); }

  function overlaps(a, b) {
    var sb = expand(b);
    return expand(a).some(function (n) { return sb.indexOf(n) >= 0; });
  }

  function addField(list, input) {
    var g = normalizeGroup(input), i;
    if (g === null) return { ok: false, reason: 'invalid' };
    if (list.indexOf(g) >= 0) return { ok: false, reason: 'duplicate' };
    for (i = 0; i < list.length; i++) {
      if (overlaps(g, list[i])) return { ok: false, reason: 'overlap', with: list[i] };
    }
    return { ok: true, list: list.concat([g]).sort(byNumber) };
  }

  function removeField(list, group) {
    return list.filter(function (g) { return g !== group; });
  }

  function orderByRecent(list, usage) {
    usage = usage || {};
    var used = list.filter(function (g) { return usage[g]; }).sort(function (x, y) { return usage[y] - usage[x]; });
    var rest = list.filter(function (g) { return !usage[g]; }).sort(byNumber);
    return used.concat(rest);
  }

  // 番号の一覧を、連続するものごとに "1-5" へまとめる（名簿の取り込み用。数字以外・0以下は無視）
  function groupNumbers(nums) {
    var seen = {}, ns = [], out = [], i, start, prev;
    nums.forEach(function (x) {
      var s = toHalf(x).trim();
      if (!/^\d+$/.test(s)) return;
      var n = +s;
      if (n < 1 || n > 999 || seen[n]) return;
      seen[n] = true; ns.push(n);
    });
    ns.sort(function (a, b) { return a - b; });
    for (i = 0; i < ns.length; i++) {
      start = prev = ns[i];
      while (i + 1 < ns.length && ns[i + 1] === prev + 1) { prev = ns[++i]; }
      out.push(start === prev ? String(start) : start + '-' + prev);
    }
    return out;
  }

  var api = { groupNumbers: groupNumbers, normalizeGroup: normalizeGroup, expand: expand, addField: addField, removeField: removeField, orderByRecent: orderByRecent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmFields = api;
})(typeof window !== 'undefined' ? window : this);
