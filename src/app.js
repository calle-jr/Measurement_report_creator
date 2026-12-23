// The page people open: choose files, choose a period, create and save the report.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const MAX_BYTES = 50 * 1024 * 1024;
  let data = null, report = null, reading = 0;

  function decode(buffer) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch (e) { return new TextDecoder('windows-1252').decode(buffer); }
  }

  const pathOf = f => f.webkitRelativePath || f.name;
  async function load(files, extra = []) {
    const run = ++reading;
    const txt = [...files].filter(f => /\.txt$/i.test(f.name) && !f.name.startsWith('.'))
      .sort((a, b) => pathOf(a).split('/').length - pathOf(b).split('/').length || (pathOf(a) < pathOf(b) ? -1 : 1)); // browsers list files in different orders
    $('status').textContent = 'Reading files…';
    const parsed = [], skipped = [], problems = [...extra];
    for (const f of txt) {
      const name = f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name;
      if (f.size > MAX_BYTES) { problems.push({ file: name, line: 0, text: 'Larger than 50 MB, so it was not read.' }); continue; }
      try {
        const p = SDR.parseFile(name, decode(await f.arrayBuffer()));
        (p.isMeasurement ? parsed : skipped).push(p);
      } catch (e) {
        problems.push({ file: name, line: 0, text: 'Could not be read: ' + e.message });
      }
      if (run !== reading) return; // a newer selection has replaced this one
    }
    data = SDR.combine(parsed);
    data.warnings = problems.concat(data.warnings);
    report = null;
    $('result').hidden = true;
    $('preview').srcdoc = '';

    const n = data.measurements.length, c = (k, w) => k + ' ' + w + (k === 1 ? '' : 's');
    $('status').textContent = n
      ? `Found ${c(n, 'measurement')} in ${c(parsed.length, 'file')}.` + (skipped.length ? ` ${c(skipped.length, 'other text file')} skipped.` : '')
      : txt.length ? 'No measurements were found in the text files you chose.' : 'No .txt files were found in your selection.';
    const issues = data.notes.concat(data.warnings.map(w => w.file + (w.line ? ', line ' + w.line : '') + ': ' + w.text));
    $('issues').hidden = !issues.length;
    $('issues').querySelector('summary').textContent = c(issues.length, 'note') + ' from reading the files';
    $('issues').querySelector('ul').replaceChildren(...issues.slice(0, 500).map(t => Object.assign(document.createElement('li'), { textContent: t })));
    $('options').hidden = !n;
    if (n) { typeRows(); allDates(); }
  }

  function typeRows() {
    $('types').tBodies[0].replaceChildren(...SDR.TYPES.filter(t => data.measurements.some(m => m.type === t.id)).map(t => {
      const ms = data.measurements.filter(m => m.type === t.id), tr = document.createElement('tr');
      const label = document.createElement('label');
      label.append(Object.assign(document.createElement('input'), { type: 'checkbox', checked: true, value: t.id }), ' ' + t.label);
      const cells = [label, '', String(ms.length), ms[0].date, ms[ms.length - 1].date];
      cells.forEach((c, i) => { const td = document.createElement('td'); td.append(c); if (i === 1 || i === 2) td.className = 'n'; tr.append(td); });
      tr.dataset.type = t.id;
      return tr;
    }));
  }
  function allDates() {
    $('fromDate').value = data.measurements[0].date;
    $('toDate').value = data.measurements[data.measurements.length - 1].date;
    $('fromTime').value = $('toTime').value = '';
    update();
  }

  function selection() {
    const range = SDR.range({ date: $('fromDate').value, time: $('fromTime').value }, { date: $('toDate').value, time: $('toTime').value });
    const types = [...$('types').querySelectorAll('input:checked')].map(i => i.value);
    return { range, types, measurements: SDR.select(data.measurements, range, types) };
  }
  function update() {
    const s = selection(), n = s.measurements.length;
    for (const tr of $('types').tBodies[0].rows) tr.cells[1].textContent = SDR.select(data.measurements, s.range, [tr.dataset.type]).length;
    const bad = ['fromDate', 'fromTime', 'toDate', 'toTime'].some(id => $(id).validity.badInput);
    const reversed = s.range.from && s.range.to && s.range.from > s.range.to;
    $('create').disabled = !n || bad;
    $('match').textContent = bad ? 'One of the dates or times is incomplete.'
      : reversed ? 'The “from” date is after the “to” date.'
      : !s.types.length ? 'Choose at least one measurement type.'
      : n ? n + (n === 1 ? ' measurement' : ' measurements') + ' will be included.' : 'No measurements in this period.';
    if (report) $('stale').textContent = 'You changed the selection. Create the report again to update it.';
  }

  function create(e) {
    e.preventDefault();
    const s = selection();
    if (!s.measurements.length) return;
    const now = new Date(), two = n => String(n).padStart(2, '0');
    const html = SDR.buildReport(Object.assign(s, {
      title: $('title').value.trim(), notes: data.notes, warnings: data.warnings,
      created: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`,
      assets: { css: $('asset-css').textContent, runtime: $('asset-runtime').textContent, plotly: $('asset-plotly').textContent }
    }));
    const from = s.range.from || s.measurements[0].stamp, to = s.range.to || s.measurements[s.measurements.length - 1].stamp;
    report = { html, name: `measurement-report_${from.slice(0, 10)}_to_${to.slice(0, 10)}.html` };
    $('stale').textContent = '';
    $('preview').srcdoc = html;
    $('result').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth' });
  }
  function save() {
    const url = URL.createObjectURL(new Blob([report.html], { type: 'text/html' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: report.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // Dropped folders need the entry API; plain files use the simpler route, which every browser allows from a local page.
  async function dropped(dt) {
    const files = [], dirs = [], problems = [];
    for (const item of dt.items) {
      if (item.kind !== 'file') continue;
      const entry = item.webkitGetAsEntry && item.webkitGetAsEntry();
      if (entry && entry.isDirectory) dirs.push(entry); else files.push(item.getAsFile());
    }
    const walk = async dir => {
      const reader = dir.createReader();
      for (;;) {
        const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) return;
        for (const e of batch) {
          if (e.isDirectory) await walk(e);
          else if (/\.txt$/i.test(e.name)) files.push(await new Promise((ok, no) => e.file(ok, no)));
        }
      }
    };
    for (const d of dirs) {
      try { await walk(d); }
      catch (e) { problems.push({ file: d.name, line: 0, text: 'This browser could not read a dropped folder. Use “Choose folder” instead.' }); }
    }
    return load(files.filter(Boolean), problems);
  }

  for (const [button, input] of [['pickFolder', 'folder'], ['pickFiles', 'files']]) {
    $(button).onclick = () => { $(input).value = ''; $(input).click(); };
    $(input).onchange = () => { if ($(input).files.length) load($(input).files); };
  }
  // Dropping anywhere on the page works, so a near miss does not open the text file instead.
  let depth = 0;
  addEventListener('dragenter', e => { e.preventDefault(); depth++; $('drop').classList.add('over'); });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').classList.remove('over'); } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); depth = 0; $('drop').classList.remove('over'); dropped(e.dataTransfer); });

  $('options').addEventListener('input', update);
  $('options').addEventListener('submit', create);
  $('allDates').onclick = allDates;
  $('save').onclick = save;
  $('licences').onclick = () => { $('licenceText').hidden = !$('licenceText').hidden; };
})();
