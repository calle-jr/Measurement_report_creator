// Builds the standalone report as one HTML string.
(function (root) {
  'use strict';
  const SDR = root.SDR = root.SDR || {};

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  SDR.esc = esc;
  const isSetting = f => !f.track && /^(Input|Filter|CAL|Prefer+ed level|Boost level|Used Channel|Interval|Gate Time|Unit for|Step table|Waveform)\b/i.test(f.name);
  const withUnit = (f, value) => (value + (f.unit ? (f.unit === '%' || f.unit === '°' ? '' : ' ') + f.unit : '') + (f.note ? ' (' + f.note + ')' : '')).trim();
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const when = m => m.date + ' ' + m.time;
  const uniq = a => [...new Set(a)];
  const hzText = f => f >= 1000 ? +(f / 1000).toPrecision(3) + ' kHz' : +f.toPrecision(3) + ' Hz';

  function table(head, rows, opts = {}) {
    const num = opts.num || [];
    const cls = i => num.includes(i) ? ' class="n"' : '';
    // With "ids" each row gets a box to leave the reading out.
    const box = r => { const id = opts.ids[r], out = opts.omit.has(id);
      return `<tr${out ? ' class="out"' : ''}><td><input type="checkbox" autocomplete="off" data-reading="${esc(id)}" aria-label="Include reading ${r + 1}"${out ? '' : ' checked'}></td>`; };
    return '<div class="scroll"><table><thead><tr>' + (opts.ids ? '<th scope="col">Include</th>' : '') + head.map((h, i) => `<th scope="col"${cls(i)}>${esc(h)}</th>`).join('') +
      '</tr></thead><tbody>' + rows.map((r, n) => (opts.ids ? box(n) : '<tr>') + r.map((c, i) =>
        i === 0 ? `<th scope="row"${cls(i)}>${esc(c)}</th>` : `<td${cls(i)}>${esc(c)}</td>`).join('') + '</tr>').join('') +
      '</tbody></table></div>';
  }
  // items: [[label, text]]
  const facts = items => '<dl>' + items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') + '</dl>';

  // A scale with green, yellow and red zones. A value exactly on a limit gets the better color.
  // o: { title, value, text, unit, green, yellow, oneSided, note }
  SDR.zone = (value, green, yellow) => Math.abs(value) <= green + 1e-9 ? 'Good' : Math.abs(value) <= yellow + 1e-9 ? 'OK' : 'Not good';
  function gauge(o) {
    const zone = SDR.zone(o.value, o.green, o.yellow), W = 460, L = 24, end = o.yellow * 1.8, start = o.oneSided ? 0 : -end;
    const x = v => L + (v - start) / (end - start) * (W - 2 * L), r = n => +n.toFixed(1);
    const band = (a, b, color) => `<rect x="${r(x(a))}" y="34" width="${r(x(b) - x(a))}" height="22" fill="${color}"/>`;
    const G = '#0aac23', Y = '#fbb315', R = '#dc3c3d';
    const bands = o.oneSided ? band(0, o.green, G) + band(o.green, o.yellow, Y) + band(o.yellow, end, R)
      : band(-end, -o.yellow, R) + band(-o.yellow, -o.green, Y) + band(-o.green, o.green, G) + band(o.green, o.yellow, Y) + band(o.yellow, end, R);
    const ticks = o.oneSided ? [0, o.green, o.yellow] : [-o.yellow, -o.green, 0, o.green, o.yellow];
    const label = v => String(v).replace('-', '−'), limit = v => (o.oneSided ? '' : '±') + v + (/^[%°]/.test(o.unit) ? '' : ' ') + o.unit;
    const off = o.value > end ? 1 : o.value < start ? -1 : 0, px = r(x(Math.max(start, Math.min(end, o.value))));
    // Beyond the scale the marker becomes an arrow at the edge.
    const marker = off ? `<path d="M${px + off * 2} 45l${-off * 12} -11v22z"/>` : `<path d="M${px} 34l-7 -11h14z"/><rect x="${px - 1}" y="34" width="2" height="22"/>`;
    const verdict = zone + ': ' + (zone === 'Not good' ? 'above ' + limit(o.yellow) : (o.oneSided ? 'up to ' : 'within ') + limit(zone === 'Good' ? o.green : o.yellow));
    return `<figure class="gauge"><figcaption>${esc(o.title)} <b>${esc(o.text)}</b></figcaption>` +
      `<svg viewBox="0 16 ${W} 60" role="img" aria-label="${esc(o.title + ' ' + o.text + '. ' + verdict)}">${bands}<g class="mark">${marker}</g><g class="ticks">` +
      ticks.map(v => `<text x="${r(x(v))}" y="71">${label(v)}</text>`).join('') + `</g></svg><p class="note">${esc(verdict)}${o.note ? '. ' + esc(o.note) : ''}</p></figure>`;
  }
  // Measured angles on a circle from 0 to 360 degrees.
  function dial(items) {
    const at = (deg, r) => { const a = deg * Math.PI / 180; return [80 + r * Math.sin(a), 80 - r * Math.cos(a)].map(n => +n.toFixed(1)); };
    const ticks = [0, 45, 90, 135, 180, 225, 270, 315].map(d => `<path d="M${at(d, 50)}L${at(d, d % 90 ? 53 : 56)}"/>`).join('');
    const labels = [[0, 80, 15], [90, 150, 84], [180, 80, 153], [270, 10, 84]].map(([d, x, y]) => `<text x="${x}" y="${y}">${d}°</text>`).join('');
    const hands = items.map(i => { const [x, y] = at(i.degrees, 50); return `<g class="ch${i.channel}"><path d="M80 80L${x} ${y}"/><circle cx="${x}" cy="${y}" r="4.5"/></g>`; }).join('');
    return `<figure class="dial"><svg viewBox="-8 0 176 160" role="img" aria-label="${esc(items.map(i => i.title + ' ' + i.text).join(', '))}">` +
      `<circle class="ring" cx="80" cy="80" r="50"/><g class="ring">${ticks}</g><g class="ticks">${labels}</g>${hands}</svg>` +
      `<ul>${items.map(i => `<li class="ch${i.channel}">${esc(i.title)} <b>${esc(i.text)}</b><span>${esc(i.track)}</span></li>`).join('')}</ul></figure>`;
  }
  const details = (title, body, open) => `<details${open ? ' open' : ''}><summary>${esc(title)}</summary>${body}</details>`;

  // "<title>_<from>_to_<to>_created_<date>_<time>.html", so reports sort by title and period and never share a name.
  // Characters that some systems do not allow in file names become "-".
  SDR.reportFileName = function (title, from, to, created) {
    const name = title.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
    return `${name || 'measurements'}_${from.slice(0, 10)}_to_${to.slice(0, 10)}_created_${created.replace(/:/g, '').replace(' ', '_')}.html`;
  };

  // opts.omit: ids of readings to leave out. They are gone from the report, unless opts.edit is set: then the
  // tables still list them with a box to put them back. opts.chartsOnly returns just the data for the diagrams.
  SDR.buildReport = function (opts) {
    const omit = new Set(opts.omit || []), kept = id => !omit.has(id);
    const display = SDR.display(opts.config);
    const show = (m, f) => withUnit(f, f.num === null ? f.value : display.number(m.type, f.name, f.value));
    const difference = (m, v1, v2, g1, g2) => display.signed(m.type, 'Ch1 vs Ch2', SDR.channelDifference(v1, v2, g1, g2, SDR.levelUnit(m)));
    const differenceHead = type => display.name(type, 'Ch1 vs Ch2') + ' (dB, calculated)';
    // Plots say just "Ch1" unless the level has been given a name of its own.
    const channelName = (type, c) => { const n = display.name(type, 'Level Ch' + c); return n === 'Level Ch' + c ? 'Ch' + c : n; };

    function settingsLine(m) {
      const by = n => { const f = SDR.field(m, n); return f ? show(m, f) : ''; };
      const pair = n => { const a = by(n + ' Ch1'), b = by(n + ' Ch2'); return a === b ? a : [a && 'Ch1 ' + a, b && 'Ch2 ' + b].filter(Boolean).join(', '); };
      const parts = [[display.name(m.type, 'Input'), by('Input')], ['Filter', by('Filter') || pair('Filter')], ['Gain', m.sweep ? pair('Gain') : '']];
      return parts.filter(p => p[1]).map(p => `${p[0]} <b>${esc(p[1])}</b>`).join(' · ');
    }
    const rawLines = m => !m.sweep || opts.edit ? m.raw : m.raw.filter((_, n) => !m.sweep.rows.some((r, i) => r.rawLine === n && !kept(SDR.rowId(m, i))));
    function rawBlock(ms) {
      return details('Settings and raw data', ms.map(m => {
        const set = m.fields.filter(isSetting);
        return (ms.length > 1 ? `<h4>${esc(when(m))}</h4>` : '') +
          (set.length && ms.length === 1 ? table(['Setting', 'Value'], set.map(f => [display.name(m.type, f.name), show(m, f)])) : '') +
          `<p class="note">From ${esc(m.file)}, line ${m.line}:</p><pre>${esc(rawLines(m).join('\n'))}</pre>`;
      }).join(''));
    }

    const charts = [];
    const chart = spec => {
      charts.push(spec);
      return `<div class="chart" data-chart="${charts.length - 1}"></div>`;
    };
    const curveData = (type, name, points, line = true, reference = null) => ({
      name, line, ids: opts.edit ? points.map(p => p.id) : undefined, f: points.map(p => p.f), unit: (points.find(p => p.unit) || { unit: '' }).unit,
      ft: points.map(p => (display.number(type, 'Frequency', p.ft) + ' ' + p.fu).trim()),
      ch: [1, 2].map(c => ({ text: points.map(p => display.number(type, 'Level Ch' + c, p['t' + c])), raw: SDR.curve(points, c, 'raw'), agc: SDR.curve(points, c, 'agc', reference), rel: SDR.curve(points, c, 'rel') }))
    });
    const referenceNote = ref => `<p class="note">${ref ? `0 dB is the AGC level: Ch1 ${esc(ref.text[0])} ${esc(ref.unit)}, Ch2 ${esc(ref.text[1])} ${esc(ref.unit)}, measured ${esc(ref.stamp.replace('T', ' '))}.`
      : 'No AGC reference level was found for this measurement, so dB relative to the AGC level cannot be shown.'}</p>`;
    // Extra table columns with the level relative to the AGC level.
    const agcHeads = (type, ref) => ref ? [1, 2].map(c => display.name(type, 'Level Ch' + c) + ' (dB re AGC)') : [];
    const agcCells = (type, ref, v) => ref ? v.map((x, i) => x > 0 ? display.signed(type, 'Plot level', 20 * Math.log10(x / ref.v[i])) : '') : [];
    const plotText = type => ({ level: display.name(type, 'Plot level'), decimals: display.decimals(type, 'Plot level'), channels: [1, 2].map(c => channelName(type, c)) });
    const MODES = ['agc', 'rel', 'raw']; // the first one that has data is shown
    // One diagram for all measurements of a type. Curves carry the number of the item they belong to.
    // "points" are all the points it can show, so that the diagram stays while readings are being left out.
    const diagram = (type, curves, points) => new Set(points.map(p => p.f)).size < 2 ? ''
      : '<section class="card">' + chart({ modes: MODES, curves, text: plotText(type) }) + '</section>';
    // Everything is shown until something is selected; then only the selected items are.
    const picker = names => names.length < 2 ? '' : '<fieldset class="picks" hidden><legend>Select to show only</legend>' +
      names.map((n, i) => `<label><input type="checkbox" autocomplete="off" value="${i}"> ${esc(n)}</label>`).join('') + '<button type="button" disabled>Show all</button></fieldset>';
    const item = (i, title, body) => `<section class="card" data-item="${i}"><h3>${esc(title)}</h3>${body}</section>`;
    // Below a diagram: one line per measurement, which opens to show the values. The key shows the colors used in the diagram.
    const leftOut = body => { const n = (body.match(/<tr class="out">/g) || []).length; return n ? ` · ${n} left out` : ''; };
    const row = (i, title, summary, body, key) => `<details class="row" data-item="${i}"><summary>${key ? `<span class="key" data-key="${i}"></span>` : ''}<b>${esc(title)}</b> <span class="meta">${summary}${opts.edit ? `<span class="left-out">${leftOut(body)}</span>` : ''}</span></summary><div>${body}</div></details>`;
    const list = rows => `<section class="card list">${rows.join('')}</section>`;

    function sweepSection(ms, type) {
      const curves = [], points = [];
      const cards = ms.map((m, i) => {
        const all = SDR.sweepPoints(m), pts = all.filter(p => kept(p.id)), ref = SDR.reference(opts.references, m);
        let body = '<p class="note">This sweep has no readable points.</p>', summary = settingsLine(m);
        points.push(...(opts.edit ? all : pts));
        if (pts.length) curves.push(Object.assign(curveData(type, when(m), pts, true, ref), { item: i }));
        if (opts.edit ? all.length : pts.length) {
          const rows = m.sweep.rows.map((r, n) => [r, SDR.rowId(m, n)]).filter(r => opts.edit || kept(r[1])), ends = pts.length ? pts : all;
          const u = SDR.levelUnit(m), g = n => (SDR.field(m, n) || { num: null }).num, inU = u ? ` (${u})` : '';
          const level = ch => display.name(type, 'Level Ch' + ch);
          const head = ['Time', `${display.name(type, 'Frequency')} (${SDR.sweepFrequencyUnit(m)})`, level(1) + inU, level(2) + inU,
            ...agcHeads(type, ref), differenceHead(type)];
          summary += ` · ${plural(ends.length, 'point')}, ${hzText(ends[0].f)} to ${hzText(ends[ends.length - 1].f)}`;
          body = referenceNote(ref) + table(head, rows.map(([r]) => [r.time, display.number(type, 'Frequency', r.text.freq), display.number(type, 'Level Ch1', r.text.ch1), display.number(type, 'Level Ch2', r.text.ch2),
              ...agcCells(type, ref, [r.ch1, r.ch2]), difference(m, r.ch1, r.ch2, g('Gain Ch1'), g('Gain Ch2'))]), { num: head.map((_, i) => i).slice(1), ids: opts.edit && rows.map(r => r[1]), omit });
        }
        return row(i, when(m), summary, body + rawBlock([m]), all.length);
      });
      return picker(ms.map(when)) + diagram(type, curves, points) + list(cards);
    }

    function manualSection(ms) {
      const curves = [], points = [], included = s => s.filter(m => kept(String(m.id)));
      // Sessions are formed before readings are left out, so that a gap does not split them.
      const sessions = SDR.sessions(ms).map(s => ({ s: opts.edit ? s : included(s), ref: SDR.reference(opts.references, s[0]) })).filter(x => x.s.length);
      const cards = sessions.map(({ s, ref }, i) => {
        const first = s[0], last = s[s.length - 1], use = included(s), all = SDR.manualPoints(s), pts = SDR.manualPoints(use);
        points.push(...all);
        const title = when(first) + (s.length > 1 ? ' to ' + (last.date === first.date ? last.time : when(last)) : '');
        const line = SDR.isCurve(pts) && SDR.isStepped(use);
        if (pts.length) curves.push(Object.assign(curveData('man', when(first), pts, line, ref), { item: i }));
        const names = uniq(s.flatMap(m => m.fields.filter(f => !isSetting(f)).map(f => f.name)));
        names.sort((a, b) => (/^Frequency$/i.test(b) - /^Frequency$/i.test(a)) || (/^Level/i.test(b) - /^Level/i.test(a)));
        const num = names.concat(agcHeads('man', ref), '').map((_, i) => i + 1);
        const val = (m, n) => { const f = SDR.field(m, n); return f ? f.num : null; };
        const data = table(['Time', ...names.map(n => display.name('man', n)), ...agcHeads('man', ref), differenceHead('man')], s.map(m => [m.time,
          ...names.map(n => { const f = SDR.field(m, n); return f ? show(m, f) : ''; }),
          ...agcCells('man', ref, [val(m, 'Level Ch1'), val(m, 'Level Ch2')]), difference(m, val(m, 'Level Ch1'), val(m, 'Level Ch2'), val(m, 'Gain Ch1'), val(m, 'Gain Ch2'))]), { num, ids: opts.edit && s.map(m => String(m.id)), omit });
        return row(i, title, `${settingsLine(first)} · ${plural(s.length, 'reading')}`, referenceNote(ref) + data + rawBlock(s), all.length);
      });
      return `<p class="note">Readings no more than ${SDR.SESSION_GAP_SECONDS / 60} minutes apart, with the same input and filters, are shown as one session. ` +
        'Sessions are shown as points without a line if they have fewer than three frequencies or were not taken in steady frequency order.</p>' +
        picker(sessions.map(x => when(x.s[0]))) + diagram('man', curves, points) + list(cards);
    }

    // Zenith, azimuth, speed, and wow and flutter: settings, one row per track, then the diagrams.
    // Each column lists the names the box may use for it. "bare" puts the unit in the heading.
    const LAYOUT = {
      zen: { settings: ['Input', 'Prefered level', 'Filter', 'Boost level'],
        columns: [['Level Ch1'], ['Level Ch2'], ['Gain Ch1'], ['Gain Ch2'], ['Delay Ch2 vs Ch1', 'Delay Ch1 vs Ch2']] },
      azi: { settings: ['Input', 'Prefered level', 'Filter', 'Boost level', 'CAL Ch1', 'CAL Ch2'],
        columns: [['Level Ch1'], ['Level Ch2'], ['Δ Level'], ['Gain Ch1'], ['Gain Ch2'], ['Δ Gain'], ['CT Ch1/Ch2', 'CT Ch2/Ch1'], ['Phase Ch2 vs Ch1', 'Phase Ch1 vs Ch2']] },
      rpm: { settings: ['Input', 'Prefered level', 'Filter', 'Used Channel'],
        columns: [['Loop time'], ['Level'], ['Gain'], ['Speed33'], ['Speed45']] },
      wf: { settings: ['Input', 'Prefered level', 'Filter', 'Used Channel'],
        columns: [['Level'], ['Gain'], ['W&F'], ['Mod. frequency'], ['Speed']], bare: ['W&F', 'Mod. frequency', 'Speed'] }
    };
    const inTrack = (m, t, names) => m.fields.find(f => f.track === t && names.includes(f.name));
    function trackLabel(m, t) { // which channel plays is known from the crosstalk line
      const ct = m.type === 'azi' && m.fields.find(f => f.track === t && /^CT /.test(f.name));
      return (t || 'No track') + (ct ? (ct.name === 'CT Ch1/Ch2' ? ' (L->R)' : ' (R->L)') : '');
    }
    function gauges(m, tracks) {
      const out = [], each = (names, fn) => tracks.forEach(t => { const f = inTrack(m, t, names); if (f && f.num !== null) out.push(gauge(fn(f))); });
      const nice = f => display.name(m.type, f.name);
      if (m.type === 'zen') each(LAYOUT.zen.columns[4], f => ({ title: nice(f), value: f.num, text: show(m, f), unit: 'µs', green: 5, yellow: 10 }));
      if (m.type === 'wf') each(['W&F'], f => ({ title: nice(f), value: f.num, text: show(m, f), unit: '%', green: 0.1, yellow: 0.2, oneSided: true }));
      if (m.type === 'rpm') {
        for (const [name, nominal, text] of [['Speed33', 100 / 3, '33⅓'], ['Speed45', 45, '45']]) {
          each([name], f => ({ title: nice(f), value: f.num - nominal, text: show(m, f), unit: 'rpm', green: 0.33, yellow: 0.67, note: `${SDR.signed(f.num - nominal, 2)} rpm from ${text}` }));
        }
      }
      if (m.type === 'azi') {
        const pair = (a, b) => { const find = n => m.fields.find(f => f.track && f.name === n && f.num !== null), x = find(a), y = find(b); return x && y ? [x, y] : null; };
        const from = p => `${p[0].track} ${show(m, p[0])}, ${p[1].track} ${show(m, p[1])}`;
        const ct = pair('CT Ch1/Ch2', 'CT Ch2/Ch1');
        if (ct) { const v = ct[0].num - ct[1].num; out.push(gauge({ title: display.name('azi', 'Δ CT'), value: v, text: display.signed('azi', 'Δ CT', v) + ' dB', unit: 'dB', green: 2, yellow: 3, note: from(ct) })); }
        // The phase is shown as measured, in the color of the channel that plays the track.
        const phases = m.fields.filter(f => f.track && f.num !== null && /^Phase Ch[12] vs Ch[12]$/.test(f.name)).map(f => ({
          degrees: f.num, text: show(m, f), track: trackLabel(m, f.track), channel: / vs Ch1$/.test(f.name) ? 1 : 2,
          title: nice(f) === 'Phase' ? f.name : nice(f)
        }));
        if (phases.length) out.push(dial(phases));
      }
      return out.length ? '<div class="grid">' + out.join('') + '</div>' : '<p class="note">No diagram, because the values it needs are missing.</p>';
    }
    function trackSection(ms) {
      return picker(ms.map(when)) + ms.map((m, i) => {
        const spec = LAYOUT[m.type], tracks = uniq(m.fields.map(f => f.track).filter(Boolean));
        const setting = n => {
          if (n === 'Filter' && !SDR.field(m, n)) { // older files have one line per channel
            const [a, b] = [1, 2].map(c => SDR.field(m, 'Filter Ch' + c)).map(f => f ? show(m, f) : '');
            return a === b ? a : `Ch1 ${a || '–'}, Ch2 ${b || '–'}`;
          }
          const f = SDR.field(m, n);
          return f ? show(m, f) : '';
        };
        const cols = spec.columns.map(names => {
          const f = m.fields.find(x => x.track && names.includes(x.name)), bare = f && (spec.bare || []).includes(f.name);
          return { names, bare, head: display.name(m.type, f ? f.name : names[0]) + (bare ? ` (${[f.unit, f.note.replace('Sigma', 'sigma')].filter(Boolean).join(' ')})` : '') };
        });
        return item(i, when(m),
          facts([['Date', m.date], ['Time', m.time], ...spec.settings.map(n => [display.name(m.type, n), setting(n)]).filter(i => i[1])]) +
          (tracks.length ? table(['Track', ...cols.map(c => c.head)], tracks.map(t => [trackLabel(m, t), ...cols.map(c => {
            const f = inTrack(m, t, c.names);
            return !f ? '–' : c.bare && f.num !== null ? display.number(m.type, f.name, f.value) : show(m, f);
          })]), { num: cols.map((_, i) => i + 1) }) : '<p class="note">No values were recorded.</p>') +
          gauges(m, tracks) + rawBlock([m]));
      }).join('');
    }

    const lines = SDR.detailLines(opts.details), info = lines.filter(s => !s.type);
    const used = type => lines.filter(s => s.type === type).map(s => facts(s.items)).join(''); // test record and track
    const whole = m => m.type === 'man' ? kept(String(m.id)) : !m.sweep || !m.sweep.rows.length || m.sweep.rows.some((_, i) => kept(SDR.rowId(m, i)));
    const ms = opts.edit ? opts.measurements : opts.measurements.filter(whole);
    const all = id => opts.measurements.filter(m => m.type === id), by = id => ms.filter(m => m.type === id);
    const types = SDR.TYPES.filter(t => opts.types.includes(t.id) && (by(t.id).length || !all(t.id).length));
    const sections = types.map(t => {
      const ms = by(t.id);
      const body = !ms.length ? '<p class="note">No measurements in this period.</p>'
        : t.id === 'sweep' || t.id === 'spot' ? sweepSection(ms, t.id)
        : t.id === 'man' ? manualSection(all('man'))
        : trackSection(ms);
      return `<section class="type" id="${t.id}"><h2>${esc(display.type(t.id))} <span class="count">${ms.length}</span></h2>${ms.length ? used(t.id) : ''}${body}</section>`;
    }).join('');

    if (opts.chartsOnly) return charts;
    const r = opts.range;
    const nice = (s, end) => s.slice(0, 10) + (s.slice(11) === (end ? '23:59:59' : '00:00:00') ? '' : ' ' + s.slice(11));
    const period = nice(r.from || (ms.length ? ms[0].stamp.slice(0, 10) + 'T00:00:00' : '')) + ' to ' +
      nice(r.to || (ms.length ? ms[ms.length - 1].stamp.slice(0, 10) + 'T23:59:59' : ''), true);
    const issues = (opts.notes.length ? '<ul>' + opts.notes.map(n => `<li>${esc(n)}</li>`).join('') + '</ul>' : '') +
      (opts.warnings.length ? '<ul>' + opts.warnings.map(w => `<li>${esc(w.file)}${w.line ? ', line ' + w.line : ''}: ${esc(w.text)}</li>`).join('') + '</ul>' : '');
    const title = opts.title || 'Measurement report';
    const json = JSON.stringify(charts).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:">
<title>${esc(title)}, ${esc(period)}</title>
<style>${opts.assets.css}</style>
</head>
<body>
<main>
<header>
<h1>${esc(title)}</h1>
<p class="period">${esc(period)}</p>
<p class="meta">${plural(ms.length, 'measurement')} · Created ${esc(opts.created)}</p>
<nav aria-label="Measurement types">${types.map(t => `<a href="#${t.id}">${esc(display.type(t.id))} <span class="count">${by(t.id).length}</span></a>`).join('')}</nav>
</header>
${info.length ? `<section class="info">${info.map(s => `<section class="card"><h3>${esc(s.title)}</h3>${facts(s.items)}</section>`).join('')}</section>` : ''}
${sections}
${issues ? `<section class="type" id="notes"><h2>Notes from reading the files</h2><p class="note">These cover all the files that were read, not only the selected period.</p>${issues}</section>` : ''}
<footer><p><b>How dB values are calculated.</b> In “dB relative to AGC level”, 0 dB is the level in the AGC measurement closest in time, per channel, using the levels as recorded: 20 × log10(level / AGC level). “dB relative to 1 kHz” has the recorded gain removed. “${esc(display.name('', 'Ch1 vs Ch2'))}” also has the gain removed, so channels at different gains can be compared. CAL values are listed but not applied again. “Recorded” shows levels exactly as the box wrote them.</p></footer>
</main>
<noscript><p>Plots need JavaScript. The tables work without it.</p></noscript>
<script type="application/json" id="charts">${json}<\/script>
<script>${opts.assets.plotly}<\/script>
<script>${opts.assets.runtime}<\/script>
</body>
</html>
`;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
