# Measurement report

Turns the `.txt` files from the measurement box into an HTML report with interactive plots and tables.

## Use it

1. Download `measurement-report.html` and double-click it. It opens in your browser.
2. Click **Choose folder** (subfolders are included) or **Choose files**, or drop `.txt` files on the page.
3. Set **From** and **To**, and tick the measurement types to include.
4. Click **Create report**, then **Save report** to keep or share it.

Nothing needs to be installed, and no internet connection is needed. Use a current desktop version of Chrome, Edge, Firefox or Safari. Your files are read on your own computer and are never sent anywhere. Some browsers still call choosing a folder an "upload".

The browser does not remember the folder. Choose it again each time you open the page, or when there are new measurements.

## How the numbers are treated

- Tables show values as the box wrote them. Calculated columns are marked "calculated".
- Recorded levels include the channel gain. dB plots subtract it: `20 × log10(level) − gain`.
- "dB relative to 1 kHz" sets each channel to 0 dB at its reading nearest 1 kHz, which must lie between 800 and 1250 Hz.
- Manual readings no more than 2 minutes apart, with the same input and filters, form one session. A session is joined with a line only if its readings were stepped steadily up or down in frequency.
- Both ends of the period are included. A sweep belongs to its start time. Times are used as written, without time zone conversion.
- Exact duplicates are shown once. Anything that could not be read is listed on the page and at the end of the report.

## Change the app

This needs Node.js, but no packages.

    npm test         # run the tests
    npm run build    # write dist/measurement-report.html

- `src/parser.js` reads the file format.
- `src/model.js` handles date ranges, sessions and dB calculations.
- `src/report.js` builds the report, and `src/report-runtime.js` draws its plots.
- `src/app.html`, `src/app.css` and `src/app.js` are the page people open.
- `vendor/` holds Plotly.js (MIT licence), which is embedded in the app and in every report.
