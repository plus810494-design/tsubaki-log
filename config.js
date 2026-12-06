// 接続先の設定。空のままなら端末内だけで動く（P1モード）。
// 公開（デプロイ）の手順で、ここに Apps Script のURLを入れる。
// このURLは秘密ではないが、招待コード（端末の鍵）がなければ使えない。
var FARM_CONFIG = { endpoint: 'https://script.google.com/macros/s/AKfycbzjKy07OPYOdnTIckxNv5huDvbpjYnghdL0o1lCGkR15In-gXp4JISang0PM1ulsZpA/exec' };
if (typeof window !== 'undefined') window.FARM_CONFIG = FARM_CONFIG;
if (typeof module !== 'undefined' && module.exports) module.exports = FARM_CONFIG;
