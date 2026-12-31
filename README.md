# dsh-perf

English | [简体中文](./README.zh-CN.md)

DeepSeek Harness performance analyzer for the running Host and its installed plugins.

![Performance panel](docs/screenshot.png)

## Features

- A global **Performance** sidebar page, a **Performance** conversation tab, a **Performance**
  right-sidebar panel, and a `/perf` floating overlay (Esc or backdrop click closes it).
- Session-focused views with model/tool/overhead timing breakdowns, input/output/cache token
  breakdowns, per-interaction duration and token charts, and per-model/per-tool rankings.
- Detailed per-session phase metrics collected from durable assistant stream records: TTFT,
  generation time, reasoning/text/tool-argument spans, tool-busy and idle/overhead time, and
  output speed.
- Live session events: the in-progress turn appears immediately, duration updates continuously, and
  tokens update as each model step reports usage.
- Existing live sessions are backfilled from their session events, so completed turns appear
  without waiting for a new turn. Cold session logs are not scanned.
- Host samplers for CPU, memory, event-loop lag, event-loop utilization, GC, active resource
  types, disk/context-switch rates, and V8 heap spaces/statistics.
- HTTP request metrics from `webserver/request`: request rate, errors, avg/P50/P95/max latency,
  status classes, and top paths.
- Browser metrics collected while the Performance panel is mounted: long tasks, JS heap, FPS, load
  timings, CLS, DOM nodes, resources, hardware threads, device memory, and network type.
- Persistent 7-day performance history in the `dsh_perf_plugin` storage domain (5-minute buckets
  by default), with 24h/7d summaries and bar charts that survive restarts.
- V8 CPU-profile attribution to DSH core packages, profile bundles, dependencies, and individual
  plugins, plus a reviewable hot-function list and recent profile windows.
- `tools/execute`, `llm/stream`, and `session/event` instrumentation for tool and model latency
  (including P95, cache hit rate, and model phases), session turns, and provider usage.
- Bounded retention and HTTP-path caps to keep long-running memory use in check.
- A `perf_manage` agent tool for live performance reports.
- An authenticated `/api/dsh.perf` route used by the panel.

## Install

The bundle is plain ESM/JavaScript; there is no build step. Install it from GitHub:

```sh
dsh plugin --profile web add github:shaowenchen/dsh-perf
```

Local `link:`/`file:` installs are deprecated. Push local changes to GitHub and update the profile
from the GitHub source before they can take effect. The bundle patch inserts one Host row, and the
`dsh.client` declaration loads the browser panel.

## Upgrade

After pushing a change to `shaowenchen/dsh-perf`:

```sh
dsh plugin --profile web update dsh-perf
```

## Usage

### Performance panel

Open **Performance** in the sidebar for the global Host and plugin view. In a conversation, select
the **Performance** tab, or open the **Performance** card from the right-sidebar guide to see the
same data focused on the current session.

CPU samples run automatically (default every 30 seconds with a 5-second window); the panel shows
the latest automatic samples and provides no manual capture control.

In a conversation composer, type `/perf` to open the floating performance overlay.

The panel covers these views:

- **Overview**: Host metrics, runtime details, live trends, history charts, and CPU-profile
  attribution.
- **Plugins**: CPU usage, share, instance count, and JS sizes as a horizontal bar ranking.
- **Tools**: call counts, errors, avg/P50/P95/max latency, and total time.
- **Models**: calls, errors, avg/P95 latency, TTFT, cache hit rate, output speed, model phases,
  and tokens.
- **Sessions**: session cards with timing stacks, token totals, turn averages, and errors.
- **HTTP**: request totals, error rate, latency percentiles, status classes, and top paths.
- **Browser**: long tasks, heap, FPS, paint/load timings, CLS, DOM size, resources, and device
  information.

### Agent tool

`perf_manage` supports:

- `report` with optional `section`: `overview` (default), `plugins`, `tools`, `models`,
  `sessions`, `http`, `history`, `browser`, or `all`; `range` selects `24h` or `7d` for `history`.

Example arguments:

```json
{"action":"report","section":"sessions"}
```

```json
{"action":"report","section":"history","range":"7d"}
```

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

The values above are the defaults. `profileIntervalMs` is kept at least one second above
`profileWindowMs`; `profileSamplingIntervalUs` is the V8 sampling interval; `historyBucketMs`
controls how performance history is bucketed.

## Data and limits

- CPU shares come from V8 sampling of CPU time, so waiting on I/O, network, or timers is not
  counted as plugin CPU. The sampler's own `node:inspector` stop/serialization time is reported
  separately as `overheadMs` and excluded from package shares.
- Memory is process-wide; per-plugin memory attribution is not available.
- Global model/tool/HTTP instrumentation starts when the plugin is activated. Live session
  metrics are backfilled from events of sessions currently loaded in the Host; cold session logs
  are not scanned.
- A CPU capture conflicts with another active Node inspector profiler session and reports that
  error in the panel.
- Browser metrics are collected only while a Performance panel is mounted; hidden tabs do not keep
  reporting.
- Retention is bounded: 7 days of history, at most 100 retained inactive sessions, 300 HTTP paths,
  1000 duration samples per tool/model, 20 CPU profile windows, and 8 browser clients.
- Retention limits are automatic; there is no manual clear-data action.

## Development and testing

No build step is required. Run the test suite with Node's built-in test runner:

```sh
npm test
```

You can also syntax-check the JavaScript entry points:

```sh
node --check index.js
node --check lib/client.js
node --check lib/core.js
```

The package requires Node.js 22 or newer and supports DeepSeek Harness 0.3.x and 0.4.x
(`engines.dsh`: `>=0.3.0-rc.1 <0.5.0`).

## License

MIT. See [LICENSE](LICENSE).

For a longer Chinese reference, see [docs/DETAIL.md](docs/DETAIL.md).
