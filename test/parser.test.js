const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/parser.js'); require('../src/model.js'); require('../src/config.js'); require('../src/report.js');
const { SDR } = globalThis;

const SEP = '*****************************';
const man = (date, time, f, l1 = '1.00', l2 = '1.00', gain = '0.00', input = 'Line') =>
  [SEP, 'Date=' + date, 'Time=' + time, 'Input=' + input, 'Filter Ch1=10Hz-60kHz', 'Filter Ch2=10Hz-60kHz',
    `Gain Ch1=${gain}_dB`, `Gain Ch2=${gain}_dB`, `Level Ch1=${l1}_Vp`, `Level Ch2=${l2}_Vp`, `Frequency=${f}_Hz`, '\r'].join('\n');
const sweep = (date, time, rows) => [SEP, 'Date=' + date, 'Time=' + time, 'Gain Ch1=17.50_dB', 'Gain Ch2=17.50_dB', 'Unit for level=Vp',
  'Unit for frequency=Hz', '-----------------', 'time;ch1;ch2:freq', ...rows, '', ''].join('\r\n');
const one = (text, name = 'x.txt') => SDR.parseFile(name, text);

test('values: number, unit, note, comma and padding', () => {
  const v = SDR.parseValue;
  assert.deepEqual(v('+0.00_dB'), { num: 0, value: '+0.00', unit: 'dB', note: '' });
  assert.deepEqual(v('2.0_% 2-Sigma'), { num: 2, value: '2.0', unit: '%', note: '2-Sigma' });
  assert.equal(v(' 4_Hz').num, 4);
  assert.equal(v('-10,1_µS').num, -10.1);
  assert.equal(v('1000_mS').unit, 'ms');
  assert.equal(v('70Hz-22kHz').num, null);
  assert.equal(v('--_dB').num, null);
});

test('several sweeps in one file, mixed line endings', () => {
  const p = one(sweep('2026-01-02', '10:00:00', ['10:00:01;5.5;5.4;22', '10:00:02;6.5;6.4;1000']) + sweep('2026-01-03', '11:00:00', ['11:00:01;1;2;30']), 'sweepResults.txt');
  assert.deepEqual(p.measurements.map(m => [m.type, m.stamp, m.sweep.rows.length]), [['sweep', '2026-01-02T10:00:00', 2], ['sweep', '2026-01-03T11:00:00', 1]]);
  assert.deepEqual(p.warnings, []);
});

test('cut-off and damaged sweep rows are reported, good rows are kept', () => {
  const p = one(sweep('2026-01-02', '10:00:00', ['10:00:01;5.5;5.4;22', '10:00:02;--;6.4;30', '10:00:03;5.5']));
  assert.equal(p.measurements[0].sweep.rows.length, 2);
  assert.equal(p.measurements[0].sweep.rows[1].ch1, null);
  assert.equal(p.warnings.length, 2);
});

test('bad dates are left out with a warning', () => {
  const p = one(man('2026-02-30', '10:00:00', 100) + '\n' + man('2026-02-28', '10:00:00', 100));
  assert.equal(p.measurements.length, 1);
  assert.match(p.warnings[0].text, /2026-02-30/);
});

test('missing separator starts a new measurement; other text files are ignored', () => {
  const p = one(man('2026-01-01', '10:00:00', 100) + '\nDate=2026-01-02\nTime=10:00:00\nFrequency=5_Hz\nLevel Ch1=1_Vp');
  assert.equal(p.measurements.length, 2);
  assert.equal(p.warnings.length, 1);
  assert.equal(one('shopping list\nDate=tomorrow').isMeasurement, false);
});

test('type comes from content, then file name; unknown types survive', () => {
  assert.equal(one(man('2026-01-01', '10:00:00', 100), 'aziResults.txt').measurements[0].type, 'man');
  const cut = `${SEP}\nDate=2026-01-01\nTime=10:00:00\nInput=Line`;
  assert.equal(one(cut, 'sub/aziResults.txt').measurements[0].type, 'azi');
  assert.equal(one(cut + '\nTorque=3_Nm', 'new.txt').measurements[0].type, 'other');
});

test('duplicates are shown once with a note', () => {
  const t = man('2026-01-01', '10:00:00', 100);
  const c = SDR.combine([one(t, 'a.txt'), one(t, 'b.txt')]);
  assert.equal(c.measurements.length, 1);
  assert.match(c.notes[0], /1 measurement in b\.txt also found in a\.txt/);
});

test('date range includes both ends', () => {
  const ms = one([['2026-01-01', '23:59:59'], ['2026-01-02', '00:00:00'], ['2026-01-02', '23:59:59'], ['2026-01-03', '00:00:00']].map(d => man(...d, 100)).join('\n')).measurements;
  const pick = (f, t) => SDR.select(ms, SDR.range(f, t), ['man']).length;
  assert.equal(pick({ date: '2026-01-02' }, { date: '2026-01-02' }), 2);
  assert.equal(pick({ date: '2026-01-02', time: '23:59' }, { date: '2026-01-03', time: '00:00' }), 2);
  assert.equal(pick({ date: '' }, { date: '' }), 4);
  assert.equal(pick({ date: '2026-01-03' }, { date: '2026-01-01' }), 0);
});

test('sessions split on pause and setup, not on gain, and may cross midnight', () => {
  const ms = one([man('2026-01-01', '23:59:00', 100), man('2026-01-02', '00:01:00', 200, '1', '1', '20.00'), man('2026-01-02', '00:03:01', 300), man('2026-01-02', '00:03:02', 300, '1', '1', '0', 'Riaa')].join('\n')).measurements;
  assert.deepEqual(SDR.sessions(ms).map(s => s.length), [2, 1, 1]);
});

test('only steadily stepped sessions are joined with a line', () => {
  const s = fs => one(fs.map((f, i) => man('2026-01-01', '10:00:' + String(10 + i), f)).join('\n')).measurements;
  assert.equal(SDR.isStepped(s([20000, 10000, 5000, 1000, 100])), true);
  assert.equal(SDR.isStepped(s([323, 1037, 324, 980, 306])), false);
});

test('gain is removed from dB curves', () => {
  const pts = SDR.manualPoints(one([man('2026-01-01', '10:00:00', 1000, '1.00', '0.10', '20.00'), man('2026-01-01', '10:00:10', 100, '10.0', '1.00', '40.00')].join('\n')).measurements);
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} vs ${b}`));
  near(SDR.curve(pts, 1, 'db'), [-20, -20]);
  near(SDR.curve(pts, 2, 'rel'), [0, 0]);
  assert.deepEqual(SDR.curve(pts, 1, 'raw'), [10, 1]);
  near([SDR.channelDifference(1, 0.1, 20, 20, 'Vp')], [20]);
  assert.equal(SDR.toDb(0, 'Vp'), null);
  assert.equal(SDR.curve(pts.filter(p => p.f === 100), 1, 'rel'), null);
});

test('text from files cannot become code', () => {
  const evil = '</script><img src=x onerror=alert(1)>';
  const text = [1, 2].map(d => `${SEP}\nDate=2026-01-0${d}\nTime=10:00:00\nInput=${evil}\n- ${evil} -\nDelay Ch2 vs Ch1=-1_${evil}`).join('\n');
  const { measurements } = one(text, 'zenResults.txt');
  const html = SDR.buildReport({ title: evil, range: { from: '', to: '' }, types: ['zen'], measurements, notes: [evil], warnings: [{ file: evil, line: 1, text: evil }], created: '', assets: { css: '', plotly: '', runtime: '' } });
  assert.ok(!html.includes('<img'));
  assert.equal(html.match(/<\/script>/g).length, 3);
});

// The real example files are not in git, so this runs only where they are present.
const root = path.join(__dirname, '..', 'examples');
const examples = (fs.existsSync(root) ? fs.readdirSync(root) : []).filter(f => /Results\.txt$/.test(f));
test('example files', { skip: !examples.length }, () => {
  const parsed = examples.map(f => one(fs.readFileSync(path.join(root, f), 'utf8'), f));
  const c = SDR.combine(parsed), count = {};
  c.measurements.forEach(m => { count[m.type] = (count[m.type] || 0) + 1; });
  assert.deepEqual(c.warnings, []);
  assert.deepEqual(count, { man: 185, azi: 1, zen: 1, rpm: 2, wf: 1, sweep: 1 });
  assert.equal(c.notes.length, 1);
  const s = c.measurements.find(m => m.type === 'sweep');
  assert.equal(s.sweep.rows.length, 59);
  // Every non-empty line of every measurement is kept as raw data.
  const lines = examples.flatMap(f => fs.readFileSync(path.join(root, f), 'utf8').split(/\r\n|\n|\r/)).map(l => l.trim()).filter(l => l && !/^\*+$/.test(l)).length;
  assert.equal(parsed.flatMap(p => p.measurements).reduce((n, m) => n + m.raw.length, 0), lines);
});

test('settings: valid parts are kept, mistakes are described', () => {
  const r = SDR.parseConfig(JSON.stringify({ version: 1, types: { wf: { name: 'Wow' }, nope: { name: 'x' } }, values: { 'Level Ch1': { name: ' Left ', decimals: 9 }, A: 3 }, overrides: { azi: { 'Level Ch1': { decimals: 0 } } }, extra: 1 }));
  assert.equal(r.problems.length, 4);
  const d = SDR.display(r.config);
  assert.equal(d.type('wf'), 'Wow');
  assert.equal(d.type('zen'), 'Zenith');
  assert.equal(d.name('azi', 'Level Ch1'), 'Left');
  assert.equal(d.number('azi', 'Level Ch1', '3.7'), '4');
  assert.equal(d.number('man', 'Level Ch1', '3.7'), '3.7');
  assert.equal(d.name('man', 'Prefered level'), 'Preferred level');
  assert.equal(SDR.parseConfig('{oops').config, null);
  assert.equal(SDR.parseConfig('[]').config, null);
  assert.equal(SDR.display(SDR.parseConfig('{"values":{"__proto__":{"name":"x"}}}').config).name('man', 'constructor'), 'constructor');
});

test('decimals round but never add digits', () => {
  const cases = [['6.5', 2, '6.5'], ['17.50', 1, '17.5'], ['1.005', 2, '1.01'], ['+0.04', 1, '+0.0'], ['-0.04', 1, '0.0'], ['-10,16', 1, '-10,2'], ['9.99', 0, '10'], ['556', 0, '556'], ['.55', 1, '0.6'], ['6.5', undefined, '6.5'], ['n/a', 1, 'n/a']];
  for (const [t, d, want] of cases) assert.equal(SDR.roundText(t, d), want, `${t} to ${d}`);
  assert.equal(SDR.signed(-0.001, 2), '+0.00');
  assert.equal(SDR.signed(-1.26, 1), '−1.3');
});

test('settings reach the report, but not the raw data', () => {
  const { measurements } = one(man('2026-01-01', '10:00:00', 100, '4.41', '4.30'), 'manResults.txt');
  const { config } = SDR.parseConfig('{"types":{"man":{"name":"By hand"}},"values":{"Level Ch1":{"name":"Left <b>","decimals":1},"Ch1 vs Ch2":{"name":"Balance","decimals":3}}}');
  const html = SDR.buildReport({ config, title: '', range: { from: '', to: '' }, types: ['man'], measurements, notes: [], warnings: [], created: '', assets: { css: '', plotly: '', runtime: '' } });
  for (const s of ['By hand', 'Left &lt;b&gt;', '>4.4 Vp<', 'Balance (dB, calculated)', '+0.219', 'Level Ch1=4.41_Vp']) assert.ok(html.includes(s), s);
  assert.ok(!html.includes('4.41 Vp'));
  assert.deepEqual(SDR.unusedNames(SDR.parseConfig('{"values":{"Levle":{"decimals":1},"Level Ch1":{"decimals":1}}}').config, measurements), ['Levle']);
});

test('report file names are distinct and safe', () => {
  const n = t => SDR.reportFileName(t, '2026-11-10T00:00:00', '2026-12-20T23:59:59', '2026-12-23 16:41:05');
  assert.equal(n(''), 'measurements_2026-11-10_to_2026-12-20_created_2026-12-23_164105.html');
  assert.equal(n(' Skivspelare: höger/vänster? '), 'Skivspelare-höger-vänster_2026-11-10_to_2026-12-20_created_2026-12-23_164105.html');
  assert.ok(n('../../x').startsWith('x_'));
});
