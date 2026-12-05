// 端末の判定（iPhoneでホーム画面に追加していないときの案内）
(function (root) {
  function shouldPromptInstall(ua, standalone, maxTouchPoints) {
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (maxTouchPoints || 0) > 1);
    return ios && !standalone;
  }
  var api = { shouldPromptInstall: shouldPromptInstall };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FarmEnv = api;
})(typeof window !== 'undefined' ? window : this);
