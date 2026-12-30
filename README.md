# Measurement report

Turns the `.txt` files from the measurement box into an HTML report with interactive plots and tables.

## Use it

1. Download `measurement-report-creator.html` and double-click it. It opens in your browser.
2. Click **Choose folder** (subfolders are included) or **Choose files**, or drop `.txt` files on the page.
3. Set **From** and **To**, and tick the measurement types to include.
4. Fill in **Report details** if you want them at the top of the report: system info, VTF and antiskating, resonance, and the test record and track for manual measurements, sweeps and spot frequencies (shown in those sections). **Save details** stores them for next time.
5. Click **Create report**, then **Save report** to keep or share it.

Nothing needs to be installed, and no internet connection is needed. Use a current desktop version of Chrome, Edge, Firefox or Safari. Your files are read on your own computer and are never sent anywhere. Some browsers still call choosing a folder an "upload".

Reports are named after their title, period and creation time, for example
`Living-room_2026-11-10_to_2026-12-20_created_2026-12-23_164105.html`. Without a title, the name starts with `measurements`.

The browser does not remember the folder. Choose it again each time you open the page, or when there are new measurements.

## What the report shows

Sections come in this order: Zenith, Azimuth, Speed "RPM", Wow & Flutter AES6-2008, Manual measurements, Frequency sweep, Spot frequencies. Ch1 is always green and Ch2 always red.

When a type has several measurements, all of them are shown. Select one or more above the section to show only those. Manual measurements, sweeps and spot frequencies share one diagram per type, where Ch1 is always green and Ch2 always red. Line styles tell the measurements apart: the first is solid, then dashed, dotted and combinations of the two. Below the diagram each measurement is one line, which opens to show the values.

To leave out a bad reading, untick it in the preview before you save. Click a point in the diagram to highlight its row in the table. The saved report does not contain the reading at all: not in the diagram, the table or the raw data, and nothing says that it was left out. Your measurement files are not changed.

Limits in the diagrams (a value exactly on a limit gets the better color):

- Zenith delay: Good within ±5 µs, OK within ±10 µs, otherwise Not good.
- Azimuth Δ CT: Good within ±2 dB, OK within ±3 dB, otherwise Not good. It is the crosstalk on the L->R track minus the R->L track.
- Azimuth phase has no limits. Both results are shown on a circle as the box measured them, in the color of the channel that plays the track.
- Speed: Good within ±0.33 rpm of 33⅓ or 45, OK within ±0.67 rpm, otherwise Not good.
- Wow and flutter: Good up to 0.1%, OK up to 0.2%, otherwise Not good.

`agcResults.txt` is not a section. Its levels are the 0 dB reference for manual measurements, frequency sweeps and spot frequencies. With several AGC measurements, the one closest in time is used, whatever period you choose. Without any, the plots start with dB relative to 1 kHz.

## Names and decimals

Click the cog at the top right to change the display name of measurement types and values, and the number of decimals. Use "Settings for" to make an exception for one measurement type.

To use the settings every time, click **Save settings file** (report details are included) and put the file in your results folder as `report-config.json`. It is then read whenever you choose that folder. The file needs only what differs from the defaults:

```json
{
  "version": 1,
  "types": { "wf": { "name": "Wow & flutter" } },
  "values": { "Level Ch1": { "name": "Left level", "decimals": 2 } },
  "overrides": { "azi": { "Level Ch1": { "decimals": 1 } } }
}
```

- Types are `sweep`, `man`, `azi`, `zen`, `rpm`, `wf` and `spot`. Values use the exact name in the measurement file.
- `Ch1 vs Ch2`, `Plot level` and `Δ CT` are calculated by the app and can be set in the same way.
- Decimals (0 to 6) only round. Digits the box did not record are never added, and raw data and calculations are not affected.
- To change the defaults for everyone, edit `DEFAULT_CONFIG` in `src/config.js` and build again.

## How the numbers are treated

- Tables show values as the box wrote them, unless you set fewer decimals. Calculated columns are marked "calculated".
- dB relative to the AGC level is `20 × log10(level / AGC level)` per channel, using levels as recorded. Gain is not included, so a change of gain during manual measurements shows as a step.
- "dB relative to 1 kHz" and "Ch1 vs Ch2" have the recorded gain removed.
- "dB relative to 1 kHz" sets each channel to 0 dB at its reading nearest 1 kHz, which must lie between 800 and 1250 Hz.
- Manual readings no more than 2 minutes apart, with the same input and filters, form one session. A session is joined with a line only if it has at least three frequencies and its readings were stepped steadily up or down in frequency.
- Both ends of the period are included. A sweep belongs to its start time. Times are used as written, without time zone conversion.
- Exact duplicates are shown once. Anything that could not be read is listed on the page and at the end of the report.

## Change the app

This needs Node.js, but no packages.

    npm test         # run the tests
    npm run build    # write dist/measurement-report-creator.html

- `src/parser.js` reads the file format.
- `src/model.js` handles date ranges, sessions and dB calculations.
- `src/config.js` holds default names and decimals and reads the settings file. `src/settings.js` is the settings window.
- `src/details.js` is the form with report details.
- `src/report.js` builds the report, and `src/report-runtime.js` draws its plots.
- `src/app.html`, `src/app.css` and `src/app.js` are the page people open.
- `vendor/` holds Plotly.js (MIT licence), which is embedded in the app and in every report.
