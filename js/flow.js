// ログイン・画面遷移の判定（画面には触らない純関数）
(function (root) {
  function nfkc(s) { s = String(s === null || s === undefined ? '' : s); return s.normalize ? s.normalize('NFKC') : s; }
  function normKey(s) { return nfkc(s).replace(/\s+/g, ''); }

  // 招待コード：8文字（紛らわしい 0 O 1 I L を除く英数字）。全角・小文字・空白・ハイフンは許す。サーバーの normalizeCode と同じ
  var CODE_RE = /^[2-9A-HJKMNP-Z]{8}$/;
  function parseInvite(raw) {
    var t = nfkc(raw).toUpperCase().replace(/[\s\-‐－ー―]+/g, '');
    if (!t) return { ok: false, reason: 'empty' };
    if (!CODE_RE.test(t)) return { ok: false, reason: 'form' };
    return { ok: true, code: t };
  }
  // 招待のリンク（…#invite=ABCDEFGH）からコードを取り出す。なければ ''
  function inviteFromHash(hash) {
    var m = /(?:^#|&)invite=([^&]*)/.exec(String(hash || ''));
    if (!m) return '';
    var v; try { v = decodeURIComponent(m[1]); } catch (e) { return ''; }
    var p = parseInvite(v);
    return p.ok ? p.code : '';
  }

  // 送信待ちは誰の記録か持たない。送信待ちがあるうちは、持ち主（最後に送信待ちへ入れた人）本人だけが入り直せる
  function canSwitchUser(ownerName, newName, pendingCount) {
    if (!pendingCount) return true;
    if (!ownerName) return false;
    return normKey(ownerName) === normKey(newName);
  }

  function nextRoute(s) {
    if (!s.consented) return 'consent';
    if (s.remote) return (!s.hasCreds || !s.hasName) ? 'login' : 'record';
    if (!s.hasName) return 'name';
    if (!s.fieldCount) return 'fields';
    return 'record';
  }

  // 端末の鍵が無効（再発行・停止された）ときは、送り続けない
  function blockFrom(err) { return err === 'auth' || err === 'locked' ? err : null; }
  function shouldAutoFlush(s) { return !!(s.remote && s.hasCreds && !s.blocked); }

  function syncMessage(s) {
    if (s.blocked === 'auth') return 'この端末の登録が無効になりました。提供者から新しい招待コードを受け取り、設定の「招待コードを入れ直す」で入れてください。';
    if (s.blocked === 'locked') return 'しばらく送信を止めています。時間をおいてから開き直してください。';
    if (s.dropped > 0) return '一部を送れませんでした（この端末には保存されています）' + (s.pending ? '　送信待ち ' + s.pending + '件' : '');
    if (s.pending === 0) return '✓ 送信済み';
    if (s.sending) return '送信中… ' + s.pending + '件';
    return '送信待ち ' + s.pending + '件（ここを押すと今すぐ送ります。電波が戻ると自動でも送ります）';
  }
  function opinionMessage(r, pendingAfter) {
    if (r && r.dropped > 0) return '一部を送れませんでした（この端末には保存されています）';
    if (pendingAfter === 0) return '送りました。ありがとうございます';
    return '電波が戻ったら送ります';
  }

  var api = { blockFrom: blockFrom, shouldAutoFlush: shouldAutoFlush, syncMessage: syncMessage, opinionMessage: opinionMessage, normKey: normKey, parseInvite: parseInvite, inviteFromHash: inviteFromHash, canSwitchUser: canSwitchUser, nextRoute: nextRoute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmFlow = api;
})(typeof window !== 'undefined' ? window : this);
