import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assistantStreamTiming,
  buildCpuProfileSummary,
  createFrameClassifier,
  normalizeConfig,
  parseNodeModulesPackage,
  quantile,
  summarizeDurations,
} from '../lib/core.js'

test('assistant stream timing finds first token and block spans', () => {
  const stream = [
    { type: 'chunk', time: 1000, chunk: { type: 'block-start', index: 0, blockType: 'reasoning' } },
    { type: 'reasoning-chunks', time0: 1010, index: 0, dt: [5, 5], texts: ['a', 'b', 'c'] },
    { type: 'chunk', time: 1030, chunk: { type: 'block-start', index: 1, blockType: 'text' } },
    { type: 'text-chunks', time0: 1040, index: 1, dt: [10], texts: ['x', 'y'] },
  ]
  const timing = assistantStreamTiming(stream, 1100)
  assert.equal(timing.firstToken, 1010)
  assert.deepEqual(timing.spans, [
    { kind: 'reasoning', start: 1000, end: 1030 },
    { kind: 'text', start: 1030, end: 1100 },
  ])
  assert.deepEqual(assistantStreamTiming([], 1100), { spans: [] })
})

test('normalizeConfig clamps values and keeps the profile interval above the window', () => {
  const config = normalizeConfig({
    sampleIntervalMs: 1,
    historyPoints: 9999,
    profileWindowMs: 12000,
    profileIntervalMs: 1000,
    profileSamplingIntervalUs: 10,
    hotFunctions: 100,
  })
  assert.equal(config.sampleIntervalMs, 500)
  assert.equal(config.historyPoints, 600)
  assert.equal(config.profileWindowMs, 12000)
  assert.equal(config.profileIntervalMs, 13000)
  assert.equal(config.profileSamplingIntervalUs, 100)
  assert.equal(config.hotFunctions, 50)
})

test('duration summary returns p50, p95 and max', () => {
  assert.deepEqual(summarizeDurations([]), { p50Ms: 0, p95Ms: 0, maxMs: 0 })
  const summary = summarizeDurations([10, 30, 20, 40])
  assert.equal(summary.p50Ms, 25)
  assert.equal(summary.p95Ms, 38.5)
  assert.equal(summary.maxMs, 40)
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5)
})

test('parseNodeModulesPackage returns the last owning package', () => {
  assert.equal(parseNodeModulesPackage('/x/node_modules/dsh-tasks/lib/index.js'), 'dsh-tasks')
  assert.equal(
    parseNodeModulesPackage('/x/node_modules/dsh-tasks/node_modules/@scope/pkg/lib/a.js'),
    '@scope/pkg',
  )
  assert.equal(parseNodeModulesPackage('/home/user/Code/dsh-perf/lib/index.js'), null)
})

test('frame classifier separates DSH core, plugins and dependencies', () => {
  const classify = createFrameClassifier({
    installDir: '/opt/dsh',
    profileBundles: ['dsh-tasks'],
    knownDirs: [{ dir: '/home/u/Code/dsh-perf', name: 'dsh-perf', category: 'plugin' }],
  })
  assert.deepEqual(
    classify('file:///opt/dsh/node_modules/@deepseek-ai/dsh-llm/lib/index.js'),
    { package: '@deepseek-ai/dsh-llm', category: 'core' },
  )
  assert.deepEqual(
    classify('file:///home/u/.dsh/profiles/web/node_modules/dsh-tasks/lib/core.js'),
    { package: 'dsh-tasks', category: 'plugin' },
  )
  assert.deepEqual(
    classify('file:///home/u/.dsh/profiles/web/node_modules/zod/lib/index.js'),
    { package: 'zod', category: 'dependency' },
  )
  assert.deepEqual(
    classify('file:///home/u/Code/dsh-perf/lib/core.js'),
    { package: 'dsh-perf', category: 'plugin' },
  )
  assert.deepEqual(classify('node:internal/modules'), { package: 'node', category: 'runtime' })
})

test('CPU profile summary excludes idle time and sorts packages', () => {
  const profile = {
    nodes: [
      { id: 1, callFrame: { functionName: '(idle)', url: '', lineNumber: -1, columnNumber: -1 } },
      { id: 2, callFrame: { functionName: 'fold', url: 'file:///opt/dsh/node_modules/@deepseek-ai/dsh-session/lib/a.js', lineNumber: 9, columnNumber: 0 } },
      { id: 3, callFrame: { functionName: 'apply', url: 'file:///home/u/.dsh/profiles/web/node_modules/dsh-tasks/lib/core.js', lineNumber: 4, columnNumber: 0 } },
      { id: 4, callFrame: { functionName: 'tick', url: 'node:internal/timers', lineNumber: 1, columnNumber: 0 } },
    ],
    samples: [1, 2, 2, 3, 4],
    timeDeltas: [5000, 2000, 1000, 4000, 3000],
  }
  const summary = buildCpuProfileSummary(profile, {
    installDir: '/opt/dsh',
    profileBundles: ['dsh-tasks'],
    knownDirs: [],
    samplingIntervalUs: 1000,
    windowMs: 15000,
    hotLimit: 5,
    packageLimit: 10,
  })
  assert.equal(summary.durationMs, 15000)
  assert.equal(summary.totalMs, 15)
  assert.equal(summary.idleMs, 5)
  assert.equal(summary.activeMs, 10)
  const byName = Object.fromEntries(summary.byPackage.map(row => [row.name, row]))
  assert.equal(byName['@deepseek-ai/dsh-session'].ms, 3)
  assert.equal(byName['@deepseek-ai/dsh-session'].category, 'core')
  assert.equal(byName['dsh-tasks'].ms, 4)
  assert.equal(byName['dsh-tasks'].percent, 40)
  assert.equal(byName.node.ms, 3)
  assert.equal(summary.byPackage[0].name, 'dsh-tasks')
  assert.equal(summary.hotFunctions[0].function, 'apply')
})
