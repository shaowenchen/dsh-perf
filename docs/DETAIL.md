# 性能分析插件

`dsh-perf` 为正在运行的 DeepSeek Harness Host 和已加载插件提供一份统一的性能视图。数据分两路：Host 侧采集进程与事件流指标，浏览器页面只上报自己的长任务、内存、帧率和加载耗时。侧边栏的 **性能** 面板与 `perf_manage` 工具读取同一份数据。

## 入口

- 侧边栏 **性能**：完整性能页面
- 会话内 **性能** 标签：聚焦当前会话的耗时分布、Token 构成、模型/工具明细和最近轮次耗时
- 右侧边栏引导页的 **Performance** 卡片：在会话右侧打开同一份会话聚焦面板
- `/perf`：打开居中悬浮框（Esc 或点击遮罩关闭）

## 面板内容

- **概览**：CPU、RSS/堆内存、事件循环 P95 与平均延迟、GC 次数/总耗时/最长停顿；保留最近一段采样历史用于趋势图。新增运行时细节：事件循环利用率（ELU）、活跃资源类型、磁盘读写与上下文切换速率、V8 堆空间/堆统计。CPU 采样卡展示当前窗口的包级归因、热点函数和最近采样窗口。
- **历史性能**：每 5 分钟聚合成一个历史桶，保留 7 天并持久化到 `dsh_perf_plugin` storage domain，重启后继续累积；支持 24 小时 / 7 天切换，显示平均/峰值 CPU、峰值内存、平均 ELU、最大事件循环 P95、HTTP、工具/模型调用与 GC 总耗时，并用柱状图展示趋势。
- **插件**：列出 Loader 条目聚合出的包，包含版本、状态、入口 JS 与客户端 JS 体积、CPU 毫秒数与占活跃 CPU 的比例。可按名称搜索，也可只看活跃包。
- **工具**：从 `tools/execute` 包装器统计调用次数、错误、平均/P50/P95/最大/总耗时。
- **模型**：从 `llm/stream` 包装器统计提供方/模型的调用、错误/中止、平均/P95 耗时、首字延迟（TTFT）、缓存命中率、输出速度与 Token 数。
- **会话**：插件启动后从 `session/event` 实时累积轮次、步骤、平均轮次耗时、模型与工具耗时、重试/错误和 Token；同时显示当前运行状态与最近活动时间。
- **会话聚焦视图**：会话内标签和右侧边栏面板只显示当前会话的数据，包括模型/工具/开销耗时分布、输入/输出/缓存 Token 构成、每次交互的耗时与 Token 消耗堆叠柱状图、按模型/工具拆分的调用明细和会话信息。
- **详细阶段指标**：参考 `dsh-context` 从 durable `assistant/message` 的 stream 记录提取首 Token 延迟（TTFT）、生成阶段、推理/文本/工具参数 block spans、工具执行与空闲/开销时间，并计算输出速度；这些指标同样从会话事件回填并实时更新。
- 每次交互耗时图使用**垂直时间轴**（自动按秒/分钟分度）和横轴交互序号，每根柱子顶部标注该轮总耗时，悬停可看模型/工具/开销明细。
- 当前进行中的交互会在 `turn/start` 时立即加入柱状图（标记为 **live**），耗时随采样持续增长；Token 随每个模型 step 的 usage 返回增量更新，不需要等待 `turn/end`。
- 对插件启动前已有的会话，会异步读取当前会话事件并回填历史交互、Token 与耗时数据，因此打开面板即可看到已完成的交互柱状图。
- **HTTP**：从 `webserver/request` 统计请求总数、错误率、平均/P50/P95/最大耗时、状态码分布和按路径拆分的耗时；性能面板自身的 `/api/dsh.perf` 轮询不计入。
- **浏览器**：面板打开期间，当前页面每 10 秒上报一次长任务、JS 堆、帧率、TTFB/FCP/DOMContentLoaded/Load、CLS、DOM 节点数、资源数量/传输量、硬件线程、设备内存、网络类型和视口。
- **图表化布局**：插件、工具、模型、HTTP 路径改为横向占比柱状排行，会话列表改为带耗时堆叠条的卡片；主面板不再使用数据表格。

## 使用

在侧边栏打开 **性能**。面板每 2 秒读取一次 Host 数据；CPU 采样默认每 30 秒自动进行一次、每次 5 秒，也可以点 **立即采样** 手动开始一次。
如果自动采样正在进行，按钮会显示 **重新采样** 且保持可点击；点击后会丢弃当前窗口并立即重新开始一次完整采样。

模型侧可以调用 `perf_manage`：

- `{"action":"report"}` 或 `{"action":"report","section":"plugins"}`（section 可选 `overview`、`plugins`、`tools`、`models`、`sessions`、`http`、`history`、`browser`、`all`）
- `{"action":"profile"}` 运行一个新的 CPU 采样窗口并返回按包归因结果
- `{"action":"report","section":"history","range":"7d"}` 返回 7 天（或 `24h`）持久化历史与汇总

在会话输入框中输入 `/perf` 可以打开性能悬浮框。

## 配置

可以在 profile 的 `cordis.patch.yml` 中覆盖插件行的 `config`：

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

## 限制

- CPU 归因来自 V8 采样，只表示 CPU 时间，不包含等待 I/O、网络或定时器的空闲时间。
- 采样本身的 `node:inspector` 停止/序列化开销会单独计入“采样开销”，不参与包占比；面板会显示这一数值。
- 事件循环延迟使用 20ms 分辨率的 `monitorEventLoopDelay`，展示值已扣除 20ms 的采样基线。
- 内存只能按整个 Host 进程统计，无法可靠归因到单个插件。
- 会话、工具和模型统计从插件启动后开始累积；历史 `sessionStats` 投影和过去的会话日志不会被回填。
- CPU 采样会与同一 Node 进程中的其他 inspector Profiler 会话冲突；若采样报错，面板会显示错误原因。
- 浏览器指标只在 **性能** 面板打开时由当前页面采集；隐藏的标签页不会持续上报。
- 为防止长期运行占满内存：内部最多保留 100 个非活跃会话、300 个 HTTP 路径、每条工具/模型最多 1000 个耗时样本，历史桶只保留 7 天。
