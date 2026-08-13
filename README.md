# Q-MBR — Support KPI Board

Turn raw support exports (Zoom **Calls** & **Chats**, Salesforce **Cases**,
SurveyMonkey **Surveys**) into an interactive board of **all 31 support metrics**
from the Reporting Requirements — every tile a live chart you can re-shape and
export. Everything runs locally in the browser: no server, no build step to
_use_ it, and no data leaves the machine.

Each metric is its own tile:

- **A chart per metric**, with a per-tile type switcher — **Bar / Line / Area /
  Donut**. Trends show the recent window at the selected grain with **on-mark
  values** and target reference lines; donuts show composition values (platform /
  issue mix for counts, NPS bands, or a radial gauge).
- **Headline value**, delta vs. the prior period, and a **target status** chip.
- **Filters** for Platform, Issue Type, and Issue Sub-Type — plus metric search.
- **Editable column mapping** on the **Field mapping** tab — pick Calls / Chats /
  Cases / Surveys from the data-set dropdown, remap fields, and reset to auto.
- **Editable Target** on every board tile and in the Metric catalog — overrides
  the catalog default, drawn on the chart, and saved in the browser (`localStorage`).
- Chart marks show **persistent values** (not hover-only); donut legends include
  value + percent.
- **PNG** button → downloads a clean, titled, deck-ready image of that metric.

Filter the whole board by **time grain** (Daily → Yearly) and flip every chart
at once with **Set all charts to**. Channels with no data show an “upload
export” state. Reopened Cases also shows **Return Rate** inline.

![what it produces](docs/preview.png)

## Quick start

Just open the file — it is fully self-contained:

```
open index.html          # macOS
xdg-open index.html      # Linux
# …or double-click it, or drag it into any browser
```

Click **Load sample data** for the bundled Cases + Surveys, or upload your own
**Cases / Surveys / Calls / Chats** exports (`.csv`, `.xlsx`, `.xls`). Columns are
auto-mapped from a large synonym list. Open the **Field mapping** tab and pick a
data set to review or remap columns. Edit **Target** on the board or in the
Metric catalog. Chart values are shown on the marks themselves. Then switch
chart types, filter, and export any tile to PNG.

## The 31 metrics

| Channel | Metrics |
| --- | --- |
| **Calls** (7) | Offered · Handled · Abandoned · Transferred · SLA % · Abandoned % · AHT |
| **Chats** (8) | Offered · Handled · Overflowed · Transferred · SLA % · Overflow % · AHT · Avg messages/chat |
| **Cases** (13) | Offered · Closed · FRT · First-Day-Resolution % · Resolution Time · FRT-from-assignment · FDR-from-assignment · Resolution-from-assignment · Avg time between emails · Avg emails/case · Transferred-in · Transferred-out · Reopened (+ Return Rate) |
| **Voice of Customer** (4) | CES % · CSAT % · NPS · Agent Knowledge % |

### Voice of Customer formulas

SurveyMonkey question columns map automatically:

| Metric | Question header | Scale | Positive / band | Formula |
| --- | --- | --- | --- | --- |
| **CES %** | Sectigo made it easy for me to resolve my issue. | 1–7 | Easy 6–7 | Easy ÷ respondents × 100 |
| **NPS** | How likely is it that you would recommend Sectigo to a friend or colleague? | 0–10 | Promoters 9–10 · Passives 7–8 · Detractors 0–6 | `%Promoters − %Detractors` |
| **CSAT %** | How would you rate your experience with your service agent? | 1–5 | Satisfied 4–5 | Satisfied ÷ respondents × 100 |
| **Agent Knowledge %** | How would you rate the knowledge and expertise of our support team? | 1–5 | Positive 4–5 | Positive ÷ respondents × 100 |

Values of `-` in the export are treated as no response. Donut charts show the category mix.

**Long-format exports** (one row per question/metric for a Case ID, with a response
value column) are detected automatically. Transform:

1. Group rows by **Case ID**
2. For each row, identify the metric from **Question Text** (or a **Metric** column)
3. Take the **Response Value** / numeric value into CES, NPS, CSAT, or Agent Knowledge
4. Score the resulting one-row-per-case responses

The **Metric catalog** tab lists every metric with its definition, source, grain,
output, and an editable **Target**.

## Project layout

The shipped `index.html` is **generated** by `build.mjs` from the sources below —
that is the single source of truth. Edit the sources, run the build, commit both.

```
src/
  kpi.js              KPI engine — all KPIs across calls/chats/cases/survey,
                      column auto-mapping, trends at 5 grains, 3 drill-downs.
                      Framework-free; also runs under Node (module.exports).
  kpi-charts.js       Framework-free SVG charts (bar/line/area/donut) and the
                      self-contained per-metric PNG exporter.
  app.js              Board controller — loads exports, filters, computes every
                      metric, renders tiles, mapping feedback, PNG export.
  index.template.html HTML shell + styles, with a <!--BUILD:SCRIPTS--> marker.

vendor/               Pinned third-party libraries, verbatim (PapaParse, SheetJS).
data/                 Full sample_cases.csv / sample_surveys.csv for local testing.
data/bundle/          Slim samples inlined at build time for a lean index.html.

build.mjs             Assembles everything into a single self-contained index.html.
index.html            Generated output. The distributable. Do not hand-edit.

test/kpi.test.cjs     Unit tests for the KPI engine (npm test).
scripts/prepare-samples.cjs  Rebuild data/bundle from full samples.
mockups/              Design mockups used to iterate on the layout (reference).
```

## Building & testing

Requires Node 18+ (uses only the standard library — no dependencies to install).

```
npm run build              # or: node build.mjs
npm test                   # KPI engine unit tests
npm run prepare-samples    # regenerate slim bundled CSVs from data/*.csv
```

This concatenates the vendored libraries, the `src/` modules, and the
`data/bundle/` CSVs (inlined as `window.SAMPLE`) into `index.html`.

> **Why a build step at all?** A single offline file is the point — it works by
> double-clicking and nothing leaves the machine. But a monolith is painful to
> maintain, so the real code lives in small `src/` files and the build stitches
> the distributable back together. `build.mjs` inserts the bundle with a replacer
> *function* on purpose: the minified libraries contain `$` sequences that
> `String.replace` would otherwise mis-interpret as `$&` / `$'` patterns.

## Deploy to Netlify (behind a login)

The app is a static file, so hosting it is just serving `index.html` over
HTTPS with an access gate in front. This repo ships the config for a
password-protected Netlify deploy — the uploaded support data is still
processed entirely in the browser, so the gate only controls who can open the
page; no data is ever sent to the host.

`netlify.toml` builds `index.html` into `dist/`, and
`netlify/edge-functions/auth.js` puts the whole site behind HTTP Basic Auth.

**Setup (once):**

1. In Netlify, **Add new site → Import from Git**, pick this repo, and choose
   the branch to deploy. The build command and publish dir come from
   `netlify.toml` — leave them as detected.
2. **Site settings → Environment variables**, add:
   - `SITE_PASSWORD` — a strong shared password (**required**).
   - `SITE_USER` — optional, defaults to `sectigo`.
3. Deploy. Visitors get a login prompt; only the right user/password gets in.
   Everything is served over automatic HTTPS.

To rotate the password, change `SITE_PASSWORD` and redeploy. The password lives
only in Netlify's environment — never in the repo.

> **Want per-person SSO** (logins tied to your identity provider) instead of one
> shared password? Use Netlify's paid password/SSO protection, or swap the edge
> function for an OAuth gate — a small change. Ask and I'll add it.

## The KPI engine

`src/kpi.js` is the reusable core and is deliberately decoupled from the UI. Each
KPI is a single `reduce(rows)` function; trend-at-any-grain and every breakdown
are “partition the rows, apply the same reduce”, so adding a KPI is a few lines
and it automatically gains a headline, trends at daily/weekly/monthly/quarterly/
annual grains, and Platform / Issue / Sub-Type drill-downs. It aligns to the
Sectigo Support Reporting requirements (calls, chats, cases, survey channels) and
exports for both `window.KPI` and Node's `module.exports`, so it can be unit-tested
or reused headlessly outside the browser.

Time grains use **local calendar** bucketing (no UTC day-shift near midnight).

## Vendored libs

Pinned and bundled so the app has zero runtime network dependencies:

| Library        | Version  | Role                     |
| -------------- | -------- | ------------------------ |
| PapaParse      | 5.4.1    | CSV parsing              |
| SheetJS (xlsx) | 0.18.5   | `.xlsx` / `.xls` parsing |

Charts and PNG export are hand-rolled SVG (`kpi-charts.js`), so no charting or
image library is bundled.

## Privacy

All parsing, aggregation, rendering, and export happen in the browser. No data
is uploaded anywhere.
