# Measurement report

Turns the `.txt` files from the measurement box into an HTML report with interactive plots and tables.

## Use it

1. Download `measurement-report-creator.html` and double-click it. It opens in your browser.
2. Click **Choose folder** (subfolders are included) or **Choose files**, or drop `.txt` files on the page.
3. Set **From** and **To**, and tick the measurement types to include.
4. Click **Create report**, then **Save report** to keep or share it.

Nothing needs to be installed, and no internet connection is needed. Use a current desktop version of Chrome, Edge, Firefox or Safari. Your files are read on your own computer and are never sent anywhere. Some browsers still call choosing a folder an "upload".

Reports are named after their title, period and creation time, for example
`Living-room_2026-11-10_to_2026-12-20_created_2026-12-23_164105.html`. Without a title, the name starts with `measurements`.

The browser does not remember the folder. Choose it again each time you open the page, or when there are new measurements.

## Names and decimals

Click the cog at the top right to change the display name of measurement types and values, and the number of decimals. Use "Settings for" to make an exception for one measurement type.

To use the settings every time, click **Save settings file** and put the file in your results folder as `report-config.json`. It is then read whenever you choose that folder. The file needs only what differs from the defaults:

```json
{
  "version": 1,
  "types": { "wf": { "name": "Wow & flutter" } },
  "values": { "Level Ch1": { "name": "Left level", "decimals": 2 } },
  "overrides": { "azi": { "Level Ch1": { "decimals": 1 } } }
}
```

- Types are `sweep`, `man`, `azi`, `zen`, `rpm`, `wf` and `other`. Values use the exact name in the measurement file.
- `Ch1 vs Ch2` and `Plot level` are calculated by the app and can be set in the same way.
- Decimals (0 to 6) only round. Digits the box did not record are never added, and raw data and calculations are not affected.
- To change the defaults for everyone, edit `DEFAULT_CONFIG` in `src/config.js` and build again.

## How the numbers are treated

- Tables show values as the box wrote them, unless you set fewer decimals. Calculated columns are marked "calculated".
- Recorded levels include the channel gain. dB plots subtract it: `20 × log10(level) − gain`.
- "dB relative to 1 kHz" sets each channel to 0 dB at its reading nearest 1 kHz, which must lie between 800 and 1250 Hz.
- Manual readings no more than 2 minutes apart, with the same input and filters, form one session. A session is joined with a line only if its readings were stepped steadily up or down in frequency.
- Both ends of the period are included. A sweep belongs to its start time. Times are used as written, without time zone conversion.
- Exact duplicates are shown once. Anything that could not be read is listed on the page and at the end of the report.

## Change the app

This needs Node.js, but no packages.

    npm test         # run the tests
    npm run build    # write dist/measurement-report-creator.html

- `src/parser.js` reads the file format.
- `src/model.js` handles date ranges, sessions and dB calculations.
- `src/config.js` holds default names and decimals and reads the settings file. `src/settings.js` is the settings window.
- `src/report.js` builds the report, and `src/report-runtime.js` draws its plots.
- `src/app.html`, `src/app.css` and `src/app.js` are the page people open.
- `vendor/` holds Plotly.js (MIT licence), which is embedded in the app and in every report.
