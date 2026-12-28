// The form with report details: system info, VTF and antiskating, and resonance.
(function (root) {
  'use strict';
  const SDR = root.SDR;
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  // Builds the fields from SDR.DETAILS. Returns { read, fill }.
  SDR.detailsForm = function (box) {
    const refresh = [];
    const inputs = []; // [section id, value id, element]
    // Shows a valid number with the decimals the field asks for: 2 becomes 2.0.
    const tidy = (input, f) => { if (f.decimals && input.value && input.validity.valid) input.value = Number(input.value).toFixed(f.decimals); };
    const numeric = (input, f) => {
      Object.assign(input, { step: f.decimals ? String(10 ** -f.decimals) : 'any', inputMode: 'decimal' });
      input.addEventListener('change', () => tidy(input, f));
      refresh.push(() => tidy(input, f));
      return input;
    };
    const options = (list, empty) => [...(empty ? [new Option('Choose…', '')] : []), ...list.map(o => new Option(o, o))];
    for (const s of SDR.DETAILS) {
      box.append(make('fieldset', {}, make('legend', { textContent: s.title }), ...s.fields.map(f => {
        const input = f.options ? make('select', {}, ...options(f.options, true)) : make('input', { type: f.type || 'text' });
        if (f.type === 'number') numeric(input, f);
        if (!f.type) input.maxLength = 200;
        input.dataset.detail = s.id + '.' + f.id;
        inputs.push([s.id, f.id, input]);
        const control = make('span', { className: 'control' }, input), extra = [];
        const add = (suffix, element, label) => {
          element.setAttribute('aria-label', f.label + label);
          element.dataset.detail = s.id + '.' + f.id + suffix;
          inputs.push([s.id, f.id + suffix, element]);
          return element;
        };
        if (f.signed) control.prepend(make('span', { className: 'sign', textContent: '+' }));
        if (f.range) {
          input.setAttribute('aria-label', f.label + ' from');
          control.append('–', add('To', numeric(make('input', { type: 'number' }), f), ' to'));
        }
        if (f.other) {
          const other = add('Other', make('input', { type: 'text', maxLength: 200, placeholder: 'Describe the ' + f.label.toLowerCase() }), ', other');
          const show = () => { other.hidden = input.value !== f.options[f.options.length - 1]; };
          input.addEventListener('change', show);
          refresh.push(show);
          show();
          extra.push(other);
        }
        if (f.unit) control.append(f.unit);
        if (f.units) {
          const unit = make('select', {}, ...options(f.units));
          control.append(add('Unit', unit, ' unit'));
        }
        return make('label', {}, f.label, control, ...extra);
      })));
    }
    return {
      read() {
        const out = {};
        for (const s of SDR.DETAILS) {
          const o = {};
          for (const [id, key, input] of inputs) if (id === s.id && !input.hidden && input.value.trim()) o[key] = input.value.trim();
          for (const f of s.fields) if (f.units && !o[f.id]) delete o[f.id + 'Unit']; // a unit alone says nothing
          if (Object.keys(o).length) out[s.id] = o;
        }
        return out;
      },
      fill(details) {
        for (const [id, key, input] of inputs) {
          const v = ((details || {})[id] || {})[key] || '';
          input.value = input.type === 'number' ? v.replace(',', '.') : v;
          if (input.tagName === 'SELECT' && input.selectedIndex < 0) input.selectedIndex = 0;
        }
        refresh.forEach(f => f());
      },
      valid: () => inputs.every(([, , input]) => input.reportValidity())
    };
  };
})(globalThis);
