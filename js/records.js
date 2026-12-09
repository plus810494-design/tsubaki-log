// 記録の検証・組み立て・CSV出力。延べ時間は保存しない（集計で計算）
(function (root) {
  function validateDraft(d) {
    var miss = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) miss.push('日付');
    if (!d.field) miss.push('どこ');
    if (!d.task) miss.push('何を');
    if (!(d.minutes > 0)) miss.push('時間');
    if (d.task === '計量' && (d.kg === null || d.kg === undefined)) miss.push('重さ');
    return miss;
  }

  // 任意項目（どうやって）で答えていないもの。保存は止めず、画面で赤字にする
  // 機械は ['なし'] が「使わなかった」、[] が「未回答」
  function unanswered(d) {
    var u = [];
    if (d.helpers === null || d.helpers === undefined) u.push('手伝い');
    if (!d.machines || !d.machines.length) u.push('機械');
    return u;
  }

  function buildRecord(d, ctx) {
    return {
      id: ctx.newId(),
      name: ctx.name,
      deviceId: ctx.deviceId,
      createdAt: ctx.now.toISOString(),
      date: d.date,
      field: d.field,
      task: d.task,
      minutes: d.minutes,
      kg: d.task === '計量' ? d.kg : null,
      helpers: d.helpers,
      machines: d.machines.slice()
    };
  }

  var HEAD = ['記録ID', '登録者名', '登録日時', '作業日', '圃場', '作業', '一人あたり分', '重さkg', '手伝い人数', '機械', '端末ID'];

  function cell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCSV(records) {
    var rows = [HEAD.join(',')].concat(records.map(function (r) {
      return [r.id, r.name, r.createdAt, r.date, r.field, r.task, r.minutes, r.kg, r.helpers, (r.machines || []).join('・'), r.deviceId].map(cell).join(',');
    }));
    return '﻿' + rows.join('\r\n');
  }

  function draftFromLast(rec, today) {
    return { date: today, field: rec.field, task: rec.task, minutes: rec.minutes, kg: rec.kg, helpers: rec.helpers, machines: rec.machines.slice() };
  }

  // 自動の日付（言わなかった日）は開きっぱなしでも今日に更新する。手で選んだ日付は保つ
  function resolveDate(auto, current, today) { return auto ? today : current; }

  var api = { resolveDate: resolveDate, validateDraft: validateDraft, unanswered: unanswered, buildRecord: buildRecord, toCSV: toCSV, draftFromLast: draftFromLast };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmRecords = api;
})(typeof window !== 'undefined' ? window : this);
