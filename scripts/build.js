// Packs everything into dist/measurement-report-creator.html. Uses only Node itself.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

let html = read('src/app.html');
function put(marker, text) {
  if (html.split(marker).length !== 2) throw new Error('Expected one ' + marker);
  html = html.replace(marker, () => text);
}
function script(marker, file) {
  const text = read(file);
  if (/<\/script|<!--/i.test(text)) throw new Error(file + ' contains text that would end its script block');
  put(marker, text);
}
put('/*{{app.css}}*/', read('src/app.css'));
put('{{version}}', JSON.parse(read('package.json')).version);
put('{{licences}}', ('Plotly.js 4.4.0 (basic bundle)\n\n' + read('vendor/plotly-LICENSE.txt')).replace(/&/g, '&amp;').replace(/</g, '&lt;'));
script('/*{{report.css}}*/', 'src/report.css');
script('/*{{report-runtime.js}}*/', 'src/report-runtime.js');
for (const f of ['parser.js', 'model.js', 'config.js', 'report.js', 'settings.js', 'details.js', 'app.js']) script(`/*{{${f}}}*/`, 'src/' + f);
script('/*{{plotly}}*/', 'vendor/plotly-basic.min.js');

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/measurement-report-creator.html'), html);
console.log('dist/measurement-report-creator.html', (html.length / 1e6).toFixed(2) + ' MB');
