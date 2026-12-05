// 接続先の設定。空のままなら端末内だけで動く（P1モード）。
// 公開（デプロイ）の手順で、ここに Apps Script のURLを入れる。
// このURLは秘密ではないが、本名と合言葉がなければ使えない。
var FARM_CONFIG = { endpoint: '' };
if (typeof window !== 'undefined') window.FARM_CONFIG = FARM_CONFIG;
if (typeof module !== 'undefined' && module.exports) module.exports = FARM_CONFIG;
