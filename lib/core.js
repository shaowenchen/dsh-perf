/**
 * Pure performance-analysis helpers shared by the Host plugin and tests.
 *
 * Nothing in this module touches Cordis or the process: it only normalizes
 * configuration, summarizes durations, and attributes a V8 CPU profile to
 * packages/plugins.
 */

/** Default sampler configuration; all fields can be overridden in the patch row. */
export const DEFAULT_CONFIG = Object.freeze({
  sampleIntervalMs: 2000,
  historyPoints: 120,
  profileEnabled: true,
  profileIntervalMs: 30000,
  profileWindowMs: 5000,
  profileSamplingIntervalUs: 5000,
  historyBucketMs: 300000,
})

function boundedInt(value, fallback, min, max) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

/** Normalize a plugin patch `config` object into validated bounds. */
export function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const profileWindowMs = boundedInt(input.profileWindowMs, DEFAULT_CONFIG.profileWindowMs, 1000, 60000)
  const profileIntervalMs = boundedInt(input.profileIntervalMs, DEFAULT_CONFIG.profileIntervalMs, Math.max(3000, profileWindowMs + 1000), 600000)
  return {
    sampleIntervalMs: boundedInt(input.sampleIntervalMs, DEFAULT_CONFIG.sampleIntervalMs, 500, 60000),
    historyPoints: boundedInt(input.historyPoints, DEFAULT_CONFIG.historyPoints, 20, 600),
    profileEnabled: input.profileEnabled === undefined ? DEFAULT_CONFIG.profileEnabled : Boolean(input.profileEnabled),
    profileIntervalMs,
    profileWindowMs,
    profileSamplingIntervalUs: boundedInt(input.profileSamplingIntervalUs, DEFAULT_CONFIG.profileSamplingIntervalUs, 100, 10000),
    historyBucketMs: boundedInt(input.historyBucketMs, DEFAULT_CONFIG.historyBucketMs, 1000, 3600000),
    hotFunctions: boundedInt(input.hotFunctions, 15, 3, 50),
    maxPlugins: boundedInt(input.maxPlugins, 300, 5, 500),
    maxSessions: boundedInt(input.maxSessions, 50, 5, 500),
    keepBrowsers: boundedInt(input.keepBrowsers, 8, 1, 50),
  }
}

/** Linear-interpolated quantile over an ascending numeric array. */
export function quantile(sorted, q) {
  if (!Array.isArray(sorted) || sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0]
  const clamped = Math.min(1, Math.max(0, q))
  const position = (sorted.length - 1) * clamped
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  if (lower === upper) return sorted[lower]
  const weight = position - lower
  return sorted[lower] * (1 - weight) + sorted[upper] * weight
}

/** Compute p50/p95/max for an unsorted array of millisecond values. */
export function summarizeDurations(values) {
  if (!Array.isArray(values) || values.length === 0) return { p50Ms: 0, p95Ms: 0, maxMs: 0 }
  const sorted = values.filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b)
  if (sorted.length === 0) return { p50Ms: 0, p95Ms: 0, maxMs: 0 }
  return {
    p50Ms: quantile(sorted, 0.5),
    p95Ms: quantile(sorted, 0.95),
    maxMs: sorted[sorted.length - 1],
  }
}

function isTokenDeltaChunk(chunk) {
  if (!chunk || typeof chunk !== 'object') return false
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
    return typeof chunk.text === 'string' && chunk.text !== ''
  }
  if (chunk.type === 'tool-call-delta') {
    return (typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '') || chunk.name !== undefined
  }
  return false
}

function blockSpanKind(blockType) {
  if (blockType === 'reasoning') return 'reasoning'
  if (blockType === 'text') return 'text'
  if (blockType === 'tool-call') return 'toolarg'
  return undefined
}

function packedFirstToken(record) {
  const time0 = record?.time0
  if (typeof time0 !== 'number' || !Number.isFinite(time0)) return undefined
  if (record.type === 'tool-call-chunks' && record.name !== undefined) return time0
  const members = record.type === 'tool-call-chunks' ? record.args : record.texts
  if (!Array.isArray(members)) return undefined
  const deltas = Array.isArray(record.dt) ? record.dt : []
  let time = time0
  for (let index = 0; index < members.length; index += 1) {
    if (index > 0) {
      const delta = deltas[index - 1]
      if (typeof delta !== 'number' || !Number.isFinite(delta)) return undefined
      time += delta
    }
    if (typeof members[index] === 'string' && members[index] !== '') return time
  }
  return undefined
}

/**
 * Extract first-token time and block timing spans from a durable assistant
 * stream record, following the same block-start boundaries dsh-context uses.
 *
 * @param {readonly object[]} stream AssistantStreamRecord array.
 * @param {number} endTime Settlement/message timestamp.
 * @returns {{firstToken?: number, spans: Array<{kind: 'reasoning'|'text'|'toolarg', start: number, end: number}>}}
 */
export function assistantStreamTiming(stream, endTime) {
  const spans = []
  let firstToken
  let openKind
  let openStart = 0
  const close = (time) => {
    if (openKind !== undefined && time > openStart) {
      spans.push({ kind: openKind, start: openStart, end: time })
    }
  }
  if (Array.isArray(stream)) {
    for (const record of stream) {
      if (!record || typeof record !== 'object') continue
      if (record.type === 'chunk') {
        const chunk = record.chunk && typeof record.chunk === 'object' ? record.chunk : null
        const time = record.time
        if (!Number.isFinite(time)) continue
        if (chunk?.type === 'block-start') {
          close(time)
          openKind = blockSpanKind(chunk.blockType)
          openStart = time
        } else if (firstToken === undefined && isTokenDeltaChunk(chunk)) {
          firstToken = time
        }
      } else if (firstToken === undefined) {
        firstToken = packedFirstToken(record)
      }
    }
  }
  if (Number.isFinite(endTime)) close(endTime)
  return firstToken === undefined ? { spans } : { firstToken, spans }
}

function slash(path) {
  return String(path ?? '').replace(/\\/g, '/')
}

function isUnder(path, dir) {
  if (!dir) return false
  const p = slash(path)
  const d = slash(dir).replace(/\/+$/, '')
  return p === d || p.startsWith(`${d}/`)
}

/**
 * Return the last `node_modules/<package>` segment of a path, or null.
 * The last segment is the actual package that owns the file, even when a
 * plugin has its own nested dependencies.
 */
export function parseNodeModulesPackage(path) {
  const text = slash(path)
  const re = /\/node_modules\/((?:@[^/]+\/)?[^/]+)(?=\/|$)/g
  let match
  let name = null
  while ((match = re.exec(text)) !== null) name = match[1]
  return name
}

/**
 * Build a classifier for CPU profile frames.
 *
 * @param {object} input
 * @param {string|null} input.installDir DSH installation root.
 * @param {Set<string>|string[]} input.profileBundles Top-level profile bundle package names.
 * @param {Array<{dir:string,name:string,category:string}>} input.knownDirs Packages resolved from the loader.
 */
export function createFrameClassifier({ installDir, profileBundles, knownDirs }) {
  const bundles = profileBundles instanceof Set ? profileBundles : new Set(profileBundles ?? [])
  const specifiers = (knownDirs ?? [])
    .filter(item => item && item.dir)
    .map(item => ({ dir: slash(item.dir).replace(/\/+$/, ''), name: item.name, category: item.category }))
    .sort((a, b) => b.dir.length - a.dir.length)

  return function classify(url) {
    if (!url || typeof url !== 'string') {
      return { package: '(native)', category: 'runtime' }
    }
    if (url.startsWith('node:')) return { package: 'node', category: 'runtime' }
    if (url.startsWith('v8:')) return { package: 'v8', category: 'runtime' }
    if (url.startsWith('webpack:') || url.startsWith('webpack-internal:')) {
      return { package: '(bundled)', category: 'other' }
    }

    let path = url
    if (url.startsWith('file:')) {
      try {
        path = decodeURIComponent(new URL(url).pathname)
      } catch {
        path = url
      }
    }
    const normalized = slash(path)
    const packageName = parseNodeModulesPackage(normalized)
    if (packageName) {
      if (installDir && isUnder(normalized, installDir)) {
        return { package: packageName, category: 'core' }
      }
      if (bundles.has(packageName)) return { package: packageName, category: 'plugin' }
      return { package: packageName, category: 'dependency' }
    }

    const known = specifiers.find(item => isUnder(normalized, item.dir))
    if (known) return { package: known.name, category: known.category }

    if (installDir && isUnder(normalized, installDir)) {
      return { package: '@deepseek-ai/dsh', category: 'core' }
    }
    return { package: '(other)', category: 'other' }
  }
}

function addTo(map, key, value) {
  map.set(key, (map.get(key) ?? 0) + value)
}

/**
 * Turn a raw V8 `Profiler.stop` CPU profile into a bounded, attributable
 * summary: package wall-time shares, top self-time functions, and idle time.
 *
 * @param {object} cpuProfile V8 CPU profile (`nodes`, `samples`, `timeDeltas`).
 * @param {object} options
 * @param {string|null} [options.installDir]
 * @param {Set<string>|string[]} [options.profileBundles]
 * @param {Array<{dir:string,name:string,category:string}>} [options.knownDirs]
 * @param {number} [options.samplingIntervalUs]
 * @param {number} [options.hotLimit]
 * @param {number} [options.packageLimit]
 * @param {number} [options.windowMs]
 */
export function buildCpuProfileSummary(cpuProfile, options = {}) {
  const nodes = Array.isArray(cpuProfile?.nodes) ? cpuProfile.nodes : []
  const samples = Array.isArray(cpuProfile?.samples) ? cpuProfile.samples : []
  const deltas = Array.isArray(cpuProfile?.timeDeltas) ? cpuProfile.timeDeltas : []
  const samplingIntervalUs = Number.isFinite(options.samplingIntervalUs) && options.samplingIntervalUs > 0
    ? options.samplingIntervalUs
    : 1000
  const classify = createFrameClassifier(options)
  const byId = new Map(nodes.map(node => [node.id, node]))
  const packageTimes = new Map()
  const functionTimes = new Map()
  let totalUs = 0
  let idleUs = 0
  let inspectorUs = 0

  for (let index = 0; index < samples.length; index += 1) {
    const node = byId.get(samples[index])
    if (!node) continue
    const delta = Number.isFinite(deltas[index]) ? Math.max(0, deltas[index]) : samplingIntervalUs
    totalUs += delta
    const frame = node.callFrame ?? {}
    const functionName = typeof frame.functionName === 'string' && frame.functionName ? frame.functionName : '(anonymous)'
    if (functionName === '(idle)') {
      idleUs += delta
      continue
    }
    // `Profiler.stop`/`post` runs inside the measured window. Count its CPU as
    // measurement overhead instead of attributing it to a plugin or to Node.
    if (typeof frame.url === 'string' && frame.url.startsWith('node:inspector')) {
      inspectorUs += delta
      continue
    }
    const classified = classify(frame.url)
    const packageKey = `${classified.package}\u0000${classified.category}`
    addTo(packageTimes, packageKey, delta)
    const key = `${classified.package}\u0000${functionName}\u0000${frame.url ?? ''}\u0000${frame.lineNumber ?? -1}`
    addTo(functionTimes, key, delta)
  }

  const activeUs = Math.max(0, totalUs - idleUs - inspectorUs)
  const toMs = micros => Math.round((micros / 1000) * 100) / 100
  const packageRows = [...packageTimes.entries()]
    .map(([key, micros]) => {
      const [packageName, category] = key.split('\u0000')
      return ({
      name: packageName,
      category,
      ms: toMs(micros),
      percent: activeUs > 0 ? Math.round((micros / activeUs) * 10000) / 100 : 0,
      wallPercent: totalUs > 0 ? Math.round((micros / totalUs) * 10000) / 100 : 0,
      })
    })
    .sort((a, b) => b.ms - a.ms)
  const packageLimit = Number.isInteger(options.packageLimit) ? options.packageLimit : 40
  const functionLimit = Number.isInteger(options.hotLimit) ? options.hotLimit : 15
  const hotFunctions = [...functionTimes.entries()]
    .map(([key, micros]) => {
      const [packageName, functionName, url, line] = key.split('\u0000')
      return {
        package: packageName,
        function: functionName,
        file: url ? slash(url).split('/').pop() || url : '',
        line: Number(line) + 1,
        ms: toMs(micros),
        percent: activeUs > 0 ? Math.round((micros / activeUs) * 10000) / 100 : 0,
      }
    })
    .sort((a, b) => b.ms - a.ms)
    .slice(0, functionLimit)

  const profileDurationMs = Array.isArray(cpuProfile?.nodes)
    && Number.isFinite(cpuProfile?.endTime) && Number.isFinite(cpuProfile?.startTime)
    ? (cpuProfile.endTime - cpuProfile.startTime) / 1000
    : null

  return {
    durationMs: Math.round((Number.isFinite(options.windowMs) ? options.windowMs : profileDurationMs ?? 0) * 100) / 100,
    totalMs: toMs(totalUs),
    activeMs: toMs(activeUs),
    idleMs: toMs(idleUs),
    overheadMs: toMs(inspectorUs),
    byPackage: packageRows.slice(0, packageLimit),
    hotFunctions,
  }
}
