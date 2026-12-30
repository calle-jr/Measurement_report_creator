// Runs inside the finished report and draws the plots.
(function () {
  'use strict';
  let charts = JSON.parse(document.getElementById('charts').textContent);
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  let printing = false;
  // Ch1 is always green and Ch2 always red. Line styles tell measurements apart.
  const LIGHT = { surface: '#ffffff', ink: '#191919', muted: '#666666', grid: '#d4d4d4', minor: '#ececec', ch: ['#008a17', '#dc2f30'] };
  const DARK = { surface: '#191919', ink: '#efefef', muted: '#9c9c9c', grid: '#424242', minor: '#2a2a2a', ch: ['#35c04d', '#ee5a5b'] };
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

  function trace(curve, ch, mode, color, name, decimals, style, markers) {
    const c = curve.ch[ch - 1], y = c[mode];
    if (!y || y.every(v => v === null)) return null;
    return {
      type: 'scatter', mode: !curve.line ? 'markers' : markers ? 'lines+markers' : 'lines', name: plain(name), x: curve.f, y, connectgaps: false,
      line: { color, width: 2, dash: style.dash }, marker: { color, size: !curve.line ? 8 : curve.f.length > 30 ? 4 : 5, symbol: curve.line ? 'circle' : style.symbol },
      customdata: curve.f.map((_, i) => [plain(curve.ft[i]), plain(c.text[i] + (curve.unit ? ' ' + curve.unit : '')), curve.ids ? curve.ids[i] : '']),
      hovertemplate: '%{customdata[0]}<br>' + (mode === 'raw' ? '' : '%{y:.' + decimals + 'f} dB<br>') + 'Recorded %{customdata[1]}' + '<extra>' + plain(name) + '</extra>'
    };
  }

  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  }

  // Each has a line style; the first one shown is solid. Readings shown without a line have a marker shape instead.
  const DASHES = ['solid', '10px,5px', '2px,4px', '10px,4px,2px,4px', '10px,4px,2px,4px,2px,4px', '10px,4px,10px,4px,2px,4px', '22px,5px', '22px,4px,2px,4px,2px,4px,2px,4px'];
  const SYMBOLS = ['circle', 'square', 'diamond', 'triangle-up', 'x', 'star', 'cross', 'pentagon'], SHAPES = '●■◆▲✕★✚⬟';
  const look = rank => ({ dash: DASHES[rank % 8], symbol: SYMBOLS[rank % 8], shape: SHAPES[rank % 8] });
  const LEGEND_LIMIT = 20;

  // "shown" tells which items are visible; "toggle" selects or deselects one.
  function setup(box, shown, toggle) {
    const spec = charts[+box.dataset.chart], several = box.closest('section.type').querySelectorAll('[data-item]').length > 1;
    let curves = spec.curves;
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
      b.dataset.mode = id;
      b.onclick = () => {
        mode = id;
        draw();
      };
      bar.append(b);
    }
    box.append(bar, message, plot);

    function draw() {
      const t = theme(), visible = curves.filter(c => shown(c.item)), alone = visible.length === 1;
      if (!has(mode)) mode = spec.modes.find(has) || 'raw';
      for (const b of bar.children) {
        const id = b.dataset.mode;
        b.disabled = !has(id);
        b.title = has(id) ? '' : id === 'agc' ? 'Needs an AGC measurement' : id === 'rel' ? 'Needs a reading between 800 and 1250 Hz' : '';
        b.setAttribute('aria-pressed', String(id === mode));
      }
      const traces = visible.flatMap((c, rank) => {
        return [1, 2].map(ch => {
          const name = spec.text.channels[ch - 1];
          const r = trace(c, ch, mode, t.ch[ch - 1], several ? c.name + ' ' + name : name, spec.text.decimals, look(rank), alone || c.f.length <= 30);
          return r && Object.assign(r, { meta: c.item });
        });
      }).filter(Boolean);
      for (const key of box.closest('section.type').querySelectorAll('.key')) {
        const rank = visible.findIndex(c => c.item === +key.dataset.key), c = visible[rank];
        key.replaceChildren(...(c ? t.ch : []).map(color => {
          const mark = el('span');
          mark.style.color = color;
          // The drawing is fixed text; only the numbers from the list above go into it.
          if (c.line) mark.innerHTML = `<svg width="44" height="4" aria-hidden="true"><path d="M0 2H44" stroke="currentColor" stroke-width="2.5" stroke-dasharray="${rank % 8 ? look(rank).dash : 'none'}"/></svg>`;
          else mark.textContent = look(rank).shape;
          return mark;
        }));
      }
      const missing = visible.filter(c => !c.ch.some(x => x[mode])).map(c => c.name), crowded = visible.length > LEGEND_LIMIT, lines = visible.filter(c => c.line).length;
      message.textContent = [
        missing.length ? (mode === 'agc' ? 'Not in the diagram, because there is no AGC reference: ' : 'Not in the diagram, because there is no reading near 1 kHz: ') + missing.join(', ') + '.' : '',
        lines > DASHES.length ? 'The line styles repeat after eight measurements.' : '',
        crowded ? 'Point at a line to see which measurement it is, or select fewer.' : ''
      ].filter(Boolean).join(' ');
      const columns = Math.max(1, Math.floor((plot.clientWidth - 76) / (several ? 225 : 80)));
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
        plot.on('plotly_click', ev => { // when readings can be left out: go to the one that was clicked
          const id = ev.points[0].customdata[2];
          const tick = id && document.querySelector(`[data-reading="${id}"]`);
          if (!tick) return;
          document.querySelectorAll('tr.picked').forEach(r => r.classList.remove('picked'));
          tick.closest('tr').classList.add('picked');
          tick.closest('.row').open = true;
          tick.scrollIntoView({ block: 'center' });
          tick.focus();
        });
        if (several) {
          plot.on('plotly_legendclick', ev => { toggle(ev.data[ev.curveNumber].meta); return false; });
          plot.on('plotly_legenddoubleclick', () => false);
        }
      });
    }
    draw.update = () => { curves = charts[+box.dataset.chart].curves; };
    return draw;
  }

  const drawn = new Set(), pending = new Map(), draws = [];
  for (const section of document.querySelectorAll('section.type')) {
    const picks = section.querySelector('.picks'), boxes = picks ? [...picks.querySelectorAll('input')] : [];
    const shown = i => !boxes.some(b => b.checked) || boxes[i].checked;
    const own = [];
    const apply = () => {
      for (const card of section.querySelectorAll('[data-item]')) card.hidden = !shown(+card.dataset.item);
      picks.querySelector('button').disabled = !boxes.some(b => b.checked);
      own.forEach(d => { if (drawn.has(d)) d(); }); // the others are drawn when they scroll into view
    };
    const toggle = i => { boxes[i].checked = !boxes[i].checked; apply(); };
    for (const box of section.querySelectorAll('.chart')) {
      const d = setup(box, shown, toggle);
      draws.push(d);
      own.push(d);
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

  // Only in the preview: leaving out readings. The page that made the report works out the new diagrams.
  document.addEventListener('change', e => {
    const id = e.target.dataset.reading;
    if (!id) return;
    e.target.closest('tr').classList.toggle('out', !e.target.checked);
    const row = e.target.closest('.row'), n = row.querySelectorAll('tr.out').length;
    row.querySelector('.left-out').textContent = n ? ` · ${n} left out` : '';
    window.parent.postMessage({ sdr: 'reading', id, keep: e.target.checked }, '*');
  });
  window.addEventListener('message', e => {
    if (e.source !== window.parent || window.parent === window || !e.data || e.data.sdr !== 'charts') return;
    charts = e.data.charts;
    draws.forEach(d => d.update());
    redraw();
  });

  // Works in the preview frame too, where plain # links are unreliable.
  document.querySelector('nav').addEventListener('click', e => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1)).scrollIntoView({ behavior: 'smooth' });
  });
})();
