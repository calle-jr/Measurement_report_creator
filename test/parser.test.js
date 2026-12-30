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
  assert.equal(v('-10.1_µS').unit, 'µs');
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
  const unknown = SDR.combine([one(cut + '\nTorque=3_Nm', 'new.txt')]);
  assert.equal(unknown.measurements.length, 0);
  assert.match(unknown.warnings[0].text, /not recognised/);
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
  const form = SDR.buildReport({ details: { system: { owner: evil } }, title: '', range: { from: '', to: '' }, types: [], measurements, notes: [], warnings: [], created: '', assets: { css: '', plotly: '', runtime: '' } });
  assert.ok(form.includes('Owner') && !form.includes('<img'));
});

// The real example files are not in git, so this runs only where they are present. It holds for any set of files.
const root = path.join(__dirname, '..', 'examples');
const examples = (fs.existsSync(root) ? fs.readdirSync(root) : []).filter(f => /Results\.txt$/.test(f));
test('example files are read completely', { skip: !examples.length }, () => {
  const parsed = examples.map(f => one(fs.readFileSync(path.join(root, f), 'utf8'), f));
  assert.deepEqual(SDR.combine(parsed).warnings.filter(w => !/^Reading at 0 Hz/.test(w.text)), []);
  for (const p of parsed) for (const m of p.measurements) {
    if (/^(zen|rpm|wf|sweep|spot|agc)/.test(p.file)) assert.equal(m.type, /^[a-z]+/.exec(p.file)[0], p.file);
  }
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

const build = (measurements, more = {}) => SDR.buildReport(Object.assign({ title: '', range: { from: '', to: '' }, types: SDR.TYPES.map(t => t.id), measurements, notes: [], warnings: [], created: '', assets: { css: '', plotly: '', runtime: '' } }, more));
const rec = (name, ...lines) => one([SEP, 'Date=2026-01-01', 'Time=10:00:00', ...lines].join('\n'), name).measurements;
const agc = (time, l1, l2) => one([SEP, 'Date=2026-01-01', 'Time=' + time, 'preGain=true', 'gainCh1=34.5_dB', `LevelCh1=${l1}_Vp`, `LevelCh2=${l2}_Vp`].join('\r\n'), 'agcResults.txt');

test('spot frequencies and AGC levels are recognised', () => {
  const s = sweep('2026-01-01', '10:00:00', ['10:00:01;1;2;1000']);
  assert.equal(one(s, 'sweepResults.txt').measurements[0].type, 'sweep');
  assert.equal(one(s, 'spotResults.txt').measurements[0].type, 'spot');
  assert.equal(one(s.replace('Gain Ch1', 'Step table=Octave\r\nGain Ch1'), 'x.txt').measurements[0].type, 'spot');
  const c = SDR.combine([agc('10:00:00', 7, 7)]);
  assert.deepEqual([c.measurements.length, c.references.length, c.warnings.length], [0, 1, 0]);
});

test('dB values use the AGC level closest in time, per channel', () => {
  const { references } = SDR.combine([agc('09:00:00', 1, 1), agc('10:01:00', 10, 5), agc('12:00:00', 2, 2)]);
  const m = one(sweep('2026-01-01', '10:00:00', ['10:00:01;1;5;1000', '10:00:02;10;0;2000'])).measurements[0];
  const ref = SDR.reference(references, m);
  assert.deepEqual(ref.v, [10, 5]);
  const c = [1, 2].map(ch => SDR.curve(SDR.sweepPoints(m), ch, 'agc', ref));
  assert.ok(Math.abs(c[0][0] + 20) < 1e-9 && Math.abs(c[0][1]) < 1e-9 && Math.abs(c[1][0]) < 1e-9);
  assert.equal(c[1][1], null);
  assert.equal(SDR.reference([], m), null);
  assert.ok(build([m], { references }).includes('−20.00'));
  assert.ok(build([m]).includes('No AGC reference level'));
});

test('diagram limits', () => {
  const z = (v, g, y) => SDR.zone(v, g, y);
  assert.deepEqual([5, -5, 5.1, 10, -10.1].map(v => z(v, 5, 10)), ['Good', 'Good', 'OK', 'OK', 'Not good']);
  assert.deepEqual([0, 0.1, 0.2, 0.3].map(v => z(v, 0.1, 0.2)), ['Good', 'Good', 'OK', 'Not good']);
  assert.deepEqual([45.33 - 45, 44.33 - 45, 44.32 - 45].map(v => z(v, 0.33, 0.67)), ['Good', 'OK', 'Not good']);
});

test('azimuth, speed, zenith, and wow and flutter show the agreed contents', () => {
  const track = (n, a, b, ct, ph) => [`- Track ${n} -`, 'Level Ch1=6.4_Vp', 'Level Ch2=3.1_Vp', `CT ${a}/${b}=${ct}_dB`, `Phase ${b} vs ${a}=${ph}_°`];
  const azi = build(rec('aziResults.txt', 'Filter Ch1=70Hz-22kHz', 'Filter Ch2=70Hz-22kHz', 'CAL Ch1=0.10_dB', ...track('A2', 'Ch1', 'Ch2', '31.0', 153), ...track('A3', 'Ch2', 'Ch1', '28.5', 118)));
  for (const s of ['Track A2 (L-&gt;R)', 'Track A3 (R-&gt;L)', '<dd>70Hz-22kHz</dd>', 'Δ CT <b>+2.5 dB</b>', 'OK: within ±3 dB', '<li class="ch1">Phase Ch2 vs Ch1 <b>153°</b>', '<li class="ch2">Phase Ch1 vs Ch2 <b>118°</b>']) assert.ok(azi.includes(s), s);
  const rpm = build(rec('rpmResults.txt', '- Track A10 -', 'Speed33=33.32_rpm', 'Speed45=40.51_rpm'));
  for (const s of ['Good: within ±0.33 rpm', 'Not good: above ±0.67 rpm', '−4.49 rpm from 45']) assert.ok(rpm.includes(s), s);
  const wf = build(rec('wfResults.txt', '- Track A10 -', 'W&F=0.1_% 2-Sigma', 'Mod. frequency= 7_Hz', 'Speed=33.61_rpm'));
  for (const s of ['Wow &amp; Flutter AES6-2008', 'W&amp;F (% 2-sigma)', 'Modulation Frequency (Hz)', 'Speed (rpm)', 'Good: up to 0.1%']) assert.ok(wf.includes(s), s);
  assert.ok(build(rec('zenResults.txt', '- Track A5 -', 'Delay Ch2 vs Ch1=-10.1_µS')).includes('Not good: above ±10 µs'));
});

test('sections come in the agreed order', () => {
  const ids = [...build([]).matchAll(/<section class="type" id="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ['zen', 'azi', 'rpm', 'wf', 'man', 'sweep', 'spot']);
});

test('report details are checked and empty ones left out', () => {
  const { config, problems } = SDR.parseConfig(JSON.stringify({ details: { system: { owner: ' Test ', geometry: 'Wrong', tonearmLength: 9 }, tracking: { antiskating: '1.5', antiskatingUnit: 'mm', vtf: 'x' }, nope: {} } }));
  assert.equal(problems.length, 3);
  assert.deepEqual(SDR.detailLines(config.details), [
    { type: undefined, title: 'System info', items: [['Owner', 'Test'], ['Tonearm length', '9 inches']] },
    { type: undefined, title: 'VTF & AS', items: [['Antiskating', '1.5 mm']] }]);
});

test('details: one decimal, plus sign, range, other, and test records in their own section', () => {
  const read = details => { const r = SDR.parseConfig(JSON.stringify({ details })); assert.deepEqual(r.problems, []); return r.config.details; };
  const items = d => Object.fromEntries(SDR.detailLines(read(d)).flatMap(s => s.items));
  assert.deepEqual(items({ tracking: { vtf: '2', antiskating: '1.5', trackingAbility: '18' } }), { VTF: '2.0 gram', Antiskating: '1.5 gram', 'Tracking ability': '+18 dB' });
  assert.equal(items({ system: { recommendedVtf: '1.8', recommendedVtfTo: '2.2' } })['Recommended VTF'], '1.8 – 2.2 gram');
  assert.equal(items({ system: { recommendedVtf: '2.2', recommendedVtfTo: '1.8' } })['Recommended VTF'], '1.8 – 2.2 gram');
  assert.equal(items({ system: { recommendedVtf: '2' } })['Recommended VTF'], '2.0 gram');
  assert.equal(items({ system: { geometry: 'Other', geometryOther: 'Custom' } }).Geometry, 'Other: Custom');
  assert.equal(items({ system: { geometry: 'Stevenson', geometryOther: 'Custom' } }).Geometry, 'Stevenson');
  const m = one(man('2026-01-01', '10:00:00', 100)).measurements;
  const html = build(m, { details: read({ man: { testRecord: 'REC-M', track: 'T1' }, spot: { testRecord: 'REC-S' } }) });
  assert.ok(html.indexOf('REC-M') > html.indexOf('id="man"') && html.indexOf('REC-M') < html.indexOf('id="sweep"'));
  assert.ok(!html.includes('REC-S')); // there are no spot frequencies in this report
});

test('manual measurements use the AGC level without gain', () => {
  const { references } = SDR.combine([agc('10:00:00', 10, 5)]);
  const html = build(one(man('2026-01-01', '10:00:00', 100, '1.00', '5.00', '20.00')).measurements, { references });
  for (const s of ['Level Ch1 (dB re AGC)', '−20.00', '+0.00']) assert.ok(html.includes(s), s);
});

test('several measurements: one diagram, and a picker that starts with nothing selected', () => {
  const sweeps = [1, 2, 3].flatMap(d => one(sweep('2026-01-0' + d, '10:00:00', ['10:00:01;1;2;100', '10:00:02;1;2;1000'])).measurements);
  const html = build(sweeps);
  assert.equal(html.match(/class="chart"/g).length, 1);
  assert.equal(html.match(/data-item="/g).length, 3);
  assert.equal(html.match(/type="checkbox"/g).length, 3);
  assert.ok(!/checked/.test(html));
  assert.ok(!build(sweeps.slice(0, 1)).includes('type="checkbox"'));
  const zen = build([...rec('zenResults.txt', '- Track A5 -', 'Delay Ch2 vs Ch1=1_µS'), ...rec('zenResults.txt', '- Track A5 -', 'Delay Ch2 vs Ch1=6_µS')]);
  assert.equal(zen.match(/type="checkbox"/g).length, 2);
  assert.ok(zen.includes('Good: within ±5 µs') && zen.includes('OK: within ±10 µs'));
});

test('readings left out are gone from the saved report, but can be put back in the preview', () => {
  const { measurements } = SDR.combine([one([1, 2, 3, 4].map(n => man('2026-01-01', '10:0' + n + ':30', n * 100, n + '.11', n + '.22')).join('\n'), 'manResults.txt'),
    one(sweep('2026-01-02', '10:00:00', ['10:00:01;1.01;2;100', '10:00:02;7.77;8.88;500', '10:00:03;1.03;2;1000']), 'sweepResults.txt')]);
  const base = { title: '', range: { from: '', to: '' }, types: ['man', 'sweep'], measurements, notes: [], warnings: [], created: '', assets: { css: '', plotly: '', runtime: '' } };
  const omit = new Set([String(measurements[1].id), SDR.rowId(measurements[4], 1)]);
  const saved = SDR.buildReport({ ...base, omit });
  for (const gone of ['2.11', '2.22', '7.77', '8.88', 'data-reading', 'left out']) assert.ok(!saved.includes(gone), gone);
  assert.ok(saved.includes('3 readings') && saved.includes('2 points')); // the gap does not split the session
  const edit = SDR.buildReport({ ...base, omit, edit: true });
  assert.equal(edit.match(/data-reading="/g).length, 7);
  assert.equal(edit.match(/<tr class="out">/g).length, 2);
  const charts = SDR.buildReport({ ...base, omit, edit: true, chartsOnly: true });
  assert.deepEqual(charts.map(c => c.curves[0].f), [[100, 300, 400], [100, 1000]]);
  const none = SDR.buildReport({ ...base, omit: new Set(measurements.slice(0, 4).map(m => String(m.id))) });
  assert.ok(!none.includes('id="man"') && none.includes('id="sweep"'));
});
