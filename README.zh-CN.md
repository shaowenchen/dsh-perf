# dsh-perf

[English](./README.md) | 简体中文

DeepSeek Harness 性能分析插件，用于分析正在运行的 Host 及其已安装插件。

![性能面板](docs/screenshot.png)

## 功能

- 提供全局的 **Performance** 侧边栏页面、会话内的 **Performance** 标签页、右侧边栏
  **Performance** 面板，以及 `/perf` 悬浮框（按 Esc 或点击遮罩关闭）。
- 会话聚焦视图展示模型、工具和开销的耗时拆分，输入、输出和缓存 Token 构成，每次交互的
  耗时与 Token 图表，以及按模型、按工具的排行。
- 从持久化的 assistant stream 记录中提取每个会话的详细阶段指标：TTFT（首 Token 延迟）、
  生成耗时、推理/文本/工具参数三个阶段的耗时、工具执行时间、空闲/开销时间以及输出速度。
- 实时监听会话事件：当前进行中的交互会立即出现，耗时持续刷新，Token 随每个模型 step
  返回 usage 而增量更新。
- 已有的活跃会话会根据各自的会话事件进行回填，因此已完成的交互无需等待新交互即可显示；
  不会扫描未加载的冷会话日志。
- Host 侧采集 CPU、内存、事件循环延迟、事件循环利用率、GC、活跃资源类型、磁盘读写与上下文
  切换速率，以及 V8 堆空间与堆统计。
- 从 `webserver/request` 采集 HTTP 指标：请求速率、错误、平均/P50/P95/最大耗时、状态码分布
  和耗时最高的路径。
- 在性能面板打开期间采集浏览器指标：长任务、JS 堆、帧率、加载耗时、CLS、DOM 节点数、资源
  数量与传输量、硬件线程、设备内存和网络类型。
- 在 `dsh_perf_plugin` storage domain 中持久保存 7 天性能历史（默认每 5 分钟一个桶），提供
  24 小时/7 天汇总与柱状图，重启后仍然保留。
- 按 V8 CPU 采样结果把 CPU 时间归因到 DSH 核心包、profile bundle、依赖和各个插件，并展示
  热点函数和最近采样窗口。
- 对 `tools/execute`、`llm/stream` 和 `session/event` 埋点，统计工具与模型耗时（包括 P95、
  缓存命中率和模型阶段）、会话轮次以及 provider usage。
- 通过有限保留和 HTTP 路径上限控制长期运行时的内存占用。
- 提供 `perf_manage` agent 工具，用于读取实时性能报告。
- 提供带认证的 `/api/dsh.perf` 路由，性能面板通过它读取数据。

## 安装

插件包是纯 ESM/JavaScript，无需构建。使用 GitHub 源安装：

```sh
dsh plugin --profile web add github:shaowenchen/dsh-perf
```

本地 `link:`/`file:` 安装方式已废弃。本地修改必须先 push 到 GitHub，再从 GitHub 源更新
profile 才会生效。bundle 的 patch 会插入一个 Host 行，`dsh.client` 声明会加载浏览器面板。

## 升级

将改动 push 到 `shaowenchen/dsh-perf` 后执行：

```sh
dsh plugin --profile web update dsh-perf
```

## 使用

### 性能面板

在侧边栏打开 **Performance** 查看全局 Host 与插件性能。在会话中选择 **Performance** 标签页，
或在右侧边栏引导页点击 **Performance** 卡片，可以查看聚焦当前会话的同一套数据。

CPU 采样默认每 30 秒自动进行一次、每次 5 秒；面板只展示最近的自动采样结果，不提供手动
采样入口。

在会话输入框中输入 `/perf` 可以打开性能悬浮框。

面板包含以下视图：

- **Overview**：Host 指标、运行时细节、实时趋势、历史图表和 CPU 采样归因。
- **Plugins**：以横向柱状排行展示 CPU 使用、占比、实例数和 JS 体积。
- **Tools**：调用次数、错误数、平均/P50/P95/最大耗时和总耗时。
- **Models**：调用次数、错误、平均/P95 耗时、TTFT、缓存命中率、输出速度、模型阶段和
  Token。
- **Sessions**：会话卡片，展示耗时堆叠条、Token 总量、平均轮次耗时和错误数。
- **HTTP**：请求总数、错误率、延迟分位数、状态码分布和耗时最高的路径。
- **Browser**：长任务、堆、帧率、绘制/加载耗时、CLS、DOM 大小、资源和设备信息。

### Agent 工具

`perf_manage` 支持：

- `report`：可选 `section` 为 `overview`（默认）、`plugins`、`tools`、`models`、`sessions`、
  `http`、`history`、`browser` 或 `all`；`range` 可为 `history` 选择 `24h` 或 `7d`。

参数示例：

```json
{"action":"report","section":"sessions"}
```

```json
{"action":"report","section":"history","range":"7d"}
```

## 配置

可以在 profile patch 中覆盖 `dsh-perf` 行的配置：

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

以上是默认值。`profileIntervalMs` 至少比 `profileWindowMs` 大一秒；`profileSamplingIntervalUs`
是 V8 采样间隔；`historyBucketMs` 控制性能历史按多长时间分桶。

## 数据与限制

- CPU 占比来自 V8 对 CPU 时间的采样，等待 I/O、网络或定时器的时间不计入插件 CPU。采样器自身
  的 `node:inspector` 停止/序列化开销会单独记为 `overheadMs`，不计入各包的占比。
- 内存是整个进程维度的统计，无法可靠归因到单个插件。
- 全局模型/工具/HTTP 埋点从插件加载后开始统计。实时会话指标会根据当前加载在 Host 中的会话
  事件回填；不会扫描冷会话日志。
- CPU 采样会与同一 Node 进程中的其他 inspector Profiler 会话冲突，采样失败时会在面板中显示
  错误。
- 浏览器指标仅在性能面板打开期间采集；隐藏的标签页不会继续上报。
- 数据保留有上限：7 天历史、最多保留 100 个非活跃会话、300 个 HTTP 路径、每个工具/模型
  1000 个耗时样本、20 个 CPU 采样窗口、8 个浏览器客户端。
- 这些上限自动生效，插件没有手动清理数据的操作。

## 开发与测试

无需构建。使用 Node 内置测试运行器执行测试：

```sh
npm test
```

也可以对 JavaScript 入口做语法检查：

```sh
node --check index.js
node --check lib/client.js
node --check lib/core.js
```

本包要求 Node.js 22 或更高版本，支持 DeepSeek Harness 0.3.x 与 0.4.x（`engines.dsh`：
`>=0.3.0-rc.1 <0.5.0`）。

## License

MIT，详见 [LICENSE](LICENSE)。

更详细的中文说明见 [docs/DETAIL.md](docs/DETAIL.md)。
