// Builds the standalone report as one HTML string.
(function (root) {
  'use strict';
  const SDR = root.SDR = root.SDR || {};

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  SDR.esc = esc;
  const isSetting = f => !f.track && /^(Input|Filter|CAL|Prefer+ed level|Boost level|Used Channel|Interval|Gate Time|Unit for|Loop time)\b/i.test(f.name);
  const withUnit = (f, value) => (value + (f.unit ? (f.unit === '%' || f.unit === '°' ? '' : ' ') + f.unit : '') + (f.note ? ' (' + f.note + ')' : '')).trim();
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const when = m => m.date + ' ' + m.time;
  const uniq = a => [...new Set(a)];
  const hzText = f => f >= 1000 ? +(f / 1000).toPrecision(3) + ' kHz' : +f.toPrecision(3) + ' Hz';

  function table(head, rows, opts = {}) {
    const num = opts.num || [];
    const cls = i => num.includes(i) ? ' class="n"' : '';
    return '<div class="scroll"><table><thead><tr>' + head.map((h, i) => `<th scope="col"${cls(i)}>${esc(h)}</th>`).join('') +
      '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map((c, i) =>
        i === 0 ? `<th scope="row"${cls(i)}>${esc(c)}</th>` : `<td${cls(i)}>${esc(c)}</td>`).join('') + '</tr>').join('') +
      '</tbody></table></div>';
  }
  const details = (title, body, open) => `<details${open ? ' open' : ''}><summary>${esc(title)}</summary>${body}</details>`;

  // "<title>_<from>_to_<to>_created_<date>_<time>.html", so reports sort by title and period and never share a name.
  // Characters that some systems do not allow in file names become "-".
  SDR.reportFileName = function (title, from, to, created) {
    const name = title.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
    return `${name || 'measurements'}_${from.slice(0, 10)}_to_${to.slice(0, 10)}_created_${created.replace(/:/g, '').replace(' ', '_')}.html`;
  };

  SDR.buildReport = function (opts) {
    const display = SDR.display(opts.config);
    const show = (m, f) => withUnit(f, f.num === null ? f.value : display.number(m.type, f.name, f.value));
    const difference = (m, v1, v2, g1, g2) => display.signed(m.type, 'Ch1 vs Ch2', SDR.channelDifference(v1, v2, g1, g2, SDR.levelUnit(m)));
    const differenceHead = type => display.name(type, 'Ch1 vs Ch2') + ' (dB, calculated)';
    // Plots say just "Ch1" unless the level has been given a name of its own.
    const channelName = (type, c) => { const n = display.name(type, 'Level Ch' + c); return n === 'Level Ch' + c ? 'Ch' + c : n; };

    function settingsLine(m) {
      const by = n => { const f = SDR.field(m, n); return f ? show(m, f) : ''; };
      const pair = n => { const a = by(n + ' Ch1'), b = by(n + ' Ch2'); return a === b ? a : [a && 'Ch1 ' + a, b && 'Ch2 ' + b].filter(Boolean).join(', '); };
      const parts = [[display.name(m.type, 'Input'), by('Input')], ['Filter', by('Filter') || pair('Filter')], ['Gain', m.type === 'sweep' ? pair('Gain') : '']];
      return parts.filter(p => p[1]).map(p => `${p[0]} <b>${esc(p[1])}</b>`).join(' · ');
    }
    function rawBlock(ms) {
      return details('Settings and raw data', ms.map(m => {
        const set = m.fields.filter(isSetting);
        return (ms.length > 1 ? `<h4>${esc(when(m))}</h4>` : '') +
          (set.length && ms.length === 1 ? table(['Setting', 'Value'], set.map(f => [display.name(m.type, f.name), show(m, f)])) : '') +
          `<p class="note">As written in ${esc(m.file)}, line ${m.line}:</p><pre>${esc(m.raw.join('\n'))}</pre>`;
      }).join(''));
    }

    const charts = [];
    const chart = spec => {
      charts.push(spec);
      return `<div class="chart" data-chart="${charts.length - 1}"></div>`;
    };
    const curveData = (type, name, points, line = true) => ({
      name, line, f: points.map(p => p.f), unit: (points.find(p => p.unit) || { unit: '' }).unit,
      ft: points.map(p => (display.number(type, 'Frequency', p.ft) + ' ' + p.fu).trim()),
      ch: [1, 2].map(c => ({ text: points.map(p => display.number(type, 'Level Ch' + c, p['t' + c])), raw: SDR.curve(points, c, 'raw'), db: SDR.curve(points, c, 'db'), rel: SDR.curve(points, c, 'rel') }))
    });
    const plotText = type => ({ level: display.name(type, 'Plot level'), decimals: display.decimals(type, 'Plot level'), channels: [1, 2].map(c => channelName(type, c)) });
    const compare = (type, curves, mode, what) => curves.length < 2 ? '' :
      `<section class="card"><h3>Compare ${what}</h3>` + chart({ kind: 'compare', mode, curves, text: plotText(type) }) + '</section>';

    function sweepSection(ms) {
      const curves = [];
      const cards = ms.map(m => {
        const pts = SDR.sweepPoints(m);
        let body = '<p class="note">This sweep has no readable points.</p>';
        if (pts.length) {
          const c = curveData('sweep', when(m), pts);
          curves.push(c);
          const u = SDR.levelUnit(m), g = n => (SDR.field(m, n) || { num: null }).num;
          body = `<p class="meta">${settingsLine(m)} · ${plural(pts.length, 'point')}, ${hzText(pts[0].f)} to ${hzText(pts[pts.length - 1].f)}</p>` +
            chart({ kind: 'curve', mode: 'rel', curve: c, text: plotText('sweep') }) +
            details('Sweep data', table(['Time', `${display.name('sweep', 'Frequency')} (${SDR.sweepFrequencyUnit(m)})`, ...[1, 2].map(c => display.name('sweep', 'Level Ch' + c) + (u ? ` (${u})` : '')), differenceHead('sweep')],
              m.sweep.rows.map(r => [r.time, display.number('sweep', 'Frequency', r.text.freq), display.number('sweep', 'Level Ch1', r.text.ch1), display.number('sweep', 'Level Ch2', r.text.ch2),
                difference(m, r.ch1, r.ch2, g('Gain Ch1'), g('Gain Ch2'))]), { num: [1, 2, 3, 4] }));
        }
        return `<section class="card"><h3>${esc(when(m))}</h3>${body}${rawBlock([m])}</section>`;
      });
      return compare('sweep', curves, 'rel', 'sweeps') + cards.join('');
    }

    function manualSection(ms) {
      const curves = [];
      const cards = SDR.sessions(ms).map(s => {
        const first = s[0], last = s[s.length - 1], pts = SDR.manualPoints(s);
        const title = when(first) + (s.length > 1 ? ' to ' + (last.date === first.date ? last.time : when(last)) : '');
        let plot = '';
        if (SDR.isCurve(pts)) {
          const c = curveData('man', when(first), pts, SDR.isStepped(s));
          curves.push(c);
          plot = chart({ kind: 'curve', mode: 'db', curve: c, text: plotText('man') }) +
            (c.line ? '' : '<p class="note">Shown as points without a line, because the readings were not taken in steady frequency order.</p>');
        }
        const names = uniq(s.flatMap(m => m.fields.filter(f => !isSetting(f)).map(f => f.name)));
        names.sort((a, b) => (/^Frequency$/i.test(b) - /^Frequency$/i.test(a)) || (/^Level/i.test(b) - /^Level/i.test(a)));
        const num = names.map((_, i) => i + 1).concat(names.length + 1);
        const val = (m, n) => { const f = SDR.field(m, n); return f ? f.num : null; };
        const data = table(['Time', ...names.map(n => display.name('man', n)), differenceHead('man')], s.map(m => [m.time,
          ...names.map(n => { const f = SDR.field(m, n); return f ? show(m, f) : ''; }),
          difference(m, val(m, 'Level Ch1'), val(m, 'Level Ch2'), val(m, 'Gain Ch1'), val(m, 'Gain Ch2'))]), { num });
        return `<section class="card"><h3>${esc(title)}</h3><p class="meta">${settingsLine(first)} · ${plural(s.length, 'reading')}</p>` +
          plot + (plot ? details('Readings', data) : data) + rawBlock(s) + '</section>';
      });
      return `<p class="note">Readings no more than ${SDR.SESSION_GAP_SECONDS / 60} minutes apart, with the same input and filters, are shown as one session.</p>` +
        compare('man', curves, 'db', 'sessions') + cards.join('');
    }

    const TREND = { azi: /^(CT|Phase|. ?Level)/i, zen: /^Delay/i, rpm: /^Speed/i, wf: /^(W&F|Mod|Speed)/i };
    function trends(ms, type) {
      if (!TREND[type] || ms.length < 2) return '';
      const groups = new Map();
      for (const m of ms) for (const f of m.fields) {
        if (f.num === null || isSetting(f) || !TREND[type].test(f.name)) continue;
        const key = f.name + '|' + f.unit;
        if (!groups.has(key)) groups.set(key, { name: f.name, unit: f.unit, series: new Map() });
        const g = groups.get(key).series, t = f.track || 'No track';
        if (!g.has(t)) g.set(t, { name: t, x: [], y: [], text: [] });
        g.get(t).x.push(m.date + ' ' + m.time);
        g.get(t).y.push(f.num);
        g.get(t).text.push(show(m, f));
      }
      const all = [...groups.values()].filter(g => new Set([...g.series.values()].flatMap(s => s.x)).size > 1);
      if (!all.length) return '';
      const tracks = uniq(all.flatMap(g => [...g.series.keys()]));
      const shown = tracks.slice(0, 8); // one fixed color per track; no more than eight can be told apart
      return '<section class="card"><h3>Over time</h3>' +
        (tracks.length > 8 ? `<p class="note">Tracks shown: ${esc(shown.join(', '))}. The tables include every track.</p>` : '') +
        '<div class="grid">' + all.map(g => `<figure><figcaption>${esc(display.name(type, g.name) + (g.unit ? ' (' + g.unit + ')' : ''))}</figcaption>` +
          chart({ kind: 'trend', name: g.name, unit: g.unit, series: [...g.series.values()].filter(s => shown.includes(s.name)).map(s => Object.assign({ color: shown.indexOf(s.name) }, s)) }) +
          '</figure>').join('') + '</div></section>';
    }

    // Azimuth and unknown types: one card per measurement, tracks side by side.
    function trackCards(ms) {
      return ms.map(m => {
        const results = m.fields.filter(f => !isSetting(f));
        const tracks = uniq(results.map(f => f.track)), names = uniq(results.map(f => f.name));
        const cell = (n, t) => results.filter(f => f.name === n && f.track === t).map(f => show(m, f)).join(', ');
        return `<section class="card"><h3>${esc(when(m))}</h3><p class="meta">${settingsLine(m)}</p>` +
          (names.length ? table(['Result', ...tracks.map(t => t || 'Value')], names.map(n => [display.name(m.type, n), ...tracks.map(t => cell(n, t))]), { num: tracks.map((_, i) => i + 1) })
            : '<p class="note">No values were recorded.</p>') + rawBlock([m]) + '</section>';
      }).join('');
    }
    // Zenith, speed, wow and flutter: one row per measurement and track.
    function rowTable(ms) {
      const results = m => m.fields.filter(f => !isSetting(f));
      const names = uniq(ms.flatMap(m => results(m).map(f => f.name)));
      names.sort((a, b) => /^(Gain|Level)/i.test(a) - /^(Gain|Level)/i.test(b));
      const rows = ms.flatMap(m => {
        const tracks = uniq(results(m).map(f => f.track));
        return (tracks.length ? tracks : ['']).map(t => [when(m), t, ...names.map(n => results(m).filter(f => f.name === n && f.track === t).map(f => show(m, f)).join(', '))]);
      });
      return '<section class="card">' + table(['Date and time', 'Track', ...names.map(n => display.name(ms[0].type, n))], rows, { num: names.map((_, i) => i + 2) }) + rawBlock(ms) + '</section>';
    }

    const by = id => opts.measurements.filter(m => m.type === id);
    const types = SDR.TYPES.filter(t => opts.types.includes(t.id));
    const sections = types.map(t => {
      const ms = by(t.id);
      const body = !ms.length ? '<p class="note">No measurements in this period.</p>'
        : t.id === 'sweep' ? sweepSection(ms)
        : t.id === 'man' ? manualSection(ms)
        : t.id === 'azi' || t.id === 'other' ? trends(ms, t.id) + trackCards(ms)
        : trends(ms, t.id) + rowTable(ms);
      return `<section class="type" id="${t.id}"><h2>${esc(display.type(t.id))} <span class="count">${ms.length}</span></h2>${body}</section>`;
    }).join('');

    const ms = opts.measurements, r = opts.range;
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
${sections}
${issues ? `<section class="type" id="notes"><h2>Notes from reading the files</h2><p class="note">These cover all the files that were read, not only the selected period.</p>${issues}</section>` : ''}
<footer><p><b>How dB values are calculated.</b> Recorded levels include the channel gain. The dB plots and “${esc(display.name('', 'Ch1 vs Ch2'))}” subtract each channel's recorded gain, so readings taken at different gains can be compared. CAL values are listed but not applied again. “Recorded” shows levels exactly as the box wrote them.</p></footer>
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
