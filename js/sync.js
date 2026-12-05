// 送信待ち（outbox）。サーバーへ未送信のものだけを端末に残す。ネットワークは扱わない
(function (root) {
  var KEY = 'fr.outbox';
  var KINDS = ['record', 'consent', 'opinion'];

  function validItem(it) {
    return !!it && typeof it === 'object' && typeof it.id === 'string' && it.id !== '' &&
      KINDS.indexOf(it.kind) >= 0 &&
      !!it.payload && typeof it.payload === 'object' && !Array.isArray(it.payload);
  }

  function createOutbox(storage) {
    var running = false;

    // 戻り値 {ok, list}。ok=false は読めない/壊れている（上書きしない）
    function read() {
      var raw;
      try { raw = storage.getItem(KEY); } catch (e) { return { ok: false, list: [] }; }
      if (raw === null || raw === undefined) return { ok: true, list: [] };
      try {
        var v = JSON.parse(raw);
        return Array.isArray(v) ? { ok: true, list: v } : { ok: false, list: [] };
      } catch (e) { return { ok: false, list: [] }; }
    }
    function write(list) {
      try { storage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
    }

    function enqueue(item) {
      if (!validItem(item)) return false;
      var q = read();
      if (!q.ok) return false;
      if (q.list.some(function (x) { return x && x.id === item.id; })) return true;
      q.list.push({ id: item.id, kind: item.kind, payload: item.payload });
      return write(q.list);
    }

    function pending() {
      var q = read();
      return q.ok ? JSON.parse(JSON.stringify(q.list)) : [];
    }

    // 送信済みの1件を、保存データを読み直したうえで取り除く
    function removeById(id) {
      var q = read();
      if (!q.ok) return false;
      var out = [];
      var removed = false;
      q.list.forEach(function (x) {
        if (!removed && x && x.id === id) removed = true;
        else out.push(x);
      });
      return write(out);
    }

    function flush(send) {
      if (running) {
        return Promise.resolve({ sent: 0, dropped: 0, remaining: pending().length, stopped: false, busy: true });
      }
      running = true;
      var sent = 0, dropped = 0;

      function result(stopped) {
        return { sent: sent, dropped: dropped, remaining: pending().length, stopped: stopped, busy: false };
      }
      function step() {
        var q = read();
        if (!q.ok) return result(true);
        if (!q.list.length) return result(false);
        var item = q.list[0];
        return Promise.resolve().then(function () { return send(JSON.parse(JSON.stringify(item))); })
          .then(function (r) { return r; }, function () { return false; })
          .then(function (r) {
            if (r !== true && r !== 'drop') return result(true);
            if (r === true) sent++; else dropped++;
            if (!removeById(item.id)) return result(true);
            return step();
          });
      }

      return Promise.resolve().then(step).then(function (res) { running = false; return res; },
        function (e) { running = false; throw e; });
    }

    return { enqueue: enqueue, pending: pending, flush: flush };
  }

  var api = { createOutbox: createOutbox, KEY: KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmSync = api;
})(typeof window !== 'undefined' ? window : this);
