import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../index.js'

function createFakeHost({ config = {}, records = new Map(), agents = [] } = {}) {
  const handlers = new Map()
  const cleanups = []
  let route = null
  let tool = null
  const storageDomain = {
    async open() {
      return {
        table(name) {
          return {
            get(key) { return records.get(`${name}:${key}`) },
            put(key, value) { records.set(`${name}:${key}`, structuredClone(value)); return Promise.resolve() },
            delete(key) { return Promise.resolve(records.delete(`${name}:${key}`)) },
            keys() { return [...records.keys()].map(entry => entry.slice(name.length + 1)) },
            entries() { return [...records.entries()].map(([entry, value]) => [entry.slice(name.length + 1), value]) },
            get size() { return records.size },
            update(key, fn) {
              const current = records.get(`${name}:${key}`)
              const next = fn(current)
              records.set(`${name}:${key}`, next)
              return Promise.resolve(next)
            },
          }
        },
        async close() {},
      }
    },
  }

  const scope = {
    effect(fn) {
      const cleanup = fn()
      cleanups.push(cleanup)
      return cleanup
    },
    connection: {
      fetch: {
        register(definition) {
          route = definition
          return () => {}
        },
      },
    },
    tools: {
      register(definition) {
        tool = definition
        return () => {}
      },
    },
    storageDomain,
  }

  const ctx = {
    effect(fn) {
      const cleanup = fn()
      cleanups.push(cleanup)
      return cleanup
    },
    on(name, listener) {
      handlers.set(name, listener)
      return () => {}
    },
    inject(_names, callback) {
      callback(scope)
    },
    get(name) {
      if (name === 'agents') return { list: () => agents }
      return undefined
    },
    logger: { debug() {}, warn() {}, info() {} },
  }

  apply(ctx, {
    sampleIntervalMs: 60000,
    profileEnabled: false,
    historyPoints: 20,
    ...config,
  })

  return {
    handlers,
    records,
    get route() { return route },
    get tool() { return tool },
    async dispose() {
      for (const cleanup of cleanups.reverse()) {
        if (typeof cleanup === 'function') await cleanup()
      }
    },
  }
}

test('host route, tool and live instrumentation produce a coherent snapshot', async () => {
  const host = createFakeHost()
  try {
    const route = host.route
    assert.ok(route, 'route registered')
    assert.ok(host.tool, 'tool registered')
    assert.equal(route.path, '/api/dsh.perf')

    const execute = host.handlers.get('tools/execute')
    assert.equal(typeof execute, 'function')
    const result = await execute({ name: 'demo_tool' }, async () => ({ isError: false }))
    assert.equal(result.isError, false)

    const stream = host.handlers.get('llm/stream')
    const iterable = await stream(
      { provider: 'test-provider', model: 'test-model' },
      async function* () {
        yield { type: 'text-delta', index: 0, text: 'hi' }
        yield { type: 'usage', usage: { inputTokens: 3, outputTokens: 10, cacheReadTokens: 7 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    )
    for await (const chunk of iterable) void chunk

    const onSessionEvent = host.handlers.get('session/event')
    const session = {
      id: 'session-1',
      header: { id: 'session-1', cwd: '/tmp/demo', createdAt: 1000 },
    }
    const base = 2000
    onSessionEvent(session, { type: 'turn/start', time: base, data: { turn: 1 } })
    onSessionEvent(session, { type: 'step/start', time: base + 1, data: { turn: 1, step: 1 } })
    onSessionEvent(session, {
      type: 'request/header',
      time: base + 2,
      data: { header: { config: { provider: 'test-provider', model: 'test-model' } } },
    })
    onSessionEvent(session, {
      type: 'assistant/message',
      time: base + 51,
      data: {
        turn: 1,
        step: 1,
        message: {},
        stream: [],
        usage: { inputTokens: 3, outputTokens: 10, totalTokens: 13 },
      },
    })
    onSessionEvent(session, { type: 'tool/call', time: base + 60, data: { turn: 1, step: 1, callId: 'c1', name: 'demo_tool' } })
    onSessionEvent(session, {
      type: 'tool/result',
      time: base + 110,
      data: { message: { isError: false, source: { callId: 'c1' } } },
    })
    onSessionEvent(session, { type: 'step/end', time: base + 120, data: { turn: 1, step: 1 } })
    onSessionEvent(session, { type: 'turn/end', time: base + 130, data: { turn: 1, reason: { kind: 'completed' } } })

    const httpHandler = host.handlers.get('webserver/request')
    assert.equal(typeof httpHandler, 'function')
    const nodeResponse = { statusCode: 200 }
    const httpResult = await httpHandler(
      { method: 'GET', url: '/api/demo?x=1' },
      nodeResponse,
      async () => 'ok',
    )
    assert.equal(httpResult, 'ok')

    const response = await route.fetch(new Request('http://localhost/api/dsh.perf'))
    assert.equal(response.status, 200)
    const snap = await response.json()
    assert.equal(snap.ok, true)
    assert.equal(snap.tools.length, 1)
    assert.equal(snap.tools[0].name, 'demo_tool')
    assert.equal(snap.tools[0].calls, 1)
    assert.equal(snap.models.length, 1)
    assert.equal(snap.models[0].provider, 'test-provider')
    assert.equal(snap.models[0].outputTokens, 10)
    assert.equal(snap.models[0].cacheHitRate, 70)
    assert.equal(typeof snap.models[0].p95Ms, 'number')
    assert.equal(snap.sessions.length, 1)
    assert.equal(snap.sessions[0].turns, 1)
    assert.equal(snap.sessions[0].llmMs, 50)
    assert.equal(snap.sessions[0].toolMs, 50)
    assert.equal(snap.sessions[0].provider, 'test-provider')
    assert.equal(snap.sessions[0].turnMs, 130)
    assert.equal(snap.sessions[0].avgTurnMs, 130)
    assert.equal(snap.sessions[0].avgOverheadMs, 30)
    assert.equal(snap.sessions[0].completedLlmMs, 50)
    assert.equal(snap.sessions[0].completedToolMs, 50)
    assert.equal(snap.sessions[0].completedOverheadMs, 30)
    assert.deepEqual(snap.sessions[0].recentTurns, [130])
    assert.equal(snap.sessions[0].turnHistory.length, 1)
    assert.equal(snap.sessions[0].turnHistory[0].durationMs, 130)
    assert.equal(snap.sessions[0].turnHistory[0].llmMs, 50)
    assert.equal(snap.sessions[0].turnHistory[0].toolMs, 50)
    assert.equal(snap.sessions[0].turnHistory[0].overheadMs, 30)
    assert.equal(snap.sessions[0].turnHistory[0].totalTokens, 13)
    assert.equal(snap.sessions[0].turnHistory[0].llmCalls, 1)
    assert.equal(snap.sessions[0].turnHistory[0].toolCalls, 1)
    assert.equal(snap.sessions[0].turnHistory[0].steps, 1)
    assert.equal(snap.sessions[0].toolBreakdown[0].name, 'demo_tool')
    assert.equal(snap.sessions[0].toolBreakdown[0].totalMs, 50)
    assert.equal(snap.sessions[0].modelBreakdown[0].provider, 'test-provider')
    assert.equal(snap.sessions[0].modelBreakdown[0].calls, 1)
    assert.equal(snap.totals.toolCalls, 1)
    assert.equal(snap.http.total, 1)
    assert.equal(snap.http.topPaths[0].path, '/api/demo')
    assert.equal(snap.totals.httpRequests, 1)
    assert.equal(typeof snap.host.elu.utilization, 'number')
    assert.ok(Array.isArray(snap.host.heapSpaces))
    assert.ok(Array.isArray(snap.host.activeResourceTypes))

    const report = await host.tool.execute({ action: 'report', section: 'tools' })
    assert.equal(report.tools[0].name, 'demo_tool')
  } finally {
    await host.dispose()
  }
})

test('history buckets are served through the history endpoint and persist across hosts', async () => {
  const records = new Map()
  const host1 = createFakeHost({
    config: { sampleIntervalMs: 300, historyBucketMs: 1000 },
    records,
  })
  let persisted = null
  try {
    await new Promise(resolve => setTimeout(resolve, 1400))
    const response = await host1.route.fetch(new Request('http://localhost/api/dsh.perf?part=history&range=24h'))
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.ok(payload.summary.buckets >= 1)
    assert.ok(payload.points.length >= 1)
    assert.equal(payload.range, '24h')
  } finally {
    await host1.dispose()
  }
  const stored = records.get('series:host')
  assert.ok(Array.isArray(stored) && stored.length >= 1)
  persisted = stored[0]

  const host2 = createFakeHost({
    config: { sampleIntervalMs: 60000, historyBucketMs: 1000 },
    records,
  })
  try {
    await new Promise(resolve => setTimeout(resolve, 100))
    const response = await host2.route.fetch(new Request('http://localhost/api/dsh.perf?part=history&range=7d'))
    const payload = await response.json()
    assert.equal(payload.range, '7d')
    assert.ok(payload.summary.buckets >= 1)
    assert.ok(payload.points.some(point => point.t === persisted.t))
    const tool = await host2.tool.execute({ action: 'report', section: 'history', range: '24h' })
    assert.ok(tool.summary.buckets >= 1)
  } finally {
    await host2.dispose()
  }
})

test('existing session events backfill per-turn history without replayed live events', async () => {
  const events = [
    { seq: 0, type: 'turn/start', time: 1000, data: { turn: 1 } },
    { seq: 1, type: 'step/start', time: 1001, data: { turn: 1, step: 1 } },
    {
      seq: 2,
      type: 'request/header',
      time: 1002,
      data: { header: { config: { provider: 'test-provider', model: 'test-model' } } },
    },
    {
      seq: 3,
      type: 'assistant/message',
      time: 1051,
      data: {
        turn: 1,
        step: 1,
        message: {},
        stream: [
          { type: 'chunk', time: 1005, chunk: { type: 'block-start', index: 0, blockType: 'reasoning' } },
          { type: 'reasoning-chunks', time0: 1010, index: 0, dt: [5, 5], texts: ['a', 'b', 'c'] },
          { type: 'chunk', time: 1025, chunk: { type: 'block-start', index: 1, blockType: 'text' } },
          { type: 'text-chunks', time0: 1030, index: 1, dt: [5], texts: ['x', 'y'] },
          { type: 'chunk', time: 1040, chunk: { type: 'block-start', index: 2, blockType: 'tool-call' } },
          { type: 'tool-call-chunks', time0: 1042, index: 2, id: 'call-1', name: 'bash', dt: [2], args: ['{', '}'] },
        ],
        usage: { inputTokens: 3, outputTokens: 10, totalTokens: 13 },
      },
    },
    { seq: 4, type: 'tool/call', time: 1060, data: { turn: 1, step: 1, callId: 'c1', name: 'bash' } },
    {
      seq: 5,
      type: 'tool/result',
      time: 1110,
      data: { turn: 1, step: 1, message: { isError: false, source: { callId: 'c1' } } },
    },
    { seq: 6, type: 'step/end', time: 1120, data: { turn: 1, step: 1 } },
    { seq: 7, type: 'turn/end', time: 1200, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  const session = {
    id: 'backfill-session',
    header: { id: 'backfill-session', cwd: '/tmp/backfill', createdAt: 900 },
    readEvents: async () => events,
  }
  const agent = {
    session,
    status: 'idle',
    model: { current: () => ({ provider: 'test-provider', model: 'test-model' }) },
  }
  const host = createFakeHost({ agents: [agent], config: { sampleIntervalMs: 60000 } })
  try {
    await new Promise(resolve => setTimeout(resolve, 20))
    const response = await host.route.fetch(new Request('http://localhost/api/dsh.perf'))
    const snapshot = await response.json()
    const row = snapshot.sessions.find(item => item.id === 'backfill-session')
    assert.ok(row, 'backfilled session row exists')
    assert.equal(row.turns, 1)
    assert.equal(row.turnHistory.length, 1)
    assert.equal(row.turnHistory[0].durationMs, 200)
    assert.equal(row.turnHistory[0].llmMs, 50)
    assert.equal(row.turnHistory[0].toolMs, 50)
    assert.equal(row.turnHistory[0].overheadMs, 100)
    assert.equal(row.turnHistory[0].totalTokens, 13)
    assert.equal(row.ttftMs, 9)
    assert.equal(row.avgTtftMs, 9)
    assert.equal(row.genMs, 41)
    assert.equal(row.reasoningMs, 15)
    assert.equal(row.textMs, 15)
    assert.equal(row.toolArgMs, 11)
    assert.equal(row.tokensPerSec, 243.9)
    assert.equal(row.turnHistory[0].ttftMs, 9)
    assert.equal(row.turnHistory[0].genMs, 41)
    assert.equal(row.modelBreakdown[0].provider, 'test-provider')
    assert.equal(row.toolBreakdown[0].name, 'bash')
  } finally {
    await host.dispose()
  }
})

test('in-progress turn is exposed live before turn/end', async () => {
  const startedAt = Date.now() - 100
  const events = [
    { seq: 0, type: 'turn/start', time: startedAt, data: { turn: 1 } },
    { seq: 1, type: 'step/start', time: startedAt + 20, data: { turn: 1, step: 1 } },
  ]
  const session = {
    id: 'live-session',
    header: { id: 'live-session', cwd: '/tmp/live', createdAt: startedAt - 10 },
    readEvents: async () => events,
  }
  const agent = {
    session,
    status: 'running',
    model: { current: () => ({ provider: 'test-provider', model: 'test-model' }) },
  }
  const host = createFakeHost({ agents: [agent], config: { sampleIntervalMs: 60000 } })
  try {
    await new Promise(resolve => setTimeout(resolve, 30))
    const response = await host.route.fetch(new Request('http://localhost/api/dsh.perf'))
    const snapshot = await response.json()
    const row = snapshot.sessions.find(item => item.id === 'live-session')
    assert.ok(row)
    assert.equal(row.turnHistory.length, 0)
    assert.ok(row.currentTurn)
    assert.equal(row.currentTurn.live, true)
    assert.equal(row.currentTurn.turn, 1)
    assert.ok(row.currentTurn.durationMs > 0)
    assert.ok(row.currentTurn.llmMs > 0)
  } finally {
    await host.dispose()
  }
})

test('manual CPU sampling is not exposed through the route or agent tool', async () => {
  const host = createFakeHost()
  try {
    const response = await host.route.fetch(new Request('http://localhost/api/dsh.perf', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'profile' }),
    }))
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { ok: false, error: 'unknown op: profile' })
    assert.deepEqual(host.tool.parameters.properties.action.enum, ['report'])
    await assert.rejects(host.tool.execute({ action: 'profile' }), /unknown action: profile/)
  } finally {
    await host.dispose()
  }
})
