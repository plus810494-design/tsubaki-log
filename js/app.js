// 画面の配線。判定やデータ処理は各モジュール（fields / records / store / reminder / consent-text / parse）に任せる
var $ = function (id) { return document.getElementById(id); };
var TASKS = ['草刈', '収穫', '片付', '選別', '計量'];
var MACHS = ['草刈機', 'ブロア', '収穫機', 'その他'];
var NOMACH = 'なし'; // 機械の「なし」ボタン（手伝いと同じく先頭）。記録には「なし」と入る

// localStorage が使えない環境（プライベートブラウズ等）でも落ちず、保存時に「保存できません」と出す
var storage = (function () {
  try { var s = window.localStorage; s.setItem('fr.t', '1'); s.removeItem('fr.t'); return s; }
  catch (e) { return { getItem: function () { return null; }, setItem: function () { throw e; }, removeItem: function () { throw e; } }; }
})();
var store = FarmStore.createStore(storage);
var outbox = FarmSync.createOutbox(storage);
// 接続先が空なら端末内だけで動く（P1）。入っていればサーバー同期あり
var REMOTE = !!(window.FARM_CONFIG && window.FARM_CONFIG.endpoint);
var api = FarmApi.createApi({ endpoint: REMOTE ? window.FARM_CONFIG.endpoint : '' });
var sender = api.sender(function () { return store.creds(); }, store.deviceId());
var SAVE_NG = '<span class="miss">⚠ 保存できません。端末の保存領域がいっぱいか、使えない設定です。入力はそのまま残しています</span>';

var rec = null, pending = null;

/* ---------- 共通 ---------- */
function fit() {
  [].forEach.call(document.querySelectorAll('.screen.on .grid button, .screen.on .grid .val'), function (e) {
    var w = e.clientWidth - 10; if (w <= 0) return;
    var t = e.textContent, em = 0, i;
    for (i = 0; i < t.length; i++) em += t.charCodeAt(i) < 256 ? 0.6 : 1;
    e.style.fontSize = Math.max(11, Math.min(36, Math.floor(w / (em || 1)))) + 'px';
  });
}
window.addEventListener('resize', fit);
[].forEach.call(document.querySelectorAll('details'), function (d) { d.addEventListener('toggle', fit); });

function btn(txt, on, js) { return '<button class="' + (on ? 'on' : '') + '" onclick="' + js + '">' + txt + '</button>'; }
function grid(inner) { return '<div class="grid">' + inner + '</div>'; }
function today() { return FarmParse.parse('').date.v; }
function fieldList() { return FarmFields.orderByRecent(store.fields(), store.usage()); }
function fieldLabel(f) { var p = String(f).split('-'); return p.length > 1 ? p[0] + '〜' + p[1] + '番地' : f + '番地'; }

/* ---------- 画面の切り替え（同意→名前→圃場→記録） ---------- */
var SCREENS = ['consent', 'name', 'fields', 'record', 'settings'];
function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
function route() {
  var want = location.hash.slice(1) || 'record';
  var prof = store.profile(), nm = prof && prof.name;
  var next = FarmFlow.nextRoute({ remote: REMOTE, consented: store.hasConsent(FarmConsent.VERSION), hasName: !!nm,
                                  hasCreds: !!store.creds(), fieldCount: store.fields().length });
  if (next === 'consent') want = 'consent';
  else if (next === 'login' || next === 'name') want = 'name';
  else if (SCREENS.indexOf(want) < 0 || want === 'consent' || (REMOTE && (want === 'fields' || want === 'name'))) want = 'record';
  if (want === 'record' && !FarmConsent.canRecord(store, nm)) want = 'consent';
  SCREENS.forEach(function (s) { $(s).className = 'screen' + (s === want ? ' on' : ''); });
  if (want === 'consent') renderConsent();
  if (want === 'name') renderLogin(nm);
  if (want === 'fields') renderFields();
  if (want === 'record') {
    $('who').textContent = nm; if (!rec) rec = blankRec();
    rec.date = FarmRecords.resolveDate(rec.dateAuto, rec.date, today()); // 開きっぱなしでも自動の日付は今日に
    syncFsel(); renderSame(); render(); syncRender();
    var none = !store.fields().length;
    $('noFields').textContent = REMOTE ? '圃場が登録されていません。提供者にお知らせください。' : '圃場は「100番」のように話すと、自動で登録されます。';
    $('fsel').style.display = none ? 'none' : ''; $('noFields').style.display = none ? 'block' : 'none';
    var standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    $('installNote').style.display = FarmEnv.shouldPromptInstall(navigator.userAgent, standalone, navigator.maxTouchPoints) ? 'block' : 'none';
  }
  if (want === 'settings') renderSettings();
  window.scrollTo(0, 0);
  fit();
}
window.addEventListener('hashchange', route);

/* ---------- 同意 ---------- */
function renderConsent() {
  $('consentText').innerHTML = FarmConsent.textFor(!REMOTE).map(function (p, i) {
    return '<p' + (i === 0 ? ' class="miss"' : '') + '>' + p + '</p>';
  }).join('');
}
$('consentOk').onclick = function () {
  if (!store.saveConsent(FarmConsent.VERSION, new Date().toISOString())) { $('consentMsg').innerHTML = SAVE_NG; return; }
  // 入った後に同意書の版が上がった人は、ここで同意し直す。その記録もサーバーへ送る
  if (REMOTE && store.creds()) { queueConsent(); flushNow(); }
  go('name');
};

/* ---------- 送信（サーバー同期。画面を止めない） ---------- */
function syncRender() {
  var el = $('syncInfo');
  if (!REMOTE) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  el.textContent = FarmFlow.syncMessage({ pending: outbox.pending().length, blocked: blocked, dropped: droppedCount, sending: sending });
  el.className = blocked || droppedCount ? 'note miss' : 'note';
}
// 端末の鍵が無効になったら、招待コードを入れ直す（ログイン成功）か開き直すまで自動で送らない
var blocked = null, droppedCount = 0, sending = false;
function flushNow() {
  if (!FarmFlow.shouldAutoFlush({ remote: REMOTE, hasCreds: !!store.creds(), blocked: blocked })) { syncRender(); return Promise.resolve(null); }
  api.clearError();
  sending = true; syncRender();
  return outbox.flush(sender).then(function (r) {
    if (!r.busy) sending = false;
    droppedCount += r.dropped || 0;
    blocked = FarmFlow.blockFrom(api.lastError());
    syncRender(); return r;
  }, function () { sending = false; syncRender(); return null; });
}
$('syncInfo').onclick = function () { if (!sending && outbox.pending().length) flushNow(); };
window.addEventListener('online', function () { flushNow(); });
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') flushNow(); });
var PENDING_MSG = '<span class="miss">⚠ 送信待ちが残っています。電波のあるところで送り終わってから、入り直してください。</span>';

// 送信待ちに入れる。LOCALでは何も入れない。持ち主（認証済みの本人）も一緒に覚える
function enq(item) {
  if (!REMOTE) return true;
  var c = store.creds();
  if (!c || !store.saveOwner(FarmFlow.normKey(c.name))) return false;
  return outbox.enqueue(item);
}

/* ---------- 名前（LOCAL）／ログイン（REMOTE） ---------- */
function renderLogin(nm) {
  $('nameIn').value = nm || '';
  $('nameTitle').textContent = REMOTE ? 'はじめに' : 'お名前（本名）';
  $('nameBox').style.display = REMOTE ? 'none' : 'block';
  $('codeBox').style.display = REMOTE ? 'block' : 'none';
  // 招待のリンク（…#invite=コード）で開いたときは、コードを入れておく
  $('codeIn').value = REMOTE ? FarmFlow.inviteFromHash(location.hash) : '';
  $('nameOk').textContent = REMOTE ? '入る' : '決定';
  $('nameOk').disabled = false;
}
function clearInviteHash() {
  try { if (/invite=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
}
function queueConsent() {
  if (store.consentSyncedVersion() === FarmConsent.VERSION) return;
  var ok = enq({ id: 'consent-' + FarmConsent.VERSION + '-' + store.newId(), kind: 'consent',
    payload: { version: FarmConsent.VERSION, at: store.consentAt() || new Date().toISOString(), deviceId: store.deviceId() } });
  if (ok) store.markConsentSynced(FarmConsent.VERSION);
}
var PENDING_OTHER_MSG = '<span class="miss">⚠ この端末には、別の方の送信待ちが残っています。その方が電波のあるところで送り終えてから入ってください。送り終えたら、同じ招待コードでもう一度「入る」を押してください。</span>';
// 端末の鍵（64桁の16進）。安全な乱数が使えない端末では null（サーバーが鍵を作る＝旧方式）
function newDeviceToken() {
  try {
    var c = window.crypto || window.msCrypto;
    if (!c || !c.getRandomValues) return null;
    var b = new Uint8Array(32), s = '';
    c.getRandomValues(b);
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return s;
  } catch (e) { return null; }
}
function loginRemote() {
  var p = FarmFlow.parseInvite($('codeIn').value);
  if (!p.ok) { $('nameMsg').innerHTML = '<span class="miss">⚠ ' + (p.reason === 'empty' ? '招待コードを入れてください' : '招待コードは8文字です（例：ABCD-EFGH）') + '</span>'; return; }
  // 同じコードには同じ鍵を使う。応答が届かず送り直しても、コードが使用済みにならずに入れる
  var pend = store.pendingRedeem();
  var token = pend && pend.code === p.code ? pend.token : newDeviceToken();
  if (token && !(pend && pend.code === p.code)) store.savePendingRedeem(p.code, token);
  $('nameOk').disabled = true; $('nameMsg').textContent = '確認しています…（30秒ほどかかることがあります）';
  api.redeem(p.code, token).then(function (res) {
    $('nameOk').disabled = false;
    if (!res.ok) { $('nameMsg').innerHTML = '<span class="miss">⚠ ' + api.errorText(res.error) + (res.error === 'network' ? '　同じ招待コードのまま、もう一度「入る」を押してください。' : '') + '</span>'; return; }
    clearInviteHash();
    var name = typeof res.name === 'string' ? res.name : '';
    if (!name || typeof res.token !== 'string') { $('nameMsg').innerHTML = '<span class="miss">⚠ ' + api.errorText('server') + '</span>'; return; }
    // 送信待ちは持ち主のもの。別の人の鍵では送らない（誤帰属の防止）
    if (!FarmFlow.canSwitchUser(store.owner(), name, outbox.pending().length)) { $('nameMsg').innerHTML = PENDING_OTHER_MSG; return; }
    var saved = store.saveProfile({ name: name });
    saved = store.saveCreds({ name: name, token: res.token }) && saved;
    saved = store.saveFields(Array.isArray(res.fields) ? res.fields : []) && saved;
    if (!saved) { $('nameMsg').innerHTML = SAVE_NG; return; }
    store.clearPendingRedeem(); $('codeIn').value = '';
    $('nameMsg').textContent = '';
    blocked = null; droppedCount = 0; api.clearError();
    queueConsent();
    rec = null;
    flushNow();
    go('record');
  });
}
$('nameOk').onclick = function () {
  if (REMOTE) { loginRemote(); return; }
  if (!$('nameIn').value.trim()) { $('nameMsg').innerHTML = '<span class="miss">⚠ 名前を入れてください</span>'; return; }
  if (!store.saveProfile({ name: $('nameIn').value })) { $('nameMsg').innerHTML = SAVE_NG; return; }
  $('nameMsg').textContent = '';
  go('record');
};

/* ---------- 圃場の登録 ---------- */
var FIELD_MSG = {
  invalid: '数字で入れてください　例 1-5',
  duplicate: 'もう登録されています'
};
function renderFields() {
  var l = store.fields();
  $('fieldList').innerHTML = l.length ? l.map(function (f) {
    return '<div class="flist"><span>' + fieldLabel(f) + '</span><button onclick="delField(\'' + f + '\')">削除</button></div>';
  }).join('') : '<span class="note">まだ登録がありません</span>';
}
$('fieldAdd').onclick = function () {
  var r = FarmFields.addField(store.fields(), $('fieldIn').value);
  if (!r.ok) {
    $('fieldMsg').innerHTML = '<span class="miss">⚠ ' + (r.reason === 'overlap' ? r.with + ' と重なっています' : FIELD_MSG[r.reason]) + '</span>';
    return;
  }
  if (!store.saveFields(r.list)) { $('fieldMsg').innerHTML = SAVE_NG; return; }
  $('fieldIn').value = ''; $('fieldMsg').textContent = '';
  renderFields();
};
function delField(g) {
  if (!store.saveFields(FarmFields.removeField(store.fields(), g))) { $('fieldMsg').innerHTML = SAVE_NG; return; }
  renderFields();
}
$('fieldNext').onclick = function () {
  if (!store.fields().length) { $('fieldMsg').innerHTML = '<span class="miss">⚠ 圃場を1つ以上登録してください</span>'; return; }
  go('record');
};

/* ---------- 記録 ---------- */
function blankRec() {
  return { date: today(), dateHeard: true, dateAuto: true, field: null, task: null, cands: [], minutes: null, kg: null, helpers: null, machines: [],
           fieldUnknown: null, fieldMulti: null, read: false };
}
function show(raw) {
  var r = FarmParse.parse(raw, undefined, fieldList());
  // 端末内モード：登録にない番号を1つだけ言ったら、その番号を圃場として登録して使う（圃場の事前登録を不要にする）
  if (!REMOTE && r.fieldSpoken && !r.fields.length && r.fieldNums.length === 1) {
    var add = FarmFields.addField(store.fields(), String(r.fieldNums[0]));
    if (add.ok && store.saveFields(add.list)) r = FarmParse.parse(raw, undefined, fieldList());
  }
  var field = rec ? rec.field : null;
  if (r.fieldSpoken) field = r.fields.length === 1 ? r.fields[0] : null;
  rec = { date: r.date.v, dateHeard: r.date.heard, dateAuto: !r.date.heard, field: field, task: r.tasks.length === 1 ? r.tasks[0] : null, cands: r.tasks,
          minutes: r.minutes, kg: r.kg, helpers: r.helpers, machines: r.machines.slice(),
          fieldUnknown: (r.fieldSpoken && !r.fields.length) ? r.fieldNums : null, fieldMulti: r.fields.length > 1 ? r.fields : null, read: true };
  syncFsel();
  $('msg').textContent = '聞き取った文：「' + raw + '」';
  render();
}

function needKg() { return rec.task === '計量'; }
function miss(t) { if (!rec.read) return ''; return '<span class="miss">⚠ ' + (t || '聞き取れませんでした。入力してください') + '</span>'; }
function row(label, status, ctrl, done) {
  var cls = done ? 'ok' : (rec.read ? 'ng' : '');
  return '<div class="row ' + cls + '"><div class="lab">' + label + (done ? '<span class="okb">✓ 確定</span>' : '') + ' ' + (done ? '' : status) + '</div>' + ctrl + '</div>';
}

function render() {
  // 内容を変えたら確認枠は閉じる（確認した内容と保存する内容を食い違わせない）
  $('confirm').style.display = 'none'; pending = null;
  var h = '';
  var dateOk = FarmRecords.validateDraft(draftNow()).indexOf('日付') < 0;
  h += row('いつ', dateOk ? (rec.dateHeard ? '' : '<span class="note">（言わなかったので今日）</span>') : '<span class="miss">⚠ 日付を選んでください</span>',
    '<input type="date" value="' + rec.date + '" onchange="rec.date=this.value;rec.dateHeard=true;rec.dateAuto=false;render()" style="font-size:22px;padding:8px">', dateOk);
  h += row('どこ', rec.field ? '' : miss(rec.fieldUnknown ? '登録にない番号：' + rec.fieldUnknown.join('・')
      : (rec.fieldMulti ? '複数（' + rec.fieldMulti.join('・') + '）にまたがっています。1つ選んでください' : '聞き取れませんでした。選んでください')),
    '<select onchange="setField(this.value)">' + fieldOptions() + '</select>', !!rec.field);
  h += row('何を', rec.task ? '' : miss(rec.cands.length ? '複数聞こえました。1つ選んでください' : null),
    grid(TASKS.map(function (t) { return btn(t, rec.task === t, "rec.task='" + t + "';render()"); }).join('')), !!rec.task);
  h += row('どれくらい（時間）', rec.minutes > 0 ? '' : miss(),
    grid(btn('−15分', false, 'adjMin(-15)') + '<div class="val">' + (rec.minutes === null ? '--' : (FarmParse.fmtMinutes(rec.minutes) || '0分')) + '</div>' + btn('＋15分', false, 'adjMin(15)'))
    + '<div class="note">※時間は一人あたり。例：60分・手伝い3人 → 60分×4人（本人＋3人）＝240分</div>' + totalLine(), rec.minutes > 0);
  if (needKg()) h += row('どれくらい（重さ）', rec.kg === null ? miss('計量なので重さが必要です') : '',
    '<input type="number" inputmode="decimal" step="0.5" min="0" value="' + (rec.kg === null ? '' : rec.kg) + '" placeholder="例 20" onchange="rec.kg=this.value===\'\'?null:+this.value;render()" style="font-size:22px;padding:8px;width:6em"> kg', rec.kg !== null);
  var OPT = '<span class="miss">⚠ 未回答（なくても記録できます）</span>';
  h += row('どうやって（手伝い）', OPT,
    grid(btn('なし', rec.helpers === 0, 'setHelp(0)') + btn('−1人', false, 'adjHelp(-1)') + '<div class="val val1">' + (rec.helpers === null ? '--' : rec.helpers + '人') + '</div>' + btn('＋1人', false, 'adjHelp(1)')),
    rec.helpers !== null);
  h += row('どうやって（機械）', OPT, grid(btn('なし', rec.machines.indexOf(NOMACH) >= 0, "toggleMach('" + NOMACH + "')")
      + MACHS.map(function (m) { return btn(m, rec.machines.indexOf(m) >= 0, "toggleMach('" + m + "')"); }).join('')), rec.machines.length > 0);
  $('tbl').innerHTML = h;
  fit();
}

function fieldOptions() {
  return '<option value="">選んでください</option>' + fieldList().map(function (f) {
    return '<option value="' + f + '"' + (rec && rec.field === f ? ' selected' : '') + '>' + fieldLabel(f) + '</option>';
  }).join('');
}
function syncFsel() { $('fsel').innerHTML = fieldOptions(); }
function setField(f) { if (!rec) rec = blankRec(); rec.field = f || null; syncFsel(); render(); }
function totalLine() {
  if (rec.minutes === null || !rec.helpers) return '';
  var n = 1 + rec.helpers, t = rec.minutes * n;
  return '<div><b>延べ作業時間（確認用）：' + rec.minutes + '分×' + n + '人＝' + t + '分（' + FarmParse.fmtMinutes(t) + '）</b></div>';
}
function adjMin(d) { rec.minutes = Math.max(0, (rec.minutes || 0) + d); render(); }
function setHelp(n) { rec.helpers = n; render(); }
function adjHelp(d) { rec.helpers = Math.max(0, (rec.helpers || 0) + d); render(); }
function toggleMach(m) {
  var i = rec.machines.indexOf(m);
  if (i >= 0) rec.machines.splice(i, 1);
  else if (m === NOMACH) rec.machines = [NOMACH];
  else { rec.machines = rec.machines.filter(function (x) { return x !== NOMACH; }); rec.machines.push(m); }
  render();
}

// 前回と同じ：日付だけ今日にして、前回の内容を入れる
function renderSame() {
  var last = store.lastRecord();
  $('sameBox').innerHTML = last ? '<button class="span5" onclick="useLast()">前回と同じ（' + last.field + '・' + last.task + '）</button>' : '';
  fit();
}
function useLast() {
  var last = store.lastRecord(); if (!last) return;
  var d = FarmRecords.draftFromLast(last, today());
  rec = { date: d.date, dateHeard: true, dateAuto: true, field: fieldList().indexOf(d.field) >= 0 ? d.field : null, task: d.task, cands: [], minutes: d.minutes,
          kg: d.kg, helpers: d.helpers, machines: d.machines, fieldUnknown: null, fieldMulti: null, read: true };
  syncFsel(); $('msg').textContent = '前回の内容を入れました。違う所だけ直してください。'; render();
}

function draftNow() {
  return { date: rec.date, field: rec.field, task: rec.task, minutes: rec.minutes, kg: rec.kg, helpers: rec.helpers, machines: rec.machines };
}

$('yes').onclick = function () {
  if (!rec) return;
  rec.date = FarmRecords.resolveDate(rec.dateAuto, rec.date, today());
  var m = FarmRecords.validateDraft(draftNow());
  if (m.length) { $('msg').textContent = '未入力があります：' + m.join('・'); $('confirm').style.display = 'none'; return; }
  var dp = rec.date.split('-');
  pending = store.newId();
  $('csum').innerHTML = [
    ['いつ', (+dp[1]) + '月' + (+dp[2]) + '日'],
    ['どこ', fieldLabel(rec.field)],
    ['何を', rec.task],
    ['どれくらい', FarmParse.fmtMinutes(rec.minutes) + '（一人あたり）' + (needKg() ? '・' + rec.kg + 'kg' : '')],
    ['どうやって', (rec.helpers === null ? '<span class="miss">手伝い未回答</span>' : rec.helpers ? '手伝い' + rec.helpers + '人（延べ' + rec.minutes * (1 + rec.helpers) + '分）' : '手伝いなし')
      + '・' + (!rec.machines.length ? '<span class="miss">機械未回答</span>' : rec.machines[0] === NOMACH ? '機械なし' : rec.machines.join('・'))]
  ].map(function (x) { return '<span style="color:#666;font-weight:normal;font-size:17px">' + x[0] + '</span>　' + x[1]; }).join('<br>');
  $('confirm').style.display = 'block'; fit();
  $('confirm').scrollIntoView({ block: 'nearest' });
};
$('back').onclick = function () { $('confirm').style.display = 'none'; pending = null; };
$('ok').onclick = function () {
  if (!pending) return; // 二度押しでは何もしない
  var again = FarmRecords.validateDraft(draftNow()); // 保存の直前にもう一度確認
  if (again.length) { $('msg').textContent = '未入力があります：' + again.join('・'); $('confirm').style.display = 'none'; pending = null; return; }
  var r = FarmRecords.buildRecord(draftNow(), { name: store.profile().name, deviceId: store.deviceId(), now: new Date(), newId: function () { return pending; } });
  if (!store.addRecord(r)) { $('msg').innerHTML = SAVE_NG; return; } // 保存できなければ入力を消さない
  store.touchField(r.field, Date.now());
  pending = null;
  var queued = enq({ id: r.id, kind: 'record', payload: r });
  $('confirm').style.display = 'none';
  $('txt').value = ''; rec = blankRec(); syncFsel(); renderSame(); render();
  $('msg').textContent = '記録しました。これまでに ' + store.records().length + ' 件。次の入力をどうぞ。';
  if (REMOTE && !queued) $('msg').innerHTML += '<br><span class="miss">⚠ 送信待ちに入れられませんでした（記録はこの端末に保存済みです）</span>';
  flushNow();
  window.scrollTo(0, 0);
};
$('go').onclick = function () { if (mainMic.listening()) { mainMic.stop(false); } show($('txt').value); };
$('toSettings').onclick = function () { go('settings'); };

/* ---------- 🎤話す（https等で直接マイクが使える環境のみ。通常はキーボードのマイク） ---------- */
var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
var KBHINT = 'キーボードのマイク🎤を押して話してください。';
function makeMic(btnId, inputId, hintId, onDone) {
  var st = { on: false, cur: null, fin: '', timer: null };
  var btnEl = $(btnId), inEl = $(inputId), hEl = $(hintId);
  function label() { btnEl.textContent = st.on ? '■止める' : '🎤話す'; fit(); }
  function kb() { inEl.focus(); hEl.textContent = KBHINT; }
  function begin() {
    var r = new SR(); st.cur = r; r.lang = 'ja-JP'; r.continuous = true; r.interimResults = true;
    r.onresult = function (e) {
      var interim = '', i, tx;
      for (i = e.resultIndex; i < e.results.length; i++) {
        tx = e.results[i][0].transcript;
        if (e.results[i].isFinal) st.fin += tx + ' '; else interim += tx;
      }
      inEl.value = st.fin + interim;
    };
    r.onerror = function (e) { if (e.error === 'no-speech' || e.error === 'aborted') return; st.on = false; label(); kb(); };
    r.onend = function () { if (st.on) { try { begin(); } catch (x) { stop(true); } } };
    r.start();
  }
  function stop(done) {
    st.on = false; clearTimeout(st.timer); label();
    try { st.cur.stop(); } catch (x) {}
    if (done && inEl.value.trim()) { hEl.textContent = '聞き取りました'; if (onDone) onDone(inEl.value); }
  }
  btnEl.onclick = function () {
    if (st.on) { stop(true); return; }
    if (!(SR && window.isSecureContext)) { kb(); return; }
    st.fin = inEl.value ? inEl.value + ' ' : '';
    st.on = true; label();
    hEl.textContent = '聞いています。話し終えたら「■止める」を押してください（途中で止まっても自動で続けます）';
    st.timer = setTimeout(function () { stop(true); }, 120000);
    try { begin(); } catch (err) { st.on = false; label(); kb(); }
  };
  inEl.addEventListener('focus', function () { hEl.textContent = KBHINT + (inputId === 'txt' ? '話し終えたら「読み取る」' : ''); });
  return { stop: stop, listening: function () { return st.on; } };
}
var mainMic = makeMic('mic', 'txt', 'hint', function (t) { show(t); });
var opnMic = makeMic('opnMic', 'opn', 'opnMsg', null);

/* ---------- ご意見（P1は端末内に保存するだけ） ---------- */
$('send').onclick = function () {
  var t = $('opn').value.trim();
  if (!t) { $('opnMsg').textContent = '一言入れてください'; return; }
  var l = store.get('fr.opinions', []);
  l.push({ at: new Date().toISOString(), name: store.profile().name, text: t });
  if (!store.set('fr.opinions', l)) { $('opnMsg').innerHTML = SAVE_NG; return; }
  $('opn').value = '';
  if (!REMOTE) { $('opnMsg').textContent = 'ご意見を保存しました。ありがとうございます'; return; }
  var q = enq({ id: store.newId(), kind: 'opinion', payload: { text: t } });
  $('opnMsg').textContent = q ? FarmFlow.opinionMessage(null, 1) : '送信待ちに入れられませんでした（ご意見はこの端末に保存済みです）';
  flushNow().then(function (r) {
    if (!q || !r) return;
    $('opnMsg').textContent = blocked ? FarmFlow.syncMessage({ pending: outbox.pending().length, blocked: blocked, dropped: 0 }) : FarmFlow.opinionMessage(r, outbox.pending().length);
  });
};

/* ---------- 設定：CSV・登録変更・お知らせ ---------- */
function download(blob, filename) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}
$('setBack').onclick = function () { go('record'); };
$('toName').onclick = function () { go('name'); };
$('toFields').onclick = function () { go('fields'); };
$('refreshFields').onclick = function () {
  var c = store.creds();
  if (!c) { go('name'); return; }
  $('refreshFields').disabled = true; $('acctMsg').textContent = '確認しています…';
  api.refresh(c.token).then(function (res) {
    $('refreshFields').disabled = false;
    if (!res.ok) { $('acctMsg').innerHTML = '<span class="miss">⚠ ' + api.errorText(res.error) + '</span>'; return; }
    $('acctMsg').innerHTML = store.saveFields(Array.isArray(res.fields) ? res.fields : []) ? '更新しました' : SAVE_NG;
  });
};
$('relogin').onclick = function () {
  // 送信待ちが残っていても進める（招待コードの再発行で詰まらないように）。
  // 入り直せるのは送信待ちの持ち主本人だけ（loginRemote がサーバーの返した名前と store.owner() で確認する）。
  // 同意の記録は人ごと：同意も消すので、同じ人が入れ直す場合も同意画面がもう一度出る
  store.clearCreds(); store.set('fr.profile', null); store.saveFields([]); store.clearConsentState();
  rec = null; $('acctMsg').textContent = '';
  go('name');
};
$('csvBtn').onclick = function () {
  var l = store.records();
  if (!l.length) { $('csvMsg').textContent = '書き出す記録がまだありません'; return; }
  var d = new Date(), p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  download(new Blob([FarmRecords.toCSV(l)], { type: 'text/csv;charset=utf-8' }), '作業記録_' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '.csv');
  $('csvMsg').textContent = l.length + ' 件を書き出しました';
};
function renderSettings() {
  $('setLocal').style.display = REMOTE ? 'none' : 'block'; $('setRemote').style.display = REMOTE ? 'block' : 'none';
  $('csvInfo').textContent = '記録は ' + store.records().length + ' 件あります（延べ時間は書き出し先の表で計算します）'; remRender(); }

var DAYS = ['月', '火', '水', '木', '金', '土', '日']; // 画面は月曜始まり
var rem = { days: [1, 1, 1, 1, 1, 1, 1], time: '18:00', months: 3, seq: 0, id: store.deviceId() };
(function () { var sv = store.get('fr.reminder', null); if (sv && sv.days && sv.days.length === 7) { for (var k in sv) rem[k] = sv[k]; } })();
function remStore() { store.set('fr.reminder', rem); }
function remSave() { rem.time = $('remTime').value; rem.months = +$('remMonths').value; remStore(); remRender(); }
function remToggle(i) { rem.days[i] = rem.days[i] ? 0 : 1; remSave(); }
function remPreset(a) { rem.days = a.slice(); remSave(); }
function remText() {
  var on = DAYS.filter(function (d, i) { return rem.days[i]; });
  return on.length === 0 ? '曜日を1つ以上選んでください' : (on.length === 7 ? '毎日' : on.join('・')) + ' ' + rem.time + '（' + rem.months + 'か月）';
}
function remRender() {
  var one = function (i) { return btn(DAYS[i], rem.days[i], 'remToggle(' + i + ')'); };
  $('remDays1').innerHTML = [0, 1, 2, 3, 4].map(one).join('');
  $('remDays2').innerHTML = [5, 6].map(one).join('');
  var eq = function (a) { return a.join() === rem.days.join(); };
  $('remPreset').innerHTML = btn('毎日', eq([1, 1, 1, 1, 1, 1, 1]), 'remPreset([1,1,1,1,1,1,1])')
    + btn('平日', eq([1, 1, 1, 1, 1, 0, 0]), 'remPreset([1,1,1,1,1,0,0])') + btn('土日', eq([0, 0, 0, 0, 0, 1, 1]), 'remPreset([0,0,0,0,0,1,1])');
  var o = '', h;
  for (h = 5; h <= 21; h++) { ['00', '30'].forEach(function (mm) { var v = (h < 10 ? '0' : '') + h + ':' + mm; o += '<option' + (v === rem.time ? ' selected' : '') + '>' + v + '</option>'; }); }
  $('remTime').innerHTML = o;
  o = ''; [1, 3, 6, 12].forEach(function (n) { o += '<option value="' + n + '"' + (n === rem.months ? ' selected' : '') + '>' + n + 'か月</option>'; });
  $('remMonths').innerHTML = o;
  $('remSum').textContent = remText();
  $('remTop').textContent = '　現在の設定：' + remText();
  fit();
}
$('remAdd').onclick = function () {
  var js = []; rem.days.forEach(function (on, i) { if (on) js.push((i + 1) % 7); }); // 画面は月=0 → reminder.js は日=0
  if (!js.length) { $('remSum').innerHTML = '<span class="miss">⚠ 曜日を1つ以上選んでください</span>'; return; }
  rem.seq = FarmReminder.nextSeq(rem); remStore();
  var appUrl = location.origin + location.pathname;
  var ics = FarmReminder.buildIcs({ id: rem.id, seq: rem.seq, days: js, time: rem.time, months: rem.months }, new Date(), appUrl);
  download(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), '作業記録のお知らせ.ics');
  $('remSum').textContent = remText() + '：予定を作りました。開いたカレンダーで保存してください';
};

// ブラウザに「消さないで」と頼む（効く環境のみ）
if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }

// オフラインで開けるように（https または localhost のときだけ有効）
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').catch(function () {}); }

route();
// 同意済みなのにサーバーへ届いていない版があれば、起動時に送る（同意し直した記録の取りこぼし防止）
if (REMOTE && store.creds() && store.hasConsent(FarmConsent.VERSION)) queueConsent();
flushNow();
