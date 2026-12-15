// サーバー（Apps Script）との通信。送信は必ずここを通す。例外は出さず、ログも残さない
(function (root) {
  var KNOWN = ['auth', 'locked', 'bad', 'server'];
  var NET = { ok: false, error: 'network' };

  function fail(code) { return { ok: false, error: code }; }

  function createApi(opts) {
    opts = opts || {};
    var fetchFn = typeof opts.fetchFn === 'function' ? opts.fetchFn
      : (typeof fetch === 'function' ? function (u, i) { return fetch(u, i); } : null);
    var endpoint = typeof opts.endpoint === 'string' ? opts.endpoint : '';
    var timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 15000;
    var setT = opts.setTimeoutFn || (typeof setTimeout === 'function' ? setTimeout : null);
    var clearT = opts.clearTimeoutFn || (typeof clearTimeout === 'function' ? clearTimeout : null);

    function call(body, waitMs) {
      var ms = typeof waitMs === 'number' && waitMs > 0 ? waitMs : timeoutMs;
      return new Promise(function (resolve) {
        var done = false, timer = null, ctrl = null;
        function finish(v) {
          if (done) return;
          done = true;
          try { if (timer !== null && clearT) clearT(timer); } catch (e) {}
          resolve(v);
        }
        try {
          if (!endpoint || !fetchFn) return finish(fail('network'));
          if (typeof AbortController === 'function') { try { ctrl = new AbortController(); } catch (e) { ctrl = null; } }
          if (setT) {
            timer = setT(function () {
              try { if (ctrl) ctrl.abort(); } catch (e) {}
              finish(fail('network'));
            }, ms);
          }
          var init = {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(body),
            redirect: 'follow',
            credentials: 'omit'
          };
          if (ctrl) init.signal = ctrl.signal;
          Promise.resolve(fetchFn(endpoint, init)).then(function (res) {
            if (!res || !res.ok) return finish(fail('network'));
            return res.text().then(function (t) {
              var j;
              try { j = JSON.parse(t); } catch (e) { return finish(fail('network')); }
              if (!j || typeof j !== 'object' || Array.isArray(j) || typeof j.ok !== 'boolean') return finish(fail('network'));
              if (!j.ok && KNOWN.indexOf(j.error) < 0) j = { ok: false, error: 'server' };
              finish(j);
            });
          }).then(null, function () { finish(fail('network')); });
        } catch (e) { finish(fail('network')); }
      });
    }

    // 最後の送信の失敗理由（成功で null）。送信待ちの契約は変えず、画面が理由を知るための覚え
    var lastErr = null;
    function lastError() { return lastErr; }
    function clearError() { lastErr = null; }

    // 招待コードを1回だけ使い、この端末の鍵（token）・名前・圃場を受け取る。
    // token は端末が作った鍵。応答が届かなくても、同じコード＋同じ鍵で送り直せば通る（サーバーが同じ結果を返す）。
    // サーバーの初回起動は遅いことがあるので、待ち時間を長めにとる
    var REDEEM_MS = 45000;
    function redeem(code, token) {
      var body = { action: 'redeem', code: code };
      if (typeof token === 'string' && token) body.token = token;
      return call(body, Math.max(REDEEM_MS, timeoutMs));
    }
    // 鍵で名前と圃場を取り直す
    function refresh(token) { return call({ action: 'login', token: token }); }

    function sender(creds, deviceId) {
      return function send(item) {
        var c = typeof creds === 'function' ? creds() : creds;
        if (!c || !c.token) return Promise.resolve(false);
        var p = (item && item.payload) || {};
        var body;
        if (item && item.kind === 'record') body = { action: 'record', token: c.token, record: p };
        else if (item && item.kind === 'consent') body = { action: 'consent', token: c.token, version: p.version, at: p.at, deviceId: p.deviceId || deviceId };
        else if (item && item.kind === 'opinion') body = { action: 'opinion', token: c.token, text: p.text };
        else return Promise.resolve('drop');
        return call(body).then(function (r) {
          if (r.ok) { lastErr = null; return true; }
          lastErr = r.error;
          // 手伝い未回答（null）の記録は、旧サーバーだと bad になる。捨てずに残し、サーバー更新後に送る
          if (r.error === 'bad' && item.kind === 'record' && p.helpers === null) return false;
          return r.error === 'bad' ? 'drop' : false;
        });
      };
    }

    return { call: call, redeem: redeem, refresh: refresh, sender: sender, lastError: lastError, clearError: clearError, errorText: errorText };
  }

  function errorText(code) {
    if (code === 'auth') return '招待コードが違うか、使用済み・期限切れです。もう一度ご確認のうえ、だめなら提供者に新しいコードをお願いしてください。';
    if (code === 'network') return '電波のあるところで、もう一度お試しください。';
    return 'うまくいきませんでした。しばらくしてからお試しください。';
  }

  var api = { createApi: createApi, errorText: errorText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmApi = api;
})(typeof window !== 'undefined' ? window : this);
