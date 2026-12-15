// 端末内の保存（localStorage）。保存に失敗したら false を返し、例外は漏らさない
(function (root) {
  var KEYS = {
    device: 'fr.device', profile: 'fr.profile', consent: 'fr.consent',
    fields: 'fr.fields', usage: 'fr.usage', records: 'fr.records', opinions: 'fr.opinions', reminder: 'fr.reminder',
    creds: 'fr.creds', consentSync: 'fr.consentSync', owner: 'fr.owner', pendingRedeem: 'fr.pendingRedeem'
  };

  function createStore(storage) {
    function get(key, fallback) {
      try {
        var v = storage.getItem(key);
        return v === null || v === undefined ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    }
    function set(key, val) {
      try { storage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
    }
    function newId() {
      return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }

    return {
      get: get,
      set: set,
      newId: newId,
      deviceId: function () {
        var id = get(KEYS.device, null);
        if (!id) { id = newId(); set(KEYS.device, id); }
        return id;
      },
      profile: function () { return get(KEYS.profile, null); },
      saveProfile: function (p) {
        var name = String((p && p.name) || '').trim();
        if (!name) return false;
        return set(KEYS.profile, { name: name });
      },
      hasConsent: function (version) {
        var c = get(KEYS.consent, null);
        return !!c && c.version === version;
      },
      saveConsent: function (version, at) { return set(KEYS.consent, { version: version, at: at }); },
      consentAt: function () { var c = get(KEYS.consent, null); return c && typeof c.at === 'string' ? c.at : null; },
      creds: function () {
        var c = get(KEYS.creds, null);
        return c && typeof c.name === 'string' && typeof c.token === 'string' && c.token ? { name: c.name, token: c.token } : null;
      },
      // creds は「この端末の鍵」と、サーバーが返した名前（名前キー）
      saveCreds: function (c) { return set(KEYS.creds, { name: String(c.name), token: String(c.token) }); },
      clearCreds: function () { try { storage.removeItem(KEYS.creds); } catch (e) { set(KEYS.creds, null); } },
      // 招待コードを使う途中の鍵。成功するまで同じコードには同じ鍵を使う（送り直しでコードが無駄にならない）
      pendingRedeem: function () {
        var v = get(KEYS.pendingRedeem, null);
        return v && typeof v.code === 'string' && typeof v.token === 'string' ? { code: v.code, token: v.token } : null;
      },
      savePendingRedeem: function (code, token) { return set(KEYS.pendingRedeem, { code: String(code), token: String(token) }); },
      clearPendingRedeem: function () { try { storage.removeItem(KEYS.pendingRedeem); } catch (e) { set(KEYS.pendingRedeem, null); } },
      owner: function () { var v = get(KEYS.owner, null); return typeof v === 'string' && v ? v : null; },
      saveOwner: function (name) { return set(KEYS.owner, String(name)); },
      clearConsentState: function () { set(KEYS.consent, null); set(KEYS.consentSync, null); },
      consentSyncedVersion: function () { var v = get(KEYS.consentSync, null); return typeof v === 'string' ? v : null; },
      markConsentSynced: function (version) { return set(KEYS.consentSync, String(version)); },
      fields: function () { return get(KEYS.fields, []); },
      saveFields: function (list) { return set(KEYS.fields, list); },
      usage: function () { return get(KEYS.usage, {}); },
      touchField: function (group, ms) {
        var u = get(KEYS.usage, {});
        u[group] = ms;
        return set(KEYS.usage, u);
      },
      records: function () {
        var r = get(KEYS.records, []);
        return Array.isArray(r) ? r : [];
      },
      addRecord: function (rec) {
        // 保存データが壊れているときは上書きしない（過去の記録を守る）
        var raw = null;
        try { raw = storage.getItem(KEYS.records); } catch (e) { return false; }
        if (raw !== null && raw !== undefined) {
          try { if (!Array.isArray(JSON.parse(raw))) return false; } catch (e) { return false; }
        }
        var list = this.records();
        if (list.some(function (x) { return x.id === rec.id; })) return true;
        list.push(rec);
        return set(KEYS.records, list);
      },
      lastRecord: function () {
        var list = this.records();
        return list.length ? list[list.length - 1] : null;
      }
    };
  }

  var api = { createStore: createStore, KEYS: KEYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmStore = api;
})(typeof window !== 'undefined' ? window : this);
