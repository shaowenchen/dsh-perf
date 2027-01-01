/**
 * dsh-perf — browser half.
 *
 * A sidebar entry ("Performance") opening a main panel with Host resource
 * metrics, V8 CPU-profile attribution by package, plugin inventory, tool and
 * model latency, live session timings, and browser long-task/memory metrics.
 * Host data comes from `api/dsh.perf`; this page starts its own browser
 * collector only while the panel is mounted.
 */
window.__ModuleLoader__.load({
  id: 'dsh-perf',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } = React

    const NS = 'dshPerf'
    const PANEL_ID = 'perf'
    const API = 'api/dsh.perf'
    const TIPS = {
      refresh: 'Refresh',
      retry: 'Retry',
      back: 'Back',
      close: 'Close',
      sections: 'Sections',
      overview: 'Overview',
      plugins: 'Plugins',
      tools: 'Tools',
      models: 'Models',
      sessions: 'Sessions',
      http: 'HTTP',
      browser: 'Browser',
      range24h: '24 hours',
      range7d: '7 days',
      activeOnly: 'Active only',
      performance: 'Performance',
    }

    const ZH = {
      'panel.title': '性能',
      'panel.subtitle': 'Host 与插件实时性能',
      'panel.since': '自 {time} 采集',
      'panel.loading': '正在读取性能数据…',
      'panel.loadError': '加载失败：{message}',
      'panel.refresh': '刷新',
      'panel.retry': '重试',
      'panel.back': '返回',
      'panel.sections': '分区',
      'tab.overview': '概览',
      'tab.plugins': '插件',
      'tab.tools': '工具',
      'tab.models': '模型',
      'tab.sessions': '会话',
      'tab.browser': '浏览器',
      'profile.title': 'CPU 采样',
      'profile.hint': 'CPU 占比来自 V8 采样，仅代表 CPU 使用，不包含等待 I/O 的时间。',
      'profile.sampling': '正在采样… {percent}%',
      'profile.ready': '最近 {time} 完成 · 窗口 {duration}',
      'profile.breakdown': '活跃 {active} · 空闲 {idle} · 采样开销 {overhead}',
      'profile.idle': '等待下一次自动采样',
      'profile.failed': '采样失败：{message}',
      'profile.window': '窗口',
      'profile.active': '活跃 CPU',
      'profile.idleTime': '空闲',
      'profile.share': '占活跃 CPU',
      'profile.packages': '包',
      'profile.hot': '热点函数',
      'profile.noHot': '没有热点函数记录',
      'profile.empty': '还没有 CPU 采样结果',
      'plugin.hint': '插件内存无法单独归因；CPU 来自最近一次采样窗口。',
      'plugin.filterActive': '仅活跃',
      'plugin.search': '搜索',
      'plugin.name': '插件',
      'plugin.version': '版本',
      'plugin.state': '状态',
      'plugin.cpu': 'CPU',
      'plugin.cpuShare': '占比',
      'plugin.entry': '入口 JS',
      'plugin.client': '客户端 JS',
      'plugin.instances': '实例',
      'plugin.empty': '没有匹配的插件',
      'state.active': '活跃',
      'state.loading': '加载中',
      'state.pending': '等待中',
      'state.failed': '失败',
      'state.disabled': '已停用',
      'state.disposed': '已释放',
      'state.unloading': '卸载中',
      'state.unknown': '未知',
      'tools.hint': '工具耗时从派发前到结果返回，包含等待与重试。',
      'tool.name': '工具',
      'tool.calls': '调用',
      'tool.errors': '错误',
      'tool.avg': '平均',
      'tool.p50': 'P50',
      'tool.p95': 'P95',
      'tool.max': '最大',
      'tool.total': '总计',
      'tools.empty': '还没有工具调用',
      'models.hint': '模型耗时来自 llm/stream 包装器；TTFT 为首个内容块到达时间。',
      'model.provider': '提供方',
      'model.model': '模型',
      'model.calls': '调用',
      'model.errors': '错误',
      'model.avg': '平均耗时',
      'model.ttft': '首字延迟',
      'model.tps': '输出速度',
      'model.tokens': '输出 Tokens',
      'models.empty': '还没有模型调用',
      'sessions.hint': '会话数据来自插件启动后的实时事件流。',
      'session.name': '会话',
      'session.state': '状态',
      'session.running': '运行中',
      'session.idle': '空闲',
      'session.turns': '轮次',
      'session.steps': '步骤',
      'session.llm': '模型平均',
      'session.tool': '工具平均',
      'session.errors': '错误',
      'session.tokens': 'Tokens',
      'session.model': '模型',
      'session.updated': '最近活动',
      'sessions.empty': '还没有会话事件',
      'browser.empty': '打开此面板后，当前页面会开始上报指标',
      'browser.longTasks': '长任务',
      'browser.memory': 'JS 堆',
      'browser.load': '加载',
      'browser.fps': '帧率',
      'browser.ttfb': 'TTFB',
      'browser.fcp': 'FCP',
      'browser.dcl': 'DOMContentLoaded',
      'browser.viewport': '视口',
      'browser.lastSeen': '最近上报',
      'browser.unsupported': '浏览器不支持长任务观测',
      'browser.window': '最近 10 秒',
      'overview.cpu': 'CPU',
      'overview.memory': '内存',
      'overview.eventLoop': '事件循环延迟',
      'overview.gc': 'GC',
      'overview.cpuSub': '{cores} 核 · 负载 {load} · 100%=单核',
      'overview.memorySub': '堆 {heap} / {total}',
      'overview.eventLoopSub': '均值 {mean}',
      'overview.gcSub': '{count} 次 · 最长 {max}',
      'overview.trend': '趋势',
      'overview.cpuTrend': 'CPU',
      'overview.memoryTrend': 'RSS',
      'overview.lagTrend': '事件循环 P95',
      'overview.totals': '当前统计',
      'totals.runningSessions': '运行中会话',
      'totals.sessions': '会话',
      'totals.toolCalls': '工具调用',
      'totals.llmCalls': '模型调用',
      'totals.plugins': '活跃插件',
      'totals.errors': '错误',
      'tab.http': 'HTTP',
      'overview.runtime': '运行时细节',
      'runtime.elu': '事件循环利用率',
      'runtime.eluSub': '活跃 {active} · 空闲 {idle}',
      'runtime.resources': '活跃资源',
      'runtime.resourcesSub': '总量 {total}',
      'runtime.io': '磁盘与上下文切换',
      'runtime.ioSub': '读 {read}/s · 写 {write}/s · 切换 {switches}/s',
      'runtime.heap': 'V8 堆空间',
      'runtime.heapSub': '已用 {used} / 上限 {limit}',
      'profile.history': '最近采样窗口',
      'profile.historyItem': '{time} · 活跃 {active} · 最高 {pkg} {percent}%',
      'http.hint': 'HTTP 请求统计（不含性能面板自身的轮询）；耗时覆盖响应处理链路。',
      'http.total': '请求总数',
      'http.rate': '请求速率',
      'http.errors': '错误',
      'http.errorRate': '错误率',
      'http.avg': '平均',
      'http.p95': 'P95',
      'http.max': '最大',
      'http.requestsPerSec': '{rate}/s',
      'http.status': '状态分布',
      'http.path': '路径',
      'http.method': '方法',
      'http.calls': '调用',
      'http.totalMs': '总耗时',
      'http.empty': '还没有 HTTP 请求',
      'model.p95': 'P95',
      'model.cacheHit': '缓存命中',
      'session.avgTurn': '平均轮次',
      'session.overhead': '平均开销',
      'browser.cls': 'CLS',
      'browser.dom': 'DOM 节点',
      'browser.resources': '资源',
      'browser.resourcesSub': '{count} 个 · {size}',
      'browser.cores': '硬件线程',
      'browser.deviceMemory': '设备内存',
      'browser.connection': '网络',
      'overview.history': '历史性能',
      'history.range24h': '24 小时',
      'history.range7d': '7 天',
      'history.empty': '暂无历史数据，运行几分钟后会出现',
      'history.summaryLine': '{buckets} 个桶 · {samples} 个样本',
      'history.cpu': '平均/峰值 CPU',
      'history.rss': '峰值内存',
      'history.elu': '平均 ELU',
      'history.lag': '最大事件循环 P95',
      'history.http': 'HTTP 请求',
      'history.calls': '工具 / 模型调用',
      'history.gc': 'GC 总耗时',
      'common.close': '关闭',
      'sidebar.guideDescription': '实时 Host 与插件性能、历史趋势和 HTTP 指标',
      'cmd.label': 'Perf',
      'cmd.section': '性能',
      'cmd.desc': '打开性能悬浮面板',
      'sessionPanel.title': '会话性能',
      'sessionPanel.subtitle': '当前会话的实时性能',
      'sessionPanel.waiting': '正在等待该会话的性能事件…',
      'sessionPanel.notFound': '当前会话还没有性能数据',
      'sessionPanel.timing': '耗时分布',
      'sessionPanel.modelTime': '模型',
      'sessionPanel.toolTime': '工具',
      'sessionPanel.overheadTime': '开销',
      'sessionPanel.tokenBreakdown': 'Token 构成',
      'sessionPanel.input': '输入',
      'sessionPanel.output': '输出',
      'sessionPanel.cacheRead': '缓存读',
      'sessionPanel.cacheWrite': '缓存写',
      'sessionPanel.turnTrend': '最近轮次耗时',
      'sessionPanel.noTurns': '还没有完成的轮次',
      'sessionPanel.tools': '工具明细',
      'sessionPanel.models': '模型明细',
      'sessionPanel.noTools': '还没有工具调用',
      'sessionPanel.noModels': '还没有模型调用',
      'sessionPanel.details': '会话信息',
      'sessionPanel.attempts': '尝试次数',
      'sessionPanel.cwd': '工作目录',
      'sessionPanel.lastError': '最近错误',
      'sessionPanel.lastActivity': '最近活动',
      'sessionPanel.calls': '模型 / 工具调用',
      'sessionPanel.callsSub': '错误 {errors} · 尝试 {attempts}',
      'sessionPanel.callsCount': '{count} 次调用',
      'sessionPanel.interactions': '每次交互',
      'sessionPanel.durationChart': '耗时',
      'sessionPanel.tokenChart': 'Token 消耗',
      'sessionPanel.noInteractions': '还没有完成的交互',
      'sessionPanel.turnRange': '最近 {shown} / {total} 轮',
      'sessionPanel.turnTip': '第 {turn} 轮 · 耗时 {duration} · 模型 {model} · 工具 {tool} · 开销 {overhead}',
      'sessionPanel.turnTokenTip': '第 {turn} 轮 · {tokens} Tokens · 输入 {input} · 输出 {output} · 缓存读 {cacheRead} · 缓存写 {cacheWrite}',
      'sessionPanel.timeAxisHint': '纵轴：耗时 · 横轴：交互序号（Turn）',
      'sessionPanel.live': '实时',
      'sessionPanel.phases': '模型阶段',
      'sessionPanel.ttft': '首 Token',
      'sessionPanel.reasoning': '推理',
      'sessionPanel.textGeneration': '文本生成',
      'sessionPanel.toolArgs': '工具参数',
      'sessionPanel.toolBusy': '工具执行',
      'sessionPanel.idle': '开销/空闲',
      'sessionPanel.avgTtft': '平均 TTFT',
      'sessionPanel.outputSpeed': '输出速度',
      'common.none': '暂无',
      'common.error': '错误：{message}',
      'common.updated': '{time} 更新',
    }

    const EN = {
      'panel.title': 'Performance',
      'panel.subtitle': 'Live Host and plugin performance',
      'panel.since': 'Collecting since {time}',
      'panel.loading': 'Reading performance data…',
      'panel.loadError': 'Load failed: {message}',
      'panel.refresh': 'Refresh',
      'panel.retry': 'Retry',
      'panel.back': 'Back',
      'panel.sections': 'Sections',
      'tab.overview': 'Overview',
      'tab.plugins': 'Plugins',
      'tab.tools': 'Tools',
      'tab.models': 'Models',
      'tab.sessions': 'Sessions',
      'tab.browser': 'Browser',
      'profile.title': 'CPU sampling',
      'profile.hint': 'CPU shares come from V8 sampling and exclude I/O wait.',
      'profile.sampling': 'Sampling… {percent}%',
      'profile.ready': 'Last sample {time} · window {duration}',
      'profile.breakdown': 'Active {active} · Idle {idle} · Sampling overhead {overhead}',
      'profile.idle': 'Waiting for the next automatic sample',
      'profile.failed': 'Sampling failed: {message}',
      'profile.window': 'Window',
      'profile.active': 'Active CPU',
      'profile.idleTime': 'Idle',
      'profile.share': 'Share of active CPU',
      'profile.packages': 'Package',
      'profile.hot': 'Hot functions',
      'profile.noHot': 'No hot functions recorded',
      'profile.empty': 'No CPU profile yet',
      'plugin.hint': 'Per-plugin memory cannot be attributed; CPU is from the latest sample window.',
      'plugin.filterActive': 'Active only',
      'plugin.search': 'Search',
      'plugin.name': 'Plugin',
      'plugin.version': 'Version',
      'plugin.state': 'State',
      'plugin.cpu': 'CPU',
      'plugin.cpuShare': 'Share',
      'plugin.entry': 'Entry JS',
      'plugin.client': 'Client JS',
      'plugin.instances': 'Instances',
      'plugin.empty': 'No plugins match',
      'state.active': 'Active',
      'state.loading': 'Loading',
      'state.pending': 'Pending',
      'state.failed': 'Failed',
      'state.disabled': 'Disabled',
      'state.disposed': 'Disposed',
      'state.unloading': 'Unloading',
      'state.unknown': 'Unknown',
      'tools.hint': 'Tool time covers dispatch through result, including waiting and retries.',
      'tool.name': 'Tool',
      'tool.calls': 'Calls',
      'tool.errors': 'Errors',
      'tool.avg': 'Avg',
      'tool.p50': 'P50',
      'tool.p95': 'P95',
      'tool.max': 'Max',
      'tool.total': 'Total',
      'tools.empty': 'No tool calls yet',
      'models.hint': 'Model time comes from the llm/stream wrapper; TTFT is the first content chunk.',
      'model.provider': 'Provider',
      'model.model': 'Model',
      'model.calls': 'Calls',
      'model.errors': 'Errors',
      'model.avg': 'Avg latency',
      'model.ttft': 'TTFT',
      'model.tps': 'Output speed',
      'model.tokens': 'Output tokens',
      'models.empty': 'No model calls yet',
      'sessions.hint': 'Session data comes from the live event stream since plugin start.',
      'session.name': 'Session',
      'session.state': 'State',
      'session.running': 'Running',
      'session.idle': 'Idle',
      'session.turns': 'Turns',
      'session.steps': 'Steps',
      'session.llm': 'Avg model',
      'session.tool': 'Avg tool',
      'session.errors': 'Errors',
      'session.tokens': 'Tokens',
      'session.model': 'Model',
      'session.updated': 'Last activity',
      'sessions.empty': 'No session events yet',
      'browser.empty': 'This page starts reporting once the panel opens',
      'browser.longTasks': 'Long tasks',
      'browser.memory': 'JS heap',
      'browser.load': 'Load',
      'browser.fps': 'FPS',
      'browser.ttfb': 'TTFB',
      'browser.fcp': 'FCP',
      'browser.dcl': 'DOMContentLoaded',
      'browser.viewport': 'Viewport',
      'browser.lastSeen': 'Last report',
      'browser.unsupported': 'Long tasks unsupported',
      'browser.window': 'Last 10s',
      'overview.cpu': 'CPU',
      'overview.memory': 'Memory',
      'overview.eventLoop': 'Event loop lag',
      'overview.gc': 'GC',
      'overview.cpuSub': '{cores} cores · load {load} · 100% = one core',
      'overview.memorySub': 'Heap {heap} / {total}',
      'overview.eventLoopSub': 'Mean {mean}',
      'overview.gcSub': '{count} events · max {max}',
      'overview.trend': 'Trend',
      'overview.cpuTrend': 'CPU',
      'overview.memoryTrend': 'RSS',
      'overview.lagTrend': 'Event loop P95',
      'overview.totals': 'Current totals',
      'totals.runningSessions': 'Running sessions',
      'totals.sessions': 'Sessions',
      'totals.toolCalls': 'Tool calls',
      'totals.llmCalls': 'Model calls',
      'totals.plugins': 'Active plugins',
      'totals.errors': 'Errors',
      'tab.http': 'HTTP',
      'overview.runtime': 'Runtime detail',
      'runtime.elu': 'Event loop utilization',
      'runtime.eluSub': 'Active {active} · Idle {idle}',
      'runtime.resources': 'Active resources',
      'runtime.resourcesSub': 'Total {total}',
      'runtime.io': 'Disk & context switches',
      'runtime.ioSub': 'read {read}/s · write {write}/s · switches {switches}/s',
      'runtime.heap': 'V8 heap spaces',
      'runtime.heapSub': 'Used {used} / limit {limit}',
      'profile.history': 'Recent sample windows',
      'profile.historyItem': '{time} · active {active} · top {pkg} {percent}%',
      'http.hint': 'HTTP request stats (excluding the perf panel\'s own polling); time covers the response handling pipeline.',
      'http.total': 'Requests',
      'http.rate': 'Request rate',
      'http.errors': 'Errors',
      'http.errorRate': 'Error rate',
      'http.avg': 'Avg',
      'http.p95': 'P95',
      'http.max': 'Max',
      'http.requestsPerSec': '{rate}/s',
      'http.status': 'Status classes',
      'http.path': 'Path',
      'http.method': 'Method',
      'http.calls': 'Calls',
      'http.totalMs': 'Total',
      'http.empty': 'No HTTP requests yet',
      'model.p95': 'P95',
      'model.cacheHit': 'Cache hit',
      'session.avgTurn': 'Avg turn',
      'session.overhead': 'Avg overhead',
      'browser.cls': 'CLS',
      'browser.dom': 'DOM nodes',
      'browser.resources': 'Resources',
      'browser.resourcesSub': '{count} · {size}',
      'browser.cores': 'Hardware threads',
      'browser.deviceMemory': 'Device memory',
      'browser.connection': 'Network',
      'overview.history': 'Performance history',
      'history.range24h': '24h',
      'history.range7d': '7d',
      'history.empty': 'No history yet; points appear after a few minutes of runtime',
      'history.summaryLine': '{buckets} buckets · {samples} samples',
      'history.cpu': 'Avg / peak CPU',
      'history.rss': 'Peak memory',
      'history.elu': 'Avg ELU',
      'history.lag': 'Max event loop P95',
      'history.http': 'HTTP requests',
      'history.calls': 'Tool / model calls',
      'history.gc': 'Total GC',
      'common.close': 'Close',
      'sidebar.guideDescription': 'Live Host and plugin performance, history trends, and HTTP metrics',
      'cmd.label': 'Perf',
      'cmd.section': 'Performance',
      'cmd.desc': 'Open the performance overlay',
      'sessionPanel.title': 'Session performance',
      'sessionPanel.subtitle': 'Live performance for this session',
      'sessionPanel.waiting': 'Waiting for performance events from this session…',
      'sessionPanel.notFound': 'No performance data for this session yet',
      'sessionPanel.timing': 'Time breakdown',
      'sessionPanel.modelTime': 'Model',
      'sessionPanel.toolTime': 'Tools',
      'sessionPanel.overheadTime': 'Overhead',
      'sessionPanel.tokenBreakdown': 'Token breakdown',
      'sessionPanel.input': 'Input',
      'sessionPanel.output': 'Output',
      'sessionPanel.cacheRead': 'Cache read',
      'sessionPanel.cacheWrite': 'Cache write',
      'sessionPanel.turnTrend': 'Recent turn latency',
      'sessionPanel.noTurns': 'No completed turns yet',
      'sessionPanel.tools': 'Tool breakdown',
      'sessionPanel.models': 'Model breakdown',
      'sessionPanel.noTools': 'No tool calls yet',
      'sessionPanel.noModels': 'No model calls yet',
      'sessionPanel.details': 'Session details',
      'sessionPanel.attempts': 'Attempts',
      'sessionPanel.cwd': 'Working directory',
      'sessionPanel.lastError': 'Last error',
      'sessionPanel.lastActivity': 'Last activity',
      'sessionPanel.calls': 'Model / tool calls',
      'sessionPanel.callsSub': 'errors {errors} · attempts {attempts}',
      'sessionPanel.callsCount': '{count} calls',
      'sessionPanel.interactions': 'Per-interaction',
      'sessionPanel.durationChart': 'Duration',
      'sessionPanel.tokenChart': 'Token usage',
      'sessionPanel.noInteractions': 'No completed interactions yet',
      'sessionPanel.turnRange': 'Last {shown} of {total} turns',
      'sessionPanel.turnTip': 'Turn {turn} · {duration} · model {model} · tool {tool} · overhead {overhead}',
      'sessionPanel.turnTokenTip': 'Turn {turn} · {tokens} tokens · input {input} · output {output} · cache read {cacheRead} · cache write {cacheWrite}',
      'sessionPanel.timeAxisHint': 'Y-axis: time · X-axis: turn number',
      'sessionPanel.live': 'live',
      'sessionPanel.phases': 'Model phases',
      'sessionPanel.ttft': 'TTFT',
      'sessionPanel.reasoning': 'Reasoning',
      'sessionPanel.textGeneration': 'Text generation',
      'sessionPanel.toolArgs': 'Tool arguments',
      'sessionPanel.toolBusy': 'Tool busy',
      'sessionPanel.idle': 'Idle / overhead',
      'sessionPanel.avgTtft': 'Avg TTFT',
      'sessionPanel.outputSpeed': 'Output speed',
      'common.none': 'None',
      'common.error': 'Error: {message}',
      'common.updated': 'Updated {time}',
    }

    const CSS = `
.dsp-root{container-type:inline-size;min-width:0;width:100%;height:100%;overflow:auto;box-sizing:border-box;background:var(--dsw-alias-bg-base,#fafafa);color:var(--dsw-alias-label-primary,#1a1a1a);font-size:14px;line-height:1.5;font-family:var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-tap-highlight-color:transparent;-webkit-overflow-scrolling:touch}
.dsp-root *{box-sizing:border-box}
.dsp-page{max-width:calc(960px + 2 * clamp(24px, 4vw, 48px));margin:0 auto;padding:26px max(clamp(24px, 4vw, 48px), env(safe-area-inset-right)) calc(48px + env(safe-area-inset-bottom)) max(clamp(24px, 4vw, 48px), env(safe-area-inset-left));display:flex;flex-direction:column;gap:16px}
.dsp-head{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.dsp-heading{display:flex;align-items:center;gap:12px;min-width:0}
.dsp-logo{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none;background:var(--dsw-alias-bg-layer-2,#f0f1f3);border:1px solid var(--dsw-alias-border-l1,#e6e6e6);color:var(--dsw-alias-brand-primary,#4d6bfe)}
.dsp-title-wrap{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsp-title{font-size:21px;font-weight:650;letter-spacing:-.01em;line-height:1.3}
.dsp-sub{font-size:12.5px;color:var(--dsw-alias-label-secondary,#6b6b6b);overflow-wrap:anywhere}
.dsp-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1,#e2e2e2);border-radius:9px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-secondary,#555);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap;touch-action:manipulation;transition:background .15s ease,border-color .15s ease,color .15s ease}
.dsp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2,#f5f5f5));color:var(--dsw-alias-label-primary,#1a1a1a);border-color:var(--dsw-alias-border-l2,#d0d0d0)}
.dsp-btn:disabled{opacity:.55;cursor:default}
.dsp-btn.dsp-icon-btn{width:32px;height:32px;padding:0;flex:none}
.dsp-icon-btn[aria-pressed="true"]{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe));color:var(--dsw-alias-label-primary-foreground,#fff);border-color:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe))}
.dsp-icon-btn:focus-visible,.dsp-tab:focus-visible,.dsp-range-btn:focus-visible,.dsp-guide-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}
.dsp-guide-entry{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;padding:0;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,#e6e6e6);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-secondary,#6b6b6b);cursor:pointer}
.dsp-guide-entry:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2,#f5f5f5));color:var(--dsw-alias-label-primary,#1a1a1a)}
.dsp-range{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:9px;background:var(--dsw-alias-bg-layer-2,#f4f5f6)}
.dsp-range-btn{width:26px;height:24px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b6b);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.dsp-range-btn:hover{color:var(--dsw-alias-label-primary,#1a1a1a)}
.dsp-range-btn[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1a1a1a)}
.dsp-btn-ghost{border-color:transparent;background:transparent}
.dsp-tabs{display:flex;align-items:center;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1,#e6e6e6);overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin}
.dsp-tab{height:36px;padding:0 12px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b6b);font:inherit;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap}
.dsp-tab:hover{color:var(--dsw-alias-label-primary,#1a1a1a)}
.dsp-tab[aria-pressed="true"]{color:var(--dsw-alias-brand-primary,#4d6bfe);border-bottom-color:var(--dsw-alias-brand-primary,#4d6bfe)}
.dsp-mobile-nav{display:none}
.dsp-nav-toggle{width:100%;justify-content:space-between}
.dsp-nav-toggle::after{content:"";flex:none;width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);transition:transform .15s ease}
.dsp-nav-toggle[aria-expanded="true"]::after{transform:rotate(-135deg)}
.dsp-nav-backdrop{position:fixed;inset:0;z-index:1300;display:none;align-items:flex-end;justify-content:center;padding-top:env(safe-area-inset-top);background:rgba(0,0,0,.46);backdrop-filter:blur(2px)}
.dsp-nav-drawer{width:min(100%,560px);max-width:100vw;max-height:85vh;max-height:85dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;border-radius:18px 18px 0 0;border:1px solid var(--dsw-alias-border-l1,#e6e6e6);border-bottom:0;background:var(--dsw-alias-bg-base,#fafafa);box-shadow:0 -18px 48px rgba(0,0,0,.3);padding:16px max(16px,env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));display:flex;flex-direction:column;gap:12px}
.dsp-nav-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}
.dsp-nav-title{font-size:15px;font-weight:600;color:var(--dsw-alias-label-primary,#1a1a1a)}
.dsp-nav-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.dsp-nav-item{min-height:44px;padding:0 12px;border:1px solid var(--dsw-alias-border-l1,#e2e2e2);border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-secondary,#555);font:inherit;font-size:14px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;touch-action:manipulation}
.dsp-nav-item[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary,#4d6bfe);background:var(--dsw-alias-bg-layer-2,#f4f5f6);color:var(--dsw-alias-brand-primary,#4d6bfe)}
.dsp-nav-item:focus-visible,.dsp-nav-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}
.dsp-banner{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:10px 12px;border-radius:10px;border:1px solid var(--dsw-alias-state-error-primary,#e5484d);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-state-error-primary,#e5484d);font-size:12.5px}
.dsp-banner>span{min-width:0;overflow-wrap:anywhere}
.dsp-grid4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.dsp-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.dsp-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.dsp-card{min-width:0;padding:14px 16px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1,#e6e6e6);background:var(--dsw-alias-bg-layer-1,#fff);display:flex;flex-direction:column;gap:10px}
.dsp-card-title{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-secondary,#666)}
.dsp-metric{font-size:25px;font-weight:650;letter-spacing:-.02em;line-height:1.15;font-variant-numeric:tabular-nums}
.dsp-metric-sub{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow-wrap:anywhere}
.dsp-meter{height:5px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,#f0f1f3);overflow:hidden}
.dsp-meter>span{display:block;height:100%;border-radius:99px;background:var(--dsw-alias-brand-primary,#4d6bfe)}
.dsp-meter.warn>span{background:var(--dsw-alias-state-warn-primary,#d97706)}
.dsp-meter.err>span{background:var(--dsw-alias-state-error-primary,#e5484d)}
.dsp-spark{display:block;width:100%;height:52px}
.dsp-bars{display:block;width:100%;height:52px}
.dsp-chart-svg{display:block;width:100%;height:auto;overflow:visible}
.dsp-axis-label{fill:var(--dsw-alias-label-tertiary,#8a8a8a);font-size:7px;font-variant-numeric:tabular-nums}
.dsp-axis-line{stroke:var(--dsw-alias-border-l2,#e2e2e2);stroke-width:.6;vector-effect:non-scaling-stroke}
.dsp-bar-total{fill:var(--dsw-alias-label-secondary,#6b6b6b);font-size:6.5px;font-weight:600;font-variant-numeric:tabular-nums}
.dsp-modal-backdrop{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));background:rgba(0,0,0,.46);backdrop-filter:blur(2px)}
.dsp-modal{width:min(1120px,100%);max-width:100vw;height:min(780px,92vh);height:min(780px,92dvh);max-height:100dvh;overflow:hidden;border-radius:16px;border:1px solid var(--dsw-alias-border-l1,#e6e6e6);background:var(--dsw-alias-bg-base,#fafafa);box-shadow:0 24px 64px rgba(0,0,0,.35)}
.dsp-modal .dsp-root{height:100%;overscroll-behavior:contain}
.dsp-tab-title{display:inline-flex;align-items:center;gap:5px;min-width:0}
.dsp-chart{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsp-chart-plot{display:flex;align-items:flex-end;width:100%;height:210px;min-width:0}
.dsp-chart-plot>.dsp-chart-svg,.dsp-chart-plot>.dsp-bars{width:100%;height:100%}
.dsp-chart-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6b6b)}
.dsp-chart-head strong{font-size:12.5px;color:var(--dsw-alias-label-primary,#1a1a1a);font-variant-numeric:tabular-nums}
.dsp-stack{display:flex;height:9px;border-radius:99px;overflow:hidden;background:var(--dsw-alias-bg-layer-2,#f0f1f3)}
.dsp-stack>span{display:block;height:100%}
.dsp-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6b6b);font-variant-numeric:tabular-nums}
.dsp-legend-item{display:inline-flex;align-items:center;gap:5px;min-width:0}
.dsp-legend-item strong{color:var(--dsw-alias-label-primary,#1a1a1a);font-weight:600}
.dsp-dot{width:8px;height:8px;border-radius:50%;flex:none}
.dsp-barlist{display:flex;flex-direction:column;gap:10px;min-width:0}
.dsp-baritem{display:flex;flex-direction:column;gap:4px;min-width:0}
.dsp-baritem-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;min-width:0}
.dsp-baritem-label{display:flex;align-items:baseline;gap:6px;min-width:0}
.dsp-baritem-label strong{font-size:12.5px;font-weight:550;overflow-wrap:anywhere}
.dsp-baritem-label span{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow-wrap:anywhere}
.dsp-baritem-value{font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6b6b);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsp-baritem-track{height:7px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,#f0f1f3);overflow:hidden}
.dsp-baritem-fill{display:block;height:100%;border-radius:99px;background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe))}
.dsp-baritem-fill.success{background:var(--dsw-alias-state-success-primary,#2fb344)}
.dsp-baritem-fill.warn{background:var(--dsw-alias-state-warn-primary,#d97706)}
.dsp-baritem-fill.err{background:var(--dsw-alias-state-error-primary,#e5484d)}
.dsp-baritem-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dsp-seg-model{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe))}
.dsp-seg-tool{background:var(--dsw-alias-state-success-primary,#2fb344)}
.dsp-seg-overhead{background:var(--dsw-alias-state-warn-primary,#d97706)}
.dsp-seg-input{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe))}
.dsp-seg-output{background:var(--dsw-alias-state-success-primary,#2fb344)}
.dsp-seg-cache-read{background:var(--dsw-alias-state-warn-primary,#d97706)}
.dsp-seg-cache-write{background:var(--dsw-alias-label-tertiary,#8a8a8a)}
.dsp-total-list{display:flex;flex-wrap:wrap;gap:8px}
.dsp-total{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;padding:5px 9px;border-radius:9px;background:var(--dsw-alias-bg-layer-2,#f4f5f6);font-size:11.5px;color:var(--dsw-alias-label-secondary,#666);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dsp-total strong{color:var(--dsw-alias-label-primary,#1a1a1a);font-size:13px;min-width:0;overflow-wrap:anywhere}
.dsp-hint{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);line-height:1.5;overflow-wrap:anywhere}
.dsp-progress{display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#666)}
.dsp-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.dsp-mono{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:11.5px;overflow-wrap:anywhere}
.dsp-truncate{white-space:normal;overflow-wrap:anywhere}
.dsp-badge{display:inline-flex;align-items:center;padding:1px 7px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1,#e6e6e6);background:var(--dsw-alias-bg-layer-2,#f4f5f6);font-size:10.5px;line-height:1.6;color:var(--dsw-alias-label-secondary,#6b6b6b);white-space:nowrap}
.dsp-badge.brand{color:var(--dsw-alias-brand-primary,#4d6bfe);border-color:var(--dsw-alias-brand-primary,#4d6bfe)}
.dsp-badge.ok{color:var(--dsw-alias-state-success-primary,#2fb344)}
.dsp-badge.warn{color:var(--dsw-alias-state-warn-primary,#d97706)}
.dsp-badge.err{color:var(--dsw-alias-state-error-primary,#e5484d)}
.dsp-cell-main{display:flex;flex-direction:column;gap:1px;min-width:0}
.dsp-cell-main strong{font-weight:550;font-size:12.5px;overflow-wrap:anywhere}
.dsp-cell-main span{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow-wrap:anywhere}
.dsp-filterbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dsp-search{display:flex;align-items:center;gap:6px;min-width:200px;flex:1;max-width:340px;height:32px;padding:0 9px;border:1px solid var(--dsw-alias-border-l1,#e2e2e2);border-radius:9px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-tertiary,#8a8a8a)}
.dsp-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary,#1a1a1a);font:inherit;font-size:12.5px}
.dsp-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#666);cursor:pointer;user-select:none}
.dsp-check input{margin:0;accent-color:var(--dsw-alias-brand-primary,#4d6bfe)}
.dsp-empty{padding:30px 16px;text-align:center;font-size:12.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);overflow-wrap:anywhere}
.dsp-hot-list{display:flex;flex-direction:column;gap:5px}
.dsp-hot-item{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:6px 9px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,#f4f5f6);font-size:11.5px;min-width:0}
.dsp-hot-item span{min-width:0;overflow-wrap:anywhere}
.dsp-hot-item strong{font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap}
.dsp-split{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:12px}
.dsp-footer{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary,#9a9a9a);padding-top:2px}
.dsp-skeleton{width:100%;height:80px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,#f0f1f3)}
@container (max-width:1080px){.dsp-grid4{grid-template-columns:repeat(2,minmax(0,1fr))}.dsp-split{grid-template-columns:minmax(0,1fr)}}
@container (max-width:900px){.dsp-grid3{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:820px){.dsp-page{padding:22px max(clamp(18px,3.5vw,28px),env(safe-area-inset-right)) calc(44px + env(safe-area-inset-bottom)) max(clamp(18px,3.5vw,28px),env(safe-area-inset-left));gap:14px}.dsp-hint,.dsp-metric-sub,.dsp-baritem-meta,.dsp-cell-main span,.dsp-baritem-label span,.dsp-legend,.dsp-chart-head,.dsp-progress{font-size:12px;line-height:1.55}.dsp-badge,.dsp-total,.dsp-mono{font-size:12px}}
@container (max-width:600px){.dsp-page{padding:18px max(14px,env(safe-area-inset-right)) calc(38px + env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left));gap:12px}.dsp-head{align-items:flex-start}.dsp-head-actions{width:100%;justify-content:flex-start}.dsp-title{font-size:18px}.dsp-tabs{display:none}.dsp-mobile-nav{display:flex}.dsp-nav-backdrop{display:flex}.dsp-card{padding:12px 14px;gap:10px}.dsp-card-title{row-gap:6px;font-size:13px}.dsp-grid4,.dsp-grid3,.dsp-grid2,.dsp-split{grid-template-columns:minmax(0,1fr)}.dsp-chart-plot{height:160px}.dsp-axis-label{font-size:11px}.dsp-bar-total{font-size:10px}.dsp-search{flex:1 1 200px;min-width:0;max-width:none}.dsp-filterbar{gap:8px}.dsp-row{flex-wrap:wrap;row-gap:6px}.dsp-baritem-head{flex-wrap:wrap;row-gap:4px}.dsp-metric{font-size:23px}}
@media (max-width:1024px){.dsp-btn{height:44px;min-width:44px;padding:0 14px;font-size:13.5px}.dsp-btn.dsp-icon-btn{width:44px;height:44px}.dsp-tab{height:44px;padding:0 14px;font-size:14px}.dsp-range-btn{width:40px;height:40px}.dsp-range{border-radius:11px}.dsp-search{height:44px}.dsp-search input{font-size:16px}.dsp-guide-entry{width:44px;height:44px}}
@media (max-width:640px),(max-height:520px){.dsp-modal-backdrop{align-items:stretch;justify-content:center;padding:0}.dsp-modal{width:100%;height:100%;max-width:100vw;max-height:100dvh;border-radius:0;border:0;box-shadow:none}.dsp-modal .dsp-page{padding:calc(18px + env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) calc(38px + env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left));gap:13px}}
`

    const STYLE_ID = 'dsh-perf-styles'

    function installStyles() {
      let stopped = false
      const applyTo = (doc) => {
        if (!doc || !doc.head || !doc.getElementById) return
        if (doc.getElementById(STYLE_ID)) return
        const style = doc.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        doc.head.appendChild(style)
      }
      applyTo(document)
      const timer = setInterval(() => { if (!stopped) applyTo(document) }, 3000)
      return () => {
        stopped = true
        clearInterval(timer)
        const existing = document.getElementById(STYLE_ID)
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing)
      }
    }

    function interpolate(template, params) {
      return String(template).replace(/\{(\w+)\}/g, (_, key) => (params && params[key] !== undefined ? String(params[key]) : ''))
    }

    function formatTime(ts) {
      if (!ts) return '—'
      const d = new Date(ts)
      const pad = n => String(n).padStart(2, '0')
      return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    }

    function formatMs(value, digits = 1) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      if (n >= 1000) return `${(n / 1000).toFixed(2)} s`
      if (n >= 100) return `${Math.round(n)} ms`
      return `${n.toFixed(digits)} ms`
    }

    function formatBytes(value) {
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0) return '—'
      if (n < 1024) return `${Math.round(n)} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
      return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
    }

    function formatCount(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '0'
      if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`
      if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
      if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
      return String(Math.round(n))
    }

    function formatNumber(value, digits = 1) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      return n.toFixed(digits)
    }

    function formatAge(ms) {
      const n = Number(ms)
      if (!Number.isFinite(n) || n < 0) return '—'
      if (n < 1000) return `${Math.round(n)} ms`
      if (n < 60000) return `${(n / 1000).toFixed(1)} s`
      return `${(n / 60000).toFixed(1)} min`
    }

    function formatChartTime(ms) {
      const n = Number(ms)
      if (!Number.isFinite(n) || n <= 0) return '0'
      if (n >= 60000) return `${(n / 60000).toFixed(1)}m`
      if (n >= 1000) return `${(n / 1000).toFixed(1)}s`
      return `${Math.round(n)}ms`
    }

    function niceAxisMax(value) {
      if (!Number.isFinite(value) || value <= 0) return 1
      const exponent = Math.floor(Math.log10(value))
      const scale = 10 ** exponent
      const fraction = value / scale
      const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
      return nice * scale
    }

    function Icon({ size = 16, children }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true',
      }, children)
    }

    function IconGauge({ size = 18 }) {
      return h(Icon, { size },
        h('path', { d: 'M2.5 11.5a5.5 5.5 0 1 1 11 0' }),
        h('path', { d: 'M8 8.5 10.5 5.8' }),
        h('circle', { cx: 8, cy: 9, r: 1.1, fill: 'currentColor', stroke: 'none' }))
    }

    function IconRefresh({ size = 14 }) {
      return h(Icon, { size },
        h('path', { d: 'M13 8a5 5 0 0 1-8.5 3.5' }),
        h('path', { d: 'M3 8a5 5 0 0 1 8.5-3.5' }),
        h('path', { d: 'M11.5 2.5v2.4H9.1M4.5 13.5v-2.4h2.4' }))
    }

    function IconSearch({ size = 13 }) {
      return h(Icon, { size }, h('circle', { cx: 7, cy: 7, r: 4 }), h('path', { d: 'm10 10 3.2 3.2' }))
    }

    function IconClock({ size = 16 }) {
      return h(Icon, { size }, h('circle', { cx: 8, cy: 8, r: 5.5 }), h('path', { d: 'M8 4.5V8l2.5 1.5' }))
    }

    function IconCalendar({ size = 16 }) {
      return h(Icon, { size },
        h('rect', { x: 2.5, y: 3.5, width: 11, height: 10, rx: 1.5 }),
        h('path', { d: 'M5 2v3M11 2v3M2.5 6.5h11' }))
    }

    function IconFilter({ size = 16 }) {
      return h(Icon, { size }, h('path', { d: 'M2.5 3.5h11l-4.2 5v4l-2.6 1v-5l-4.2-5Z' }))
    }

    function Card({ title, action, children, className }) {
      return h('section', { className: `dsp-card${className ? ` ${className}` : ''}` },
        title ? h('div', { className: 'dsp-card-title' }, h('span', null, title), action ?? null) : null,
        children)
    }

    function Sparkline({ values, color }) {
      if (!Array.isArray(values) || values.length < 2) {
        return h('div', { className: 'dsp-empty' }, '—')
      }
      const width = 240
      const height = 52
      let min = Infinity
      let max = -Infinity
      for (const value of values) {
        if (!Number.isFinite(value)) continue
        min = Math.min(min, value)
        max = Math.max(max, value)
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) return h('div', { className: 'dsp-empty' }, '—')
      const span = max - min || 1
      const points = values.map((value, index) => {
        const x = (index / (values.length - 1 || 1)) * width
        const y = height - 3 - ((value - min) / span) * (height - 6)
        return `${x.toFixed(1)},${y.toFixed(1)}`
      }).join(' ')
      return h('svg', { className: 'dsp-spark', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
        h('polyline', { points, fill: 'none', stroke: color, strokeWidth: 1.6, vectorEffect: 'non-scaling-stroke' }))
    }

    function BarChart({ values, color }) {
      if (!Array.isArray(values) || values.length === 0) {
        return h('div', { className: 'dsp-empty' }, '—')
      }
      const finite = values.map(value => Math.max(0, Number(value) || 0))
      const max = Math.max(...finite, 0)
      if (max <= 0) return h('div', { className: 'dsp-empty' }, '—')
      const width = 240
      const height = 52
      const gap = finite.length > 120 ? 0 : 1
      const barWidth = Math.max(0.3, (width - gap * (finite.length - 1)) / finite.length)
      return h('svg', { className: 'dsp-bars', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
        finite.map((value, index) => {
          const barHeight = (value / max) * (height - 2)
          return h('rect', {
            key: index,
            x: (index * (barWidth + gap)).toFixed(2),
            y: (height - barHeight).toFixed(2),
            width: barWidth.toFixed(2),
            height: Math.max(value > 0 ? 0.8 : 0, barHeight).toFixed(2),
            fill: color,
            rx: barWidth > 3 ? 1 : 0,
          })
        }))
    }

    function StackedBarChart({ items, series, maxBars = 30, empty, titleFor }) {
      if (!Array.isArray(items) || items.length === 0) return empty
      const shown = items.slice(-maxBars)
      const totals = shown.map(item => series.reduce((sum, entry) => sum + Math.max(0, Number(item[entry.key]) || 0), 0))
      const max = Math.max(...totals, 0)
      if (max <= 0) return empty
      const width = 240
      const height = 52
      const gap = shown.length > 20 ? 0.6 : 2
      const barWidth = Math.max(0.8, (width - gap * (shown.length - 1)) / shown.length)
      return h('svg', { className: 'dsp-bars', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
        shown.map((item, index) => {
          const x = index * (barWidth + gap)
          let y = height
          const rects = []
          for (const entry of series) {
            const value = Math.max(0, Number(item[entry.key]) || 0)
            if (value <= 0) continue
            const barHeight = Math.max(0.6, (value / max) * (height - 2))
            y -= barHeight
            rects.push(h('rect', {
              key: entry.key,
              x: x.toFixed(2),
              y: y.toFixed(2),
              width: barWidth.toFixed(2),
              height: barHeight.toFixed(2),
              fill: entry.color,
              rx: barWidth > 4 ? 1 : 0,
            }))
          }
          return h('g', { key: item.turn ?? index }, h('title', null, titleFor ? titleFor(item) : ''), rects)
        }))
    }

    function TimeTimelineChart({ items, series, empty, titleFor, maxBars = 12 }) {
      if (!Array.isArray(items) || items.length === 0) return empty
      const shown = items.slice(-maxBars)
      const totals = shown.map(item => series.reduce((sum, entry) => sum + Math.max(0, Number(item[entry.key]) || 0), 0))
      const maxTotal = Math.max(...totals, 0)
      if (maxTotal <= 0) return empty

      const width = 420
      const height = 200
      const margin = { left: 44, right: 8, top: 26, bottom: 26 }
      const plotWidth = width - margin.left - margin.right
      const plotHeight = height - margin.top - margin.bottom
      const yMax = niceAxisMax(maxTotal)
      const gap = shown.length > 16 ? 3 : 6
      let barWidth = (plotWidth - gap * (shown.length - 1)) / shown.length
      barWidth = Math.min(56, Math.max(4, barWidth))
      const chartWidth = barWidth * shown.length + gap * (shown.length - 1)
      const startX = margin.left + (plotWidth - chartWidth) / 2
      const baseline = margin.top + plotHeight
      const children = []

      for (let tick = 0; tick <= 4; tick += 1) {
        const ratio = tick / 4
        const value = yMax * ratio
        const y = baseline - plotHeight * ratio
        children.push(h('line', {
          key: `grid-${tick}`,
          className: 'dsp-axis-line',
          x1: margin.left,
          x2: width - margin.right,
          y1: y,
          y2: y,
        }))
        children.push(h('text', {
          key: `tick-${tick}`,
          className: 'dsp-axis-label',
          x: margin.left - 4,
          y: y + 2.5,
          textAnchor: 'end',
        }, formatChartTime(value)))
      }
      children.push(h('line', {
        key: 'y-axis',
        className: 'dsp-axis-line',
        x1: margin.left,
        x2: margin.left,
        y1: margin.top,
        y2: baseline,
      }))

      shown.forEach((item, index) => {
        const x = startX + index * (barWidth + gap)
        let y = baseline
        const rects = []
        for (const entry of series) {
          const value = Math.max(0, Number(item[entry.key]) || 0)
          if (value <= 0) continue
          const elementHeight = (value / yMax) * plotHeight
          y -= elementHeight
          rects.push(h('rect', {
            key: entry.key,
            x: x.toFixed(2),
            y: y.toFixed(2),
            width: barWidth.toFixed(2),
            height: Math.max(0.5, elementHeight).toFixed(2),
            fill: entry.color,
            rx: barWidth > 4 ? 1 : 0,
          }))
        }
        const total = totals[index]
        const title = titleFor ? titleFor(item) : ''
        children.push(h('g', { key: item.turn ?? index },
          h('title', null, title),
          rects,
          h('text', {
            className: 'dsp-bar-total',
            x: (x + barWidth / 2).toFixed(2),
            y: Math.max(8, y - 4).toFixed(2),
            textAnchor: 'middle',
          }, formatChartTime(total)),
          h('text', {
            className: 'dsp-axis-label',
            x: (x + barWidth / 2).toFixed(2),
            y: baseline + 12,
            textAnchor: 'middle',
          }, `#${item.turn ?? index + 1}`)))
      })

      return h('svg', {
        className: 'dsp-chart-svg',
        viewBox: `0 0 ${width} ${height}`,
        preserveAspectRatio: 'xMidYMax meet',
        role: 'img',
        'aria-label': 'Duration by turn',
      }, children)
    }

    function Meter({ value, tone }) {
      const pct = Math.max(0, Math.min(100, Number(value) || 0))
      return h('div', { className: `dsp-meter${tone ? ` ${tone}` : ''}` }, h('span', { style: { width: `${pct}%` } }))
    }

    function StackedMeter({ parts }) {
      const total = parts.reduce((sum, part) => sum + Math.max(0, Number(part.value) || 0), 0)
      if (total <= 0) return h('div', { className: 'dsp-stack' })
      return h('div', { className: 'dsp-stack' }, parts.map(part => {
        const value = Math.max(0, Number(part.value) || 0)
        if (value <= 0) return null
        return h('span', { key: part.key, className: part.className, style: { width: `${(value / total) * 100}%` } })
      }))
    }

    function BarList({ items, empty }) {
      if (!Array.isArray(items) || items.length === 0) {
        return h('div', { className: 'dsp-empty' }, empty || '—')
      }
      const max = Math.max(...items.map(item => Math.max(0, Number(item.value) || 0)), 0)
      return h('div', { className: 'dsp-barlist' }, items.map((item, index) => {
        const value = Math.max(0, Number(item.value) || 0)
        const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
        return h('div', { className: 'dsp-baritem', key: item.key ?? index },
          h('div', { className: 'dsp-baritem-head' },
            h('div', { className: 'dsp-baritem-label' },
              h('strong', null, item.label),
              item.sub ? h('span', null, item.sub) : null),
            h('div', { className: 'dsp-baritem-value' }, item.valueText ?? formatNumber(value, 1))),
          h('div', { className: 'dsp-baritem-track' },
            h('span', { className: `dsp-baritem-fill${item.tone ? ` ${item.tone}` : ''}`, style: { width: `${pct}%` } })),
          item.meta ? h('div', { className: 'dsp-baritem-meta' }, item.meta) : null)
      }))
    }

    const EMPTY_DATA = {
      ok: true,
      generatedAt: 0,
      since: 0,
      host: null,
      history: [],
      profile: { status: 'idle', error: null, startedAt: null, windowMs: 0, intervalMs: 0, last: null },
      plugins: [],
      tools: [],
      models: [],
      sessions: [],
      browsers: [],
      totals: {},
    }

    function createPerfSource() {
      let state = { status: 'idle', data: EMPTY_DATA, error: null }
      const listeners = new Set()
      let inflight = null

      function setState(patch) {
        state = { ...state, ...patch }
        for (const listener of [...listeners]) listener()
      }

      async function fetchSnapshot() {
        const response = await fetch(API, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return await response.json()
      }

      async function load(force = false) {
        if (inflight) return inflight
        if (state.status === 'idle' || (force && state.status === 'error')) setState({ status: 'loading' })
        const task = fetchSnapshot()
          .then((payload) => {
            setState({ status: 'ready', data: { ...EMPTY_DATA, ...payload }, error: null })
            return payload
          })
          .catch((error) => {
            const message = error instanceof Error ? error.message : String(error)
            setState({ status: state.status === 'ready' ? 'ready' : 'error', error: message })
            return state.data
          })
          .finally(() => {
            if (inflight === task) inflight = null
          })
        inflight = task
        return task
      }

      async function loadHistory(range) {
        const url = `${API}?part=history&range=${encodeURIComponent(range === '7d' ? '7d' : '24h')}`
        const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return await response.json()
      }

      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getSnapshot() {
          return state
        },
        load,
        loadHistory,
      }
    }

    function createBrowserCollector() {
      const key = 'dsh-perf-client-id'
      let clientId = ''
      try {
        clientId = window.sessionStorage.getItem(key) || ''
        if (!clientId) {
          clientId = `browser-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`
          window.sessionStorage.setItem(key, clientId)
        }
      } catch {
        clientId = `browser-${Math.random().toString(36).slice(2, 10)}`
      }

      let long = { count: 0, totalMs: 0, maxMs: 0 }
      let supported = false
      let observer = null
      try {
        if (typeof PerformanceObserver === 'function') {
          observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const duration = Number.isFinite(entry.duration) ? entry.duration : 0
              long.count += 1
              long.totalMs += duration
              long.maxMs = Math.max(long.maxMs, duration)
            }
          })
          observer.observe({ entryTypes: ['longtask'] })
          supported = true
        }
      } catch {
        observer = null
        supported = false
      }

      let cls = 0
      let layoutObserver = null
      try {
        if (typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('layout-shift')) {
          layoutObserver = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.hadRecentInput) continue
              const value = Number.isFinite(entry.value) ? entry.value : 0
              cls += value
            }
          })
          layoutObserver.observe({ type: 'layout-shift', buffered: true })
        }
      } catch {
        layoutObserver = null
      }

      let frames = 0
      let fpsStarted = performance.now()
      let rafId = null
      const tick = () => {
        frames += 1
        rafId = requestAnimationFrame(tick)
      }
      try {
        if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(tick)
      } catch {
        rafId = null
      }

      function take() {
        const now = performance.now()
        const navigation = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null
        const paints = performance.getEntriesByType ? performance.getEntriesByType('paint') : []
        const fcp = Array.isArray(paints) ? paints.find(entry => entry.name === 'first-contentful-paint') : null
        const memory = performance.memory || null
        const resources = performance.getEntriesByType ? performance.getEntriesByType('resource') : []
        let transferBytes = 0
        let maxResourceDuration = 0
        for (const entry of resources) {
          if (Number.isFinite(entry.transferSize)) transferBytes += entry.transferSize
          if (Number.isFinite(entry.duration)) maxResourceDuration = Math.max(maxResourceDuration, entry.duration)
        }
        const nav = typeof navigator !== 'undefined' ? navigator : null
        const connection = nav?.connection || nav?.mozConnection || nav?.webkitConnection
        const elapsedFps = Math.max(1, now - fpsStarted)
        const fps = frames > 0 ? frames / (elapsedFps / 1000) : null
        const report = {
          clientId,
          at: Date.now(),
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
          visibility: typeof document !== 'undefined' ? document.visibilityState : 'visible',
          viewport: {
            width: typeof window !== 'undefined' ? window.innerWidth : null,
            height: typeof window !== 'undefined' ? window.innerHeight : null,
          },
          pageAgeMs: now,
          navigation: {
            ttfbMs: navigation ? navigation.responseStart : null,
            domContentLoadedMs: navigation ? navigation.domContentLoadedEventEnd : null,
            loadMs: navigation ? navigation.loadEventEnd : null,
            fcpMs: fcp ? fcp.startTime : null,
          },
          longTasks: {
            supported,
            count: long.count,
            totalMs: Math.round(long.totalMs * 100) / 100,
            maxMs: Math.round(long.maxMs * 100) / 100,
          },
          memory: {
            usedMB: memory ? Math.round((memory.usedJSHeapSize / 1048576) * 10) / 10 : null,
            totalMB: memory ? Math.round((memory.totalJSHeapSize / 1048576) * 10) / 10 : null,
            limitMB: memory ? Math.round((memory.jsHeapSizeLimit / 1048576) * 10) / 10 : null,
          },
          fps: fps === null ? null : Math.round(fps * 10) / 10,
          cls: Math.round(cls * 1000) / 1000,
          domNodes: typeof document !== 'undefined' ? document.getElementsByTagName('*').length : null,
          hardwareConcurrency: nav?.hardwareConcurrency ?? null,
          deviceMemory: nav?.deviceMemory ?? null,
          connectionType: connection?.effectiveType ?? null,
          resources: {
            count: Array.isArray(resources) ? resources.length : 0,
            transferKB: Math.round((transferBytes / 1024) * 10) / 10,
            maxDurationMs: Math.round(maxResourceDuration * 100) / 100,
          },
        }
        long = { count: 0, totalMs: 0, maxMs: 0 }
        frames = 0
        fpsStarted = now
        return report
      }

      function dispose() {
        try { observer?.disconnect() } catch { /* ignore */ }
        try { layoutObserver?.disconnect() } catch { /* ignore */ }
        try { if (rafId !== null) cancelAnimationFrame(rafId) } catch { /* ignore */ }
      }

      return { take, dispose }
    }

    function ProfileStatus({ tt, profile, now }) {
      if (profile.status === 'sampling') {
        const elapsed = profile.startedAt ? now - profile.startedAt : 0
        const percent = profile.windowMs > 0 ? Math.max(0, Math.min(100, Math.round((elapsed / profile.windowMs) * 100))) : 0
        return h('div', { className: 'dsp-progress' },
          h('span', null, tt('profile.sampling', { percent })),
          h(Meter, { value: percent }))
      }
      if (profile.status === 'error') {
        return h('div', { className: 'dsp-hint', role: 'status' }, tt('profile.failed', { message: profile.error ?? 'unknown' }))
      }
      if (profile.status === 'ready' && profile.last) {
        return h('div', { className: 'dsp-hint', role: 'status' },
          tt('profile.ready', { time: formatTime(profile.last.sampledAt), duration: formatMs(profile.last.durationMs, 0) }))
      }
      return h('div', { className: 'dsp-hint', role: 'status' }, tt('profile.idle'))
    }

    function OverviewTab({ tt, data, now, source }) {
      const host = data.host || {}
      const memory = host.memory || {}
      const eventLoop = host.eventLoop || {}
      const elu = host.elu || {}
      const gc = host.gc || {}
      const resourceUsage = host.resourceUsage || {}
      const heapStats = host.heapStats || {}
      const heapSpaces = Array.isArray(host.heapSpaces) ? host.heapSpaces : []
      const activeTypes = Array.isArray(host.activeResourceTypes) ? host.activeResourceTypes : []
      const profile = data.profile || {}
      const last = profile.last || null
      const profileHistory = Array.isArray(profile.history) ? profile.history : []
      const totals = data.totals || {}
      const history = Array.isArray(data.history) ? data.history : []
      const cpuValues = history.map(point => point.cpuPercent)
      const rssValues = history.map(point => point.rss)
      const lagValues = history.map(point => point.lagP95Ms)
      const memUsedPct = memory.systemTotal > 0 ? ((memory.systemTotal - memory.systemFree) / memory.systemTotal) * 100 : 0
      const heapPct = memory.heapTotal > 0 ? (memory.heapUsed / memory.heapTotal) * 100 : 0
      const load = Array.isArray(host.loadAvg) && host.loadAvg.length ? host.loadAvg[0] : 0
      const fsRead = Number(resourceUsage.fsReadPerSec) || 0
      const fsWrite = Number(resourceUsage.fsWritePerSec) || 0
      const switches = (Number(resourceUsage.voluntaryContextSwitchesPerSec) || 0)
        + (Number(resourceUsage.involuntaryContextSwitchesPerSec) || 0)
      const [historyRange, setHistoryRange] = useState('24h')
      const [historyState, setHistoryState] = useState({ status: 'idle', points: [], summary: null, error: null })

      useEffect(() => {
        let cancelled = false
        const loadHistory = async () => {
          try {
            const payload = await source.loadHistory(historyRange)
            if (cancelled) return
            setHistoryState({
              status: 'ready',
              points: Array.isArray(payload.points) ? payload.points : [],
              summary: payload.summary ?? null,
              error: null,
            })
          } catch (error) {
            if (cancelled) return
            setHistoryState(current => ({
              ...current,
              status: 'error',
              error: error instanceof Error ? error.message : String(error),
            }))
          }
        }
        void loadHistory()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) void loadHistory()
        }, 15000)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [historyRange, source])

      const kpis = h('div', { className: 'dsp-grid4' },
        h(Card, { title: tt('overview.cpu') },
          h('div', { className: 'dsp-metric' }, `${formatNumber(host.cpuPercent, 1)}%`),
          h('div', { className: 'dsp-metric-sub' }, tt('overview.cpuSub', { cores: host.cores ?? '—', load: formatNumber(load, 2) }))),
        h(Card, { title: tt('overview.memory') },
          h('div', { className: 'dsp-metric' }, formatBytes(memory.rss)),
          h('div', { className: 'dsp-metric-sub' }, tt('overview.memorySub', { heap: formatBytes(memory.heapUsed), total: formatBytes(memory.heapTotal) })),
          h(Meter, { value: heapPct, tone: heapPct > 90 ? 'err' : heapPct > 75 ? 'warn' : '' }),
          h('div', { className: 'dsp-metric-sub' }, `${formatBytes(Math.max(0, (memory.systemTotal ?? 0) - (memory.systemFree ?? 0)))} / ${formatBytes(memory.systemTotal)}  ·  ${formatNumber(memUsedPct, 0)}%`)),
        h(Card, { title: tt('overview.eventLoop') },
          h('div', { className: 'dsp-metric' }, formatMs(eventLoop.p95Ms, 1)),
          h('div', { className: 'dsp-metric-sub' }, tt('overview.eventLoopSub', { mean: formatMs(eventLoop.meanMs, 1) })),
          h('div', { className: 'dsp-metric-sub' }, `max ${formatMs(eventLoop.maxMs, 1)}`)),
        h(Card, { title: tt('overview.gc') },
          h('div', { className: 'dsp-metric' }, formatMs(gc.totalMs, 0)),
          h('div', { className: 'dsp-metric-sub' }, tt('overview.gcSub', { count: gc.count ?? 0, max: formatMs(gc.maxMs, 1) }))))

      const totalsRow = h(Card, { title: tt('overview.totals'), action: h('span', { className: 'dsp-hint' }, data.generatedAt ? tt('common.updated', { time: formatTime(data.generatedAt) }) : '') },
        h('div', { className: 'dsp-total-list' },
          h('span', { className: 'dsp-total' }, h('strong', null, totals.runningSessions ?? 0), ` / ${totals.sessions ?? 0} `, tt('totals.runningSessions')),
          h('span', { className: 'dsp-total' }, h('strong', null, formatCount(totals.toolCalls)), tt('totals.toolCalls'), totals.toolErrors ? ` · ${totals.toolErrors} ${tt('totals.errors')}` : ''),
          h('span', { className: 'dsp-total' }, h('strong', null, formatCount(totals.llmCalls)), tt('totals.llmCalls'), totals.llmErrors ? ` · ${totals.llmErrors} ${tt('totals.errors')}` : ''),
          h('span', { className: 'dsp-total' }, h('strong', null, `${totals.pluginActive ?? 0}/${totals.pluginTotal ?? 0}`), tt('totals.plugins'))))

      const trendCard = h(Card, { title: tt('overview.trend') },
        h('div', { className: 'dsp-grid3' },
          h('div', { className: 'dsp-chart' },
            h('div', { className: 'dsp-chart-head' }, h('span', null, tt('overview.cpuTrend')), h('strong', null, `${formatNumber(host.cpuPercent, 1)}%`)),
            h(Sparkline, { values: cpuValues, color: 'var(--dsw-alias-brand-primary,#4d6bfe)' })),
          h('div', { className: 'dsp-chart' },
            h('div', { className: 'dsp-chart-head' }, h('span', null, tt('overview.memoryTrend')), h('strong', null, formatBytes(memory.rss))),
            h(Sparkline, { values: rssValues, color: 'var(--dsw-alias-state-success-primary,#2fb344)' })),
          h('div', { className: 'dsp-chart' },
            h('div', { className: 'dsp-chart-head' }, h('span', null, tt('overview.lagTrend')), h('strong', null, formatMs(eventLoop.p95Ms, 1))),
            h(Sparkline, { values: lagValues, color: 'var(--dsw-alias-state-warn-primary,#d97706)' }))))

      const runtimeCard = h(Card, { title: tt('overview.runtime') },
        h('div', { className: 'dsp-grid4' },
          h('div', null,
            h('div', { className: 'dsp-metric-sub' }, tt('runtime.elu')),
            h('div', { className: 'dsp-metric' }, `${formatNumber(elu.utilization, 1)}%`),
            h('div', { className: 'dsp-hint' }, tt('runtime.eluSub', {
              active: formatMs(elu.activeMs ?? 0, 0),
              idle: formatMs(elu.idleMs ?? 0, 0),
            }))),
          h('div', null,
            h('div', { className: 'dsp-metric-sub' }, tt('runtime.resources')),
            h('div', { className: 'dsp-metric' }, String(host.activeResources ?? '—')),
            h('div', { className: 'dsp-hint' }, activeTypes.length
              ? activeTypes.slice(0, 3).map(item => `${item.type} ${item.count}`).join(' · ')
              : tt('runtime.resourcesSub', { total: host.activeResources ?? 0 }))),
          h('div', null,
            h('div', { className: 'dsp-metric-sub' }, tt('runtime.io')),
            h('div', { className: 'dsp-metric' }, `${formatNumber(fsRead + fsWrite, 1)}/s`),
            h('div', { className: 'dsp-hint' }, tt('runtime.ioSub', {
              read: formatNumber(fsRead, 1),
              write: formatNumber(fsWrite, 1),
              switches: formatNumber(switches, 1),
            }))),
          h('div', null,
            h('div', { className: 'dsp-metric-sub' }, tt('runtime.heap')),
            h('div', { className: 'dsp-metric' }, formatBytes(heapStats.usedHeapSize)),
            h('div', { className: 'dsp-hint' },
              `${tt('runtime.heapSub', {
                used: formatBytes(heapStats.usedHeapSize),
                limit: formatBytes(heapStats.heapSizeLimit),
              })}${heapSpaces.length ? ` · ${heapSpaces.slice(0, 2).map(space => `${space.name} ${formatBytes(space.used)}`).join(' · ')}` : ''}`))))

      const historyPoints = historyState.points
      const historySummary = historyState.summary || {}
      const historyCpu = historyPoints.map(point => point.cpuAvg)
      const historyRss = historyPoints.map(point => point.rssAvg)
      const historyLag = historyPoints.map(point => point.lagP95Max)
      const rangeSwitch = h('div', { className: 'dsp-range' }, ['24h', '7d'].map(value =>
        h('button', {
          key: value,
          type: 'button',
          className: 'dsp-range-btn',
          'aria-pressed': historyRange === value,
          'aria-label': value === '7d' ? TIPS.range7d : TIPS.range24h,
          title: value === '7d' ? TIPS.range7d : TIPS.range24h,
          onClick: () => setHistoryRange(value),
        }, h(value === '7d' ? IconCalendar : IconClock, { size: 16 }))))
      const historyCard = h(Card, { title: tt('overview.history'), action: rangeSwitch },
        historyState.status === 'error'
          ? h('div', { className: 'dsp-hint' }, tt('common.error', { message: historyState.error ?? 'unknown' }))
          : historySummary.buckets
            ? h(React.Fragment, null,
                h('div', { className: 'dsp-hint' }, tt('history.summaryLine', {
                  buckets: historySummary.buckets ?? 0,
                  samples: historySummary.samples ?? 0,
                })),
                h('div', { className: 'dsp-total-list' },
                  h('span', { className: 'dsp-total' }, tt('history.cpu'), h('strong', null, `${formatNumber(historySummary.avgCpu, 1)}% / ${formatNumber(historySummary.peakCpu, 1)}%`)),
                  h('span', { className: 'dsp-total' }, tt('history.rss'), h('strong', null, formatBytes(historySummary.peakRss))),
                  h('span', { className: 'dsp-total' }, tt('history.elu'), h('strong', null, `${formatNumber(historySummary.avgElu, 1)}%`)),
                  h('span', { className: 'dsp-total' }, tt('history.lag'), h('strong', null, formatMs(historySummary.maxLagP95, 1))),
                  h('span', { className: 'dsp-total' }, tt('history.http'), h('strong', null, `${formatCount(historySummary.totalHttpCalls ?? 0)}${historySummary.totalHttpErrors ? ` · ${historySummary.totalHttpErrors} ${tt('http.errors')}` : ''}`)),
                  h('span', { className: 'dsp-total' }, tt('history.calls'), h('strong', null, `${formatCount(historySummary.totalToolCalls ?? 0)} / ${formatCount(historySummary.totalLlmCalls ?? 0)}`)),
                  h('span', { className: 'dsp-total' }, tt('history.gc'), h('strong', null, formatMs(historySummary.totalGcMs ?? 0, 0)))),
                h('div', { className: 'dsp-grid3' },
                  h('div', { className: 'dsp-chart' },
                    h('div', { className: 'dsp-chart-head' }, h('span', null, tt('overview.cpuTrend')), h('strong', null, `${formatNumber(historySummary.avgCpu, 1)}%`)),
                    h(BarChart, { values: historyCpu, color: 'var(--dsw-alias-brand-primary,#4d6bfe)' })),
                  h('div', { className: 'dsp-chart' },
                    h('div', { className: 'dsp-chart-head' }, h('span', null, tt('overview.memoryTrend')), h('strong', null, formatBytes(historySummary.peakRss))),
                    h(BarChart, { values: historyRss, color: 'var(--dsw-alias-state-success-primary,#2fb344)' })),
                  h('div', { className: 'dsp-chart' },
                    h('div', { className: 'dsp-chart-head' }, h('span', null, tt('overview.lagTrend')), h('strong', null, formatMs(historySummary.maxLagP95, 1))),
                    h(BarChart, { values: historyLag, color: 'var(--dsw-alias-state-warn-primary,#d97706)' }))))
            : h('div', { className: 'dsp-empty' }, tt('history.empty')))

      const packageChart = last
        ? h('div', { className: 'dsp-card', style: { padding: '0', border: '0', background: 'transparent' } },
            h('div', { className: 'dsp-card-title' }, h('span', null, tt('profile.packages'))),
            h(BarList, {
              items: last.byPackage.slice(0, 9).map((row, index) => ({
                key: `${row.name}-${index}`,
                label: row.name,
                sub: row.category,
                value: row.ms,
                valueText: `${formatNumber(row.percent, 1)}% · ${formatMs(row.ms, 0)}`,
                tone: row.category === 'plugin' ? 'success' : row.category === 'dependency' ? 'warn' : '',
              })),
            }))
        : null

      const hotPanel = last
        ? h('div', { className: 'dsp-card', style: { padding: '0', border: '0', background: 'transparent' } },
            h('div', { className: 'dsp-card-title' }, h('span', null, tt('profile.hot'))),
            last.hotFunctions.length
              ? h('div', { className: 'dsp-hot-list' }, last.hotFunctions.slice(0, 8).map((row, index) =>
                  h('div', { className: 'dsp-hot-item', key: `${row.function}-${index}` },
                    h('span', null,
                      h('div', { className: 'dsp-truncate' }, row.function),
                      h('div', { className: 'dsp-hint' }, `${row.package} · ${row.file}:${row.line}`)),
                    h('strong', null, formatMs(row.ms, 1)))))
              : h('div', { className: 'dsp-empty' }, tt('profile.noHot')))
        : null

      const profileCard = h(Card, {
        title: tt('profile.title'),
      },
      h(ProfileStatus, { tt, profile, now }),
      h('div', { className: 'dsp-hint' }, tt('profile.hint')),
      last ? h('div', { className: 'dsp-hint' }, tt('profile.breakdown', {
        active: formatMs(last.activeMs, 0),
        idle: formatMs(last.idleMs, 0),
        overhead: formatMs(last.overheadMs ?? 0, 0),
      })) : null,
      profileHistory.length > 1
        ? h('div', null,
            h('div', { className: 'dsp-card-title' }, h('span', null, tt('profile.history'))),
            h('div', { className: 'dsp-hot-list' }, profileHistory.slice(-5).reverse().map((entry, index) =>
              h('div', { className: 'dsp-hot-item', key: `${entry.sampledAt}-${index}` },
                h('span', { className: 'dsp-hint' }, tt('profile.historyItem', {
                  time: formatTime(entry.sampledAt),
                  active: formatMs(entry.activeMs, 0),
                  pkg: entry.topPackages?.[0]?.name ?? '—',
                  percent: formatNumber(entry.topPackages?.[0]?.percent ?? 0, 1),
                }))))))
        : null,
      last
        ? h('div', { className: 'dsp-split' }, packageChart, hotPanel)
        : h('div', { className: 'dsp-empty' }, tt('profile.empty')))

      return h(React.Fragment, null, kpis, totalsRow, trendCard, historyCard, runtimeCard, profileCard)
    }

    function PluginTab({ tt, plugins }) {
      const [activeOnly, setActiveOnly] = useState(true)
      const [query, setQuery] = useState('')
      const rows = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return plugins.filter((row) => {
          if (activeOnly && !row.active) return false
          if (!needle) return true
          return String(row.name).toLowerCase().includes(needle)
            || String(row.version ?? '').toLowerCase().includes(needle)
            || String(row.state ?? '').toLowerCase().includes(needle)
        })
      }, [plugins, activeOnly, query])
      return h(React.Fragment, null,
        h('div', { className: 'dsp-filterbar' },
          h('button', {
            type: 'button',
            className: 'dsp-btn dsp-icon-btn',
            'aria-pressed': activeOnly,
            'aria-label': TIPS.activeOnly,
            title: TIPS.activeOnly,
            onClick: () => setActiveOnly(value => !value),
          }, h(IconFilter, { size: 16 })),
          h('div', { className: 'dsp-search' },
            h(IconSearch, { size: 16 }),
            h('input', {
              type: 'search',
              value: query,
              placeholder: tt('plugin.search'),
              'aria-label': 'Search plugins',
              title: 'Search plugins',
              onChange: event => setQuery(event.target.value),
            })),
          h('span', { className: 'dsp-hint', style: { marginLeft: 'auto' } }, `${rows.length} / ${plugins.length}`)),
        h('div', { className: 'dsp-hint' }, tt('plugin.hint')),
        h(Card, null, h(BarList, {
          empty: tt('plugin.empty'),
          items: rows.slice(0, 40).map(row => ({
            key: row.name,
            label: row.name,
            sub: `${row.version ?? '—'} · ${row.state}${row.category === 'core' ? ' · core' : ''}`,
            value: row.cpuMs,
            valueText: row.cpuMs ? `${formatMs(row.cpuMs, 1)} · ${formatNumber(row.cpuPercent, 1)}%` : '—',
            meta: `entry ${formatBytes(row.mainBytes)} · client ${formatBytes(row.clientBytes)} · ${row.activeEntries ?? 0} instances`,
            tone: row.state === 'failed' ? 'err' : row.active ? (row.cpuMs > 0 ? 'success' : '') : 'warn',
          })),
        })))
    }

    function ToolsTab({ tt, tools }) {
      return h(React.Fragment, null,
        h('div', { className: 'dsp-hint' }, tt('tools.hint')),
        h(Card, null, h(BarList, {
          empty: tt('tools.empty'),
          items: tools.map(row => ({
            key: row.name,
            label: row.name,
            sub: `${formatCount(row.calls)} calls${row.errors ? ` · ${row.errors} errors` : ''}`,
            value: row.totalMs,
            valueText: formatMs(row.totalMs, 0),
            meta: `avg ${formatMs(row.avgMs, 1)} · P50 ${formatMs(row.p50Ms, 1)} · P95 ${formatMs(row.p95Ms, 1)} · max ${formatMs(row.maxMs, 1)}`,
            tone: row.errors ? 'err' : '',
          })),
        })))
    }

    function ModelsTab({ tt, models }) {
      return h(React.Fragment, null,
        h('div', { className: 'dsp-hint' }, tt('models.hint')),
        h(Card, null, h(BarList, {
          empty: tt('models.empty'),
          items: models.map(row => ({
            key: `${row.provider}/${row.model}`,
            label: `${row.provider}/${row.model}`,
            sub: `${formatCount(row.calls)} calls${row.errors ? ` · ${row.errors} errors` : ''}`,
            value: row.totalMs,
            valueText: `avg ${formatMs(row.avgMs, 1)}`,
            meta: `P95 ${formatMs(row.p95Ms, 1)} · TTFT ${row.avgTtftMs === null ? '—' : formatMs(row.avgTtftMs, 1)} · cache hit ${row.cacheHitRate === null ? '—' : `${formatNumber(row.cacheHitRate, 1)}%`} · ${row.tokensPerSec === null ? '—' : `${formatNumber(row.tokensPerSec, 1)} tok/s`} · reasoning ${formatMs(row.reasoningMs || 0, 0)} · text ${formatMs(row.textMs || 0, 0)} · toolarg ${formatMs(row.toolArgMs || 0, 0)} · ${formatCount(row.outputTokens)} out`,
            tone: row.errors ? 'err' : 'success',
          })),
        })))
    }

    function SessionsTab({ tt, sessions }) {
      if (!sessions.length) {
        return h(React.Fragment, null,
          h('div', { className: 'dsp-hint' }, tt('sessions.hint')),
          h(Card, null, h('div', { className: 'dsp-empty' }, tt('sessions.empty'))))
      }
      return h(React.Fragment, null,
        h('div', { className: 'dsp-row' },
          h('div', { className: 'dsp-hint' }, tt('sessions.hint')),
          h('span', { className: 'dsp-hint' }, `${Math.min(sessions.length, 18)} / ${sessions.length}`)),
        h('div', { className: 'dsp-grid3' }, sessions.slice(0, 18).map(row => {
          const parts = [
            { key: 'model', value: row.llmMs || 0, className: 'dsp-seg-model' },
            { key: 'tool', value: row.toolMs || 0, className: 'dsp-seg-tool' },
            { key: 'overhead', value: row.overheadMs || 0, className: 'dsp-seg-overhead' },
          ]
          return h(Card, { key: row.id },
            h('div', { className: 'dsp-row' },
              h('div', { className: 'dsp-cell-main' },
                h('strong', null, row.label || row.id.slice(0, 8)),
                h('span', { className: 'dsp-mono dsp-truncate' }, row.cwd || row.id)),
              h('span', { className: `dsp-badge ${row.running ? 'brand' : ''}` }, row.running ? tt('session.running') : tt('session.idle'))),
            h('div', { className: 'dsp-hint' }, row.provider && row.model ? `${row.provider}/${row.model}` : tt('common.none')),
            h(StackedMeter, { parts }),
            h('div', { className: 'dsp-legend' },
              h('span', { className: 'dsp-legend-item' }, h('span', { className: 'dsp-dot dsp-seg-model' }), tt('sessionPanel.modelTime'), h('strong', null, formatMs(row.llmMs || 0, 0))),
              h('span', { className: 'dsp-legend-item' }, h('span', { className: 'dsp-dot dsp-seg-tool' }), tt('sessionPanel.toolTime'), h('strong', null, formatMs(row.toolMs || 0, 0))),
              h('span', { className: 'dsp-legend-item' }, h('span', { className: 'dsp-dot dsp-seg-overhead' }), tt('sessionPanel.overheadTime'), h('strong', null, formatMs(row.overheadMs || 0, 0)))),
            h('div', { className: 'dsp-total-list' },
              h('span', { className: 'dsp-total' }, h('strong', null, row.turns ?? 0), tt('session.turns')),
              h('span', { className: 'dsp-total' }, h('strong', null, row.steps ?? 0), tt('session.steps')),
              h('span', { className: 'dsp-total' }, tt('session.avgTurn'), h('strong', null, row.avgTurnMs === null || row.avgTurnMs === undefined ? '—' : formatMs(row.avgTurnMs, 1))),
              h('span', { className: 'dsp-total' }, h('strong', null, formatCount(row.totalTokens)), tt('session.tokens')),
              row.errors ? h('span', { className: 'dsp-total' }, tt('session.errors'), h('strong', null, row.errors)) : null))
        })))
    }

    function HttpTab({ tt, http }) {
      const info = http || {}
      const rows = Array.isArray(info.topPaths) ? info.topPaths : []
      const statuses = info.statusClasses && typeof info.statusClasses === 'object' ? info.statusClasses : {}
      const statusText = Object.entries(statuses).map(([key, count]) => `${key}: ${count}`).join(' · ') || '—'
      const errorRate = info.total ? (Number(info.errors || 0) / Number(info.total)) * 100 : 0
      return h(React.Fragment, null,
        h('div', { className: 'dsp-hint' }, tt('http.hint')),
        h('div', { className: 'dsp-grid4' },
          h(Card, { title: tt('http.total') },
            h('div', { className: 'dsp-metric' }, formatCount(info.total ?? 0)),
            h('div', { className: 'dsp-hint' }, `${info.errors ?? 0} ${tt('http.errors')} · ${tt('http.requestsPerSec', { rate: formatNumber(info.requestsPerSec ?? 0, 2) })}`)),
          h(Card, { title: tt('http.avg') },
            h('div', { className: 'dsp-metric' }, formatMs(info.avgMs ?? 0, 1)),
            h('div', { className: 'dsp-hint' }, `P50 ${formatMs(info.p50Ms ?? 0, 1)}`)),
          h(Card, { title: tt('http.p95') },
            h('div', { className: 'dsp-metric' }, formatMs(info.p95Ms ?? 0, 1)),
            h('div', { className: 'dsp-hint' }, `max ${formatMs(info.maxMs ?? 0, 1)}`)),
          h(Card, { title: tt('http.errorRate') },
            h('div', { className: 'dsp-metric' }, `${formatNumber(errorRate, 1)}%`),
            h('div', { className: 'dsp-hint' }, statusText))),
        h(Card, null, h(BarList, {
          empty: tt('http.empty'),
          items: rows.map(row => ({
            key: `${row.method} ${row.path}`,
            label: `${row.method} ${row.path}`,
            sub: `${formatCount(row.calls)} calls${row.errors ? ` · ${row.errors} errors` : ''}`,
            value: row.totalMs,
            valueText: `avg ${formatMs(row.avgMs, 1)}`,
            meta: `P50 ${formatMs(row.p50Ms, 1)} · P95 ${formatMs(row.p95Ms, 1)} · max ${formatMs(row.maxMs, 1)} · total ${formatMs(row.totalMs, 0)}`,
            tone: row.errors ? 'err' : '',
          })),
        })))
    }

    function BrowserTab({ tt, browsers }) {
      if (!browsers.length) return h(Card, null, h('div', { className: 'dsp-empty' }, tt('browser.empty')))
      return h('div', { className: 'dsp-grid2' }, browsers.map((row, index) =>
        h(Card, { key: row.clientId || index },
          h('div', { className: 'dsp-row' },
            h('strong', { className: 'dsp-mono dsp-truncate' }, row.clientId),
            h('span', { className: `dsp-badge ${row.visibility === 'hidden' ? 'warn' : 'ok'}` }, row.visibility ?? 'visible')),
          h('div', { className: 'dsp-hint' }, `${row.userAgent ?? 'unknown'} · ${row.viewport?.width ?? '—'}×${row.viewport?.height ?? '—'} · ${tt('browser.lastSeen')} ${formatAge(row.lastSeenAgoMs)}`),
          h('div', { className: 'dsp-grid3' },
            h('div', null, h('div', { className: 'dsp-metric-sub' }, tt('browser.longTasks')),
              h('div', { className: 'dsp-metric' }, row.longTasks?.supported ? String(row.longTasks.count ?? 0) : '—'),
              h('div', { className: 'dsp-hint' }, row.longTasks?.supported ? `${tt('browser.window')} · ${formatMs(row.longTasks.totalMs ?? 0, 0)} · max ${formatMs(row.longTasks.maxMs ?? 0, 0)}` : tt('browser.unsupported'))),
            h('div', null, h('div', { className: 'dsp-metric-sub' }, tt('browser.memory')),
              h('div', { className: 'dsp-metric' }, row.memory?.usedMB !== null && row.memory?.usedMB !== undefined ? `${formatNumber(row.memory.usedMB, 1)} MB` : '—'),
              h('div', { className: 'dsp-hint' }, `${formatNumber(row.memory?.totalMB, 1)} / ${formatNumber(row.memory?.limitMB, 1)} MB`)),
            h('div', null, h('div', { className: 'dsp-metric-sub' }, tt('browser.fps')),
              h('div', { className: 'dsp-metric' }, row.fps === null || row.fps === undefined ? '—' : formatNumber(row.fps, 0)),
              h('div', { className: 'dsp-hint' }, `page ${formatAge(row.pageAgeMs)}`))),
          h('div', { className: 'dsp-total-list' },
            h('span', { className: 'dsp-total' }, tt('browser.ttfb'), h('strong', null, formatMs(row.navigation?.ttfbMs, 0))),
            h('span', { className: 'dsp-total' }, tt('browser.fcp'), h('strong', null, formatMs(row.navigation?.fcpMs, 0))),
            h('span', { className: 'dsp-total' }, tt('browser.dcl'), h('strong', null, formatMs(row.navigation?.domContentLoadedMs, 0))),
            h('span', { className: 'dsp-total' }, tt('browser.load'), h('strong', null, formatMs(row.navigation?.loadMs, 0))),
            h('span', { className: 'dsp-total' }, tt('browser.cls'), h('strong', null, formatNumber(row.cls ?? 0, 3))),
            h('span', { className: 'dsp-total' }, tt('browser.dom'), h('strong', null, formatCount(row.domNodes ?? 0))),
            h('span', { className: 'dsp-total', title: row.resources?.maxDurationMs !== null && row.resources?.maxDurationMs !== undefined ? `max ${formatMs(row.resources.maxDurationMs, 0)}` : undefined }, tt('browser.resources'), h('strong', null, tt('browser.resourcesSub', { count: row.resources?.count ?? 0, size: formatBytes((row.resources?.transferKB ?? 0) * 1024) }))),
            h('span', { className: 'dsp-total' }, tt('browser.cores'), h('strong', null, row.hardwareConcurrency ?? '—')),
            h('span', { className: 'dsp-total' }, tt('browser.deviceMemory'), h('strong', null, row.deviceMemory ? `${row.deviceMemory} GB` : '—')),
            h('span', { className: 'dsp-total' }, tt('browser.connection'), h('strong', null, row.connectionType ?? '—'))))))
    }

    function Panel({ tt, source, onBack, onClose }) {
      const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
      const data = state.data
      const [tab, setTab] = useState('overview')
      const [now, setNow] = useState(Date.now())
      const collectorRef = useRef(null)
      const [navOpen, setNavOpen] = useState(false)
      const navId = useId()
      const navToggleRef = useRef(null)

      useEffect(() => {
        source.load()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) source.load()
        }, 1000)
        return () => clearInterval(timer)
      }, [source])

      useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 500)
        return () => clearInterval(timer)
      }, [])

      useEffect(() => {
        const collector = createBrowserCollector()
        collectorRef.current = collector
        let stopped = false
        const send = async () => {
          if (stopped) return
          try {
            const response = await fetch(API, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({ op: 'browserReport', report: collector.take() }),
            })
            await response.json().catch(() => null)
          } catch {
            // Browser metric delivery is best-effort.
          }
        }
        void send()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) void send()
        }, 10000)
        return () => {
          stopped = true
          clearInterval(timer)
          collector.dispose()
          collectorRef.current = null
        }
      }, [])

      useEffect(() => {
        if (!navOpen) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setNavOpen(false)
          navToggleRef.current?.focus()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [navOpen])

      const closeNav = () => {
        setNavOpen(false)
        navToggleRef.current?.focus()
      }

      const tabs = ['overview', 'plugins', 'tools', 'models', 'sessions', 'http', 'browser']
      const navItems = tabs.map(name =>
        h('button', {
          key: name,
          type: 'button',
          className: 'dsp-nav-item',
          'aria-pressed': tab === name,
          title: TIPS[name] ?? name,
          onClick: () => { setTab(name); closeNav() },
        }, tt(`tab.${name}`)))

      const content = tab === 'overview'
        ? h(OverviewTab, { tt, data, now, source })
        : tab === 'plugins'
          ? h(PluginTab, { tt, plugins: data.plugins || [] })
          : tab === 'tools'
            ? h(ToolsTab, { tt, tools: data.tools || [] })
            : tab === 'models'
              ? h(ModelsTab, { tt, models: data.models || [] })
              : tab === 'sessions'
                ? h(SessionsTab, { tt, sessions: data.sessions || [] })
                : tab === 'http'
                  ? h(HttpTab, { tt, http: data.http || {} })
                  : h(BrowserTab, { tt, browsers: data.browsers || [] })

      return h('div', { className: 'dsp-root' },
        h('div', { className: 'dsp-page' },
          h('div', { className: 'dsp-head' },
            h('div', { className: 'dsp-heading' },
              h('div', { className: 'dsp-logo' }, h(IconGauge, { size: 20 })),
              h('div', { className: 'dsp-title-wrap' },
                h('div', { className: 'dsp-title' }, tt('panel.title')),
                h('div', { className: 'dsp-sub' },
                  `${tt('panel.subtitle')} · ${tt('panel.since', { time: formatTime(data.since) })}`))),
            h('div', { className: 'dsp-head-actions' },
              h('button', {
                type: 'button',
                className: 'dsp-btn dsp-btn-ghost',
                onClick: () => source.load(true),
                title: TIPS.refresh,
              }, tt('panel.refresh')),
              onBack ? h('button', { type: 'button', className: 'dsp-btn', title: TIPS.back, onClick: onBack }, tt('panel.back')) : null,
              onClose ? h('button', { type: 'button', className: 'dsp-btn', title: TIPS.close, onClick: onClose }, tt('common.close')) : null)),
          state.error ? h('div', { className: 'dsp-banner', role: 'alert' },
            h('span', null, tt('panel.loadError', { message: state.error })),
            h('button', { type: 'button', className: 'dsp-btn dsp-icon-btn', 'aria-label': TIPS.retry, title: TIPS.retry, onClick: () => source.load(true) }, h(IconRefresh, { size: 16 }))) : null,
          h('div', { className: 'dsp-mobile-nav' },
            h('button', {
              ref: navToggleRef,
              type: 'button',
              className: 'dsp-btn dsp-nav-toggle',
              'aria-expanded': navOpen,
              'aria-controls': navId,
              'aria-haspopup': 'dialog',
              title: TIPS.sections,
              onClick: () => setNavOpen(value => !value),
            }, tt('panel.sections'))),
          h('div', { className: 'dsp-tabs' }, tabs.map(name =>
            h('button', {
              key: name,
              type: 'button',
              className: 'dsp-tab',
              'aria-pressed': tab === name,
              title: TIPS[name] ?? name,
              onClick: () => setTab(name),
            }, tt(`tab.${name}`)))),
          state.status === 'loading' && !data.generatedAt
            ? h('div', { className: 'dsp-skeleton', role: 'status', 'aria-label': tt('panel.loading') })
            : content,
          h('div', { className: 'dsp-footer' },
            h('span', null, data.generatedAt ? tt('common.updated', { time: formatTime(data.generatedAt) }) : ''),
            h('span', null, `dsh-perf · ${data.host?.dshVersion ?? '—'} / node ${data.host?.nodeVersion ?? '—'}`))),
        navOpen ? h('div', { className: 'dsp-nav-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) closeNav() } },
          h('nav', { id: navId, className: 'dsp-nav-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('panel.sections') },
            h('div', { className: 'dsp-nav-head' },
              h('span', { className: 'dsp-nav-title' }, tt('panel.sections')),
              h('button', { type: 'button', className: 'dsp-btn', title: TIPS.close, onClick: closeNav }, tt('common.close'))),
            h('div', { className: 'dsp-nav-list' }, navItems)))
        : null)
    }

    function SessionPanel({ tt, source, sessionId, onClose }) {
      const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
      const data = state.data
      const session = (data.sessions || []).find(item => item.id === sessionId)

      useEffect(() => {
        source.load()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) source.load()
        }, 2000)
        return () => clearInterval(timer)
      }, [source])

      const header = h('div', { className: 'dsp-head' },
        h('div', { className: 'dsp-heading' },
          h('div', { className: 'dsp-logo' }, h(IconGauge, { size: 20 })),
          h('div', { className: 'dsp-title-wrap' },
            h('div', { className: 'dsp-title' }, tt('sessionPanel.title')),
            h('div', { className: 'dsp-sub' }, session
              ? `${session.label || session.id.slice(0, 8)} · ${sessionPanelSubtitle(session, tt)}`
              : tt('sessionPanel.subtitle')))),
        h('div', { className: 'dsp-head-actions' },
          session ? h('span', { className: `dsp-badge ${session.running ? 'brand' : ''}` }, session.running ? tt('session.running') : tt('session.idle')) : null,
          h('button', {
            type: 'button',
            className: 'dsp-btn dsp-btn-ghost',
            onClick: () => source.load(true),
            title: TIPS.refresh,
          }, tt('panel.refresh')),
          onClose ? h('button', { type: 'button', className: 'dsp-btn', title: TIPS.close, onClick: onClose }, tt('common.close')) : null))

      const banner = state.error
        ? h('div', { className: 'dsp-banner', role: 'alert' },
          h('span', null, tt('panel.loadError', { message: state.error })),
          h('button', { type: 'button', className: 'dsp-btn dsp-icon-btn', 'aria-label': TIPS.retry, title: TIPS.retry, onClick: () => source.load(true) }, h(IconRefresh, { size: 16 })))
        : null

      if (!session) {
        return h('div', { className: 'dsp-root' },
          h('div', { className: 'dsp-page' },
            header,
            banner,
            h(Card, null, h('div', { className: 'dsp-empty' }, state.status === 'loading' ? tt('sessionPanel.waiting') : tt('sessionPanel.notFound')))))
      }

      const totalTokens = session.totalTokens || 0
      const hasCompleted = Number(session.completedLlmMs || 0)
        + Number(session.completedToolMs || 0)
        + Number(session.completedOverheadMs || 0) > 0
        || (Array.isArray(session.turnHistory) && session.turnHistory.length > 0)
      const timingParts = [
        { key: 'model', label: tt('sessionPanel.modelTime'), value: hasCompleted ? Number(session.completedLlmMs) || 0 : Number(session.llmMs) || 0, className: 'dsp-seg-model' },
        { key: 'tool', label: tt('sessionPanel.toolTime'), value: hasCompleted ? Number(session.completedToolMs) || 0 : Number(session.toolMs) || 0, className: 'dsp-seg-tool' },
        { key: 'overhead', label: tt('sessionPanel.overheadTime'), value: hasCompleted ? Number(session.completedOverheadMs) || 0 : Number(session.overheadMs) || 0, className: 'dsp-seg-overhead' },
      ]
      const timingTotal = timingParts.reduce((sum, part) => sum + part.value, 0)
      const tokenParts = [
        { key: 'input', label: tt('sessionPanel.input'), value: Number(session.inputTokens) || 0, className: 'dsp-seg-input' },
        { key: 'output', label: tt('sessionPanel.output'), value: Number(session.outputTokens) || 0, className: 'dsp-seg-output' },
        { key: 'cacheRead', label: tt('sessionPanel.cacheRead'), value: Number(session.cacheReadTokens) || 0, className: 'dsp-seg-cache-read' },
        { key: 'cacheWrite', label: tt('sessionPanel.cacheWrite'), value: Number(session.cacheWriteTokens) || 0, className: 'dsp-seg-cache-write' },
      ]
      const tokenTotal = tokenParts.reduce((sum, part) => sum + part.value, 0)
      const stack = (parts, total) => total > 0
        ? h('div', { className: 'dsp-stack' }, parts.map(part => part.value > 0
            ? h('span', { key: part.key, className: part.className, style: { width: `${(part.value / total) * 100}%` } })
            : null))
        : h('div', { className: 'dsp-empty' }, '—')
      const legend = (parts, total) => h('div', { className: 'dsp-legend' }, parts.map(part =>
        h('span', { className: 'dsp-legend-item', key: part.key },
          h('span', { className: `dsp-dot ${part.className}` }),
          h('span', null, part.label),
          h('strong', null, part.key === 'input' || part.key === 'output' || part.key === 'cacheRead' || part.key === 'cacheWrite'
            ? formatCount(part.value)
            : formatMs(part.value, 1)),
          h('span', null, total > 0 ? `${formatNumber((part.value / total) * 100, 1)}%` : '—'))))

      const kpis = h('div', { className: 'dsp-grid3' },
        h(Card, { title: tt('session.tokens') },
          h('div', { className: 'dsp-metric' }, formatCount(totalTokens)),
          h('div', { className: 'dsp-metric-sub' }, `${tt('sessionPanel.input')} ${formatCount(session.inputTokens)} · ${tt('sessionPanel.output')} ${formatCount(session.outputTokens)}`)),
        h(Card, { title: tt('session.avgTurn') },
          h('div', { className: 'dsp-metric' }, session.avgTurnMs === null || session.avgTurnMs === undefined ? '—' : formatMs(session.avgTurnMs, 1)),
          h('div', { className: 'dsp-metric-sub' }, `P95 ${session.p95TurnMs === null || session.p95TurnMs === undefined ? '—' : formatMs(session.p95TurnMs, 1)}`)),
        h(Card, { title: tt('session.llm') },
          h('div', { className: 'dsp-metric' }, session.avgLlmMs === null || session.avgLlmMs === undefined ? '—' : formatMs(session.avgLlmMs, 1)),
          h('div', { className: 'dsp-metric-sub' }, tt('sessionPanel.callsCount', { count: session.llmCalls ?? 0 }))),
        h(Card, { title: tt('session.tool') },
          h('div', { className: 'dsp-metric' }, session.avgToolMs === null || session.avgToolMs === undefined ? '—' : formatMs(session.avgToolMs, 1)),
          h('div', { className: 'dsp-metric-sub' }, `${tt('sessionPanel.callsCount', { count: session.toolCalls ?? 0 })} · ${session.toolErrors ?? 0} ${tt('http.errors')}`)),
        h(Card, { title: tt('session.overhead') },
          h('div', { className: 'dsp-metric' }, session.avgOverheadMs === null || session.avgOverheadMs === undefined ? '—' : formatMs(session.avgOverheadMs, 1)),
          h('div', { className: 'dsp-metric-sub' }, session.turnMs ? `${formatMs(session.turnMs, 0)} ${tt('session.avgTurn')}` : '')),
        h(Card, { title: tt('sessionPanel.calls') },
          h('div', { className: 'dsp-metric' }, `${session.llmCalls ?? 0} / ${session.toolCalls ?? 0}`),
          h('div', { className: 'dsp-metric-sub' }, tt('sessionPanel.callsSub', { errors: session.errors ?? 0, attempts: session.attempts ?? 0 }))))

      const breakdowns = h('div', { className: 'dsp-grid2' },
        h(Card, { title: tt('sessionPanel.timing'), action: h('span', { className: 'dsp-hint' }, timingTotal > 0 ? formatMs(timingTotal, 0) : '—') },
          stack(timingParts, timingTotal),
          legend(timingParts, timingTotal)),
        h(Card, { title: tt('sessionPanel.tokenBreakdown'), action: h('span', { className: 'dsp-hint' }, formatCount(totalTokens)) },
          stack(tokenParts, tokenTotal),
          legend(tokenParts, tokenTotal)))

      const phaseItems = [
        { key: 'ttft', label: tt('sessionPanel.ttft'), value: session.ttftMs || 0, valueText: formatMs(session.ttftMs || 0, 0), meta: `${session.ttftCount ?? 0} requests` },
        { key: 'reasoning', label: tt('sessionPanel.reasoning'), value: session.reasoningMs || 0, valueText: formatMs(session.reasoningMs || 0, 0) },
        { key: 'text', label: tt('sessionPanel.textGeneration'), value: session.textMs || 0, valueText: formatMs(session.textMs || 0, 0) },
        { key: 'toolarg', label: tt('sessionPanel.toolArgs'), value: session.toolArgMs || 0, valueText: formatMs(session.toolArgMs || 0, 0) },
        { key: 'toolbusy', label: tt('sessionPanel.toolBusy'), value: session.toolBusyMs || session.toolMs || 0, valueText: formatMs(session.toolBusyMs || session.toolMs || 0, 0) },
        { key: 'idle', label: tt('sessionPanel.idle'), value: session.idleMs || session.overheadMs || 0, valueText: formatMs(session.idleMs || session.overheadMs || 0, 0), tone: 'warn' },
      ]
      const phaseCard = h(Card, {
        title: tt('sessionPanel.phases'),
        action: h('span', { className: 'dsp-hint' },
          `${tt('sessionPanel.avgTtft')} ${session.avgTtftMs === null || session.avgTtftMs === undefined ? '—' : formatMs(session.avgTtftMs, 1)} · ${tt('sessionPanel.outputSpeed')} ${session.tokensPerSec === null || session.tokensPerSec === undefined ? '—' : `${formatNumber(session.tokensPerSec, 1)} tok/s`}`),
      }, h(BarList, { items: phaseItems }))

      const turnHistory = Array.isArray(session.turnHistory) ? session.turnHistory : []
      const currentTurn = session.currentTurn && typeof session.currentTurn === 'object' ? session.currentTurn : null
      const interactionItems = currentTurn ? [...turnHistory, { ...currentTurn, live: true }] : turnHistory
      const durationSeries = [
        { key: 'llmMs', label: tt('sessionPanel.modelTime'), className: 'dsp-seg-model', color: 'var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe))' },
        { key: 'toolMs', label: tt('sessionPanel.toolTime'), className: 'dsp-seg-tool', color: 'var(--dsw-alias-state-success-primary,#2fb344)' },
        { key: 'overheadMs', label: tt('sessionPanel.overheadTime'), className: 'dsp-seg-overhead', color: 'var(--dsw-alias-state-warn-primary,#d97706)' },
      ]
      const tokenSeries = [
        { key: 'inputTokens', label: tt('sessionPanel.input'), className: 'dsp-seg-input', color: 'var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4d6bfe))' },
        { key: 'outputTokens', label: tt('sessionPanel.output'), className: 'dsp-seg-output', color: 'var(--dsw-alias-state-success-primary,#2fb344)' },
        { key: 'cacheReadTokens', label: tt('sessionPanel.cacheRead'), className: 'dsp-seg-cache-read', color: 'var(--dsw-alias-state-warn-primary,#d97706)' },
        { key: 'cacheWriteTokens', label: tt('sessionPanel.cacheWrite'), className: 'dsp-seg-cache-write', color: 'var(--dsw-alias-label-tertiary,#8a8a8a)' },
      ]
      const interactionEmpty = h('div', { className: 'dsp-empty' }, tt('sessionPanel.noInteractions'))
      const durationChart = h('div', { className: 'dsp-chart' },
        h('div', { className: 'dsp-chart-head' },
          h('span', null, tt('sessionPanel.durationChart')),
          h('strong', null, formatMs(interactionItems[interactionItems.length - 1]?.durationMs ?? 0, 1))),
        h('div', { className: 'dsp-chart-plot' },
          h(TimeTimelineChart, {
            items: interactionItems,
            series: durationSeries,
            empty: interactionEmpty,
            titleFor: item => {
              const text = tt('sessionPanel.turnTip', {
                turn: item.turn,
                duration: formatMs(item.durationMs ?? 0, 1),
                model: formatMs(item.llmMs, 1),
                tool: formatMs(item.toolMs, 1),
                overhead: formatMs(item.overheadMs ?? 0, 1),
              })
              return item.live ? `${text} · ${tt('sessionPanel.live')}` : text
            },
          })),
        h('div', { className: 'dsp-legend' }, durationSeries.map(entry =>
          h('span', { className: 'dsp-legend-item', key: entry.key },
            h('span', { className: `dsp-dot ${entry.className}` }),
            h('span', null, entry.label)))))
      const tokenChart = h('div', { className: 'dsp-chart' },
        h('div', { className: 'dsp-chart-head' },
          h('span', null, tt('sessionPanel.tokenChart')),
          h('strong', null, formatCount(interactionItems[interactionItems.length - 1]?.totalTokens ?? 0))),
        h('div', { className: 'dsp-chart-plot' },
          h(StackedBarChart, {
            items: interactionItems,
            series: tokenSeries,
            maxBars: 12,
            empty: interactionEmpty,
            titleFor: item => {
              const text = tt('sessionPanel.turnTokenTip', {
                turn: item.turn,
                tokens: formatCount(item.totalTokens),
                input: formatCount(item.inputTokens),
                output: formatCount(item.outputTokens),
                cacheRead: formatCount(item.cacheReadTokens),
                cacheWrite: formatCount(item.cacheWriteTokens),
              })
              return item.live ? `${text} · ${tt('sessionPanel.live')}` : text
            },
          })),
        h('div', { className: 'dsp-legend' }, tokenSeries.map(entry =>
          h('span', { className: 'dsp-legend-item', key: entry.key },
            h('span', { className: `dsp-dot ${entry.className}` }),
            h('span', null, entry.label)))))
      const interactionContent = interactionItems.length
        ? h(React.Fragment, null,
            h('div', { className: 'dsp-grid2' }, durationChart, tokenChart),
            h('div', { className: 'dsp-hint' }, tt('sessionPanel.timeAxisHint')))
        : interactionEmpty
      const interactionCard = h(Card, {
        title: tt('sessionPanel.interactions'),
        action: interactionItems.length
          ? h('span', { className: 'dsp-hint' }, `${tt('sessionPanel.turnRange', { shown: Math.min(interactionItems.length, 12), total: interactionItems.length })}${currentTurn ? ` · ${tt('sessionPanel.live')}` : ''}`)
          : null,
      }, interactionContent)

      const modelRows = Array.isArray(session.modelBreakdown) ? session.modelBreakdown : []
      const modelCard = h(Card, { title: tt('sessionPanel.models') },
        h(BarList, {
          empty: tt('sessionPanel.noModels'),
          items: modelRows.map(row => ({
            key: `${row.provider}/${row.model}`,
            label: row.model,
            sub: row.provider,
            value: row.totalMs,
            valueText: `${formatCount(row.calls)} calls · avg ${formatMs(row.avgMs, 1)}`,
            meta: `TTFT ${row.avgTtftMs === null || row.avgTtftMs === undefined ? '—' : formatMs(row.avgTtftMs, 1)} · ${row.tokensPerSec === null || row.tokensPerSec === undefined ? '—' : `${formatNumber(row.tokensPerSec, 1)} tok/s`} · cache hit ${row.cacheHitRate === null ? '—' : `${formatNumber(row.cacheHitRate, 1)}%`} · ${formatCount(row.totalTokens)} tokens`,
            tone: 'success',
          })),
        }))

      const toolRows = Array.isArray(session.toolBreakdown) ? session.toolBreakdown : []
      const toolCard = h(Card, { title: tt('sessionPanel.tools') },
        h(BarList, {
          empty: tt('sessionPanel.noTools'),
          items: toolRows.map(row => ({
            key: row.name,
            label: row.name,
            sub: `${formatCount(row.calls)} calls${row.errors ? ` · ${row.errors} errors` : ''}`,
            value: row.totalMs,
            valueText: formatMs(row.totalMs, 1),
            meta: `avg ${formatMs(row.avgMs, 1)} · max ${formatMs(row.maxMs, 1)}`,
            tone: row.errors ? 'err' : '',
          })),
        }))

      const details = h(Card, { title: tt('sessionPanel.details') },
        h('div', { className: 'dsp-total-list' },
          h('span', { className: 'dsp-total' }, tt('session.turns'), h('strong', null, session.turns ?? 0)),
          h('span', { className: 'dsp-total' }, tt('session.steps'), h('strong', null, session.steps ?? 0)),
          h('span', { className: 'dsp-total' }, tt('sessionPanel.attempts'), h('strong', null, session.attempts ?? 0)),
          h('span', { className: 'dsp-total' }, tt('session.errors'), h('strong', null, session.errors ?? 0)),
          session.provider && session.model
            ? h('span', { className: 'dsp-total' }, tt('session.model'), h('strong', null, `${session.provider}/${session.model}`))
            : null,
          h('span', { className: 'dsp-total' }, tt('sessionPanel.lastActivity'), h('strong', null, formatTime(session.lastActivityAt)))),
        h('div', { className: 'dsp-hint' }, `${tt('sessionPanel.cwd')}: ${session.cwd ?? '—'}`),
        session.lastError ? h('div', { className: 'dsp-hint' }, `${tt('sessionPanel.lastError')}: ${session.lastError}`) : null)

      return h('div', { className: 'dsp-root' },
        h('div', { className: 'dsp-page' },
          header,
          banner,
          kpis,
          breakdowns,
          phaseCard,
          interactionCard,
          h('div', { className: 'dsp-split' }, modelCard, toolCard),
          details,
          h('div', { className: 'dsp-footer' },
            h('span', null, data.generatedAt ? tt('common.updated', { time: formatTime(data.generatedAt) }) : ''),
            h('span', null, `dsh-perf · ${session.id}`))))
    }

    function sessionPanelSubtitle(session, tt) {
      const model = session.provider && session.model ? `${session.provider}/${session.model}` : null
      return model ? `${tt('sessionPanel.subtitle')} · ${model}` : tt('sessionPanel.subtitle')
    }

    function PerfGuideEntry({ kind, useTabInfo }) {
      const tab = typeof useTabInfo === 'function' ? useTabInfo().tab : null
      const open = () => {
        if (tab && typeof tab.actions?.openTab === 'function') {
          tab.actions.openTab(kind || 'dsh-perf', { replaceTab: true })
        }
      }
      return h('button', {
        type: 'button',
        className: 'dsp-guide-entry',
        'data-sidebar-right-guide-entry': kind || 'dsh-perf',
        'aria-label': TIPS.performance,
        title: TIPS.performance,
        onClick: open,
      }, h(IconGauge, { size: 20 }))
    }

    const perfModalStores = new Map()

    function getPerfModalStore(sessionId) {
      const key = typeof sessionId === 'string' && sessionId ? sessionId : 'global'
      let store = perfModalStores.get(key)
      if (store) return store
      let open = false
      const listeners = new Set()
      store = {
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        getSnapshot() {
          return open
        },
        set(value) {
          if (value === open) return
          open = value
          for (const listener of [...listeners]) listener()
        },
      }
      perfModalStores.set(key, store)
      return store
    }

    function PerfModalHost({ tt, source, sessionId, useDocumentPortal }) {
      const store = getPerfModalStore(sessionId)
      const open = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      const Portal = typeof useDocumentPortal === 'function' ? useDocumentPortal() : null
      useEffect(() => {
        if (!open) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape') store.set(false)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [open, store])
      if (!open) return null
      const content = h('div', {
        className: 'dsp-modal-backdrop',
        role: 'presentation',
        onMouseDown: event => {
          if (event.target === event.currentTarget) store.set(false)
        },
      }, h('div', { className: 'dsp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('panel.title') },
        h(Panel, { tt, source, onClose: () => store.set(false) })))
      return Portal ? h(Portal, null, content) : content
    }

    return {
      name: 'dsh-perf',
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-perf: dictionaries')
        const t = ctx.locale.bind(NS)
        const tt = (key, params) => interpolate(t(key), params)
        ctx.effect(() => installStyles(), 'dsh-perf: styles')

        let layout
        try {
          layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
        } catch {
          layout = undefined
        }
        const canGoBack = Boolean(layout && typeof layout.selectPanel === 'function')
        const goBack = () => {
          if (!canGoBack) return
          try { layout.selectPanel(null) } catch { /* Conversation is always registered */ }
        }

        const source = createPerfSource()

        ctx.effect(
          () => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 30,
            label: () => tt('panel.title'),
            locale: NS,
          }, ({ size }) => h(IconGauge, { size: typeof size === 'number' ? size : 16 }))),
          'dsh-perf: sidebar entry',
        )

        ctx.effect(
          () => ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: NS,
          }, props => h(Panel, { ...props, tt, source, onBack: canGoBack ? goBack : undefined }))),
          'dsh-perf: main panel',
        )

        ctx.effect(
          () => ctx.slots.inject('conversation.view', () => ctx.slots.register({
            name: 'conversation.view',
            id: PANEL_ID,
            order: 30,
            locale: NS,
            label: () => tt('panel.title'),
          }, props => h(SessionPanel, { ...props, tt, source }))),
          'dsh-perf: conversation view',
        )

        ctx.effect(
          () => ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
            name: 'conversation.input.overlay',
            id: 'perf-modal',
            order: 20,
            locale: NS,
          }, props => h(PerfModalHost, { ...props, tt, source }))),
          'dsh-perf: modal overlay',
        )

        ctx.effect(() => () => {
          perfModalStores.clear()
        }, 'dsh-perf: modal stores')

        ctx.inject(['sidebarRightTabs'], (scope) => {
          const tabs = scope.sidebarRightTabs ?? (typeof scope.get === 'function' ? scope.get('sidebarRightTabs') : undefined)
          if (!tabs || typeof tabs.register !== 'function') return
          scope.effect(() => {
            const disposers = []
            const keep = (dispose) => {
              if (typeof dispose === 'function') disposers.push(dispose)
            }
            try {
              keep(tabs.register({
                id: 'dsh-perf',
                kind: 'dsh-perf',
                title: () => tt('panel.title'),
                guide: [{
                  id: 'dsh-perf',
                  order: 30,
                  title: () => tt('panel.title'),
                  description: () => tt('sidebar.guideDescription'),
                  icon: IconGauge,
                }],
              }))
              keep(scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
                name: 'sidebar.right.pane.tab',
                key: 'dsh-perf',
                locale: NS,
              }, props => h(SessionPanel, { ...props, tt, source }))))
              keep(scope.slots.inject('sidebar.right.pane.tab.title', () => scope.slots.register({
                name: 'sidebar.right.pane.tab.title',
                key: 'dsh-perf',
              }, () => h('span', { className: 'dsp-tab-title', 'aria-label': TIPS.performance, title: TIPS.performance },
                h(IconGauge, { size: 16 })))))
              keep(scope.slots.inject('sidebar.right.tab.guide.entry', () => scope.slots.register({
                name: 'sidebar.right.tab.guide.entry',
                key: 'dsh-perf',
                locale: NS,
              }, props => h(PerfGuideEntry, props))))
            } catch {
              for (const dispose of disposers.reverse()) dispose()
              return () => {}
            }
            return () => {
              for (const dispose of disposers.reverse()) dispose()
            }
          }, 'dsh-perf: right sidebar')
        })

        ctx.inject(['inputTriggers'], (scope) => {
          const triggers = scope.inputTriggers ?? (typeof scope.get === 'function' ? scope.get('inputTriggers') : undefined)
          if (!triggers || typeof triggers.registerSource !== 'function') return
          scope.effect(() => triggers.registerSource({
            trigger: '/',
            name: 'perf',
            order: 2,
            candidates: (_session, request) => {
              if (request?.position !== 'leading') return Promise.resolve([])
              const query = String(request.query ?? '').trim().toLowerCase()
              if (query !== '' && !'perf'.startsWith(query)) return Promise.resolve([])
              return Promise.resolve([{
                name: 'perf',
                label: tt('cmd.label'),
                icon: IconGauge,
                section: tt('cmd.section'),
                hint: tt('cmd.desc'),
              }])
            },
            onPick: (pick) => {
              getPerfModalStore(pick?.session?.sessionId).set(true)
              return 'handled'
            },
            matchEnter: (session, text) => {
              if (text !== '/perf') return Promise.resolve(undefined)
              getPerfModalStore(session?.sessionId).set(true)
              return Promise.resolve('handled')
            },
          }), 'dsh-perf: /perf command')
        })
      },
    }
  },
})
