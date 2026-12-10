/* テストの入口：node tests/run.js */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

/* GAS は画面のスクリプト中の「//」以降を消してしまうので、コメント以外の「//」を禁止する */
const html = fs.readFileSync(path.join(root, 'src/Index.html'), 'utf8');
const js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const bad = js.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /\/\//.test(l) && !/^\s*\/\//.test(l) && !/\s\/\/\s/.test(l));
if (bad.length) { console.error('Index.html のスクリプトに「//」があります:', bad); process.exit(1); }
new Function(js); /* 構文チェック */

require('./server.test.js');
require('../receiver/test/receiver.test.js');
console.log('all tests passed');
