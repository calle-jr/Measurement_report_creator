// Reads the text files written by the measurement box. No browser APIs, so it can be tested in Node.
(function (root) {
  'use strict';
  const SDR = root.SDR = root.SDR || {};

  // In report order.
  SDR.TYPES = [
    { id: 'zen', label: 'Zenith' },
    { id: 'azi', label: 'Azimuth' },
    { id: 'rpm', label: 'Speed "RPM"' },
    { id: 'wf', label: 'Wow & Flutter AES6-2008' },
    { id: 'man', label: 'Manual measurements' },
    { id: 'sweep', label: 'Frequency sweep' },
    { id: 'spot', label: 'Spot frequencies' }
  ];
  SDR.typeLabel = id => (SDR.TYPES.find(t => t.id === id) || { label: id }).label;

  const SEPARATOR = /^\*{5,}$/;
  const RULE = /^-{5,}$/;
  const TRACK = /^-\s*([^-=].*?)\s*-$/;
  const NUMBER = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;

  // Accepts decimal point or comma. Returns null for anything that is not entirely a number.
  function toNumber(text) {
    const s = String(text).trim();
    return NUMBER.test(s) ? Number(s.replace(',', '.')) : null;
  }
  SDR.toNumber = toNumber;

  // "+0.00_dB" -> { num: 0, value: "+0.00", unit: "dB" };  "2.0_% 2-Sigma" keeps the note separately.
  function parseValue(raw) {
    const text = raw.trim();
    const i = text.indexOf('_');
    if (i > 0) {
      const num = toNumber(text.slice(0, i));
      if (num !== null) {
        const [unit, ...note] = text.slice(i + 1).trim().split(/\s+/);
        return {
          num, value: text.slice(0, i).trim(),
          unit: { mS: 'ms', '\u00b5S': '\u00b5s', '\u03bcS': '\u00b5s', Sec: 's' }[unit] || unit, // the box writes seconds as S
          note: note.join(' ')
        };
      }
    }
    return { num: toNumber(text), value: text.replace(/_/g, ' '), unit: '', note: '' };
  }
  SDR.parseValue = parseValue;

  function validDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function normalTime(s) {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s || '');
    if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] || 0) > 59) return null;
    return m[1].padStart(2, '0') + ':' + m[2] + ':' + (m[3] || '00');
  }

  function detectType(rec, fileName) {
    const has = re => rec.fields.some(f => re.test(f.name));
    const byName = (/^(sweep|spot|man|azi|zen|rpm|wf|agc)/i.exec(fileName.split('/').pop()) || ['', 'other'])[1].toLowerCase();
    if (rec.sweep) return has(/^Step table$/i) || byName === 'spot' ? 'spot' : 'sweep';
    if (has(/^(preGain|pgaPreGain|LevelCh1)$/i)) return 'agc'; // reference levels, not a section of the report
    if (has(/^W&F/i)) return 'wf';
    if (has(/^Speed ?\d+$/i)) return 'rpm';
    if (has(/^Delay\b/i)) return 'zen';
    if (has(/^(CT|Phase)\b/i)) return 'azi';
    if (has(/^Frequency$/i) && has(/^Level Ch[12]$/i) && !rec.fields.some(f => f.track)) return 'man';
    return byName;
  }

  // Returns { file, isMeasurement, measurements, warnings: [{ file, line, text }] }.
  SDR.parseFile = function (fileName, text) {
    const warnings = [];
    const warn = (line, msg) => warnings.push({ file: fileName, line, text: msg });
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    const isMeasurement = lines.some(l => SEPARATOR.test(l.trim())) && lines.some(l => /^\s*Date\s*=/i.test(l));
    if (!isMeasurement) return { file: fileName, isMeasurement, measurements: [], warnings };

    const records = [];
    let rec = null, track = '';
    const start = line => {
      rec = { file: fileName, line, dateText: null, timeText: null, fields: [], sweep: null, raw: [] };
      track = '';
      records.push(rec);
    };

    lines.forEach((full, i) => {
      const n = i + 1, line = full.trim();
      if (SEPARATOR.test(line)) return start(n);
      if (!line) return;
      const eq = line.indexOf('=');
      const name = eq > 0 ? line.slice(0, eq).trim() : '';
      const isDate = /^date$/i.test(name);
      if (!rec && !isDate) return warn(n, 'Text before the first measurement was ignored: ' + line.slice(0, 80));
      if (!rec) start(n);
      else if (isDate && rec.dateText !== null) {
        warn(n, 'A new date without a separator line before it; treated as a new measurement.');
        start(n);
      }
      rec.raw.push(line);

      if (isDate) { rec.dateText = line.slice(eq + 1).trim(); return; }
      if (/^time$/i.test(name) && rec.timeText === null) { rec.timeText = line.slice(eq + 1).trim(); return; }
      if (RULE.test(line)) { rec.sweep = rec.sweep || { columns: null, rows: [] }; return; }
      if (rec.sweep && eq < 0) return sweepLine(rec, line, n);
      if (eq > 0) {
        rec.fields.push(Object.assign({ name, track, raw: line.slice(eq + 1).trim() }, parseValue(line.slice(eq + 1))));
        return;
      }
      const t = TRACK.exec(line);
      if (t) { track = t[1]; return; }
      warn(n, 'Line not understood: ' + line.slice(0, 80));
    });

    function sweepLine(rec, line, n) {
      const sweep = rec.sweep;
      const cells = line.split(';').map(s => s.trim());
      if (!sweep.columns && /[a-z]/i.test(line)) {
        // The box writes the heading as "time;ch1;ch2:freq", with a colon before the last column.
        const cols = line.split(/[;:]/).map(s => s.trim().toLowerCase());
        if (cols.includes('freq')) { sweep.columns = cols; return; }
      }
      const cols = sweep.columns || (sweep.columns = ['time', 'ch1', 'ch2', 'freq']);
      const cell = name => cols.indexOf(name) < 0 ? '' : cells[cols.indexOf(name)];
      const freq = cells.length === cols.length ? toNumber(cell('freq')) : null;
      const ch1 = toNumber(cell('ch1') || ''), ch2 = toNumber(cell('ch2') || '');
      if (freq === 0 && (ch1 !== null || ch2 !== null)) {
        return warn(n, 'Reading at 0 Hz was left out, because it has no place on a frequency axis: ' + line.slice(0, 80));
      }
      if (!(freq > 0) || (ch1 === null && ch2 === null)) {
        return warn(n, 'Sweep row could not be read and was left out: ' + line.slice(0, 80));
      }
      if ((cols.includes('ch1') && ch1 === null) || (cols.includes('ch2') && ch2 === null)) {
        warn(n, 'Sweep row has a level that could not be read: ' + line.slice(0, 80));
      }
      sweep.rows.push({ rawLine: rec.raw.length - 1, time: cell('time') || '', ch1, ch2, freq, text: { ch1: cell('ch1') || '', ch2: cell('ch2') || '', freq: cell('freq') } });
    }

    const measurements = [];
    for (const r of records) {
      if (!r.raw.length) { warn(r.line, 'Empty measurement was left out.'); continue; }
      if (!validDate(r.dateText)) {
        warn(r.line, 'Measurement left out because its date is ' + (r.dateText ? 'not valid: ' + r.dateText : 'missing') + '.');
        continue;
      }
      let time = normalTime(r.timeText);
      if (time === null) {
        warn(r.line, 'Time is ' + (r.timeText ? 'not valid: ' + r.timeText : 'missing') + '. 00:00:00 is used.');
        time = '00:00:00';
      }
      const type = detectType(r, fileName);
      if (r.sweep && !r.sweep.rows.length) warn(r.line, 'Sweep from ' + r.dateText + ' ' + time + ' has no readable points.');
      else if (!r.sweep && !r.fields.length) warn(r.line, 'Measurement from ' + r.dateText + ' ' + time + ' has no values.');
      measurements.push({
        type, file: fileName, line: r.line, date: r.dateText, time, stamp: r.dateText + 'T' + time,
        fields: r.fields, sweep: r.sweep, raw: r.raw
      });
    }
    return { file: fileName, isMeasurement, measurements, warnings };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
