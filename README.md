# Q-MBR — Executive Deck Generator

Turn raw support exports (Cases + Surveys) into a **board-ready KPI slide** and
export it for use anywhere: a **4K PNG**, a **native, editable PPTX**, or straight
to the **clipboard**. Everything runs locally in the browser — no server, no
build step to _use_ it, and no data leaves the machine.

The slide composes:

- **Support NPS** — headline score, response count, and a promoter / passive /
  detractor donut.
- **Volume**, **First-Day-Resolution %**, and **Resolution Time** — monthly
  trend charts with optional year-over-year overlay and target reference lines.
- A **decision bar** — "what went well / what we're watching / asks & decisions",
  editable inline.

Segment the whole slide by Platform Type (or any dimension) and it recomputes live.

![what it produces](docs/preview.png)

## Quick start

Just open the file — it is fully self-contained:

```
open index.html          # macOS
xdg-open index.html      # Linux
# …or double-click it, or drag it into any browser
```

Click **Load sample data** to see it populated, or load your own **Cases CSV**
and **Surveys CSV** (`.csv`, `.xlsx`, `.xls`). Columns are auto-mapped from a
large synonym list, so most real-world exports work without renaming anything.

Then export: **Copy**, **PNG 4K**, or **PPTX**. The PPTX contains *native Office
charts* (editable in PowerPoint/Keynote), not flattened images.

## Project layout

The shipped `index.html` is **generated** by `build.mjs` from the sources below —
that is the single source of truth. Edit the sources, run the build, commit both.

```
src/
  kpi.js              KPI engine — 31 KPIs across calls/chats/cases/survey,
                      column auto-mapping, trends at 5 grains, 3 drill-downs.
                      Framework-free; also runs under Node (module.exports).
  rollup.js           Rolls case + survey rows into the 4 board KPIs per segment,
                      with prior-year overlay and NPS bands.
  app.js              Browser controller — loads files, renders the live slide
                      (Chart.js), wires the controls, and drives the exporters.
  index.template.html HTML shell + styles, with a <!--BUILD:SCRIPTS--> marker.

vendor/               Pinned third-party libraries, verbatim (see Vendored libs).
data/                 sample_cases.csv, sample_surveys.csv — inlined at build
                      time so "Load sample data" works with no network.

build.mjs             Assembles everything into a single self-contained index.html.
index.html            Generated output. The distributable. Do not hand-edit.
```

## Building

Requires Node 18+ (uses only the standard library — no dependencies to install).

```
npm run build     # or: node build.mjs
```

This concatenates the vendored libraries, the `src/` modules, and the `data/`
CSVs (inlined as `window.SAMPLE`) into `index.html`.

> **Why a build step at all?** A single offline file is the point — it works by
> double-clicking and nothing leaves the machine. But a 4 MB monolith is painful
> to maintain, so the real code lives in small `src/` files and the build stitches
> the distributable back together. `build.mjs` inserts the bundle with a replacer
> *function* on purpose: the minified libraries contain `$` sequences that
> `String.replace` would otherwise mis-interpret as `$&` / `$'` patterns.

## The KPI engine

`src/kpi.js` is the reusable core and is deliberately decoupled from the UI. Each
KPI is a single `reduce(rows)` function; trend-at-any-grain and every breakdown
are "partition the rows, apply the same reduce", so adding a KPI is a few lines
and it automatically gains a headline, trends at daily/weekly/monthly/quarterly/
annual grains, and Platform / Issue / Sub-Type drill-downs. It aligns to the
Sectigo Support Reporting BRD (calls, chats, cases, survey channels).

Because it exports for both `window.KPI` and Node's `module.exports`, the engine
can be unit-tested or reused headlessly outside the browser.

## Vendored libs

Pinned and bundled so the app has zero runtime network dependencies:

| Library        | Version  | Role                                    |
| -------------- | -------- | --------------------------------------- |
| PapaParse      | 5.4.1    | CSV parsing                             |
| SheetJS (xlsx) | 0.18.5   | `.xlsx` / `.xls` parsing                |
| Chart.js       | 4.4.4    | on-screen + PNG charts                  |
| PptxGenJS      | 3.12.0   | native, editable PowerPoint export      |
| html-to-image  | 1.11.11  | DOM slide → high-DPI PNG / clipboard    |

## Privacy

All parsing, aggregation, rendering, and export happen in the browser. No data
is uploaded anywhere.
