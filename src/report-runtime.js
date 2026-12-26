// Runs inside the finished report and draws the plots.
(function () {
  'use strict';
  const charts = JSON.parse(document.getElementById('charts').textContent);
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  let printing = false;
  const LIGHT = { surface: '#ffffff', ink: '#191919', muted: '#666666', grid: '#d4d4d4', minor: '#ececec', series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] };
  const DARK = { surface: '#191919', ink: '#efefef', muted: '#9c9c9c', grid: '#424242', minor: '#2a2a2a', series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'] };
  const theme = () => dark.matches && !printing ? DARK : LIGHT;
  const config = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d'] };
  // Plotly reads simple HTML in names, and track names come from the files.
  const plain = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Labels at 1, 2 and 5; grid lines at every step from 1 to 9, which gives the familiar logarithmic paper.
  const TICKS = [], LABELS = [], MINOR = [];
  for (let e = 0; e < 6; e++) for (let k = 1; k < 10; k++) {
    const f = k * 10 ** e;
    if (![1, 2, 5].includes(k)) { MINOR.push(f); continue; }
    TICKS.push(f);
    LABELS.push(f >= 1000 ? f / 1000 + 'k' : String(f));
  }

  function layout(t, extra) {
    const axis = { gridcolor: t.grid, linecolor: t.grid, zerolinecolor: t.grid, tickfont: { color: t.muted }, automargin: true };
    return {
      paper_bgcolor: t.surface, plot_bgcolor: t.surface, height: extra.height,
      font: { family: 'system-ui, -apple-system, "Segoe UI", sans-serif', size: 12, color: t.ink },
      margin: { l: 60, r: 16, t: 36, b: 48 }, showlegend: extra.legend, hovermode: 'closest',
      hoverlabel: { bgcolor: t.surface, bordercolor: t.muted, font: { color: t.ink } },
      legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', font: { color: t.ink } },
      xaxis: Object.assign({}, axis, extra.x), yaxis: Object.assign({}, axis, extra.y)
    };
  }
  const freqAxis = t => ({ type: 'log', minor: { tickmode: 'array', tickvals: MINOR, showgrid: true, gridcolor: t.minor }, tickmode: 'array', tickvals: TICKS, ticktext: LABELS, title: { text: 'Frequency (Hz)' } });
  const isDb = u => /^dB/i.test(u || '');
  const modeText = (level, mode, unit) => level + (mode === 'rel' ? ' (dB, 0 dB at 1 kHz)'
    : mode === 'db' ? (isDb(unit) ? ', gain removed (dB)' : ', gain removed (dB re 1 ' + (unit || 'unit') + ')')
    : ', recorded' + (unit ? ' (' + unit + ')' : ''));

  function trace(curve, ch, mode, color, name, decimals, dash) {
    const c = curve.ch[ch - 1], y = c[mode];
    if (!y || y.every(v => v === null)) return null;
    return {
      type: 'scatter', mode: curve.line ? 'lines+markers' : 'markers', name: plain(name), x: curve.f, y, connectgaps: false,
      line: { color, width: 2, dash: dash || 'solid' }, marker: { color, size: curve.line && curve.f.length > 40 ? 4 : 7, symbol: dash === 'dash' && !curve.line ? 'circle-open' : 'circle' },
      customdata: curve.f.map((_, i) => [plain(curve.ft[i]), plain(c.text[i] + (curve.unit ? ' ' + curve.unit : ''))]),
      hovertemplate: '%{customdata[0]}<br>' + (mode === 'raw' ? '' : '%{y:.' + decimals + 'f} dB<br>') + 'Recorded %{customdata[1]}' + '<extra>' + plain(name) + '</extra>'
    };
  }

  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  }

  function setup(box) {
    const spec = charts[+box.dataset.chart];
    const plot = el('div', { className: 'plot' });
    const message = el('p', { className: 'note' });
    let mode = spec.mode, listening = false;
    const curves = spec.curves || (spec.curve ? [spec.curve] : []);
    const slots = new Map(); // compare: curve index -> color slot, kept while the curve is selected

    if (curves.length) {
      const bar = el('div', { className: 'modes' });
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Level scale');
      const unit = curves[0].unit;
      const hasRel = curves.some(c => c.ch.some(ch => ch.rel));
      if (mode === 'rel' && !hasRel) mode = 'db';
      for (const [id, text] of [['rel', 'dB relative to 1 kHz'], ['db', 'dB, gain removed'], ['raw', 'Recorded' + (unit ? ' (' + unit + ')' : '')]]) {
        const b = el('button', { type: 'button', textContent: text });
        b.setAttribute('aria-pressed', String(id === mode));
        if (id === 'rel' && !hasRel) { b.disabled = true; b.title = 'Needs a reading between 800 and 1250 Hz'; }
        b.onclick = () => {
          mode = id;
          for (const o of bar.children) o.setAttribute('aria-pressed', String(o === b));
          draw();
        };
        bar.append(b);
      }
      box.append(bar);
    }
    if (spec.kind === 'compare') {
      const picks = el('div', { className: 'picks' });
      const boxes = curves.map((c, i) => {
        const input = el('input', { type: 'checkbox', checked: i >= curves.length - 4 });
        if (input.checked) slots.set(i, slots.size);
        input.onchange = () => {
          if (input.checked) {
            let s = 0;
            while ([...slots.values()].includes(s)) s++;
            slots.set(i, s);
          } else slots.delete(i);
          limit();
          draw();
        };
        picks.append(el('label', {}, input, ' ' + c.name));
        return input;
      });
      const limit = () => boxes.forEach(b => { b.disabled = !b.checked && slots.size >= 8; });
      limit();
      box.append(picks, el('p', { className: 'note', textContent: `${spec.text.channels[0]}: solid lines or filled points. ${spec.text.channels[1]}: dashed lines or open points. Up to eight can be shown at once.` }));
    }
    box.append(message, plot);

    function draw() {
      const t = theme();
      let traces, lay;
      message.textContent = '';
      if (spec.kind === 'trend') {
        traces = spec.series.map(s => ({
          type: 'scatter', mode: 'lines+markers', name: plain(s.name), x: s.x, y: s.y, text: s.text.map(plain),
          line: { color: t.series[s.color], width: 2 }, marker: { color: t.series[s.color], size: 8 },
          hovertemplate: '%{x|%Y-%m-%d %H:%M:%S}<br>%{text}<extra>' + plain(s.name) + '</extra>'
        }));
        lay = layout(t, { height: 260, legend: spec.series.length > 1, x: { type: 'date', nticks: 5 }, y: { title: { text: plain(spec.unit) } } });
      } else {
        if (spec.kind === 'curve') {
          traces = [1, 2].map(ch => trace(spec.curve, ch, mode, t.series[ch - 1], spec.text.channels[ch - 1], spec.text.decimals));
        } else {
          traces = [...slots].sort((a, b) => a[0] - b[0]).flatMap(([i, s]) =>
            [1, 2].map(ch => trace(curves[i], ch, mode, t.series[s], curves[i].name + ' ' + spec.text.channels[ch - 1], spec.text.decimals, ch === 2 ? 'dash' : 'solid')));
          const missing = mode === 'rel' ? [...slots.keys()].filter(i => !curves[i].ch.some(c => c.rel)).map(i => curves[i].name) : [];
          if (missing.length) message.textContent = 'Not shown, because there is no reading near 1 kHz: ' + missing.join(', ');
        }
        traces = traces.filter(Boolean);
        lay = layout(t, { height: 420, legend: true, x: freqAxis(t), y: { title: { text: plain(modeText(spec.text.level, mode, curves[0].unit)) } } });
        if (spec.kind === 'compare') Object.assign(lay, { height: 500 });
      }
      return Plotly.react(plot, traces, lay, config).then(() => {
        if (listening || spec.kind === 'trend') return;
        listening = true;
        plot.on('plotly_relayout', ev => { // fixed ticks are too sparse once zoomed in
          const a = ev['xaxis.range[0]'], b = ev['xaxis.range[1]'];
          if (a !== undefined) Plotly.relayout(plot, { 'xaxis.tickmode': b - a < 0.8 ? 'auto' : 'array' });
          else if (ev['xaxis.autorange']) Plotly.relayout(plot, { 'xaxis.tickmode': 'array' });
        });
      });
    }
    return draw;
  }

  const drawn = new Set(), pending = new Map();
  for (const box of document.querySelectorAll('.chart')) pending.set(box, setup(box));
  const drawNow = box => {
    const d = pending.get(box);
    if (!d) return;
    pending.delete(box);
    drawn.add(d);
    d();
  };
  // Long reports can hold many plots, so each one is drawn shortly before it scrolls into view.
  const seen = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { seen.unobserve(e.target); drawNow(e.target); }
  }), { rootMargin: '600px' });
  for (const box of pending.keys()) seen.observe(box);

  const redraw = () => drawn.forEach(d => d());
  dark.addEventListener('change', redraw);
  window.addEventListener('beforeprint', () => { printing = true; [...pending.keys()].forEach(drawNow); redraw(); });
  window.addEventListener('afterprint', () => { printing = false; redraw(); });

  // Works in the preview frame too, where plain # links are unreliable.
  document.querySelector('nav').addEventListener('click', e => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1)).scrollIntoView({ behavior: 'smooth' });
  });
})();
