// Runs inside the finished report and draws the plots.
(function () {
  'use strict';
  const charts = JSON.parse(document.getElementById('charts').textContent);
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  let printing = false;
  // One color pair per measurement: Ch1 is always cool and Ch2 always warm, starting with green and red.
  const LIGHT = { surface: '#ffffff', ink: '#191919', muted: '#666666', grid: '#d4d4d4', minor: '#ececec', ch: [['#008a17', '#1565d8', '#0097a7', '#7a3fd0', '#1f3a6e'], ['#dc2f30', '#e07000', '#d6249f', '#8a4b20', '#a68a00']] };
  const DARK = { surface: '#191919', ink: '#efefef', muted: '#9c9c9c', grid: '#424242', minor: '#2a2a2a', ch: [['#35c04d', '#4c9bff', '#30c8c8', '#a98bff', '#b8c7e0'], ['#ee5a5b', '#ff9f45', '#f06bc4', '#c98f62', '#dcc63a']] };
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
      legend: { orientation: 'h', x: 0, yref: 'container', y: 0, yanchor: 'bottom', font: { color: t.ink } },
      xaxis: Object.assign({}, axis, extra.x), yaxis: Object.assign({}, axis, extra.y)
    };
  }
  const freqAxis = t => ({ type: 'log', minor: { tickmode: 'array', tickvals: MINOR, showgrid: true, gridcolor: t.minor }, tickmode: 'array', tickvals: TICKS, ticktext: LABELS, title: { text: 'Frequency (Hz)' } });
  const modeText = (level, mode, unit) => level + (mode === 'agc' ? ' (dB, 0 dB at AGC level)'
    : mode === 'rel' ? ' (dB, 0 dB at 1 kHz)'
    : ', recorded' + (unit ? ' (' + unit + ')' : ''));

  function trace(curve, ch, mode, color, name, decimals, dash, markers) {
    const c = curve.ch[ch - 1], y = c[mode];
    if (!y || y.every(v => v === null)) return null;
    return {
      type: 'scatter', mode: !curve.line ? 'markers' : markers ? 'lines+markers' : 'lines', name: plain(name), x: curve.f, y, connectgaps: false,
      line: { color, width: 2, dash }, marker: { color, size: curve.line && curve.f.length > 30 ? 4 : 6 },
      customdata: curve.f.map((_, i) => [plain(curve.ft[i]), plain(c.text[i] + (curve.unit ? ' ' + curve.unit : ''))]),
      hovertemplate: '%{customdata[0]}<br>' + (mode === 'raw' ? '' : '%{y:.' + decimals + 'f} dB<br>') + 'Recorded %{customdata[1]}' + '<extra>' + plain(name) + '</extra>'
    };
  }

  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  }

  // The first five measurements are solid lines in different colors. After that the colors repeat with the next line style.
  const DASHES = ['solid', 'dash', 'dot', 'dashdot'];
  const style = (t, item) => ({ colors: t.ch.map(c => c[item % c.length]), dash: DASHES[Math.floor(item / 5) % DASHES.length] });
  const LEGEND_LIMIT = 20;

  // "shown" tells which items are visible; "toggle" selects or deselects one.
  function setup(box, shown, toggle) {
    const spec = charts[+box.dataset.chart], curves = spec.curves;
    const plot = el('div', { className: 'plot' });
    const message = el('p', { className: 'note' });
    let mode = '', listening = false;

    const bar = el('div', { className: 'modes' });
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Level scale');
    const unit = curves[0].unit;
    const has = id => curves.some(c => c.ch.some(ch => ch[id]));
    const TEXT = { agc: 'dB relative to AGC level', rel: 'dB relative to 1 kHz', raw: 'Recorded' + (unit ? ' (' + unit + ')' : '') };
    mode = spec.modes.find(has);
    for (const id of spec.modes) {
      const b = el('button', { type: 'button', textContent: TEXT[id] });
      b.setAttribute('aria-pressed', String(id === mode));
      if (!has(id)) { b.disabled = true; b.title = id === 'agc' ? 'Needs an AGC measurement' : 'Needs a reading between 800 and 1250 Hz'; }
      b.onclick = () => {
        mode = id;
        for (const o of bar.children) o.setAttribute('aria-pressed', String(o === b));
        draw();
      };
      bar.append(b);
    }
    box.append(bar, message, plot);

    function draw() {
      const t = theme(), visible = curves.filter(c => shown(c.item)), alone = visible.length === 1;
      const traces = visible.flatMap(c => {
        const look = style(t, c.item);
        return [1, 2].map(ch => {
          const name = spec.text.channels[ch - 1];
          const r = trace(c, ch, mode, look.colors[ch - 1], curves.length > 1 ? c.name + ' ' + name : name, spec.text.decimals, look.dash, alone || c.f.length <= 30);
          return r && Object.assign(r, { meta: c.item });
        });
      }).filter(Boolean);
      for (const key of box.closest('section.type').querySelectorAll('.key')) {
        const look = style(t, +key.dataset.key);
        key.replaceChildren(...look.colors.map(c => {
          const line = el('i');
          line.style.borderTopColor = c;
          line.style.borderTopStyle = { solid: 'solid', dot: 'dotted' }[look.dash] || 'dashed';
          return line;
        }));
      }
      const missing = visible.filter(c => !c.ch.some(x => x[mode])).map(c => c.name), crowded = visible.length > LEGEND_LIMIT;
      message.textContent = [
        missing.length ? (mode === 'agc' ? 'Not in the diagram, because there is no AGC reference: ' : 'Not in the diagram, because there is no reading near 1 kHz: ') + missing.join(', ') + '.' : '',
        crowded ? 'Point at a line to see which measurement it is, or select fewer.' : ''
      ].filter(Boolean).join(' ');
      const columns = Math.max(1, Math.floor((plot.clientWidth - 76) / (curves.length > 1 ? 225 : 80)));
      const lay = layout(t, {
        height: 420 + (crowded ? 0 : Math.max(0, Math.ceil(traces.length / columns) - 1) * 19), legend: !crowded,
        x: freqAxis(t), y: { title: { text: plain(modeText(spec.text.level, mode, unit)) } }
      });
      return Plotly.react(plot, traces, lay, config).then(() => {
        if (listening) return;
        listening = true;
        plot.on('plotly_relayout', ev => { // fixed ticks are too sparse once zoomed in
          const a = ev['xaxis.range[0]'], b = ev['xaxis.range[1]'];
          if (a !== undefined) Plotly.relayout(plot, { 'xaxis.tickmode': b - a < 0.8 ? 'auto' : 'array' });
          else if (ev['xaxis.autorange']) Plotly.relayout(plot, { 'xaxis.tickmode': 'array' });
        });
        // A click in the legend selects the measurement, like the boxes above the diagram.
        if (curves.length > 1) {
          plot.on('plotly_legendclick', ev => { toggle(ev.data[ev.curveNumber].meta); return false; });
          plot.on('plotly_legenddoubleclick', () => false);
        }
      });
    }
    return draw;
  }

  const drawn = new Set(), pending = new Map();
  for (const section of document.querySelectorAll('section.type')) {
    const picks = section.querySelector('.picks'), boxes = picks ? [...picks.querySelectorAll('input')] : [];
    const shown = i => !boxes.some(b => b.checked) || boxes[i].checked;
    const draws = [];
    const apply = () => {
      for (const card of section.querySelectorAll('[data-item]')) card.hidden = !shown(+card.dataset.item);
      picks.querySelector('button').disabled = !boxes.some(b => b.checked);
      draws.forEach(d => { if (drawn.has(d)) d(); }); // the others are drawn when they scroll into view
    };
    const toggle = i => { boxes[i].checked = !boxes[i].checked; apply(); };
    for (const box of section.querySelectorAll('.chart')) {
      const d = setup(box, shown, toggle);
      draws.push(d);
      pending.set(box, d);
    }
    if (!picks) continue;
    picks.hidden = false;
    picks.addEventListener('change', apply);
    picks.querySelector('button').onclick = () => { boxes.forEach(b => { b.checked = false; }); apply(); };
  }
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
