// The page people open: choose files, choose a period, create and save the report.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const MAX_BYTES = 50 * 1024 * 1024;
  let data = null, report = null, reading = 0;
  let omit = new Set(); // ids of readings left out in the preview
  const CONFIG_FILE = 'report-config.json';
  let config = SDR.emptyConfig(), configFrom = '', configNotes = [];
  let unsaved = false; // names or decimals edited here and not yet saved to a file
  let typed = false; // the same for the report details
  const form = SDR.detailsForm($('detailFields'));

  function decode(buffer) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch (e) { return new TextDecoder('windows-1252').decode(buffer); }
  }

  const pathOf = f => f.webkitRelativePath || f.name;
  const depth = f => pathOf(f).split('/').length;
  // "picked" is true when the user chose the files one by one; then a renamed copy of the settings file counts too.
  async function load(files, extra = [], picked = false) {
    const run = ++reading;
    const all = [...files].filter(f => !f.name.startsWith('.'))
      .sort((a, b) => depth(a) - depth(b) || (pathOf(a) < pathOf(b) ? -1 : 1)); // browsers list files in different orders
    const txt = all.filter(f => /\.txt$/i.test(f.name));
    const settings = all.filter(f => f.name.toLowerCase() === CONFIG_FILE || (picked && /^report-config.*\.json$/i.test(f.name)));
    if (settings.length && !txt.length && !extra.length) { // only settings: keep the measurements
      await useConfigFile(settings[0], picked);
      changed();
      return;
    }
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
    if (settings.length) await useConfigFile(settings[0], false);
    else if (configFrom && !unsaved) {
      config = SDR.emptyConfig(); configFrom = ''; configNotes = [];
      if (!typed) form.fill({});
    } // belonged to the previous folder
    if (run !== reading) return;
    if (settings.length > 1) configNotes.push(`${settings.length} settings files were found; only ${pathOf(settings[0])} was considered.`);

    data = SDR.combine(parsed);
    omit = new Set();
    data.warnings = problems.concat(data.warnings);
    report = null;
    $('result').hidden = true;
    $('preview').srcdoc = '';

    const n = data.measurements.length, refs = data.references.length;
    $('status').textContent = n
      ? `Found ${count(n, 'measurement')} in ${count(parsed.length, 'file')}.` + (skipped.length ? ` ${count(skipped.length, 'other text file')} skipped.` : '') + (refs ? ` AGC reference levels found.` : '')
      : refs ? 'Only AGC reference levels were found, and no measurements to use them with.'
      : txt.length ? 'No measurements were found in the text files you chose.' : 'No .txt files were found in your selection.';
    $('options').hidden = !n;
    if (n) { typeRows(); dateLists(); allDates(); }
    showNotes();
  }
  const count = (k, w) => k + ' ' + w + (k === 1 ? '' : 's');

  // Returns the problems found. Edits that were not saved are never replaced unless the user asked for it.
  async function useConfigFile(file, asked) {
    if (unsaved && !asked) {
      configNotes = [`${file.name} was not used, because you have unsaved settings. To use it, open Settings and choose “Load settings file”.`];
      return configNotes;
    }
    const r = await readConfig(file);
    configNotes = r.problems.map(p => file.name + ': ' + p);
    if (r.config) { config = r.config; unsaved = false; configFrom = file.name; }
    if (r.config && Object.keys(r.config.details).length) {
      if (typed && !asked) configNotes.push(`The report details in ${file.name} were not used, because you have typed details that are not saved.`);
      else { form.fill(r.config.details); typed = false; }
    }
    return configNotes;
  }
  async function readConfig(file) {
    if (file.size > 1024 * 1024) return { config: null, problems: ['The settings file is larger than 1 MB, so it was not used.'] };
    try { return SDR.parseConfig(decode(await file.arrayBuffer())); }
    catch (e) { return { config: null, problems: ['Could not be read: ' + e.message] }; }
  }
  function showNotes() {
    const unused = data ? SDR.unusedNames(config, data.measurements) : [];
    const issues = configNotes.concat(
      unused.length ? ['The settings name values that are not in these files: ' + unused.join(', ')] : [],
      data ? data.notes.concat(data.warnings.map(w => w.file + (w.line ? ', line ' + w.line : '') + ': ' + w.text)) : []);
    $('configStatus').textContent = unsaved ? 'Using your own names and decimals (not saved to a file).'
      : configFrom ? 'Settings from ' + configFrom + '.' : '';
    $('issues').hidden = !issues.length;
    $('issues').querySelector('summary').textContent = count(issues.length, 'note') + ' from reading the files';
    $('issues').querySelector('ul').replaceChildren(...issues.slice(0, 500).map(t => Object.assign(document.createElement('li'), { textContent: t })));
  }
  // After new settings: refresh what is on the page, keeping the period and the ticked types.
  function changed() {
    showNotes();
    if (!data || !data.measurements.length) return;
    const off = [...$('types').querySelectorAll('input:not(:checked)')].map(i => i.value);
    typeRows();
    for (const i of $('types').querySelectorAll('input')) i.checked = !off.includes(i.value);
    update();
    if (report) $('stale').textContent = 'You changed the settings. Create the report again to update it.';
  }

  function typeRows() {
    $('types').tBodies[0].replaceChildren(...SDR.TYPES.filter(t => data.measurements.some(m => m.type === t.id)).map(t => {
      const ms = data.measurements.filter(m => m.type === t.id), tr = document.createElement('tr');
      const label = document.createElement('label');
      label.append(Object.assign(document.createElement('input'), { type: 'checkbox', checked: true, value: t.id }), ' ' + SDR.display(config).type(t.id));
      const cells = [label, '', String(ms.length), ms[0].date, ms[ms.length - 1].date];
      cells.forEach((c, i) => { const td = document.createElement('td'); td.append(c); if (i === 1 || i === 2) td.className = 'n'; tr.append(td); });
      tr.dataset.type = t.id;
      return tr;
    }));
  }
  function dateLists() {
    const dates = [...new Set(data.measurements.map(m => m.date))];
    for (const id of ['fromDate', 'toDate']) $(id).replaceChildren(...dates.map(d => new Option(d, d)));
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
      : reversed ? 'The “from” time is after the “to” time.'
      : !s.types.length ? 'Choose at least one measurement type.'
      : n ? n + (n === 1 ? ' measurement' : ' measurements') + ' will be included.' : 'No measurements in this period.';
    $('fileName').textContent = n && !bad ? 'File name: ' + fileName(s, $('title').value.trim(), timestamp()).replace(/created_.*/, 'created_<date>_<time>.html') : '';
    if (report) $('stale').textContent = 'You made changes. Create the report again to update it.';
  }

  function timestamp() {
    const d = new Date(), two = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  }
  const fileName = (s, title, created) => SDR.reportFileName(title,
    s.range.from || s.measurements[0].stamp, s.range.to || s.measurements[s.measurements.length - 1].stamp, created);
  function create(e) {
    e.preventDefault();
    const s = selection();
    if (!s.measurements.length || !form.valid()) return;
    const created = timestamp(), title = $('title').value.trim();
    const opts = Object.assign(s, {
      config, title, details: form.read(), references: data.references, notes: data.notes, warnings: data.warnings,
      created, omit,
      assets: { css: $('asset-css').textContent, runtime: $('asset-runtime').textContent, plotly: $('asset-plotly').textContent }
    });
    report = { opts, name: fileName(s, title, created) };
    $('savedAs').textContent = report.name;
    $('stale').textContent = '';
    $('preview').srcdoc = SDR.buildReport(Object.assign({}, opts, { edit: true }));
    leftOut();
    $('result').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth' });
  }
  function download(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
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
          else if (/\.txt$/i.test(e.name) || e.name.toLowerCase() === CONFIG_FILE) files.push(await new Promise((ok, no) => e.file(ok, no)));
        }
      }
    };
    for (const d of dirs) {
      try { await walk(d); }
      catch (e) { problems.push({ file: d.name, line: 0, text: 'This browser could not read a dropped folder. Use “Choose folder” instead.' }); }
    }
    return load(files.filter(Boolean), problems, !dirs.length);
  }

  for (const [button, input] of [['pickFolder', 'folder'], ['pickFiles', 'files']]) {
    $(button).onclick = () => { $(input).value = ''; $(input).click(); };
    $(input).onchange = () => { if ($(input).files.length) load($(input).files, [], input === 'files'); };
  }
  // Dropping anywhere on the page works, so a near miss does not open the text file instead.
  let inside = 0;
  addEventListener('dragenter', e => { e.preventDefault(); inside++; $('drop').classList.add('over'); });
  addEventListener('dragleave', () => { if (--inside <= 0) { inside = 0; $('drop').classList.remove('over'); } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); inside = 0; $('drop').classList.remove('over'); dropped(e.dataTransfer); });

  function leftOut() {
    const ids = new Set(report.opts.measurements.map(m => String(m.id)));
    const n = [...omit].filter(id => ids.has(id.split(':')[0])).length;
    $('leftOut').textContent = n ? count(n, 'reading') + ' left out.' : '';
  }
  // A reading was ticked or unticked in the preview: send back the diagrams without the readings left out.
  window.addEventListener('message', e => {
    const m = e.data, frame = $('preview').contentWindow;
    if (!report || e.source !== frame || !m || m.sdr !== 'reading') return;
    if (m.keep) omit.delete(m.id); else omit.add(m.id);
    frame.postMessage({ sdr: 'charts', charts: SDR.buildReport(Object.assign({}, report.opts, { edit: true, chartsOnly: true })) }, '*');
    leftOut();
  });
  // Keeps the period the right way round: the other end follows the one that was changed.
  $('fromDate').addEventListener('input', () => { if ($('fromDate').value > $('toDate').value) $('toDate').value = $('fromDate').value; });
  $('toDate').addEventListener('input', () => { if ($('toDate').value < $('fromDate').value) $('fromDate').value = $('toDate').value; });
  $('options').addEventListener('input', update);
  $('options').addEventListener('submit', create);
  $('allDates').onclick = allDates;
  $('save').onclick = () => download(SDR.buildReport(report.opts), report.name, 'text/html');
  // Names, decimals and details share one file.
  const current = () => Object.assign({}, config, { details: form.read() });
  function saveConfig(c) {
    download(JSON.stringify(c, null, 2) + '\n', CONFIG_FILE, 'application/json');
    config = c; unsaved = typed = false; configFrom = CONFIG_FILE; configNotes = [];
    form.fill(c.details);
    changed();
  }
  const settings = SDR.settingsDialog({
    read: readConfig,
    save: saveConfig,
    done: c => {
      const before = JSON.stringify(SDR.parseConfig(JSON.stringify(current())).config);
      if (JSON.stringify(c) === before) return;
      config = c; unsaved = true; configFrom = ''; configNotes = [];
      form.fill(c.details);
      changed();
    }
  });
  $('cog').onclick = () => settings.open(current(), data ? data.measurements : []);
  $('detailFields').addEventListener('input', () => { typed = true; });
  $('saveDetails').onclick = () => {
    if (!form.valid()) return;
    saveConfig(current());
    $('detailsNote').textContent = 'Saved. Move report-config.json from your downloads to your results folder.';
  };
  $('licences').onclick = () => { $('licenceText').hidden = !$('licenceText').hidden; };
})();
