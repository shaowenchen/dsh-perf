# dsh-perf

DeepSeek Harness performance analyzer for the running Host and its installed plugins.

![Performance panel](docs/screenshot.png)

The plugin adds:

- a **Performance** sidebar page (global), plus a **Performance** conversation tab and **Performance**
  right-sidebar panel that focus on the current session's timing, tokens, tools, models, and
  per-interaction duration/token stacked bar charts;
- existing live sessions are backfilled from their session events, so completed turns appear
  without waiting for a new turn;
- detailed phase collection from durable assistant stream records: TTFT, generation time,
  reasoning/text/tool-argument spans, tool-busy and idle/overhead time, plus output speed;
- the per-turn duration timeline draws a vertical time axis with tick labels plus a total
  duration label above every bar;
- chart-first views: plugin/tool/model/HTTP rankings use horizontal bar charts and session
  lists use timing-stack cards instead of data tables;
- bounded retention and HTTP-path caps keep long-running memory use in check;
- the in-progress turn appears immediately and updates live (duration ticks continuously,
  token totals update as each model step reports usage);
- a `/perf` floating overlay (Esc or backdrop click closes it);
- a `perf_manage` agent tool for live reports and one-shot CPU captures;
- an authenticated `/api/dsh.perf` route used by the panel;
- Host samplers for CPU, memory, event-loop delay, GC and browser reports;
- runtime detail: event-loop utilization, active resource types, disk/context-switch rates, V8 heap
  spaces and heap statistics;
- HTTP request metrics from `webserver/request` (request rate, errors, avg/P50/P95/max, status
  classes and top paths);
- a persistent 7-day performance history (5-minute buckets by default) in the `dsh_perf_plugin`
  storage domain, with 24h/7d trend summaries and bar charts that survive restarts;
- V8 CPU-profile attribution to DSH core packages, profile bundles, dependencies and individual plugins;
- `tools/execute`, `llm/stream` and `session/event` instrumentation for tool, model latency
  (including P95 and cache hit rate), session turn latency and browser CLS/DOM/resource metrics.

## Install

Build nothing: the bundle is plain ESM/JavaScript. Install the local directory from
**Plugins > Add plugin**, or use Plugin Manager's `install_bundle` action with this directory.
The bundle patch inserts one Host row and the `dsh.client` declaration loads the browser panel.

## Configuration

Override fields on the `dsh-perf` row in the profile patch:

```yaml
- id: dsh-perf
  name: dsh-perf
  config:
    sampleIntervalMs: 2000
    historyPoints: 120
    profileEnabled: true
    profileIntervalMs: 30000
    profileWindowMs: 5000
    profileSamplingIntervalUs: 5000
    hotFunctions: 15
    maxPlugins: 300
    maxSessions: 50
    keepBrowsers: 8
    historyBucketMs: 300000
```

Defaults are shown above. `profileIntervalMs` is kept at least one second above
`profileWindowMs`; `profileSamplingIntervalUs` is the V8 sampling interval.

## Agent tool

`perf_manage` supports:

- `report` with optional `section`: `overview` (default), `plugins`, `tools`, `models`,
  `sessions`, `http`, `history`, `browser`, or `all`; `range` with `24h` or `7d` for `history`;
- `profile`: run one fresh CPU sample window and return per-package attribution.

## Data and limits

- CPU shares are V8 sampling of CPU time, so waiting on I/O, network or timers is not counted
  as plugin CPU.
- The sampler's own `node:inspector` stop/serialization time is reported separately as
  `overheadMs` and excluded from package shares.
- Memory is process-wide; per-plugin memory attribution is not available.
- Tool/model/session figures accumulate from plugin activation; historical session logs are not
  replayed.
- A CPU capture conflicts with another active Node inspector profiler session and reports that
  error in the panel.
- Browser metrics are collected only while the Performance panel is mounted.

See [docs/DETAIL.md](docs/DETAIL.md) for the Chinese detail page.
