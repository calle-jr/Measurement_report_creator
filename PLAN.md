# Measurement report app: next steps (saved for later)

**Status:** version 1.3.0 has the new section order, diagrams with limits, AGC reference, spot frequencies, channel colors, line styles per measurement, leaving out readings and the details form.

## Small decision
Should the app use the newest settings file when a folder holds copies such as `report-config (1).json`? Today it reads only the exact name `report-config.json`.

## More plots, for a later version
Not chosen yet. Version 1.2.0 already covers most of 4 and 5 with its diagrams.
1. **Channel separation** (supported): Ch1 minus Ch2 against frequency, turned on per manual session where only one channel is driven.
2. **Channel balance** (supported): the same difference for sweeps, on a zoomed-in dB scale.
3. **Tolerance band** (supported): shaded ±1 dB zone, adjustable, plus the range that stays inside it. In the example, Ch1 from 34 Hz and Ch2 from 38 Hz, both to 17.5 kHz.
4. **Azimuth summary** (partly): crosstalk bars and phase dials. A trend needs more measurements, and the box doesn't record the adjustment.
5. **Speed error** (supported): deviation in % from 33⅓ and 45 rpm.
6. **Before and after** (partly): difference from a chosen reference. Works between manual sessions; automatic sweeps need at least two files' worth, and there is one.

## Things to remember when building
- Measured levels cover the whole filter range, so noise counts as crosstalk in plot 1.
- Plot 6 has to interpolate, because the frequencies differ slightly between sessions.
- New calculated values need entries in the settings (name and decimals).
- The example measurement files are not in git. The test that uses them expects them in `examples/` and is skipped when they are missing.
- After changing `src/`, run `npm test` and `npm run build`; `dist/` is committed.
- Test in Chromium, Firefox and WebKit, and compare plotted values with the source files.

## Before publishing
- Choose a licence for the code and where to publish it.
- Try the app in the real Safari, and on Windows.

## Questions for you
- Which of the six plots do you want?
- Should the app read the newest copy of the settings file?
