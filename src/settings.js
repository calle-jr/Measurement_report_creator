// The settings window behind the cog. Works on a copy, so Cancel leaves everything as it was.
(function (root) {
  'use strict';
  const SDR = root.SDR;
  const $ = id => document.getElementById(id);
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  SDR.settingsDialog = function (on) {
    const dialog = $('settings');
    let draft, catalog;

    const copy = c => SDR.parseConfig(JSON.stringify(c)).config;
    const section = (create) => {
      const scope = $('scope').value;
      if (!scope) return draft.values;
      if (!draft.overrides[scope] && create) draft.overrides[scope] = Object.create(null);
      return draft.overrides[scope] || {};
    };
    function set(target, key, prop, value) {
      const e = Object.assign({}, target[key]);
      if (value === undefined) delete e[prop]; else e[prop] = value;
      if (Object.keys(e).length) target[key] = e; else delete target[key];
    }
    const tidy = () => { // leave out types without settings of their own
      for (const id of Object.keys(draft.overrides)) if (!Object.keys(draft.overrides[id]).length) delete draft.overrides[id];
      return copy(draft);
    };
    const row = (...cells) => make('tr', {}, ...cells.map(c => make('td', {}, c)));

    function render() {
      const scope = $('scope').value;
      $('typeNames').hidden = Boolean(scope);
      $('typeNames').tBodies[0].replaceChildren(...SDR.TYPES.map(t => {
        const input = make('input', { type: 'text', maxLength: 80, placeholder: SDR.display().type(t.id), value: (draft.types[t.id] || {}).name || '' });
        input.setAttribute('aria-label', 'Display name for ' + t.label);
        input.oninput = () => set(draft.types, t.id, 'name', input.value.trim() || undefined);
        return row(t.label, input);
      }));

      // Placeholders show what applies when a field is left empty.
      const inherited = SDR.display(scope ? { types: {}, values: draft.values, overrides: {} } : null);
      const mine = section(false);
      const fields = catalog.filter(e => !scope || e.types.includes(scope));
      for (const field of Object.keys(mine)) {
        if (!fields.some(e => e.field === field)) fields.push({ field, types: [], numeric: true, sample: '', unit: '', missing: true });
      }
      $('valueNames').hidden = !fields.length;
      $('noValues').hidden = Boolean(fields.length);
      $('valueNames').tBodies[0].replaceChildren(...fields.map(e => {
        const now = mine[e.field] || {}, base = inherited.decimals(scope, e.field);
        const name = make('input', { type: 'text', maxLength: 80, placeholder: inherited.name(scope, e.field), value: now.name || '' });
        const decimals = make('input', { type: 'number', min: 0, max: SDR.MAX_DECIMALS, step: 1, placeholder: base === undefined ? 'All' : String(base), value: now.decimals === undefined ? '' : now.decimals });
        name.setAttribute('aria-label', 'Display name for ' + e.field);
        decimals.setAttribute('aria-label', 'Decimals for ' + e.field);
        const example = make('span', { className: 'muted' });
        const update = () => {
          const d = SDR.display(draft).decimals(scope, e.field);
          example.textContent = e.missing ? 'Not in these files' : e.field in SDR.CALCULATED ? SDR.CALCULATED[e.field]
            : ((e.numeric ? SDR.roundText(e.sample, d) : e.sample) + ' ' + e.unit).trim();
        };
        name.oninput = () => set(section(true), e.field, 'name', name.value.trim() || undefined);
        decimals.oninput = () => {
          if (decimals.validity.valid) set(section(true), e.field, 'decimals', decimals.value === '' ? undefined : Number(decimals.value));
          update();
        };
        update();
        return row(e.field, name, e.numeric ? decimals : '', example);
      }));
    }

    $('scope').onchange = () => { if (!$('settingsForm').reportValidity()) { $('scope').value = $('scope').dataset.last; return; } $('scope').dataset.last = $('scope').value; render(); };
    $('settingsForm').onsubmit = () => on.done(tidy());
    $('settingsCancel').onclick = () => dialog.close();
    $('configSave').onclick = () => {
      if (!$('settingsForm').reportValidity()) return;
      on.save(tidy());
      $('settingsNote').textContent = 'Saved. Move report-config.json from your downloads to your results folder.';
    };
    $('configReset').onclick = () => { draft = Object.assign(SDR.emptyConfig(), { details: draft.details }); $('settingsNote').textContent = 'Reset. Choose Done to use the defaults.'; render(); };
    $('configLoad').onclick = () => { $('configFile').value = ''; $('configFile').click(); };
    $('configFile').onchange = async () => {
      const file = $('configFile').files[0];
      if (!file) return;
      const r = await on.read(file);
      if (r.config) {
        if (!Object.keys(r.config.details).length) r.config.details = draft.details;
        draft = r.config;
        render();
      }
      $('settingsNote').textContent = [r.config ? `Loaded ${file.name}. Choose Done to use it.` : '', ...r.problems].filter(Boolean).join(' ');
    };

    return {
      open(config, measurements) {
        draft = copy(config);
        catalog = SDR.catalog(measurements);
        const present = SDR.TYPES.filter(t => measurements.some(m => m.type === t.id) || draft.overrides[t.id]);
        $('scope').replaceChildren(new Option('All measurement types', ''), ...present.map(t => new Option('Only ' + t.label, t.id)));
        $('scope').dataset.last = '';
        $('settingsNote').textContent = '';
        render();
        dialog.showModal();
      }
    };
  };
})(globalThis);
