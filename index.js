/**
 * dsh-perf — host half.
 *
 * Samples the DSH Host, attributes V8 CPU profiles to DSH core packages and
 * installed plugins, and keeps live statistics for tools, model calls, and
 * session turns. The browser half renders a sidebar performance panel and
 * reports page-level long-task/memory metrics; the model can read the same
 * data through the `perf_manage` tool.
 *
 * @module dsh-perf
 */

import { createRequire } from 'node:module'
import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { performance, monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks'
import { Session as InspectorSession } from 'node:inspector'
import os from 'node:os'
import * as v8 from 'node:v8'
import { assistantStreamTiming, buildCpuProfileSummary, normalizeConfig, summarizeDurations } from './lib/core.js'

export const name = 'dsh-perf'

/** Services are optional; each capability activates when its service exists. */
export const inject = []

const ROUTE = '/api/dsh.perf'
const FIBER_STATES = ['pending', 'loading', 'active', 'failed', 'disposed', 'unloading']
const STATE_PRIORITY = ['active', 'loading', 'pending', 'failed', 'disabled', 'disposed', 'unloading']
const MAX_TOOL_SAMPLES = 1000
const MAX_MODEL_SAMPLES = 1000
const MAX_HTTP_SAMPLES = 2000
const MAX_TURN_SAMPLES = 200
const MAX_PROFILE_HISTORY = 20
const HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
const MAX_RETAINED_SESSIONS = 100
const MAX_HTTP_PATHS = 300
// Node's monitorEventLoopDelay reports each tick's interval (its resolution)
// plus the actual lag; subtract this baseline so idle reads near zero.
const EVENT_LOOP_RESOLUTION_MS = 20

function jsonResponse(payload, status = 200) {
  return Response.json(payload, { status, headers: { 'cache-control': 'no-store' } })
}

async function readJsonBody(request) {
  const text = await request.text()
  if (!text) return {}
  const parsed = JSON.parse(text)
  return parsed && typeof parsed === 'object' ? parsed : {}
}

function serviceOf(ctx, key) {
  try {
    if (typeof ctx.get === 'function') {
      const value = ctx.get(key)
      if (value !== undefined) return value
    }
  } catch {
    // Fall through to the context property.
  }
  try {
    return ctx[key]
  } catch {
    return undefined
  }
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function errorText(error) {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : String(error)
}

function clip(value, max = 240) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text) return null
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function normalizeHttpPath(raw) {
  try {
    const pathname = new URL(String(raw ?? '/'), 'http://localhost').pathname
    return pathname.length > 160 ? `${pathname.slice(0, 159)}…` : pathname
  } catch {
    return String(raw ?? '/').slice(0, 160)
  }
}

function readJsonFile(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

function statSize(path) {
  try {
    const stat = statSync(path)
    return stat.isFile() ? stat.size : null
  } catch {
    return null
  }
}

function exportTarget(value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return null
  for (const key of ['import', 'node', 'default']) {
    if (key in value) {
      const target = exportTarget(value[key])
      if (target) return target
    }
  }
  for (const target of Object.values(value)) {
    const resolved = exportTarget(target)
    if (resolved) return resolved
  }
  return null
}

function memorySnapshot() {
  const memory = process.memoryUsage()
  return {
    rss: memory.rss,
    heapUsed: memory.heapUsed,
    heapTotal: memory.heapTotal,
    external: memory.external,
    arrayBuffers: memory.arrayBuffers ?? 0,
    systemTotal: os.totalmem(),
    systemFree: os.freemem(),
  }
}

function sanitizeBrowserReport(raw) {
  if (!raw || typeof raw !== 'object') return null
  const clientId = typeof raw.clientId === 'string' ? raw.clientId.slice(0, 120) : ''
  if (!clientId) return null
  const number = (value, max = 1e12) => {
    const n = finiteNumber(value)
    return n === null ? null : Math.min(max, Math.max(0, n))
  }
  const navigation = raw.navigation && typeof raw.navigation === 'object' ? raw.navigation : {}
  const longTasks = raw.longTasks && typeof raw.longTasks === 'object' ? raw.longTasks : {}
  const memory = raw.memory && typeof raw.memory === 'object' ? raw.memory : {}
  const resources = raw.resources && typeof raw.resources === 'object' ? raw.resources : {}
  const viewport = raw.viewport && typeof raw.viewport === 'object' ? raw.viewport : {}
  return {
    clientId,
    at: number(raw.at) ?? Date.now(),
    receivedAt: Date.now(),
    userAgent: clip(raw.userAgent, 320),
    visibility: raw.visibility === 'hidden' ? 'hidden' : 'visible',
    viewport: {
      width: number(viewport.width, 100000),
      height: number(viewport.height, 100000),
    },
    pageAgeMs: number(raw.pageAgeMs),
    navigation: {
      ttfbMs: number(navigation.ttfbMs),
      domContentLoadedMs: number(navigation.domContentLoadedMs),
      loadMs: number(navigation.loadMs),
      fcpMs: number(navigation.fcpMs),
    },
    longTasks: {
      supported: Boolean(longTasks.supported),
      count: number(longTasks.count, 1e9),
      totalMs: number(longTasks.totalMs),
      maxMs: number(longTasks.maxMs),
    },
    memory: {
      usedMB: number(memory.usedMB, 1e9),
      totalMB: number(memory.totalMB, 1e9),
      limitMB: number(memory.limitMB, 1e9),
    },
    fps: number(raw.fps, 1000),
    cls: number(raw.cls, 1000),
    domNodes: number(raw.domNodes, 1e9),
    hardwareConcurrency: number(raw.hardwareConcurrency, 10000),
    deviceMemory: number(raw.deviceMemory, 100000),
    connectionType: clip(raw.connectionType, 40),
    resources: {
      count: number(resources.count, 1e9),
      transferKB: number(resources.transferKB),
      maxDurationMs: number(resources.maxDurationMs),
    },
  }
}

/** Register a set of temporary `model` rows while a stream is consumed. */
function createModelStats() {
  return {
    calls: 0,
    errors: 0,
    aborted: 0,
    totalMs: 0,
    ttftMs: 0,
    ttftCount: 0,
    reasoningMs: 0,
    textMs: 0,
    toolArgMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    lastMs: 0,
    lastTtftMs: 0,
    samples: [],
    ttftSamples: [],
  }
}

// Minimal zod-compatible schemas: storageDomain only uses parse/safeParse.
function makeSchema(validate, label) {
  return {
    parse(value) {
      const result = validate(value)
      if (result !== true) throw new Error(`${label}: ${typeof result === 'string' ? result : 'invalid value'}`)
      return value
    },
    safeParse(value) {
      try {
        this.parse(value)
        return { success: true, data: value }
      } catch (error) {
        return { success: false, error }
      }
    },
  }
}

const seriesSchema = makeSchema((value) => {
  if (!Array.isArray(value)) return 'expected an array'
  if (value.length > 10000) return 'too many history points'
  for (const point of value) {
    if (!point || typeof point !== 'object' || typeof point.t !== 'number' || !Number.isFinite(point.t)) {
      return 'invalid history point'
    }
  }
  return true
}, 'performance history')

const profilesSchema = makeSchema((value) => {
  if (!Array.isArray(value)) return 'expected an array'
  if (value.length > MAX_PROFILE_HISTORY) return 'too many profile windows'
  for (const point of value) {
    if (!point || typeof point !== 'object' || typeof point.sampledAt !== 'number') return 'invalid profile window'
  }
  return true
}, 'profile history')

const HISTORY_DOMAIN_SPEC = {
  name: 'dsh_perf_plugin',
  version: 1,
  layout: 'single',
  tables: {
    series: { valueSchema: seriesSchema },
    profiles: { valueSchema: profilesSchema },
  },
}

function createPerfStore(ctx, config) {
  let installDir = process.env.DSH_INSTALL_DIR && process.env.DSH_INSTALL_DIR.trim()
    ? process.env.DSH_INSTALL_DIR.trim()
    : null
  const profileContext = serviceOf(ctx, 'profileContext')
  const profileDir = process.env.DSH_PROFILE_DIR && process.env.DSH_PROFILE_DIR.trim()
    ? process.env.DSH_PROFILE_DIR.trim()
    : profileContext?.dir ?? null
  const requireFromProfile = profileDir ? createRequire(join(profileDir, 'package.json')) : null
  if (!installDir && requireFromProfile) {
    try {
      installDir = dirname(requireFromProfile.resolve('@deepseek-ai/dsh/package.json'))
    } catch {
      // Keep the fallback resolution paths below.
    }
  }
  const requireFromInstall = installDir ? createRequire(join(installDir, 'package.json')) : null
  const dshVersion = installDir ? readJsonFile(join(installDir, 'package.json'))?.version ?? null : null

  let metricStartedAt = Date.now()
  let disposed = false
  let samplingTimer = null
  let profileTimer = null
  let profileStopTimer = null
  let profileStopResolve = null
  let profileRestartRequested = false
  let profileState = { status: 'idle', error: null, startedAt: null, windowMs: config.profileWindowMs }
  let lastProfile = null
  let activeProfilePromise = null
  let delayMonitor = null
  let gcObserver = null
  let previousCpuUsage = process.cpuUsage()
  let previousWallTime = performance.now()
  let previousElu = performance.eventLoopUtilization()
  let previousResourceUsage = process.resourceUsage()
  let latestSample = null
  let history = []
  let longHistory = []
  let currentBucket = null
  let previousSampleCounters = { toolCalls: 0, llmCalls: 0, httpCalls: 0, httpErrors: 0 }
  let previousGcMs = 0
  let gc = { count: 0, totalMs: 0, maxMs: 0 }
  let profileHistory = []
  let historyDomain = null
  let persistInFlight = null
  let lastPersistAt = 0
  const tools = new Map()
  const models = new Map()
  const sessions = new Map()
  const browsers = new Map()
  const httpPaths = new Map()
  let httpSamples = []
  const httpTotals = { total: 0, errors: 0, totalMs: 0 }
  const metricTotals = { toolCalls: 0, llmCalls: 0, httpCalls: 0, httpErrors: 0 }
  const backfillStates = new Map()
  const backfillDone = new Set()
  const packageCache = new Map()
  let inventoryCache = null

  function postInspector(session, method, params) {
    return new Promise((resolve, reject) => {
      session.post(method, params, (error, result) => {
        if (error) reject(error)
        else resolve(result)
      })
    })
  }

  function resolvePackage(name) {
    if (typeof name !== 'string' || !name || name.startsWith('cordis:') || name.startsWith('node:')) return null
    const cached = packageCache.get(name)
    if (cached && cached.expires > Date.now()) return cached.value
    let value = null
    for (const req of [requireFromProfile, requireFromInstall]) {
      if (!req) continue
      let entry = null
      try {
        entry = req.resolve(name)
      } catch {
        try {
          entry = req.resolve(`${name}/package.json`)
        } catch {
          entry = null
        }
      }
      if (!entry) continue
      let dir = dirname(entry)
      while (true) {
        const pkg = readJsonFile(join(dir, 'package.json'))
        if (pkg && pkg.name === name) {
          const exportsField = pkg.exports && typeof pkg.exports === 'object' ? pkg.exports : null
          const clientTarget = exportsField ? exportTarget(exportsField['./client']) : null
          const clientFile = clientTarget ? join(dir, clientTarget.replace(/^\.\//, '')) : null
          value = {
            dir,
            pkg,
            mainPath: entry,
            mainBytes: statSize(entry),
            clientPath: clientFile,
            clientBytes: clientFile ? statSize(clientFile) : null,
          }
          break
        }
        const parent = dirname(dir)
        if (parent === dir) break
        dir = parent
      }
      if (value) break
    }
    packageCache.set(name, { expires: Date.now() + 60000, value })
    return value
  }

  function profileBundleNames() {
    if (!profileDir) return new Set()
    const pkg = readJsonFile(join(profileDir, 'package.json'))
    const bundles = Array.isArray(pkg?.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : []
    return new Set(bundles.filter(item => typeof item === 'string'))
  }

  function collectInventory(force = false) {
    const now = Date.now()
    if (!force && inventoryCache && now - inventoryCache.at < 10000) return inventoryCache
    const loader = serviceOf(ctx, 'loader')
    const bundles = profileBundleNames()
    const rows = new Map()
    if (loader && typeof loader.entries === 'function') {
      let entries
      try {
        entries = [...loader.entries()]
      } catch {
        entries = []
      }
      for (const entry of entries) {
        const options = entry?.options
        const entryName = typeof options?.name === 'string' ? options.name : null
        if (!entryName || options.group || entryName.startsWith('cordis:')) continue
        let row = rows.get(entryName)
        if (!row) {
          row = {
            name: entryName,
            entries: 0,
            activeEntries: 0,
            states: {},
            packagePath: null,
            version: null,
            mainBytes: null,
            clientBytes: null,
            category: 'plugin',
            cpuMs: 0,
            cpuPercent: 0,
            wallPercent: 0,
          }
          rows.set(entryName, row)
        }
        row.entries += 1
        const fiber = entry.fiber
        let state
        try {
          if (entry.disabled) state = 'disabled'
          else if (fiber) state = FIBER_STATES[fiber.state] ?? 'unknown'
          else state = 'pending'
        } catch {
          state = 'unknown'
        }
        row.states[state] = (row.states[state] ?? 0) + 1
        if (state === 'active') row.activeEntries += 1
      }
    }
    for (const row of rows.values()) {
      const resolved = resolvePackage(row.name)
      if (resolved) {
        row.packagePath = resolved.dir
        row.version = typeof resolved.pkg.version === 'string' ? resolved.pkg.version : null
        row.mainBytes = resolved.mainBytes
        row.clientBytes = resolved.clientBytes
        const underInstall = installDir && (resolved.dir === installDir || resolved.dir.startsWith(`${installDir}/`))
        if (!underInstall) row.category = 'plugin'
        else row.category = 'core'
      }
      const state = STATE_PRIORITY.find(candidate => row.states[candidate] > 0) ?? 'unknown'
      row.state = state
      row.active = row.activeEntries > 0
    }
    const list = [...rows.values()].sort((a, b) =>
      Number(b.active) - Number(a.active)
      || b.activeEntries - a.activeEntries
      || b.entries - a.entries
      || a.name.localeCompare(b.name))
    const knownDirs = list
      .filter(row => row.packagePath)
      .map(row => ({ dir: row.packagePath, name: row.name, category: row.category }))
    inventoryCache = { at: now, rows: list, knownDirs, bundles }
    return inventoryCache
  }

  function trackGc() {
    try {
      gcObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const duration = finiteNumber(entry.duration) ?? 0
          gc.count += 1
          gc.totalMs += duration
          gc.maxMs = Math.max(gc.maxMs, duration)
        }
      })
      gcObserver.observe({ entryTypes: ['gc'] })
    } catch {
      gcObserver = null
    }
  }

  function newHistoryBucket(t) {
    return {
      t,
      samples: 0,
      cpuSum: 0,
      cpuMax: 0,
      rssSum: 0,
      rssMax: 0,
      heapSum: 0,
      heapMax: 0,
      lagMax: 0,
      eluSum: 0,
      gcMsSum: 0,
      fsOpsSum: 0,
      ctxSum: 0,
      httpCalls: 0,
      httpErrors: 0,
      toolCalls: 0,
      llmCalls: 0,
    }
  }

  function summarizeHistoryBucket(bucket) {
    const samples = Math.max(1, bucket.samples)
    return {
      t: bucket.t,
      samples: bucket.samples,
      cpuAvg: round(bucket.cpuSum / samples, 2),
      cpuMax: round(bucket.cpuMax, 2),
      rssAvg: Math.round(bucket.rssSum / samples),
      rssMax: Math.round(bucket.rssMax),
      heapAvg: Math.round(bucket.heapSum / samples),
      heapMax: Math.round(bucket.heapMax),
      lagP95Max: round(bucket.lagMax, 3),
      eluAvg: round(bucket.eluSum / samples, 2),
      gcMs: round(bucket.gcMsSum, 2),
      fsOpsAvg: round(bucket.fsOpsSum / samples, 2),
      ctxSwitchesAvg: round(bucket.ctxSum / samples, 2),
      httpCalls: bucket.httpCalls,
      httpErrors: bucket.httpErrors,
      toolCalls: bucket.toolCalls,
      llmCalls: bucket.llmCalls,
    }
  }

  function trimLongHistory(now = Date.now()) {
    const cutoff = now - HISTORY_RETENTION_MS
    if (longHistory.length && longHistory[0].t < cutoff) {
      longHistory = longHistory.filter(point => point.t >= cutoff)
    }
  }

  function sampleHost() {
    if (disposed) return
    const nowWall = performance.now()
    const currentCpu = process.cpuUsage()
    const delta = {
      user: Math.max(0, currentCpu.user - previousCpuUsage.user),
      system: Math.max(0, currentCpu.system - previousCpuUsage.system),
    }
    const wallMs = Math.max(1, nowWall - previousWallTime)
    previousCpuUsage = currentCpu
    previousWallTime = nowWall
    const cpuPercent = ((delta.user + delta.system) / 1000) / wallMs * 100
    const currentElu = performance.eventLoopUtilization()
    const eluDelta = performance.eventLoopUtilization(previousElu)
    previousElu = currentElu
    const elu = {
      activeMs: round(eluDelta.active, 2),
      idleMs: round(eluDelta.idle, 2),
      utilization: round(Math.min(1, Math.max(0, eluDelta.utilization)) * 100, 2),
    }

    const currentResourceUsage = process.resourceUsage()
    const resourceDelta = {
      fsRead: Math.max(0, (currentResourceUsage.fsRead ?? 0) - (previousResourceUsage.fsRead ?? 0)),
      fsWrite: Math.max(0, (currentResourceUsage.fsWrite ?? 0) - (previousResourceUsage.fsWrite ?? 0)),
      voluntary: Math.max(0, (currentResourceUsage.voluntaryContextSwitches ?? 0) - (previousResourceUsage.voluntaryContextSwitches ?? 0)),
      involuntary: Math.max(0, (currentResourceUsage.involuntaryContextSwitches ?? 0) - (previousResourceUsage.involuntaryContextSwitches ?? 0)),
    }
    previousResourceUsage = currentResourceUsage
    const intervalSec = wallMs / 1000
    const resourceUsage = {
      maxRSSBytes: finiteNumber(currentResourceUsage.maxRSS) ? Math.round(currentResourceUsage.maxRSS * 1024) : null,
      fsReadPerSec: round(resourceDelta.fsRead / intervalSec, 2),
      fsWritePerSec: round(resourceDelta.fsWrite / intervalSec, 2),
      voluntaryContextSwitchesPerSec: round(resourceDelta.voluntary / intervalSec, 2),
      involuntaryContextSwitchesPerSec: round(resourceDelta.involuntary / intervalSec, 2),
      ipc: finiteNumber(currentResourceUsage.ipc),
    }

    let activeResources = 0
    let activeResourceTypes = []
    try {
      const active = process.getActiveResourcesInfo()
      activeResources = active.length
      const counts = new Map()
      for (const type of active) counts.set(type, (counts.get(type) ?? 0) + 1)
      activeResourceTypes = [...counts.entries()]
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type))
        .slice(0, 10)
    } catch {
      activeResources = 0
    }

    let heapSpaces = []
    let heapStats = null
    try {
      const stats = v8.getHeapStatistics()
      heapStats = {
        totalHeapSize: stats.total_heap_size,
        usedHeapSize: stats.used_heap_size,
        heapSizeLimit: stats.heap_size_limit,
        mallocedMemory: stats.malloced_memory,
        peakMallocedMemory: stats.peak_malloced_memory,
        externalMemory: stats.external_memory,
        nativeContexts: stats.number_of_native_contexts,
        detachedContexts: stats.number_of_detached_contexts,
      }
      heapSpaces = v8.getHeapSpaceStatistics()
        .map(space => ({
          name: space.space_name,
          used: space.space_used_size,
          size: space.space_size,
          available: space.space_available_size,
          physical: space.physical_space_size,
        }))
        .sort((a, b) => b.used - a.used)
    } catch {
      heapSpaces = []
      heapStats = null
    }

    let eventLoop = { meanMs: 0, p95Ms: 0, maxMs: 0 }
    if (delayMonitor) {
      const actual = value => round(Math.max(0, value - EVENT_LOOP_RESOLUTION_MS), 3)
      eventLoop = {
        meanMs: actual(delayMonitor.mean / 1e6),
        p95Ms: actual(delayMonitor.percentile(95) / 1e6),
        maxMs: actual(delayMonitor.max / 1e6),
      }
      delayMonitor.reset()
    }
    latestSample = {
      takenAt: Date.now(),
      cpuPercent: round(cpuPercent, 2),
      memory: memorySnapshot(),
      eventLoop,
      elu,
      gc: { ...gc },
      activeResources,
      activeResourceTypes,
      resourceUsage,
      heapSpaces,
      heapStats,
    }
    history.push({
      t: latestSample.takenAt,
      cpuPercent: latestSample.cpuPercent,
      rss: latestSample.memory.rss,
      heapUsed: latestSample.memory.heapUsed,
      lagP95Ms: eventLoop.p95Ms,
      gcMs: round(gc.totalMs, 2),
      elu: elu.utilization,
      fsOps: round(resourceUsage.fsReadPerSec + resourceUsage.fsWritePerSec, 2),
      ctxSwitches: round(resourceUsage.voluntaryContextSwitchesPerSec + resourceUsage.involuntaryContextSwitchesPerSec, 2),
    })
    if (history.length > config.historyPoints) history = history.slice(-config.historyPoints)

    const takenAt = latestSample.takenAt
    const bucketStart = Math.floor(takenAt / config.historyBucketMs) * config.historyBucketMs
    if (!currentBucket || currentBucket.t !== bucketStart) {
      if (currentBucket && currentBucket.samples > 0) {
        longHistory.push(summarizeHistoryBucket(currentBucket))
        trimLongHistory(takenAt)
        void flushPersisted()
      }
      currentBucket = newHistoryBucket(bucketStart)
    }
    const counterDelta = {
      toolCalls: Math.max(0, metricTotals.toolCalls - previousSampleCounters.toolCalls),
      llmCalls: Math.max(0, metricTotals.llmCalls - previousSampleCounters.llmCalls),
      httpCalls: Math.max(0, metricTotals.httpCalls - previousSampleCounters.httpCalls),
      httpErrors: Math.max(0, metricTotals.httpErrors - previousSampleCounters.httpErrors),
    }
    previousSampleCounters = { ...metricTotals }
    const gcDelta = Math.max(0, gc.totalMs - previousGcMs)
    previousGcMs = gc.totalMs
    currentBucket.samples += 1
    currentBucket.cpuSum += latestSample.cpuPercent
    currentBucket.cpuMax = Math.max(currentBucket.cpuMax, latestSample.cpuPercent)
    currentBucket.rssSum += latestSample.memory.rss
    currentBucket.rssMax = Math.max(currentBucket.rssMax, latestSample.memory.rss)
    currentBucket.heapSum += latestSample.memory.heapUsed
    currentBucket.heapMax = Math.max(currentBucket.heapMax, latestSample.memory.heapUsed)
    currentBucket.lagMax = Math.max(currentBucket.lagMax, eventLoop.p95Ms)
    currentBucket.eluSum += elu.utilization
    currentBucket.gcMsSum += gcDelta
    currentBucket.fsOpsSum += resourceUsage.fsReadPerSec + resourceUsage.fsWritePerSec
    currentBucket.ctxSum += resourceUsage.voluntaryContextSwitchesPerSec + resourceUsage.involuntaryContextSwitchesPerSec
    currentBucket.httpCalls += counterDelta.httpCalls
    currentBucket.httpErrors += counterDelta.httpErrors
    currentBucket.toolCalls += counterDelta.toolCalls
    currentBucket.llmCalls += counterDelta.llmCalls
  }

  function modelRow(provider, model) {
    const key = `${provider}\u0000${model}`
    let row = models.get(key)
    if (!row) {
      row = { provider, model, ...createModelStats() }
      models.set(key, row)
    }
    return row
  }

  function recordModel({ provider, model, durationMs, ttftMs, usage, error, aborted, phases }) {
    try {
      const row = modelRow(provider, model)
      row.calls += 1
      metricTotals.llmCalls += 1
      if (error) row.errors += 1
      if (aborted) row.aborted += 1
      row.totalMs += Math.max(0, durationMs)
      row.lastMs = round(Math.max(0, durationMs), 2)
      row.samples.push(round(Math.max(0, durationMs), 3))
      if (row.samples.length > MAX_MODEL_SAMPLES) row.samples.splice(0, row.samples.length - MAX_MODEL_SAMPLES)
      if (Number.isFinite(ttftMs)) {
        row.ttftMs += Math.max(0, ttftMs)
        row.ttftCount += 1
        row.lastTtftMs = round(Math.max(0, ttftMs), 2)
        row.ttftSamples.push(round(Math.max(0, ttftMs), 3))
        if (row.ttftSamples.length > MAX_MODEL_SAMPLES) row.ttftSamples.splice(0, row.ttftSamples.length - MAX_MODEL_SAMPLES)
      }
      if (phases && typeof phases === 'object') {
        row.reasoningMs += Math.max(0, finiteNumber(phases.reasoning) ?? 0)
        row.textMs += Math.max(0, finiteNumber(phases.text) ?? 0)
        row.toolArgMs += Math.max(0, finiteNumber(phases.toolarg) ?? 0)
      }
      if (usage && typeof usage === 'object') {
        const input = finiteNumber(usage.inputTokens) ?? 0
        const output = finiteNumber(usage.outputTokens) ?? 0
        const cacheRead = finiteNumber(usage.cacheReadTokens) ?? 0
        const cacheWrite = finiteNumber(usage.cacheWriteTokens) ?? 0
        const total = finiteNumber(usage.totalTokens) ?? input + output + cacheRead + cacheWrite
        row.inputTokens += Math.max(0, input)
        row.outputTokens += Math.max(0, output)
        row.cacheReadTokens += Math.max(0, cacheRead)
        row.cacheWriteTokens += Math.max(0, cacheWrite)
        row.totalTokens += Math.max(0, total)
      }
    } catch {
      // Observability must never break model streaming.
    }
  }

  function recordTool(name, durationMs, isError) {
    try {
      let row = tools.get(name)
      if (!row) {
        row = { name, calls: 0, errors: 0, totalMs: 0, maxMs: 0, lastMs: 0, samples: [] }
        tools.set(name, row)
      }
      const duration = Math.max(0, durationMs)
      row.calls += 1
      metricTotals.toolCalls += 1
      if (isError) row.errors += 1
      row.totalMs += duration
      row.maxMs = Math.max(row.maxMs, duration)
      row.lastMs = round(duration, 2)
      row.samples.push(round(duration, 3))
      if (row.samples.length > MAX_TOOL_SAMPLES) row.samples.splice(0, row.samples.length - MAX_TOOL_SAMPLES)
    } catch {
      // Observability must never break tool dispatch.
    }
  }

  function createSessionRow(session) {
    const header = session?.header ?? {}
    return {
      id: typeof session?.id === 'string' ? session.id : (typeof header.id === 'string' ? header.id : ''),
      cwd: typeof header.cwd === 'string' ? header.cwd : null,
      createdAt: finiteNumber(header.createdAt),
      origin: typeof header.origin === 'string' ? header.origin : null,
      provider: null,
      model: null,
      running: false,
      turns: 0,
      steps: 0,
      llmCalls: 0,
      llmMs: 0,
      toolCalls: 0,
      toolMs: 0,
      toolErrors: 0,
      errors: 0,
      attempts: 0,
      turnMs: 0,
      lastTurnMs: 0,
      turnSamples: [],
      completedTurns: 0,
      completedLlmMs: 0,
      completedToolMs: 0,
      completedOverheadMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
      ttftMs: 0,
      ttftCount: 0,
      genMs: 0,
      genCount: 0,
      reasoningMs: 0,
      textMs: 0,
      toolArgMs: 0,
      speedTokens: 0,
      speedMs: 0,
      lastError: null,
      lastActivityAt: finiteNumber(header.createdAt) ?? Date.now(),
      openTurns: new Map(),
      openSteps: new Map(),
      pendingCalls: new Map(),
      tools: new Map(),
      models: new Map(),
      turnRecords: new Map(),
      turnHistory: [],
    }
  }

  function pruneSessions(protectId = null) {
    if (sessions.size <= MAX_RETAINED_SESSIONS) return
    const removable = [...sessions.values()]
      .filter(item => !item.running && item.id !== protectId)
      .sort((a, b) => a.lastActivityAt - b.lastActivityAt)
    for (const item of removable.slice(0, sessions.size - MAX_RETAINED_SESSIONS)) {
      sessions.delete(item.id)
      backfillDone.delete(item.id)
    }
  }

  function ensureSession(sessionId, session) {
    const id = typeof sessionId === 'string' ? sessionId : ''
    if (!id) return null
    let row = sessions.get(id)
    if (row) {
      if (session?.header) row.cwd = session.header.cwd ?? row.cwd
      return row
    }
    row = createSessionRow(session)
    row.id = id
    sessions.set(id, row)
    pruneSessions(id)
    return row
  }

  function errorMessage(error) {
    if (error && typeof error === 'object') {
      if (typeof error.message === 'string') return error.message
      if (typeof error.reason === 'string') return error.reason
    }
    return clip(String(error), 240)
  }

  function applySessionEvent(row, event) {
    if (!row || !event) return
    const time = finiteNumber(event.time) ?? Date.now()
    const data = event.data && typeof event.data === 'object' ? event.data : {}
    row.lastActivityAt = Math.max(row.lastActivityAt, time)
    switch (event.type) {
      case 'turn/start': {
        row.turns += 1
        if (typeof data.turn === 'number') {
          row.openTurns.set(data.turn, time)
          row.turnRecords.set(data.turn, {
            turn: data.turn,
            startTime: time,
            endTime: null,
            durationMs: null,
            overheadMs: null,
            openModelStart: null,
            steps: 0,
            llmCalls: 0,
            toolCalls: 0,
            llmMs: 0,
            toolMs: 0,
            ttftMs: 0,
            ttftCount: 0,
            genMs: 0,
            genCount: 0,
            reasoningMs: 0,
            textMs: 0,
            toolArgMs: 0,
            speedTokens: 0,
            speedMs: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            totalTokens: 0,
            errors: 0,
          })
        }
        break
      }
      case 'turn/end': {
        let turnRecord = null
        if (typeof data.turn === 'number') {
          const started = row.openTurns.get(data.turn)
          row.openTurns.delete(data.turn)
          turnRecord = row.turnRecords.get(data.turn) ?? null
          row.turnRecords.delete(data.turn)
          if (Number.isFinite(started)) {
            const duration = Math.max(0, time - started)
            row.turnMs += duration
            row.lastTurnMs = round(duration, 2)
            row.turnSamples.push(round(duration, 3))
            if (row.turnSamples.length > MAX_TURN_SAMPLES) {
              row.turnSamples.splice(0, row.turnSamples.length - MAX_TURN_SAMPLES)
            }
            if (turnRecord) {
              turnRecord.endTime = time
              turnRecord.durationMs = duration
              turnRecord.overheadMs = Math.max(0, duration - turnRecord.llmMs - turnRecord.toolMs)
              row.completedTurns += 1
              row.completedLlmMs += turnRecord.llmMs
              row.completedToolMs += turnRecord.toolMs
              row.completedOverheadMs += turnRecord.overheadMs
            }
          }
          if (turnRecord) {
            row.turnHistory.push(turnRecord)
            if (row.turnHistory.length > 100) row.turnHistory = row.turnHistory.slice(-100)
          }
        }
        const reason = data.reason && typeof data.reason === 'object' ? data.reason : null
        if (reason?.kind === 'error') {
          row.errors += 1
          if (turnRecord) turnRecord.errors += 1
          row.lastError = errorMessage(reason.error)
        }
        break
      }
      case 'step/start': {
        row.steps += 1
        if (typeof data.turn === 'number' && typeof data.step === 'number') {
          row.openSteps.set(`${data.turn}:${data.step}`, time)
          const turnRecord = row.turnRecords.get(data.turn)
          if (turnRecord) {
            turnRecord.steps += 1
            turnRecord.openModelStart = time
          }
        }
        break
      }
      case 'step/end': {
        if (typeof data.turn === 'number' && typeof data.step === 'number') {
          row.openSteps.delete(`${data.turn}:${data.step}`)
          const turnRecord = row.turnRecords.get(data.turn)
          if (turnRecord) turnRecord.openModelStart = null
        }
        break
      }
      case 'assistant/attempt': {
        row.attempts += 1
        break
      }
      case 'assistant/message': {
        row.llmCalls += 1
        let durationMs = 0
        let stepStart = null
        const turnRecord = typeof data.turn === 'number' ? row.turnRecords.get(data.turn) : null
        if (typeof data.turn === 'number' && typeof data.step === 'number') {
          stepStart = row.openSteps.get(`${data.turn}:${data.step}`) ?? null
          if (Number.isFinite(stepStart)) {
            durationMs = Math.max(0, time - stepStart)
            row.llmMs += durationMs
          }
        }
        if (turnRecord) {
          turnRecord.llmCalls += 1
          turnRecord.llmMs += durationMs
          turnRecord.openModelStart = null
        }
        const streamTiming = assistantStreamTiming(data.stream, time)
        let timed = false
        let ttftMs = null
        let genMs = 0
        const phaseMs = { reasoning: 0, text: 0, toolarg: 0 }
        if (Number.isFinite(stepStart) && Number.isFinite(streamTiming.firstToken)) {
          timed = true
          ttftMs = Math.max(0, streamTiming.firstToken - stepStart)
          genMs = Math.max(0, time - streamTiming.firstToken)
          let started = false
          let cursor = streamTiming.firstToken
          for (const span of streamTiming.spans) {
            const end = Math.min(time, span.end)
            if (end <= span.start || end <= streamTiming.firstToken) continue
            const start = started ? Math.max(cursor, span.start) : streamTiming.firstToken
            if (end <= start) continue
            phaseMs[span.kind] = (phaseMs[span.kind] ?? 0) + (end - start)
            cursor = end
            started = true
          }
          row.ttftMs += ttftMs
          row.ttftCount += 1
          row.genMs += genMs
          row.genCount += 1
          row.reasoningMs += phaseMs.reasoning
          row.textMs += phaseMs.text
          row.toolArgMs += phaseMs.toolarg
          if (turnRecord) {
            turnRecord.ttftMs += ttftMs
            turnRecord.ttftCount += 1
            turnRecord.genMs += genMs
            turnRecord.genCount += 1
            turnRecord.reasoningMs += phaseMs.reasoning
            turnRecord.textMs += phaseMs.text
            turnRecord.toolArgMs += phaseMs.toolarg
          }
        }
        const provider = typeof row.provider === 'string' ? row.provider : 'unknown'
        const model = typeof row.model === 'string' ? row.model : 'unknown'
        const modelKey = `${provider}\u0000${model}`
        let modelStats = row.models.get(modelKey)
        if (!modelStats) {
          modelStats = {
            provider,
            model,
            calls: 0,
            totalMs: 0,
            maxMs: 0,
            ttftMs: 0,
            ttftCount: 0,
            genMs: 0,
            reasoningMs: 0,
            textMs: 0,
            toolArgMs: 0,
            speedTokens: 0,
            speedMs: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            totalTokens: 0,
          }
          row.models.set(modelKey, modelStats)
        }
        modelStats.calls += 1
        modelStats.totalMs += durationMs
        modelStats.maxMs = Math.max(modelStats.maxMs, durationMs)
        if (timed) {
          modelStats.ttftMs += ttftMs
          modelStats.ttftCount += 1
          modelStats.genMs += genMs
          modelStats.reasoningMs += phaseMs.reasoning
          modelStats.textMs += phaseMs.text
          modelStats.toolArgMs += phaseMs.toolarg
        }
        const usage = data.usage
        if (usage && typeof usage === 'object') {
          const input = finiteNumber(usage.inputTokens) ?? 0
          const output = finiteNumber(usage.outputTokens) ?? 0
          const cacheRead = finiteNumber(usage.cacheReadTokens) ?? 0
          const cacheWrite = finiteNumber(usage.cacheWriteTokens) ?? 0
          row.inputTokens += Math.max(0, input)
          row.outputTokens += Math.max(0, output)
          row.cacheReadTokens += Math.max(0, cacheRead)
          row.cacheWriteTokens += Math.max(0, cacheWrite)
          row.totalTokens += Math.max(0, finiteNumber(usage.totalTokens) ?? input + output + cacheRead + cacheWrite)
          modelStats.inputTokens += Math.max(0, input)
          modelStats.outputTokens += Math.max(0, output)
          modelStats.cacheReadTokens += Math.max(0, cacheRead)
          modelStats.cacheWriteTokens += Math.max(0, cacheWrite)
          modelStats.totalTokens += Math.max(0, finiteNumber(usage.totalTokens) ?? input + output + cacheRead + cacheWrite)
          if (timed && genMs > 0 && output > 0) {
            row.speedTokens += Math.max(0, output)
            row.speedMs += genMs
            modelStats.speedTokens += Math.max(0, output)
            modelStats.speedMs += genMs
          }
          if (turnRecord) {
            turnRecord.inputTokens += Math.max(0, input)
            turnRecord.outputTokens += Math.max(0, output)
            turnRecord.cacheReadTokens += Math.max(0, cacheRead)
            turnRecord.cacheWriteTokens += Math.max(0, cacheWrite)
            turnRecord.totalTokens += Math.max(0, finiteNumber(usage.totalTokens) ?? input + output + cacheRead + cacheWrite)
          }
        }
        break
      }
      case 'tool/call': {
        row.toolCalls += 1
        const turnRecord = typeof data.turn === 'number' ? row.turnRecords.get(data.turn) : null
        if (turnRecord) turnRecord.toolCalls += 1
        const toolName = typeof data.name === 'string' && data.name ? data.name : '(unknown)'
        let toolStats = row.tools.get(toolName)
        if (!toolStats) {
          toolStats = { calls: 0, errors: 0, totalMs: 0, maxMs: 0 }
          row.tools.set(toolName, toolStats)
        }
        toolStats.calls += 1
        if (typeof data.callId === 'string') {
          row.pendingCalls.set(data.callId, { time, name: toolName, turn: data.turn })
        }
        break
      }
      case 'tool/result': {
        const callId = data.message?.source?.callId
        let pendingName = null
        let pendingTurn = null
        if (typeof callId === 'string') {
          const pending = row.pendingCalls.get(callId)
          if (pending) {
            const duration = Math.max(0, time - pending.time)
            row.toolMs += duration
            pendingName = pending.name
            pendingTurn = pending.turn
            const toolStats = row.tools.get(pending.name)
            if (toolStats) {
              toolStats.totalMs += duration
              toolStats.maxMs = Math.max(toolStats.maxMs, duration)
            }
            const turnRecord = row.turnRecords.get(pending.turn)
            if (turnRecord) turnRecord.toolMs += duration
            row.pendingCalls.delete(callId)
          }
        }
        if (data.message?.isError === true) {
          row.toolErrors += 1
          const turnRecord = row.turnRecords.get(pendingTurn)
          if (turnRecord) turnRecord.errors += 1
          if (pendingName) {
            const toolStats = row.tools.get(pendingName)
            if (toolStats) toolStats.errors += 1
          }
          if (data.error?.reason) row.lastError = clip(data.error.reason, 240)
        }
        break
      }
      case 'request/header': {
        const header = data.header && typeof data.header === 'object' ? data.header : data
        const modelConfig = header?.config && typeof header.config === 'object' ? header.config : null
        if (modelConfig && typeof modelConfig.provider === 'string' && typeof modelConfig.model === 'string') {
          row.provider = modelConfig.provider
          row.model = modelConfig.model
        }
        break
      }
      default:
        break
    }
  }

  function handleSessionEvent(session, event) {
    if (!session || !event) return
    const backfill = backfillStates.get(session.id)
    if (backfill && backfill.active) {
      backfill.pending.push(event)
      return
    }
    const row = ensureSession(session.id, session)
    if (!row) return
    applySessionEvent(row, event)
  }

  function ensureBackfill(session) {
    const id = session?.id
    if (typeof id !== 'string' || !id) return
    if (backfillDone.has(id) || backfillStates.has(id)) return
    if (typeof session.readEvents !== 'function') {
      backfillDone.add(id)
      return
    }
    const state = { active: true, pending: [] }
    backfillStates.set(id, state)
    Promise.resolve()
      .then(() => session.readEvents())
      .then((events) => {
        const list = Array.isArray(events) ? events : []
        let maxSeq = -1
        for (const event of list) {
          if (typeof event?.seq === 'number' && event.seq > maxSeq) maxSeq = event.seq
        }
        const fresh = createSessionRow(session)
        fresh.id = id
        for (const event of list) applySessionEvent(fresh, event)
        for (const event of state.pending) {
          if (typeof event?.seq === 'number' && event.seq <= maxSeq) continue
          applySessionEvent(fresh, event)
        }
        sessions.set(id, fresh)
        pruneSessions(id)
        backfillDone.add(id)
        backfillStates.delete(id)
      })
      .catch((error) => {
        try {
          const row = ensureSession(id, session)
          if (row) {
            for (const event of state.pending) applySessionEvent(row, event)
          }
        } catch {
          // Ignore backfill failures.
        }
        backfillDone.add(id)
        backfillStates.delete(id)
        ctx.logger?.debug?.('dsh-perf: session backfill failed: %s', errorText(error))
      })
  }

  function scheduleProfile(delay) {
    if (!config.profileEnabled || disposed) return
    if (profileTimer) clearTimeout(profileTimer)
    profileTimer = setTimeout(() => {
      profileTimer = null
      void runProfileCapture()
    }, Math.max(0, delay))
    profileTimer.unref?.()
  }

  function waitForProfileWindow(windowMs) {
    return new Promise((resolve) => {
      if (profileRestartRequested) {
        resolve()
        return
      }
      profileStopResolve = resolve
      profileStopTimer = setTimeout(() => {
        profileStopTimer = null
        profileStopResolve = null
        resolve()
      }, windowMs)
    })
  }

  function wakeProfileWindow() {
    if (profileStopTimer) {
      clearTimeout(profileStopTimer)
      profileStopTimer = null
    }
    if (profileStopResolve) {
      const resolve = profileStopResolve
      profileStopResolve = null
      resolve()
    }
  }

  async function runProfileCapture() {
    if (disposed) return null
    if (profileState.status === 'sampling') return activeProfilePromise
    if (profileTimer) {
      clearTimeout(profileTimer)
      profileTimer = null
    }
    const startedAt = Date.now()
    profileState = { status: 'sampling', error: null, startedAt, windowMs: config.profileWindowMs }
    const capture = (async () => {
      let session = null
      try {
        session = new InspectorSession()
        session.connect()
        await postInspector(session, 'Profiler.enable')
        await postInspector(session, 'Profiler.setSamplingInterval', { interval: config.profileSamplingIntervalUs })
        await postInspector(session, 'Profiler.start')
        await waitForProfileWindow(config.profileWindowMs)
        if (disposed) {
          try { await postInspector(session, 'Profiler.stop') } catch { /* ignore */ }
          session.disconnect()
          session = null
          return null
        }
        const restart = profileRestartRequested
        profileRestartRequested = false
        const stopped = await postInspector(session, 'Profiler.stop')
        const endedAt = Date.now()
        try { await postInspector(session, 'Profiler.disable') } catch { /* ignore */ }
        session.disconnect()
        session = null
        if (restart) {
          profileState = { status: 'idle', error: null, startedAt: null, windowMs: config.profileWindowMs }
          return await runProfileCapture()
        }
        const inventory = collectInventory()
        const summary = buildCpuProfileSummary(stopped.profile, {
          installDir,
          profileBundles: [...inventory.bundles],
          knownDirs: inventory.knownDirs,
          samplingIntervalUs: config.profileSamplingIntervalUs,
          hotLimit: config.hotFunctions,
          packageLimit: 40,
          windowMs: endedAt - startedAt,
        })
        lastProfile = { sampledAt: endedAt, ...summary }
        profileHistory.push({
          sampledAt: endedAt,
          durationMs: summary.durationMs,
          activeMs: summary.activeMs,
          idleMs: summary.idleMs,
          overheadMs: summary.overheadMs,
          topPackages: summary.byPackage.slice(0, 5).map(item => ({
            name: item.name,
            category: item.category,
            ms: item.ms,
            percent: item.percent,
          })),
        })
        if (profileHistory.length > MAX_PROFILE_HISTORY) profileHistory = profileHistory.slice(-MAX_PROFILE_HISTORY)
        void flushPersisted()
        profileState = { status: 'ready', error: null, startedAt: null, windowMs: config.profileWindowMs }
        return lastProfile
      } catch (error) {
        try { session?.disconnect() } catch { /* ignore */ }
        profileState = {
          status: 'error',
          error: errorText(error),
          startedAt: null,
          windowMs: config.profileWindowMs,
        }
        return null
      } finally {
        if (config.profileEnabled && !disposed) scheduleProfile(config.profileIntervalMs)
      }
    })()
    activeProfilePromise = capture
    try {
      return await capture
    } finally {
      if (activeProfilePromise === capture) activeProfilePromise = null
    }
  }

  function requestProfile() {
    if (profileState.status === 'sampling') {
      if (activeProfilePromise) {
        profileRestartRequested = true
        wakeProfileWindow()
      } else {
        profileState = { status: 'idle', error: null, startedAt: null, windowMs: config.profileWindowMs }
        void runProfileCapture()
      }
      return { status: 'sampling', startedAt: Date.now(), windowMs: config.profileWindowMs }
    }
    void runProfileCapture()
    return { status: 'sampling', startedAt: Date.now(), windowMs: config.profileWindowMs }
  }

  async function captureProfileNow() {
    if (profileState.status === 'sampling') {
      if (activeProfilePromise) return await activeProfilePromise
      profileState = { status: 'idle', error: null, startedAt: null, windowMs: config.profileWindowMs }
    }
    return await runProfileCapture()
  }

  function addBrowserReport(raw) {
    const clean = sanitizeBrowserReport(raw)
    if (!clean) return false
    browsers.set(clean.clientId, clean)
    if (browsers.size > config.keepBrowsers) {
      const oldest = [...browsers.values()].sort((a, b) => a.receivedAt - b.receivedAt)
      for (const item of oldest.slice(0, browsers.size - config.keepBrowsers)) browsers.delete(item.clientId)
    }
    return true
  }

  function loadPersistedHistory() {
    if (!historyDomain) return
    try {
      const series = historyDomain.table('series').get('host')
      if (Array.isArray(series)) {
        const now = Date.now()
        const merged = new Map()
        for (const point of series) {
          if (point && typeof point.t === 'number' && Number.isFinite(point.t) && now - point.t <= HISTORY_RETENTION_MS) {
            merged.set(point.t, point)
          }
        }
        for (const point of longHistory) merged.set(point.t, point)
        longHistory = [...merged.values()].sort((a, b) => a.t - b.t)
      }
      const profiles = historyDomain.table('profiles').get('profiles')
      if (Array.isArray(profiles)) {
        const merged = new Map()
        for (const point of profiles) {
          if (point && typeof point.sampledAt === 'number') merged.set(point.sampledAt, point)
        }
        for (const point of profileHistory) merged.set(point.sampledAt, point)
        profileHistory = [...merged.values()]
          .sort((a, b) => a.sampledAt - b.sampledAt)
          .slice(-MAX_PROFILE_HISTORY)
      }
    } catch (error) {
      ctx.logger?.warn?.('dsh-perf: could not load history: %s', errorText(error))
    }
  }

  async function flushPersisted(force = false) {
    if (!historyDomain) return
    if (persistInFlight) {
      if (!force) return
      try { await persistInFlight } catch { /* ignore */ }
    }
    const now = Date.now()
    if (!force && now - lastPersistAt < 120000) return
    lastPersistAt = now
    const domain = historyDomain
    const series = longHistory
    const profiles = profileHistory
    const task = (async () => {
      try {
        await domain.table('series').put('host', series)
        await domain.table('profiles').put('profiles', profiles)
      } catch (error) {
        ctx.logger?.warn?.('dsh-perf: history persist failed: %s', errorText(error))
      }
    })()
    persistInFlight = task
    try {
      await task
    } finally {
      if (persistInFlight === task) persistInFlight = null
    }
  }

  function attachStorage(facility) {
    if (!facility || typeof facility.open !== 'function') return undefined
    let closed = false
    let handle = null
    const opening = (async () => {
      try {
        const opened = await facility.open(HISTORY_DOMAIN_SPEC)
        if (closed) {
          await opened.close().catch(() => {})
          return
        }
        handle = opened
        historyDomain = opened
        loadPersistedHistory()
      } catch (error) {
        ctx.logger?.warn?.('dsh-perf: history storage unavailable: %s', errorText(error))
      }
    })()
    return async () => {
      closed = true
      await opening
      await flushPersisted(true)
      if (handle) {
        const closing = handle
        handle = null
        historyDomain = null
        try { await closing.close() } catch { /* ignore */ }
      }
    }
  }

  function downsampleHistory(points, maxPoints = 240) {
    if (points.length <= maxPoints) return points
    const step = Math.max(1, Math.ceil(points.length / maxPoints))
    const sampled = []
    for (let index = 0; index < points.length; index += step) {
      const chunk = points.slice(index, index + step)
      const samples = chunk.reduce((sum, point) => sum + Math.max(1, point.samples || 1), 0)
      const weighted = (key) => chunk.reduce((sum, point) => sum + (Number(point[key]) || 0) * Math.max(1, point.samples || 1), 0) / samples
      const sum = (key) => chunk.reduce((total, point) => total + (Number(point[key]) || 0), 0)
      sampled.push({
        t: chunk[0].t,
        samples,
        cpuAvg: round(weighted('cpuAvg'), 2),
        cpuMax: Math.max(...chunk.map(point => Number(point.cpuMax) || 0)),
        rssAvg: Math.round(weighted('rssAvg')),
        rssMax: Math.max(...chunk.map(point => Number(point.rssMax) || 0)),
        lagP95Max: Math.max(...chunk.map(point => Number(point.lagP95Max) || 0)),
        eluAvg: round(weighted('eluAvg'), 2),
        gcMs: round(sum('gcMs'), 2),
        httpCalls: sum('httpCalls'),
        httpErrors: sum('httpErrors'),
        toolCalls: sum('toolCalls'),
        llmCalls: sum('llmCalls'),
      })
    }
    return sampled
  }

  function historySnapshot(range = '24h') {
    const useWeek = range === '7d'
    const rangeMs = useWeek ? HISTORY_RETENTION_MS : 24 * 60 * 60 * 1000
    const now = Date.now()
    const points = [...longHistory]
    if (currentBucket && currentBucket.samples > 0) points.push(summarizeHistoryBucket(currentBucket))
    const inRange = points
      .filter(point => point && typeof point.t === 'number' && point.t >= now - rangeMs)
      .sort((a, b) => a.t - b.t)
    const totalSamples = inRange.reduce((sum, point) => sum + Math.max(1, point.samples || 1), 0)
    const weighted = (key) => totalSamples
      ? inRange.reduce((sum, point) => sum + (Number(point[key]) || 0) * Math.max(1, point.samples || 1), 0) / totalSamples
      : 0
    const sum = (key) => inRange.reduce((total, point) => total + (Number(point[key]) || 0), 0)
    const summary = {
      buckets: inRange.length,
      samples: totalSamples,
      avgCpu: round(weighted('cpuAvg'), 2),
      peakCpu: inRange.length ? round(Math.max(...inRange.map(point => Number(point.cpuMax) || 0)), 2) : 0,
      avgRss: Math.round(weighted('rssAvg')),
      peakRss: inRange.length ? Math.max(...inRange.map(point => Number(point.rssMax) || 0)) : 0,
      avgElu: round(weighted('eluAvg'), 2),
      maxLagP95: inRange.length ? round(Math.max(...inRange.map(point => Number(point.lagP95Max) || 0)), 3) : 0,
      totalGcMs: round(sum('gcMs'), 2),
      totalHttpCalls: sum('httpCalls'),
      totalHttpErrors: sum('httpErrors'),
      totalToolCalls: sum('toolCalls'),
      totalLlmCalls: sum('llmCalls'),
      avgFsOps: round(weighted('fsOpsAvg'), 2),
      avgCtxSwitches: round(weighted('ctxSwitchesAvg'), 2),
    }
    return {
      ok: true,
      range: useWeek ? '7d' : '24h',
      generatedAt: now,
      points: downsampleHistory(inRange),
      summary,
    }
  }

  function hostView() {
    const memory = memorySnapshot()
    return {
      pid: process.pid,
      uptimeSec: round(process.uptime(), 1),
      nodeVersion: process.version,
      dshVersion,
      cores: typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length,
      cpuPercent: latestSample?.cpuPercent ?? 0,
      memory,
      eventLoop: latestSample?.eventLoop ?? { meanMs: 0, p95Ms: 0, maxMs: 0 },
      elu: latestSample?.elu ?? { activeMs: 0, idleMs: 0, utilization: 0 },
      gc: latestSample?.gc ?? { ...gc },
      loadAvg: os.loadavg().map(value => round(value, 2)),
      activeResources: latestSample?.activeResources
        ?? (typeof process.getActiveResourcesInfo === 'function' ? process.getActiveResourcesInfo().length : null),
      activeResourceTypes: latestSample?.activeResourceTypes ?? [],
      resourceUsage: latestSample?.resourceUsage ?? {
        maxRSSBytes: null,
        fsReadPerSec: 0,
        fsWritePerSec: 0,
        voluntaryContextSwitchesPerSec: 0,
        involuntaryContextSwitchesPerSec: 0,
        ipc: null,
      },
      heapSpaces: latestSample?.heapSpaces ?? [],
      heapStats: latestSample?.heapStats ?? null,
    }
  }

  function profileView() {
    return {
      status: profileState.status,
      error: profileState.error,
      startedAt: profileState.startedAt,
      windowMs: profileState.windowMs,
      intervalMs: config.profileIntervalMs,
      last: lastProfile,
      history: profileHistory,
    }
  }

  function pluginRows() {
    const inventory = collectInventory()
    const cpuByPackage = new Map()
    for (const item of lastProfile?.byPackage ?? []) cpuByPackage.set(item.name, item)
    const rows = inventory.rows.map((row) => {
      const cpu = cpuByPackage.get(row.name)
      return {
        name: row.name,
        version: row.version,
        state: row.state,
        active: row.active,
        entries: row.entries,
        activeEntries: row.activeEntries,
        category: row.category,
        packagePath: row.packagePath,
        mainBytes: row.mainBytes,
        clientBytes: row.clientBytes,
        cpuMs: cpu?.ms ?? 0,
        cpuPercent: cpu?.percent ?? 0,
        wallPercent: cpu?.wallPercent ?? 0,
      }
    })
    rows.sort((a, b) =>
      b.cpuMs - a.cpuMs
      || Number(b.active) - Number(a.active)
      || b.activeEntries - a.activeEntries
      || a.name.localeCompare(b.name))
    return rows.slice(0, config.maxPlugins)
  }

  function toolRows() {
    return [...tools.values()].map((row) => {
      const summary = summarizeDurations(row.samples)
      return {
        name: row.name,
        calls: row.calls,
        errors: row.errors,
        totalMs: round(row.totalMs, 2),
        avgMs: row.calls ? round(row.totalMs / row.calls, 2) : 0,
        p50Ms: round(summary.p50Ms, 2),
        p95Ms: round(summary.p95Ms, 2),
        maxMs: round(row.maxMs, 2),
        lastMs: row.lastMs,
      }
    }).sort((a, b) => b.totalMs - a.totalMs || b.calls - a.calls)
  }

  function modelRows() {
    return [...models.values()].map((row) => {
      const timing = summarizeDurations(row.samples)
      const ttft = summarizeDurations(row.ttftSamples)
      const promptTokens = row.inputTokens + row.cacheReadTokens + row.cacheWriteTokens
      return {
        provider: row.provider,
        model: row.model,
        calls: row.calls,
        errors: row.errors,
        aborted: row.aborted,
        totalMs: round(row.totalMs, 2),
        avgMs: row.calls ? round(row.totalMs / row.calls, 2) : 0,
        p50Ms: round(timing.p50Ms, 2),
        p95Ms: round(timing.p95Ms, 2),
        maxMs: round(timing.maxMs, 2),
        avgTtftMs: row.ttftCount ? round(row.ttftMs / row.ttftCount, 2) : null,
        p95TtftMs: row.ttftSamples.length ? round(ttft.p95Ms, 2) : null,
        reasoningMs: round(row.reasoningMs, 2),
        textMs: round(row.textMs, 2),
        toolArgMs: round(row.toolArgMs, 2),
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        cacheReadTokens: row.cacheReadTokens,
        cacheWriteTokens: row.cacheWriteTokens,
        totalTokens: row.totalTokens,
        cacheHitRate: promptTokens > 0 ? round((row.cacheReadTokens / promptTokens) * 100, 2) : null,
        tokensPerSec: row.totalMs > 0 ? round(row.outputTokens / (row.totalMs / 1000), 2) : null,
      }
    }).sort((a, b) => b.totalMs - a.totalMs || b.calls - a.calls)
  }

  function sessionRows() {
    const agents = serviceOf(ctx, 'agents')
    let liveAgents = []
    try {
      liveAgents = agents && typeof agents.list === 'function' ? agents.list() : []
    } catch {
      liveAgents = []
    }
    const live = new Map()
    for (const agent of liveAgents) {
      if (!agent?.session?.id) continue
      live.set(agent.session.id, agent)
      ensureBackfill(agent.session)
      const row = ensureSession(agent.session.id, agent.session)
      if (row) {
        row.running = agent.status === 'running'
        try {
          const selection = typeof agent.model?.current === 'function' ? agent.model.current() : null
          if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') {
            row.provider = selection.provider
            row.model = selection.model
          }
        } catch {
          // A disposed or still-initializing agent may not expose its model yet.
        }
      }
    }
    for (const row of sessions.values()) {
      if (!live.has(row.id)) row.running = false
    }
    return [...sessions.values()]
      .map((row) => {
        const turnTiming = summarizeDurations(row.turnSamples)
        const turnMs = round(row.turnMs, 2)
        const llmMs = round(row.llmMs, 2)
        const toolMs = round(row.toolMs, 2)
        const overheadMs = round(row.completedOverheadMs, 2)
        const toolBreakdown = [...row.tools.entries()]
          .map(([name, tool]) => ({
            name,
            calls: tool.calls,
            errors: tool.errors,
            totalMs: round(tool.totalMs, 2),
            avgMs: tool.calls ? round(tool.totalMs / tool.calls, 2) : 0,
            maxMs: round(tool.maxMs, 2),
          }))
          .sort((a, b) => b.totalMs - a.totalMs || b.calls - a.calls)
          .slice(0, 20)
        const modelBuckets = new Map()
        for (const item of row.models.values()) {
          const provider = item.provider === 'unknown' && row.provider ? row.provider : item.provider
          const model = item.model === 'unknown' && row.model ? row.model : item.model
          const key = `${provider}\u0000${model}`
          let bucket = modelBuckets.get(key)
          if (!bucket) {
            bucket = {
              provider,
              model,
              calls: 0,
              totalMs: 0,
              maxMs: 0,
              ttftMs: 0,
              ttftCount: 0,
              genMs: 0,
              reasoningMs: 0,
              textMs: 0,
              toolArgMs: 0,
              speedTokens: 0,
              speedMs: 0,
              inputTokens: 0,
              outputTokens: 0,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
              totalTokens: 0,
            }
            modelBuckets.set(key, bucket)
          }
          bucket.calls += item.calls
          bucket.totalMs += item.totalMs
          bucket.maxMs = Math.max(bucket.maxMs, item.maxMs)
          bucket.ttftMs += item.ttftMs
          bucket.ttftCount += item.ttftCount
          bucket.genMs += item.genMs
          bucket.reasoningMs += item.reasoningMs
          bucket.textMs += item.textMs
          bucket.toolArgMs += item.toolArgMs
          bucket.speedTokens += item.speedTokens
          bucket.speedMs += item.speedMs
          bucket.inputTokens += item.inputTokens
          bucket.outputTokens += item.outputTokens
          bucket.cacheReadTokens += item.cacheReadTokens
          bucket.cacheWriteTokens += item.cacheWriteTokens
          bucket.totalTokens += item.totalTokens
        }
        const modelBreakdown = [...modelBuckets.values()]
          .map((item) => {
            const promptTokens = item.inputTokens + item.cacheReadTokens + item.cacheWriteTokens
            return {
              provider: item.provider,
              model: item.model,
              calls: item.calls,
              totalMs: round(item.totalMs, 2),
              avgMs: item.calls ? round(item.totalMs / item.calls, 2) : 0,
              maxMs: round(item.maxMs, 2),
              ttftMs: round(item.ttftMs, 2),
              avgTtftMs: item.ttftCount ? round(item.ttftMs / item.ttftCount, 2) : null,
              genMs: round(item.genMs, 2),
              reasoningMs: round(item.reasoningMs, 2),
              textMs: round(item.textMs, 2),
              toolArgMs: round(item.toolArgMs, 2),
              tokensPerSec: item.speedMs > 0 ? round(item.speedTokens / (item.speedMs / 1000), 2) : null,
              inputTokens: item.inputTokens,
              outputTokens: item.outputTokens,
              cacheReadTokens: item.cacheReadTokens,
              cacheWriteTokens: item.cacheWriteTokens,
              totalTokens: item.totalTokens,
              cacheHitRate: promptTokens > 0 ? round((item.cacheReadTokens / promptTokens) * 100, 2) : null,
            }
          })
          .sort((a, b) => b.totalMs - a.totalMs || b.calls - a.calls)
          .slice(0, 10)
        const liveNow = Date.now()
        const liveRecord = [...row.turnRecords.values()]
          .sort((a, b) => (b.startTime || 0) - (a.startTime || 0))[0] ?? null
        let currentTurn = null
        if (liveRecord) {
          const liveLlmMs = liveRecord.llmMs
            + (Number.isFinite(liveRecord.openModelStart) ? Math.max(0, liveNow - liveRecord.openModelStart) : 0)
          const liveDurationMs = Math.max(0, liveNow - liveRecord.startTime)
          currentTurn = {
            turn: liveRecord.turn,
            startTime: liveRecord.startTime,
            endTime: null,
            durationMs: round(liveDurationMs, 2),
            overheadMs: round(Math.max(0, liveDurationMs - liveLlmMs - liveRecord.toolMs), 2),
            steps: liveRecord.steps,
            llmCalls: liveRecord.llmCalls,
            toolCalls: liveRecord.toolCalls,
            llmMs: round(liveLlmMs, 2),
            toolMs: round(liveRecord.toolMs, 2),
            ttftMs: round(liveRecord.ttftMs, 2),
            genMs: round(liveRecord.genMs, 2),
            reasoningMs: round(liveRecord.reasoningMs, 2),
            textMs: round(liveRecord.textMs, 2),
            toolArgMs: round(liveRecord.toolArgMs, 2),
            inputTokens: liveRecord.inputTokens,
            outputTokens: liveRecord.outputTokens,
            cacheReadTokens: liveRecord.cacheReadTokens,
            cacheWriteTokens: liveRecord.cacheWriteTokens,
            totalTokens: liveRecord.totalTokens,
            errors: liveRecord.errors,
            live: true,
          }
        }
        return {
        id: row.id,
        label: row.cwd ? basename(row.cwd) : row.id.slice(0, 8),
        cwd: row.cwd,
        origin: row.origin,
        running: row.running,
        provider: row.provider,
        model: row.model,
        turns: row.turns,
        steps: row.steps,
        attempts: row.attempts,
        turnMs,
        lastTurnMs: row.lastTurnMs,
        avgTurnMs: row.completedTurns ? round(row.turnMs / row.completedTurns, 2) : null,
        p95TurnMs: row.turnSamples.length ? round(turnTiming.p95Ms, 2) : null,
        llmCalls: row.llmCalls,
        llmMs,
        avgLlmMs: row.llmCalls ? round(row.llmMs / row.llmCalls, 2) : null,
        toolCalls: row.toolCalls,
        toolMs,
        avgToolMs: row.toolCalls ? round(row.toolMs / row.toolCalls, 2) : null,
        overheadMs,
        avgOverheadMs: row.completedTurns ? round(row.completedOverheadMs / row.completedTurns, 2) : null,
        completedLlmMs: round(row.completedLlmMs, 2),
        completedToolMs: round(row.completedToolMs, 2),
        completedOverheadMs: round(row.completedOverheadMs, 2),
        ttftMs: round(row.ttftMs, 2),
        ttftCount: row.ttftCount,
        avgTtftMs: row.ttftCount ? round(row.ttftMs / row.ttftCount, 2) : null,
        genMs: round(row.genMs, 2),
        genCount: row.genCount,
        avgGenMs: row.genCount ? round(row.genMs / row.genCount, 2) : null,
        reasoningMs: round(row.reasoningMs, 2),
        textMs: round(row.textMs, 2),
        toolArgMs: round(row.toolArgMs, 2),
        toolBusyMs: toolMs,
        idleMs: overheadMs,
        tokensPerSec: row.speedMs > 0 ? round(row.speedTokens / (row.speedMs / 1000), 2) : null,
        recentTurns: row.turnSamples.slice(-50),
        turnHistory: row.turnHistory.slice(-30).map(record => ({
          turn: record.turn,
          startTime: record.startTime,
          endTime: record.endTime,
          durationMs: record.durationMs === null ? null : round(record.durationMs, 2),
          overheadMs: record.overheadMs === null ? null : round(record.overheadMs, 2),
          ttftMs: round(record.ttftMs, 2),
          genMs: round(record.genMs, 2),
          reasoningMs: round(record.reasoningMs, 2),
          textMs: round(record.textMs, 2),
          toolArgMs: round(record.toolArgMs, 2),
          steps: record.steps,
          llmCalls: record.llmCalls,
          toolCalls: record.toolCalls,
          llmMs: round(record.llmMs, 2),
          toolMs: round(record.toolMs, 2),
          inputTokens: record.inputTokens,
          outputTokens: record.outputTokens,
          cacheReadTokens: record.cacheReadTokens,
          cacheWriteTokens: record.cacheWriteTokens,
          totalTokens: record.totalTokens,
          errors: record.errors,
        })),
        currentTurn,
        toolBreakdown,
        modelBreakdown,
        toolErrors: row.toolErrors,
        errors: row.errors,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        cacheReadTokens: row.cacheReadTokens,
        cacheWriteTokens: row.cacheWriteTokens,
        totalTokens: row.totalTokens,
        lastError: row.lastError,
        lastActivityAt: row.lastActivityAt,
        }
      })
      .sort((a, b) => Number(b.running) - Number(a.running) || b.lastActivityAt - a.lastActivityAt)
      .slice(0, config.maxSessions)
  }

  function browserRows() {
    return [...browsers.values()]
      .map(row => ({
        ...row,
        lastSeenAgoMs: Math.max(0, Date.now() - row.receivedAt),
      }))
      .sort((a, b) => b.receivedAt - a.receivedAt)
  }

  async function trackHttpRequest(request, response, next) {
    const started = performance.now()
    let threw = false
    try {
      return await next()
    } catch (error) {
      threw = true
      throw error
    } finally {
      try {
        const path = normalizeHttpPath(request?.url)
        if (path !== ROUTE) {
          const method = typeof request?.method === 'string' ? request.method : 'GET'
          const status = Number(response?.statusCode ?? 0)
          const duration = Math.max(0, performance.now() - started)
          const isError = threw || status === 0 || status >= 400
          const key = `${method} ${path}`
          let row = httpPaths.get(key)
          if (!row) {
            if (httpPaths.size >= MAX_HTTP_PATHS) {
              let oldestKey = null
              let oldestSeen = Infinity
              for (const [entryKey, entry] of httpPaths) {
                const seen = Number(entry.lastSeenAt) || 0
                if (seen < oldestSeen) {
                  oldestSeen = seen
                  oldestKey = entryKey
                }
              }
              if (oldestKey !== null) httpPaths.delete(oldestKey)
            }
            row = { method, path, calls: 0, errors: 0, totalMs: 0, maxMs: 0, samples: [], statuses: {}, lastSeenAt: 0 }
            httpPaths.set(key, row)
          }
          row.lastSeenAt = Date.now()
          row.calls += 1
          metricTotals.httpCalls += 1
          if (isError) metricTotals.httpErrors += 1
          if (isError) row.errors += 1
          row.totalMs += duration
          row.maxMs = Math.max(row.maxMs, duration)
          row.samples.push(round(duration, 3))
          if (row.samples.length > MAX_HTTP_SAMPLES) row.samples.splice(0, row.samples.length - MAX_HTTP_SAMPLES)
          if (status > 0) row.statuses[status] = (row.statuses[status] ?? 0) + 1
          httpTotals.total += 1
          if (isError) httpTotals.errors += 1
          httpTotals.totalMs += duration
          httpSamples.push(round(duration, 3))
          if (httpSamples.length > MAX_HTTP_SAMPLES) httpSamples.splice(0, httpSamples.length - MAX_HTTP_SAMPLES)
        }
      } catch {
        // Observability must never break HTTP handling.
      }
    }
  }

  function httpView() {
    const rows = [...httpPaths.values()].map((row) => {
      const summary = summarizeDurations(row.samples)
      return {
        method: row.method,
        path: row.path,
        calls: row.calls,
        errors: row.errors,
        totalMs: round(row.totalMs, 2),
        avgMs: row.calls ? round(row.totalMs / row.calls, 2) : 0,
        p50Ms: round(summary.p50Ms, 2),
        p95Ms: round(summary.p95Ms, 2),
        maxMs: round(row.maxMs, 2),
        statuses: row.statuses,
      }
    }).sort((a, b) => b.totalMs - a.totalMs || b.calls - a.calls)
    const summary = summarizeDurations(httpSamples)
    const elapsedSec = Math.max(0, (Date.now() - metricStartedAt) / 1000)
    const statusClasses = {}
    for (const row of rows) {
      for (const [status, count] of Object.entries(row.statuses)) {
        const key = `${status[0]}xx`
        statusClasses[key] = (statusClasses[key] ?? 0) + count
      }
    }
    return {
      total: httpTotals.total,
      errors: httpTotals.errors,
      totalMs: round(httpTotals.totalMs, 2),
      avgMs: httpTotals.total > 0 ? round(httpTotals.totalMs / httpTotals.total, 2) : 0,
      p50Ms: round(summary.p50Ms, 2),
      p95Ms: round(summary.p95Ms, 2),
      maxMs: round(summary.maxMs, 2),
      requestsPerSec: elapsedSec > 0 ? round(httpTotals.total / elapsedSec, 2) : 0,
      statusClasses,
      topPaths: rows.slice(0, 20),
    }
  }

  function snapshot() {
    const toolsList = toolRows()
    const modelsList = modelRows()
    const sessionsList = sessionRows()
    const pluginsList = pluginRows()
    const browsersList = browserRows()
    const http = httpView()
    return {
      ok: true,
      generatedAt: Date.now(),
      since: metricStartedAt,
      host: hostView(),
      history,
      profile: profileView(),
      plugins: pluginsList,
      tools: toolsList,
      models: modelsList,
      sessions: sessionsList,
      browsers: browsersList,
      http,
      totals: {
        pluginActive: pluginsList.filter(item => item.active).length,
        pluginTotal: pluginsList.length,
        toolCalls: toolsList.reduce((sum, item) => sum + item.calls, 0),
        toolErrors: toolsList.reduce((sum, item) => sum + item.errors, 0),
        llmCalls: modelsList.reduce((sum, item) => sum + item.calls, 0),
        llmErrors: modelsList.reduce((sum, item) => sum + item.errors, 0),
        sessions: sessionsList.length,
        runningSessions: sessionsList.filter(item => item.running).length,
        httpRequests: http.total,
        httpErrors: http.errors,
      },
    }
  }

  function start() {
    try {
      delayMonitor = monitorEventLoopDelay({ resolution: EVENT_LOOP_RESOLUTION_MS })
      delayMonitor.enable()
    } catch {
      delayMonitor = null
    }
    trackGc()
    sampleHost()
    try {
      const agents = serviceOf(ctx, 'agents')
      const liveAgents = agents && typeof agents.list === 'function' ? agents.list() : []
      for (const agent of liveAgents) {
        if (agent?.session) ensureBackfill(agent.session)
      }
    } catch {
      // Existing sessions may not be enumerable yet; sessionRows retries on demand.
    }
    samplingTimer = setInterval(sampleHost, config.sampleIntervalMs)
    samplingTimer.unref?.()
    if (config.profileEnabled) scheduleProfile(1500)
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    if (samplingTimer) {
      clearInterval(samplingTimer)
      samplingTimer = null
    }
    if (profileTimer) {
      clearTimeout(profileTimer)
      profileTimer = null
    }
    wakeProfileWindow()
    profileRestartRequested = false
    try { gcObserver?.disconnect() } catch { /* ignore */ }
    gcObserver = null
    try { delayMonitor?.disable() } catch { /* ignore */ }
    delayMonitor = null
    if (activeProfilePromise) {
      try { await activeProfilePromise } catch { /* ignore */ }
    }
    await flushPersisted(true)
  }

  return {
    start,
    dispose,
    snapshot,
    requestProfile,
    captureProfileNow,
    addBrowserReport,
    attachStorage,
    historySnapshot,
    onHttpRequest: trackHttpRequest,
    onSessionEvent: handleSessionEvent,
    onAgentError: (payload) => {
      try {
        const agent = payload?.agent
        const session = agent?.session
        if (!session) return
        const row = ensureSession(session.id, session)
        if (!row) return
        row.errors += 1
        row.lastError = errorMessage(payload?.error)
        row.lastActivityAt = Date.now()
      } catch {
        // Ignore observability failures.
      }
    },
    onToolExecution: async (exec, next) => {
      const started = performance.now()
      let isError = false
      try {
        const result = await next()
        isError = Boolean(result?.isError)
        return result
      } catch (error) {
        isError = true
        throw error
      } finally {
        recordTool(typeof exec?.name === 'string' ? exec.name : '(unknown)', performance.now() - started, isError)
      }
    },
    onLlmStream: (options, next) => {
      const started = performance.now()
      const provider = typeof options?.provider === 'string' ? options.provider : '(unknown)'
      const model = typeof options?.model === 'string' ? options.model : '(unknown)'
      let firstChunkAt = null
      let usage = null
      let failed = false
      let aborted = false
      const phaseMs = { reasoning: 0, text: 0, toolarg: 0 }
      let phaseKind = null
      let phaseStart = null
      const closePhase = (at) => {
        if (phaseKind !== null && phaseStart !== null && at > phaseStart) {
          phaseMs[phaseKind] += at - phaseStart
        }
        phaseKind = null
        phaseStart = null
      }
      const blockKind = (blockType) => {
        if (blockType === 'reasoning') return 'reasoning'
        if (blockType === 'text') return 'text'
        if (blockType === 'tool-call') return 'toolarg'
        return null
      }
      const isTokenChunk = (chunk) => {
        if (!chunk || typeof chunk !== 'object') return false
        if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
          return typeof chunk.text === 'string' && chunk.text !== ''
        }
        if (chunk.type === 'tool-call-delta') {
          return (typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '') || chunk.name !== undefined
        }
        return false
      }
      let inner
      try {
        inner = next()
      } catch (error) {
        recordModel({ provider, model, durationMs: performance.now() - started, ttftMs: null, usage: null, error: true })
        throw error
      }
      async function* wrapped() {
        try {
          for await (const chunk of inner) {
            const at = performance.now()
            if (chunk?.type === 'block-start') {
              closePhase(at)
              phaseKind = blockKind(chunk.blockType)
              phaseStart = at
            } else if (firstChunkAt === null && isTokenChunk(chunk)) {
              firstChunkAt = at
            }
            if (chunk?.type === 'usage') usage = chunk.usage
            if (chunk?.type === 'finish') {
              if (chunk.reason?.kind === 'error') failed = true
              if (chunk.reason?.kind === 'aborted') aborted = true
            }
            yield chunk
          }
        } catch (error) {
          failed = true
          throw error
        } finally {
          const ended = performance.now()
          closePhase(ended)
          recordModel({
            provider,
            model,
            durationMs: ended - started,
            ttftMs: firstChunkAt === null ? null : firstChunkAt - started,
            usage,
            error: failed,
            aborted,
            phases: phaseMs,
          })
        }
      }
      return wrapped()
    },
  }
}

// ── model-facing tool ──

function compactOverview(snap) {
  return {
    generatedAt: snap.generatedAt,
    since: snap.since,
    host: snap.host,
    totals: snap.totals,
    profile: {
      status: snap.profile.status,
      error: snap.profile.error,
      history: (snap.profile.history ?? []).slice(-5),
      last: snap.profile.last ? {
        sampledAt: snap.profile.last.sampledAt,
        durationMs: snap.profile.last.durationMs,
        activeMs: snap.profile.last.activeMs,
        idleMs: snap.profile.last.idleMs,
        topPackages: snap.profile.last.byPackage.slice(0, 10),
        hotFunctions: snap.profile.last.hotFunctions.slice(0, 5),
      } : null,
    },
  }
}

function createTool(store) {
  return {
    name: 'perf_manage',
    description:
      'Inspect live DeepSeek Harness performance and attribute it to installed plugins. '
      + 'Use action "report" for Host CPU/memory/event-loop metrics, CPU profile shares by package, tool and model latency, active sessions, and browser long tasks; '
      + 'optional section narrows the result to overview, plugins, tools, models, sessions, http, history, browser or all. '
      + 'Use action "profile" to run one fresh V8 CPU sample window and return its package attribution.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['report', 'profile'],
          description: 'Operation to perform.',
        },
        section: {
          type: 'string',
          enum: ['overview', 'plugins', 'tools', 'models', 'sessions', 'http', 'history', 'browser', 'all'],
          description: 'Result section for action "report" (default overview).',
        },
        range: {
          type: 'string',
          enum: ['24h', '7d'],
          description: 'History range for section "history" (default 24h).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {},
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args) {
      const input = args && typeof args === 'object' ? args : {}
      const action = String(input.action ?? '')
      if (action === 'profile') {
        const profile = await store.captureProfileNow()
        if (!profile) {
          const snap = store.snapshot()
          return { ok: false, error: snap.profile.error ?? 'CPU profile capture failed', profile: snap.profile }
        }
        return {
          ok: true,
          sampledAt: profile.sampledAt,
          durationMs: profile.durationMs,
          activeMs: profile.activeMs,
          idleMs: profile.idleMs,
          byPackage: profile.byPackage.slice(0, 20),
          hotFunctions: profile.hotFunctions.slice(0, 10),
        }
      }
      if (action === 'report') {
        const snap = store.snapshot()
        const section = typeof input.section === 'string' ? input.section : 'overview'
        if (section === 'plugins') {
          return { generatedAt: snap.generatedAt, profile: snap.profile.last ? { sampledAt: snap.profile.last.sampledAt } : null, plugins: snap.plugins }
        }
        if (section === 'tools') return { generatedAt: snap.generatedAt, tools: snap.tools }
        if (section === 'models') return { generatedAt: snap.generatedAt, models: snap.models }
        if (section === 'sessions') return { generatedAt: snap.generatedAt, sessions: snap.sessions }
        if (section === 'http') return { generatedAt: snap.generatedAt, http: snap.http }
        if (section === 'history') return store.historySnapshot(input.range === '7d' ? '7d' : '24h')
        if (section === 'browser') return { generatedAt: snap.generatedAt, browsers: snap.browsers }
        if (section === 'all') return snap
        return compactOverview(snap)
      }
      throw new Error(`unknown action: ${action} (expected report or profile)`)
    },
  }
}

// ── Cordis plugin ──

export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const store = createPerfStore(ctx, config)

  ctx.inject(['storageDomain'], (scope) => {
    scope.effect(() => store.attachStorage(scope.storageDomain), 'dsh-perf: history storage')
  })

  ctx.effect(() => {
    store.start()
    return () => store.dispose()
  }, 'dsh-perf: samplers')

  ctx.on('tools/execute', (exec, next) => store.onToolExecution(exec, next))
  ctx.on('llm/stream', (options, next) => store.onLlmStream(options, next))
  ctx.on('webserver/request', (request, response, next) => store.onHttpRequest(request, response, next))
  ctx.on('session/event', (session, event) => {
    try {
      store.onSessionEvent(session, event)
    } catch (error) {
      ctx.logger?.debug?.('dsh-perf: session metric failed: %s', errorText(error))
    }
  })
  ctx.on('agent/error', (payload) => store.onAgentError(payload))

  ctx.inject(['connection'], (scope) => {
    scope.effect(() => scope.connection.fetch.register({
      path: ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          if (request.method === 'GET') {
            const url = new URL(request.url, 'http://localhost')
            if (url.searchParams.get('part') === 'history') {
              return jsonResponse(store.historySnapshot(url.searchParams.get('range') === '7d' ? '7d' : '24h'))
            }
            return jsonResponse(store.snapshot())
          }
          const body = await readJsonBody(request)
          const op = String(body.op ?? '')
          if (op === 'browserReport') {
            const accepted = store.addBrowserReport(body.report)
            return jsonResponse(accepted ? { ok: true } : { ok: false, error: 'invalid browser report' }, accepted ? 200 : 400)
          }
          if (op === 'profile') {
            const status = store.requestProfile()
            return jsonResponse({ ok: true, status })
          }
          return jsonResponse({ ok: false, error: `unknown op: ${op}` }, 400)
        } catch (error) {
          return jsonResponse({ ok: false, error: errorText(error) }, 400)
        }
      },
    }), 'dsh-perf: api route')
  })

  ctx.inject(['tools'], (scope) => {
    scope.effect(() => scope.tools.register(createTool(store)), 'dsh-perf: perf_manage tool')
  })
}
