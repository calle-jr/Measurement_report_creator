// Combines parsed files, applies the date range and prepares curves.
(function (root) {
  'use strict';
  const SDR = root.SDR = root.SDR || {};

  SDR.SESSION_GAP_SECONDS = 120;
  const seconds = stamp => Date.parse(stamp + 'Z') / 1000; // difference only; no time zone is involved

  // Sorted by time, with exact duplicates kept once.
  SDR.combine = function (parsedFiles) {
    const seen = new Map(), duplicates = new Map(), measurements = [], references = [], warnings = [];
    for (const p of parsedFiles) {
      warnings.push(...p.warnings);
      for (const m of p.measurements) {
        const key = m.type + '\n' + m.raw.join('\n');
        const first = seen.get(key);
        if (first) {
          const pair = JSON.stringify([m.file, first.file]);
          duplicates.set(pair, (duplicates.get(pair) || 0) + 1);
        } else {
          seen.set(key, m);
          if (m.type === 'agc') references.push(m);
          else if (SDR.TYPES.some(t => t.id === m.type)) measurements.push(m);
          else warnings.push({ file: m.file, line: m.line, text: 'Measurement type not recognised, so it was left out.' });
        }
      }
    }
    measurements.sort((a, b) => a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : 0);
    measurements.forEach((m, i) => { m.id = i; }); // readings are left out by this number
    const notes = [...duplicates].map(([pair, n]) => {
      const [file, first] = JSON.parse(pair);
      return n + (n === 1 ? ' measurement' : ' measurements') + ' in ' + file +
        (file === first ? ' repeated within the file' : ' also found in ' + first) + '; shown once.';
    });
    return { measurements, references, warnings, notes };
  };

  // Both ends are included. A "to" without time covers the whole day; "to" with minutes covers that minute.
  SDR.range = function (from, to) {
    const pad = (t, s) => t.length === 5 ? t + s : t;
    return {
      from: from.date ? from.date + 'T' + pad(from.time || '00:00', ':00') : '',
      to: to.date ? to.date + 'T' + pad(to.time || '23:59', ':59') : ''
    };
  };
  SDR.select = (measurements, range, types) => measurements.filter(m =>
    types.includes(m.type) && (!range.from || m.stamp >= range.from) && (!range.to || m.stamp <= range.to));

  const field = (m, name) => m.fields.find(f => f.name.toLowerCase() === name.toLowerCase());
  SDR.field = field;
  const num = (m, name) => { const f = field(m, name); return f ? f.num : null; };

  // Manual readings taken close together with the same input and filters belong to one session.
  SDR.sessions = function (manual) {
    const out = [];
    const setup = m => ['Input', 'Filter', 'Filter Ch1', 'Filter Ch2'].map(n => (field(m, n) || { raw: '' }).raw).join('|');
    let prev = null;
    for (const m of manual) {
      if (!prev || seconds(m.stamp) - seconds(prev.stamp) > SDR.SESSION_GAP_SECONDS || setup(m) !== setup(prev)) out.push([]);
      out[out.length - 1].push(m);
      prev = m;
    }
    return out;
  };

  // ft, t1 and t2 are the same readings as the box wrote them.
  // The AGC measurement closest in time gives the level that counts as 0 dB. The box may write it after the sweep.
  // Returns { stamp, unit, v: [Ch1, Ch2], text: [Ch1, Ch2] } or null.
  SDR.reference = function (references, m) {
    let best = null, distance = Infinity;
    for (const r of references || []) {
      const f = [1, 2].map(c => field(r, 'LevelCh' + c) || field(r, 'Level Ch' + c));
      if (!f.every(x => x && x.num > 0) || f.some(x => x.unit !== SDR.levelUnit(m))) continue;
      const d = Math.abs(seconds(r.stamp) - seconds(m.stamp));
      if (d < distance) { distance = d; best = { stamp: r.stamp, unit: f[0].unit, v: f.map(x => x.num), text: f.map(x => x.value) }; }
    }
    return best;
  };
  // Points: { id (of the reading), f (Hz), v1, v2 (recorded level), g1, g2 (gain in dB), unit (of level) }, in frequency order.
  const hz = (f, unit) => f === null ? null : /^khz$/i.test(unit || '') ? f * 1000 : f;
  const unitOf = (m, ...names) => { for (const n of names) { const f = field(m, n); if (f && f.unit) return f.unit; } return ''; };
  SDR.sweepFrequencyUnit = m => (field(m, 'Unit for frequency') || { value: '' }).value || 'Hz';
  const textOf = (m, name) => (field(m, name) || { value: '' }).value;
  SDR.levelUnit = m => m.sweep ? (field(m, 'Unit for level') || { value: '' }).value : unitOf(m, 'Level Ch1', 'Level Ch2');
  SDR.manualPoints = session => session
    .map(m => ({
      id: String(m.id), f: hz(num(m, 'Frequency'), unitOf(m, 'Frequency')), v1: num(m, 'Level Ch1'), v2: num(m, 'Level Ch2'),
      g1: num(m, 'Gain Ch1'), g2: num(m, 'Gain Ch2'), unit: SDR.levelUnit(m),
      ft: textOf(m, 'Frequency'), fu: unitOf(m, 'Frequency'), t1: textOf(m, 'Level Ch1'), t2: textOf(m, 'Level Ch2')
    }))
    .filter(p => p.f > 0 && (p.v1 !== null || p.v2 !== null))
    .sort((a, b) => a.f - b.f);
  SDR.rowId = (m, i) => m.id + ':' + i;
  SDR.sweepPoints = m => m.sweep.rows
    .map((r, i) => ({
      id: SDR.rowId(m, i), f: hz(r.freq, SDR.sweepFrequencyUnit(m)), v1: r.ch1, v2: r.ch2,
      g1: num(m, 'Gain Ch1'), g2: num(m, 'Gain Ch2'), unit: SDR.levelUnit(m),
      ft: r.text.freq, fu: SDR.sweepFrequencyUnit(m), t1: r.text.ch1, t2: r.text.ch2
    }))
    .sort((a, b) => a.f - b.f);
  // True when readings were stepped steadily up or down in frequency. Otherwise the signal was probably
  // being adjusted between readings, and a line through them would suggest a curve that was not measured.
  SDR.isStepped = function (session) {
    const f = session.map(m => num(m, 'Frequency')).filter(v => v > 0);
    let up = 0, down = 0;
    for (let i = 1; i < f.length; i++) { if (f[i] > f[i - 1]) up++; else if (f[i] < f[i - 1]) down++; }
    return Math.max(up, down) >= 0.8 * (f.length - 1);
  };
  SDR.isCurve = points => new Set(points.map(p => p.f)).size >= 3;

  const isDb = unit => /^dB/i.test(unit || '');
  SDR.toDb = (v, unit) => v === null ? null : isDb(unit) ? v : v > 0 ? 20 * Math.log10(v) : null;
  // Ch1 relative to Ch2 at the input, so any difference in gain is removed.
  SDR.channelDifference = function (v1, v2, g1, g2, unit) {
    const a = SDR.toDb(v1, unit), b = SDR.toDb(v2, unit);
    return a === null || b === null ? null : (a - (g1 || 0)) - (b - (g2 || 0));
  };

  // mode: "agc" (dB, 0 dB at the AGC level of the channel; levels as recorded, null without a reference), "rel" (dB, gain removed, 0 dB nearest 1 kHz), "db" (dB re 1 unit, gain removed), "raw" (as recorded).
  // Returns null when "rel" has no reading close enough to 1 kHz to serve as reference.
  SDR.curve = function (points, channel, mode, reference) {
    const v = p => p['v' + channel];
    if (mode === 'raw') return points.map(v);
    if (mode === 'agc') return reference ? points.map(p => v(p) > 0 ? 20 * Math.log10(v(p) / reference.v[channel - 1]) : null) : null;
    const db = points.map(p => { const d = SDR.toDb(v(p), p.unit); return d === null ? null : d - (p['g' + channel] || 0); });
    if (mode === 'db') return db;
    let ref = -1;
    points.forEach((p, i) => {
      if (db[i] !== null && p.f >= 800 && p.f <= 1250 &&
        (ref < 0 || Math.abs(Math.log(p.f / 1000)) < Math.abs(Math.log(points[ref].f / 1000)))) ref = i;
    });
    return ref < 0 ? null : db.map(d => d === null ? null : d - db[ref]);
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
