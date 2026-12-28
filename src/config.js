// Display names and decimals: built-in defaults, plus an optional report-config.json that overrides them.
(function (root) {
  'use strict';
  const SDR = root.SDR = root.SDR || {};

  // Names and decimals everyone gets. Type names are in SDR.TYPES (parser.js).
  // Values are listed by the exact name the box writes. The last three are calculated by this app.
  SDR.DEFAULT_CONFIG = {
    types: {},
    values: {
      'Prefered level': { name: 'Preferred level' },
      'Used Channel': { name: 'Used channel' },
      'CT Ch1/Ch2': { name: 'Crosstalk' },
      'CT Ch2/Ch1': { name: 'Crosstalk' },
      'Phase Ch2 vs Ch1': { name: 'Phase' },
      'Phase Ch1 vs Ch2': { name: 'Phase' },
      'Delay Ch2 vs Ch1': { name: 'Delay' },
      'Mod. frequency': { name: 'Modulation Frequency' },
      'Ch1 vs Ch2': { decimals: 2 },
      'Plot level': { name: 'Level', decimals: 2 },
      'Δ CT': { decimals: 1 }
    },
    overrides: {}
  };
  SDR.CALCULATED = {
    'Ch1 vs Ch2': 'Calculated, dB', 'Plot level': 'Plot axis, and decimals of calculated dB levels',
    'Δ CT': 'Calculated, dB'
  };
  const calculatedFor = type => ['sweep', 'spot', 'man'].includes(type) ? ['Ch1 vs Ch2', 'Plot level'] : type === 'azi' ? ['Δ CT'] : [];

  // The form with details that are not in the measurement files. Values are kept as text.
  // units: a choice of units. range: a second box for the upper end. other: a text box for the last option.
  // decimals: always shown that way. signed: shown with a plus sign. "type": shown in that section, not at the top.
  SDR.DETAILS = [
    { id: 'system', title: 'System info', fields: [
      { id: 'date', label: 'Date', type: 'date' },
      { id: 'owner', label: 'Owner' },
      { id: 'turntable', label: 'Turntable' },
      { id: 'tonearm', label: 'Tonearm' },
      { id: 'tonearmLength', label: 'Tonearm length', type: 'number', unit: 'inches' },
      { id: 'geometry', label: 'Geometry', options: ['Baerwald', 'Löfgren B', 'Stevenson', 'Other'], other: true },
      { id: 'recommendedVtf', label: 'Recommended VTF', type: 'number', unit: 'gram', range: true, decimals: 1 },
      { id: 'specifiedCt', label: 'Specified CT', type: 'number', unit: 'dB' }
    ] },
    { id: 'tracking', title: 'VTF & AS', fields: [
      { id: 'vtf', label: 'VTF', type: 'number', unit: 'gram', decimals: 1 },
      { id: 'antiskating', label: 'Antiskating', type: 'number', units: ['gram', 'mm'], decimals: 1 },
      { id: 'testRecord', label: 'Test record' },
      { id: 'trackingAbility', label: 'Tracking ability', type: 'number', unit: 'dB', signed: true }
    ] },
    { id: 'resonance', title: 'PU-Tonearm resonance', fields: [
      { id: 'frequency', label: 'Resonance frequency', type: 'number', unit: 'Hz' },
      { id: 'testRecord', label: 'Test record' },
      { id: 'track', label: 'Track' }
    ] },
    ...['man', 'sweep', 'spot'].map(type => ({ id: type, type, title: SDR.typeLabel(type), fields: [
      { id: 'testRecord', label: 'Test record' },
      { id: 'track', label: 'Track' }
    ] }))
  ];
  // Every value a section can hold: [{ key, options, type }].
  const detailKeys = s => s.fields.flatMap(f => [
    { key: f.id, options: f.options, type: f.type },
    ...(f.units ? [{ key: f.id + 'Unit', options: f.units }] : []),
    ...(f.range ? [{ key: f.id + 'To', type: f.type }] : []),
    ...(f.other ? [{ key: f.id + 'Other' }] : [])
  ]);
  function detailText(f, d) {
    const get = suffix => own(d, f.id + suffix);
    const number = v => {
      const n = SDR.toNumber(v);
      if (n === null) return v;
      const s = f.decimals === undefined ? v.replace(',', '.') : n.toFixed(f.decimals);
      return f.signed && n > 0 && !s.startsWith('+') ? '+' + s : s;
    };
    let v = get('');
    if (f.range) v = [v, get('To')].filter(Boolean).sort((a, b) => SDR.toNumber(a) - SDR.toNumber(b)).map(number).join(' – ');
    else if (v && f.type === 'number') v = number(v);
    if (!v) return '';
    if (f.other && v === f.options[f.options.length - 1] && get('Other')) return v + ': ' + get('Other');
    const unit = f.units ? get('Unit') || f.units[0] : f.unit;
    return v + (unit ? ' ' + unit : '');
  }
  // [{ type, title, items: [[label, text]] }], without anything that was left empty.
  SDR.detailLines = details => SDR.DETAILS.map(s => ({
    type: s.type, title: s.title,
    items: s.fields.map(f => [f.label, detailText(f, own(details, s.id))]).filter(i => i[1])
  })).filter(s => s.items.length);
  SDR.MAX_DECIMALS = 6;

  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
  const isObject = o => o !== null && typeof o === 'object' && !Array.isArray(o);
  const dict = () => Object.create(null);
  SDR.emptyConfig = () => ({ version: 1, types: dict(), values: dict(), overrides: dict(), details: dict() });

  // Keeps everything that is valid and describes the rest in problems.
  SDR.parseConfig = function (text) {
    const config = SDR.emptyConfig(), problems = [];
    let input;
    try { input = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch (e) { return { config: null, problems: ['The settings file is not valid JSON, so it was not used. ' + e.message] }; }
    if (!isObject(input)) return { config: null, problems: ['The settings file does not contain settings, so it was not used.'] };
    if (input.version !== undefined && input.version !== 1) problems.push('The settings file has version ' + JSON.stringify(input.version) + '; this app understands version 1.');
    for (const k of Object.keys(input)) if (!['version', 'types', 'values', 'overrides', 'details'].includes(k)) problems.push(`Unknown section "${k}" was ignored.`);

    const section = (o, where) => {
      if (o === undefined) return [];
      if (isObject(o)) return Object.entries(o);
      problems.push(`${where} should be a list of names in { }, so it was ignored.`);
      return [];
    };
    const entry = (e, where, withDecimals) => {
      const out = {};
      if (!isObject(e)) { problems.push(`${where} was ignored; expected { "name": … }.`); return out; }
      for (const [k, v] of Object.entries(e)) {
        if (k === 'name' && typeof v === 'string' && v.trim()) out.name = v.trim();
        else if (k === 'decimals' && withDecimals && Number.isInteger(v) && v >= 0 && v <= SDR.MAX_DECIMALS) out.decimals = v;
        else if (k === 'decimals' && withDecimals) problems.push(`${where}: decimals must be a whole number from 0 to ${SDR.MAX_DECIMALS}.`);
        else problems.push(`${where}: "${k}" was ignored.`);
      }
      return out;
    };
    const put = (target, key, e) => { if (Object.keys(e).length) target[key] = e; };
    const known = id => SDR.TYPES.some(t => t.id === id) || (problems.push(`Unknown measurement type "${id}" was ignored.`), false);

    for (const [id, e] of section(input.types, 'types')) if (known(id)) put(config.types, id, entry(e, `types, "${id}"`, false));
    for (const [n, e] of section(input.values, 'values')) put(config.values, n, entry(e, `"${n}"`, true));
    for (const [id, o] of section(input.overrides, 'overrides')) {
      if (!known(id)) continue;
      const target = dict();
      for (const [n, e] of section(o, `overrides, "${id}"`)) put(target, n, entry(e, `"${n}" for ${id}`, true));
      put(config.overrides, id, target);
    }
    for (const [id, o] of section(input.details, 'details')) {
      const spec = SDR.DETAILS.find(s => s.id === id), target = dict();
      if (!spec) { problems.push(`Unknown details "${id}" were ignored.`); continue; }
      for (const [k, v] of section(o, `details, "${id}"`)) {
        const f = detailKeys(spec).find(x => x.key === k);
        const text = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().slice(0, 200) : null;
        const ok = f && text !== null && (text === '' || (f.options ? f.options.includes(text)
          : f.type === 'number' ? SDR.toNumber(text) !== null : f.type === 'date' ? /^\d{4}-\d{2}-\d{2}$/.test(text) : true));
        if (!ok) problems.push(`details, "${id}": "${k}" was ignored.`);
        else if (text) target[k] = text;
      }
      put(config.details, id, target);
    }
    return { config, problems };
  };

  // Rounds the text of a recorded number. Never adds digits the box did not write.
  SDR.roundText = function (text, decimals) {
    const m = /^([+-]?)(\d*)(?:([.,])(\d*))?$/.exec(text);
    if (!m || decimals === undefined || (m[4] || '').length <= decimals) return text;
    const abs = roundAbs((m[2] || '0') + '.' + m[4], decimals);
    const sign = m[1] === '-' && Number(abs) === 0 ? '' : m[1];
    return sign + abs.replace('.', m[3]);
  };
  // Shifts the decimal point in the text, which avoids binary rounding errors such as 1.005 -> 1.00.
  const roundAbs = (text, d) => Number(Math.round(Number(text + 'e' + d)) + 'e-' + d).toFixed(d);
  // Calculated values, always with a sign.
  SDR.signed = function (n, decimals) {
    if (n === null) return '';
    const s = Math.abs(n).toFixed(decimals);
    return (n < 0 && Number(s) !== 0 ? '−' : '+') + s;
  };

  // Answers "what is this called, and with how many decimals". A type's own setting wins over the general one.
  SDR.display = function (config) {
    const c = config || SDR.emptyConfig(), d = SDR.DEFAULT_CONFIG;
    const pick = (type, field, prop) => {
      for (const e of [own(own(c.overrides, type), field), own(c.values, field), own(own(d.overrides, type), field), own(d.values, field)]) {
        if (e && e[prop] !== undefined) return e[prop];
      }
      return undefined;
    };
    const api = {
      type: id => (own(c.types, id) || own(d.types, id) || {}).name || SDR.typeLabel(id),
      name: (type, field) => pick(type, field, 'name') || field,
      decimals: (type, field) => pick(type, field, 'decimals'),
      number: (type, field, text) => SDR.roundText(text, api.decimals(type, field)),
      signed: (type, field, n) => SDR.signed(n, api.decimals(type, field))
    };
    return api;
  };

  // The values present in the files: [{ field, types, numeric, sample, unit }].
  SDR.catalog = function (measurements) {
    const found = new Map();
    const add = (type, field, value, unit, numeric) => {
      let e = found.get(field);
      if (!e) found.set(field, e = { field, types: [], numeric: false, sample: value, unit });
      if (numeric && !e.numeric) Object.assign(e, { numeric, sample: value, unit });
      if (!e.types.includes(type)) e.types.push(type);
    };
    for (const m of measurements) {
      for (const f of m.fields) add(m.type, f.name, f.value, f.unit, f.num !== null);
      if (m.sweep && m.sweep.rows.length) {
        const r = m.sweep.rows[0], u = SDR.levelUnit(m);
        add(m.type, 'Frequency', r.text.freq, SDR.sweepFrequencyUnit(m), true);
        add(m.type, 'Level Ch1', r.text.ch1, u, r.ch1 !== null);
        add(m.type, 'Level Ch2', r.text.ch2, u, r.ch2 !== null);
      }
      for (const n of calculatedFor(m.type)) add(m.type, n, '', '', true);
    }
    return [...found.values()].sort((a, b) => (a.field in SDR.CALCULATED) - (b.field in SDR.CALCULATED) || a.field.localeCompare(b.field, 'en'));
  };
  // Names in the settings that none of the files use, which is often a spelling mistake.
  SDR.unusedNames = function (config, measurements) {
    const known = new Set(SDR.catalog(measurements).map(e => e.field).concat(Object.keys(SDR.CALCULATED), Object.keys(SDR.DEFAULT_CONFIG.values)));
    return [...new Set(Object.keys(config.values).concat(...Object.values(config.overrides).map(o => Object.keys(o))))].filter(n => !known.has(n));
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
