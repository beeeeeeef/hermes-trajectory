const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const pluginPath = path.join(__dirname, '..', 'desktop', 'plugin.js')
const source = fs.readFileSync(pluginPath, 'utf8')

function atom(value) {
  return { value, get() { return this.value }, set(next) { this.value = next } }
}

function load(requests, options = {}) {
  const calls = []
  const disposers = []
  const created = []
  const listeners = new Map()
  const frames = new Map()
  let frameId = 0
  const sandbox = {
    atom,
    host: {
      state: options.hostState ?? {
        focusedSessionId: atom('runtime-1'),
        focusedSessionProfile: atom('tech'),
        focusedStoredSessionId: atom('stored-1')
      },
      request: async (method, params) => {
        calls.push({ method, params })
        const handler = requests[method]
        if (handler === undefined) throw new Error(`unexpected ${method}`)
        return await handler(params)
      },
      ...(options.host ?? {})
    },
    useValue: value => (typeof value?.get === 'function' ? value.get() : value),
    useState: initial => [initial, () => {}],
    useRef: initial => ({ current: initial }),
    useEffect: () => {},
    useLayoutEffect: () => {},
    requestAnimationFrame: callback => {
      frameId += 1
      frames.set(frameId, callback)
      return frameId
    },
    cancelAnimationFrame: id => { frames.delete(id) },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
    ...(options.usePluginI18n ? { usePluginI18n: options.usePluginI18n } : {}),
    console,
    Date,
    Map,
    Set,
    Number,
    String,
    Math,
    JSON,
    Array,
    Object,
    Promise,
    Error
  }
  const executable = source
    .replace(/^import .*$/gm, '')
    .replace('export default {', 'globalThis.plugin = {')
  vm.createContext(sandbox)
  vm.runInContext(executable, sandbox, { filename: pluginPath })
  const ctx = {
    register: item => { created.push(item); return () => {} },
    onEvent: (type, listener) => {
      const list = listeners.get(type) ?? []
      list.push(listener)
      listeners.set(type, list)
      const dispose = () => {}
      disposers.push(dispose)
      return dispose
    },
    onDispose: () => () => {},
    ...(options.ctx ?? {})
  }
  sandbox.plugin.register(ctx)
  const flushFrames = () => {
    const pending = [...frames.values()]
    frames.clear()
    pending.forEach(callback => callback(Date.now()))
  }
  return { sandbox, calls, created, listeners, frames, flushFrames }
}

const history = {
  count: 4,
  messages: [
    { role: 'user', row_id: 41, timestamp: 1793525291.5, text: 'hello' },
    { role: 'assistant', row_id: 42, timestamp: 1793525298.4, text: 'hi there' },
    { role: 'tool', tool_call_id: 'call_00_A', name: 'terminal', timestamp: 1793525300.1, args: { command: 'pwd' } },
    { role: 'assistant', row_id: 43, timestamp: 1793525305.9, text: 'done' }
  ]
}

;(async () => {
  const historyRows = [...history.messages]
  const { sandbox, calls, created, listeners } = load({
    'session.history': async () => ({ count: historyRows.length, messages: historyRows })
  })

  assert.equal(sandbox.plugin.id, 'hermes-trajectory')
  assert.equal(created.length, 1)

  await sandbox.loadTrajectory('runtime-1', 'tech')
  assert.equal(calls[0].method, 'session.history')
  assert.equal(calls[0].params.session_id, 'runtime-1')

  const state = sandbox.snapshotEntries()
  assert.equal(state.length, 4)
  assert.equal(state[0].kind, 'user')
  assert.equal(state[0].key, 'row:41')
  assert.equal(state[2].kind, 'tool')
  assert.equal(state[2].key, 'tool:call_00_A')
  assert.equal(state[2].result, '')
  assert.match(sandbox.statusTextOf(state[2]), /Historical output not available/)
  assert.equal(sandbox.sourceBadge(state[2]), 'args only')
  assert.ok(state[2].args.includes('pwd'), 'historical arguments stay visible while collapsed')
  const reasoningOnly = sandbox.fromHistoryRow({ role: 'assistant', row_id: 77, text: '', reasoning: 'working through the problem' }, 0)
  assert.match(sandbox.statusTextOf(reasoningOnly), /working through the problem/, 'reasoning-only assistant rows need a visible explanation')
  assert.match(sandbox.previewOf(reasoningOnly), /^Thinking: /, 'a collapsed reasoning row must not look like assistant output')
  const assistantDetail = sandbox.detailSectionsOf(sandbox.fromHistoryRow({ role: 'assistant', row_id: 78, text: 'answer' }, 0))
  assert.equal(assistantDetail[0].label, 'Response')
  const historicalOutput = sandbox.fromHistoryRow({ role: 'tool', tool_call_id: 'write-1', name: 'write_file', content: 'saved' }, 0)
  assert.equal(sandbox.statusTextOf(historicalOutput), 'saved', 'use historical tool content when Hermes actually supplies it')
  const notice = sandbox.fromHistoryRow({
    role: 'user',
    row_id: 80,
    text: "You've reached the maximum number of tool-calling iterations allowed. Please provide a final response."
  }, 0)
  assert.equal(notice.kind, 'context')
  assert.equal(notice.notice, true)
  assert.equal(sandbox.entryLabel(notice), 'system')
  const human = sandbox.fromHistoryRow({ role: 'user', row_id: 81, text: 'normal question' }, 0)
  assert.equal(human.kind, 'user')
  assert.equal(human.notice, false)

  const baseline = sandbox.snapshotEntries().length
  sandbox.applyMessageStart({ session_id: 'runtime-1', profile: 'other-profile' })
  assert.notEqual(sandbox.snapshotActivity(), 'generating', 'another profile must not drive this pane')
  sandbox.applyToolStart({
    session_id: 'runtime-1',
    profile: 'other-profile',
    payload: { tool_id: 'call_other_profile', name: 'terminal', args: { command: 'secret' } }
  })
  sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'other-profile',
    payload: { tool_id: 'call_other_profile', name: 'terminal', duration_s: 0.1, result: 'hidden' }
  })
  assert.equal(sandbox.snapshotEntries().length, baseline, 'a same-id event from another profile must not enter this pane')

  const failed = await sandbox.loadTrajectory('runtime-1', 'tech', { request: async () => { throw new Error('down') } })
  assert.equal(failed, false)

  await sandbox.loadTrajectory('runtime-1', 'tech')
  const before = sandbox.snapshotEntries()
  assert.equal(before.length, 4)
  sandbox.applyToolStart({
    session_id: 'runtime-1',
    payload: { tool_id: 'call_00_A', name: 'terminal', args: { command: 'ls' } }
  })
  sandbox.applyToolComplete({
    session_id: 'runtime-1',
    payload: { tool_id: 'call_00_A', name: 'terminal', duration_s: 3.9649, result: 'file-a\nfile-b' }
  })
  const merged = sandbox.snapshotEntries()
  assert.equal(merged.length, 4, 'tool start/complete merges into the history row')
  const tool = merged.find(entry => entry.key === 'tool:call_00_A')
  assert.equal(tool.result, 'file-a\nfile-b')
  assert.equal(tool.durationS, 3.9649)
  assert.equal(sandbox.sourceBadge(tool), 'live')

  sandbox.applyToolComplete({
    session_id: 'runtime-1',
    payload: { tool_id: 'call_00_A', name: 'terminal', duration_s: 3.9, result: 'file-a\nfile-b' }
  })
  assert.equal(sandbox.snapshotEntries().length, 4, 'duplicate complete does not add a row')

  sandbox.applyToolComplete({
    session_id: 'runtime-1',
    payload: { tool_id: 'call_00_B', name: 'terminal', duration_s: 0.2, result: 'ok' }
  })
  const withOrphan = sandbox.snapshotEntries()
  assert.equal(withOrphan.length, 5, 'complete without start is still recorded')

  historyRows.push({ role: 'assistant', row_id: 44, timestamp: 1793525400.9, text: 'after tool' })
  const refresh = listeners.get('message.complete')[0]
  refresh({ session_id: 'runtime-1', profile: 'tech' })
  await new Promise(resolve => setTimeout(resolve, 0))
  const refreshed = sandbox.snapshotEntries()
  assert.equal(refreshed.some(entry => entry.key === 'row:44'), true)
  const refreshedTool = refreshed.find(entry => entry.key === 'tool:call_00_A')
  assert.equal(refreshedTool.result, 'file-a\nfile-b', 'history refresh keeps the live tool result')
  assert.equal(sandbox.sourceBadge(refreshedTool), 'live', 'a row that kept a live result stays labelled live after refresh')

  let resolveOld
  const race = load({
    'session.history': params => params.session_id === 'runtime-1'
      ? new Promise(resolve => { resolveOld = resolve })
      : Promise.resolve({ messages: [{ role: 'user', row_id: 50, timestamp: 1793525500, text: 'new session' }] })
  })
  const first = race.sandbox.loadTrajectory('runtime-1', 'tech')
  await new Promise(resolve => setTimeout(resolve, 0))
  const second = race.sandbox.loadTrajectory('runtime-2', 'tech')
  resolveOld({ messages: [{ role: 'user', row_id: 99, timestamp: 1793525400, text: 'stale' }] })
  await Promise.all([first, second])
  assert.equal(race.sandbox.snapshotSessionId(), 'runtime-2')
  assert.equal(race.sandbox.snapshotEntries().some(entry => entry.key === 'row:99'), false, 'stale response must not overwrite the new session')
  assert.equal(race.sandbox.snapshotEntries()[0].key, 'row:50')

  const none = await sandbox.loadTrajectory(null, 'tech')
  assert.equal(none, false)

  // Events can arrive before the pane mounts. They must survive in memory and
  // merge once history is loaded, without leaking across sessions.
  const beforeMount = load({ 'session.history': async () => ({ messages: [] }) })
  beforeMount.sandbox.applyToolStart({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_before_mount', name: 'terminal', args: { command: 'echo warm' } }
  })
  beforeMount.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_before_mount', name: 'terminal', duration_s: 1.25, result: 'warm' }
  })
  beforeMount.sandbox.applyToolStart({
    session_id: 'runtime-2',
    profile: 'tech',
    payload: { tool_id: 'call_other_session', name: 'terminal', args: { command: 'secret' } }
  })
  await beforeMount.sandbox.loadTrajectory('runtime-1', 'tech')
  const warmed = beforeMount.sandbox.snapshotEntries()
  assert.equal(warmed.length, 1)
  assert.equal(warmed[0].key, 'tool:call_before_mount')
  assert.equal(warmed[0].result, 'warm')
  assert.equal(warmed[0].durationS, 1.25)
  assert.equal(beforeMount.sandbox.sourceBadge(warmed[0]), 'live')

  // A tool event can omit profile. Switching away and back must still find the
  // buffered result instead of silently filtering it out.
  const noProfile = load({ 'session.history': async () => ({ messages: [] }) })
  noProfile.sandbox.applyToolStart({
    session_id: 'runtime-1',
    payload: { tool_id: 'call_no_profile', name: 'terminal', args: { command: 'pwd' } }
  })
  noProfile.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    payload: { tool_id: 'call_no_profile', name: 'terminal', duration_s: 0.5, result: '/tmp' }
  })
  await noProfile.sandbox.loadTrajectory('runtime-1', 'tech')
  await noProfile.sandbox.loadTrajectory('runtime-2', 'tech')
  await noProfile.sandbox.loadTrajectory('runtime-1', 'tech')
  const returned = noProfile.sandbox.snapshotEntries()
  assert.equal(returned.length, 1)
  assert.equal(returned[0].result, '/tmp', 'profile-less live result must survive a session switch within one plugin run')
  assert.equal(noProfile.sandbox.sourceBadge(returned[0]), 'live')

  const tree = sandbox.TrajectoryPanel()
  assert.ok(tree)
  const toolRow = sandbox.fromHistoryRow({ role: 'tool', tool_call_id: 'c1', name: 'terminal', args: { command: 'pwd' }, timestamp: 1 }, 0)
  assert.match(sandbox.previewOf(toolRow), /pwd/, 'closed tool rows still show their arguments')
  const toolSections = sandbox.detailSectionsOf(toolRow)
  assert.equal(toolSections[0].label, 'Input')
  assert.equal(toolSections[1].label, 'Output')
  assert.match(toolSections[1].text, /not available/, 'opening a historical tool row names the missing output')
  assert.equal(sandbox.disclosureOf(toolRow).expandable, true)
  const longAssistant = sandbox.fromHistoryRow({ role: 'assistant', row_id: 9, text: 'x'.repeat(200) }, 0)
  assert.equal(sandbox.disclosureOf(longAssistant).expandable, true)
  const shortAssistant = sandbox.fromHistoryRow({ role: 'assistant', row_id: 10, text: 'ok' }, 0)
  assert.equal(sandbox.disclosureOf(shortAssistant).expandable, false, 'a row that already shows all its content is not a fake disclosure')
  const emptyDisclosure = sandbox.disclosureOf(sandbox.fromHistoryRow({ role: 'assistant', row_id: 11, text: '', timestamp: 1 }, 0))
  assert.equal(emptyDisclosure.expandable, false)
  assert.equal(emptyDisclosure.label, '')

  const manyRows = Array.from({ length: 150 }, (_, index) => ({
    role: index % 4 === 0 ? 'user' : 'assistant',
    row_id: index + 1,
    timestamp: 1793525291.5 + index,
    text: `record ${index}`
  }))
  const capped = load({ 'session.history': async () => ({ count: 150, messages: manyRows }) })
  await capped.sandbox.loadTrajectory('runtime-1', 'tech')
  const cappedEntries = capped.sandbox.snapshotEntries()
  assert.equal(cappedEntries.length, 100, 'only the latest 100 records stay in memory')
  assert.equal(cappedEntries[0].key, 'row:51')
  assert.equal(cappedEntries.at(-1).key, 'row:150')
  const fallbackRows = Array.from({ length: 120 }, (_, index) => ({
    role: 'assistant',
    timestamp: 1793525291.5 + index,
    text: `fallback ${index}`
  }))
  const fallback = load({ 'session.history': async () => ({ count: 120, messages: fallbackRows }) })
  await fallback.sandbox.loadTrajectory('runtime-1', 'tech')
  const fallbackEntries = fallback.sandbox.snapshotEntries()
  assert.equal(fallbackEntries[0].key, 'row:history-20', 'fallback keys keep original positions after slicing')
  assert.equal(fallbackEntries.at(-1).key, 'row:history-119')
  assert.equal(capped.sandbox.isNearBottom(600, 1000, 400), true, 'at the bottom means scrolled to the end')
  assert.equal(capped.sandbox.isNearBottom(0, 1000, 400), false, 'reading older rows is not the bottom')
  const gaps = [
    { key: 'a', at: 1000 },
    { key: 'b', at: 2500 },
    { key: 'c', at: null },
    { key: 'd', at: 5000 }
  ]
  assert.equal(capped.sandbox.gapBefore(gaps, 0), null, 'first event has no previous step')
  assert.equal(capped.sandbox.gapBefore(gaps, 1), 1.5)
  assert.equal(capped.sandbox.gapBefore(gaps, 2), null, 'untimed rows do not invent a step duration')
  assert.equal(capped.sandbox.gapBefore(gaps, 3), 2.5, 'gap measures from the nearest earlier timed event')
  const costs = [
    { key: 'a', at: 1000, status: 'done' },
    { key: 'b', at: 2500, status: 'done' },
    { key: 'c', at: 2500, status: 'done', durationS: 1.14 },
    { key: 'd', at: 3500, status: 'running' }
  ]
  assert.equal(capped.sandbox.stepCost(costs, 0), null, 'the first stop has nothing to measure against')
  assert.deepEqual({ ...capped.sandbox.stepCost(costs, 1) }, { seconds: 1.5, exact: false }, 'text is billed wall-clock time since the last stop')
  assert.deepEqual({ ...capped.sandbox.stepCost(costs, 2) }, { seconds: 1.14, exact: true }, 'a finished tool reports its own duration')
  assert.equal(capped.sandbox.stepCost(costs, 3), null, 'a running tool has no duration yet')
  assert.equal(capped.sandbox.formatGap(0.4), '400ms')
  assert.equal(capped.sandbox.formatGap(1.5), '1.5s')
  assert.equal(capped.sandbox.formatGap(125), '2m 5s')
  assert.equal(capped.sandbox.formatGap(3725), '1h 2m')
  assert.equal(capped.sandbox.formatGap(90000), '1d 1h')
  assert.equal(capped.sandbox.latestLabel(100), 'latest 100')
  assert.equal(capped.sandbox.latestLabel(8), 'latest 8')
  assert.equal(capped.sandbox.scrollAdjustment(null, 100), 0)
  assert.equal(capped.sandbox.scrollAdjustment({ pointerY: 200, offset: 10 }, 100), -90, 'keep the clicked point under the pointer')
  assert.equal(capped.sandbox.scrollAdjustment({ pointerY: 200, offset: 10 }, 190), 0, 'already anchored means no scroll correction')
  assert.equal(capped.sandbox.shouldShowPreview(false, 'text'), true, 'closed rows show their summary')
  assert.equal(capped.sandbox.shouldShowPreview(true, 'text'), false, 'open rows must not repeat the summary above the detail')

  const shrinkingRows = [
    { role: 'user', row_id: 501, timestamp: 1793525291.5, text: 'one' },
    { role: 'assistant', row_id: 502, timestamp: 1793525293.5, text: 'two' },
    { role: 'user', row_id: 503, timestamp: 1793525295.5, text: 'three' }
  ]
  const shrinking = load({ 'session.history': async () => ({ count: shrinkingRows.length, messages: [...shrinkingRows] }) })
  await shrinking.sandbox.loadTrajectory('runtime-1', 'tech')
  assert.equal(shrinking.sandbox.snapshotEntries().length, 3)
  shrinkingRows.splice(0, 2)
  await shrinking.sandbox.loadTrajectory('runtime-1', 'tech')
  assert.equal(shrinking.sandbox.snapshotEntries().length, 1, 'removed history rows must not survive a refresh')
  assert.equal(shrinking.sandbox.snapshotEntries()[0].key, 'row:503')

  let finishOlder
  const olderReply = new Promise(resolve => { finishOlder = resolve })
  let refreshes = 0
  const racing = load({ 'session.history': async () => ++refreshes === 1
    ? olderReply
    : { count: 1, messages: [{ role: 'assistant', row_id: 900, timestamp: 1793525410, text: 'newer' }] } })
  const staleRead = racing.sandbox.loadTrajectory('runtime-1', 'tech')
  await racing.sandbox.loadTrajectory('runtime-1', 'tech')
  finishOlder({ count: 1, messages: [{ role: 'assistant', row_id: 901, timestamp: 1793525400, text: 'stale' }] })
  await staleRead
  assert.equal(racing.sandbox.snapshotEntries().some(entry => entry.key === 'row:901'), false, 'an older request may not overwrite a newer refresh')
  assert.equal(capped.sandbox.toolFailure({ result: { success: false } }), true)
  assert.equal(capped.sandbox.toolFailure({ result: { error: 'boom' } }), true)
  assert.equal(capped.sandbox.toolFailure({ result: { success: true } }), false)
  assert.equal(capped.sandbox.toolFailure({ result: 'Error: boom' }), false, 'plain text is not evidence of a failed tool')
  assert.equal(capped.sandbox.toolFailure({ is_error: true, result: 'Error: boom' }), true, 'gateway is_error is authoritative')
  capped.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_failed', name: 'terminal', result: { success: false, error: 'boom' } }
  })
  const failedEntry = capped.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_failed')
  assert.equal(failedEntry.failure, true, 'live structured failure is marked on the row')
  capped.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_text_error', name: 'terminal', result: 'Error: boom' }
  })
  assert.equal(capped.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_text_error').failure, false, 'text heuristics are not used')
  capped.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_gateway_error', name: 'terminal', result: 'Error: boom', is_error: true }
  })
  assert.equal(capped.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_gateway_error').failure, true, 'gateway is_error marks the row failed')
  capped.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_gateway_ok', name: 'terminal', result: 'Error: boom', is_error: false }
  })
  assert.equal(capped.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_gateway_ok').failure, false, 'is_error false wins over error-looking text')

  const beforeStart = sandbox.snapshotEntries().length
  listeners.get('message.start')[0]({ session_id: 'runtime-1' })
  assert.equal(sandbox.snapshotActivity(), 'generating')

  // A stranded pane returns on load, and the plugin remembers nothing between
  // loads: storage is provided here only to prove it stays untouched.
  const repairCalls = []
  const repairStore = new Map()
  const repairCtx = {
    register: () => () => {},
    onEvent: () => () => {},
    onDispose: () => () => {},
    storage: {
      get: key => (repairStore.has(key) ? repairStore.get(key) : null),
      set: (key, value) => { repairStore.set(key, value) }
    }
  }
  sandbox.host.undismissPane = paneId => { repairCalls.push(paneId) }
  sandbox.plugin.register(repairCtx)
  assert.deepEqual(repairCalls, ['hermes-trajectory:panel'], 'a dismissed pane must come back on load')
  sandbox.plugin.register(repairCtx)
  assert.equal(repairCalls.length, 2, 'every load clears the dismissal: the plugin keeps no state')
  assert.equal(repairStore.size, 0, 'the plugin writes nothing to plugin storage')
  assert.equal(sandbox.snapshotEntries().length, beforeStart, 'message.start must not invent a user row')

  // Degraded-host matrix: older desktops lack storage/undismissPane or send a
  // legacy payload. None of these may throw or blank the panel.
  const bare = load({ 'session.history': async () => ({ count: 0, messages: [] }) })
  assert.deepEqual(bare.created.map(item => item.id), ['panel'], 'registration survives a host without storage or undismissPane')
  await bare.sandbox.loadTrajectory('runtime-1', 'tech')

  bare.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_legacy', name: 'terminal', result: { success: true, output: 'ok' } }
  })
  const legacy = bare.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_legacy')
  assert.equal(legacy.failure, false, 'a payload without is_error is not failed')
  assert.match(legacy.result, /ok/, 'an object result is stringified instead of throwing')
  assert.equal(legacy.durationS, null, 'a missing duration stays null')

  const beforeOrphan = bare.sandbox.snapshotEntries().length
  bare.sandbox.applyToolComplete({ session_id: 'runtime-1', profile: 'tech', payload: { name: 'terminal', result: 'x' } })
  assert.equal(bare.sandbox.snapshotEntries().length, beforeOrphan, 'a payload without tool_id is ignored, not crashed on')

  const failing = load({ 'session.history': async () => { throw new Error('gateway down') } })
  assert.equal(await failing.sandbox.loadTrajectory('runtime-1', 'tech'), false)
  assert.equal(failing.sandbox.snapshotEntries().length, 0)
  assert.ok(failing.sandbox.TrajectoryPanel(), 'the panel still renders after a failed history read')

  const malformed = load({ 'session.history': async () => ({ count: 3, messages: null }) })
  assert.equal(await malformed.sandbox.loadTrajectory('runtime-1', 'tech'), true)
  assert.equal(malformed.sandbox.snapshotEntries().length, 0, 'a malformed history response yields no entries')

  const idle = load({}, { hostState: { focusedSessionId: atom(null), focusedSessionProfile: atom('tech') } })
  const emptyPanel = idle.sandbox.TrajectoryPanel()
  assert.equal(emptyPanel.props.children[0].props.children, 'No active session', 'no focused session shows the empty state')
  assert.equal(await idle.sandbox.loadTrajectory(null, 'tech'), false, 'an empty session id skips the request')
  assert.equal(idle.calls.length, 0)

  // ── live progress on a running tool row ──────────────────────────────────
  const progress = load({ 'session.history': async () => ({ count: 0, messages: [] }) })
  await progress.sandbox.loadTrajectory('runtime-1', 'tech')
  progress.sandbox.applyToolStart({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_progress', name: 'mcp__slow', args: { url: 'x' } }
  })
  progress.sandbox.applyToolProgress({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_progress', name: 'mcp__slow', progress: 3, total: 12, percent: null, message: 'Downloading' }
  })
  const running = progress.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_progress')
  assert.equal(running.status, 'running')
  assert.equal(running.progress.done, 3)
  assert.equal(running.progress.total, 12)
  assert.equal(running.progress.percent, 25, 'a missing percent is derived from progress/total')
  assert.match(progress.sandbox.statusTextOf(running), /Downloading/, 'the running row shows the progress message')
  assert.match(progress.sandbox.statusTextOf(running), /25%/, 'the running row shows the derived share')

  const beforeUnknown = progress.sandbox.snapshotEntries().length
  progress.sandbox.applyToolProgress({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_never_started', name: 'mcp__slow', progress: 1, total: 2 }
  })
  assert.equal(progress.sandbox.snapshotEntries().length, beforeUnknown, 'progress for an unknown tool must not invent a row')
  progress.sandbox.applyToolProgress({ session_id: 'runtime-1', profile: 'tech', payload: { tool_id: '', progress: 1 } })
  assert.equal(progress.sandbox.snapshotEntries().length, beforeUnknown, 'an empty tool_id is ignored')

  progress.sandbox.applyToolComplete({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_progress', name: 'mcp__slow', duration_s: 1.5, result: 'ok' }
  })
  const settled = progress.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_progress')
  assert.equal(settled.status, 'done')
  assert.equal(settled.progress, null, 'progress is dropped once the tool finishes')
  assert.doesNotMatch(progress.sandbox.statusTextOf(settled), /Downloading/, 'a finished row shows its result, not stale progress')

  const merging = load({
    'session.history': async () => ({
      count: 1,
      messages: [{ role: 'tool', tool_call_id: 'call_merge', name: 'mcp__slow', timestamp: 1793525400, content: '' }]
    })
  })
  merging.sandbox.applyToolStart({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_merge', name: 'mcp__slow', args: { url: 'x' } }
  })
  merging.sandbox.applyToolProgress({
    session_id: 'runtime-1',
    profile: 'tech',
    payload: { tool_id: 'call_merge', name: 'mcp__slow', progress: 1, total: 4, message: 'Fetching' }
  })
  await merging.sandbox.loadTrajectory('runtime-1', 'tech')
  const mergedProgress = merging.sandbox.snapshotEntries().find(entry => entry.key === 'tool:call_merge')
  assert.equal(mergedProgress.origin, 'live')
  assert.equal(mergedProgress.progress.percent, 25, 'a history refresh keeps the live progress it cannot see')

  // ── live streaming text (message.delta / reasoning.delta) ────────────────
  const findNode = (node, key) => {
    if (node === null || typeof node !== 'object') return null
    if (node.props && node.props[key] !== undefined) return node
    const children = node.props?.children
    const list = Array.isArray(children) ? children : children === undefined ? [] : [children]
    for (const child of list) {
      const hit = findNode(child, key)
      if (hit) return hit
    }
    return null
  }

  const streaming = load({ 'session.history': async () => ({ count: 0, messages: [] }) })
  await streaming.sandbox.loadTrajectory('runtime-1', 'tech')
  const delta = text => ({ session_id: 'runtime-1', profile: 'tech', payload: { text } })
  const messageDelta = streaming.listeners.get('message.delta')[0]
  const reasoningDelta = streaming.listeners.get('reasoning.delta')[0]
  messageDelta(delta('Hel'))
  messageDelta(delta('lo'))
  reasoningDelta(delta('weighing it'))
  assert.equal(streaming.frames.size, 1, 'many deltas coalesce into a single animation frame')
  assert.equal(streaming.sandbox.snapshotStream().text, '', 'nothing reaches the store before the frame runs')
  streaming.flushFrames()
  assert.equal(streaming.sandbox.snapshotStream().text, 'Hello')
  assert.equal(streaming.sandbox.snapshotStream().reasoning, 'weighing it', 'thinking and reply stream separately')
  assert.equal(streaming.frames.size, 0, 'the frame is not re-scheduled by the flush')
  messageDelta(delta('!'))
  streaming.flushFrames()
  assert.equal(streaming.sandbox.snapshotStream().text, 'Hello!')

  const tail = findNode(streaming.sandbox.TrajectoryPanel(), 'data-trajectory-stream')
  assert.ok(tail, 'the panel renders the streaming tail while a turn runs')

  messageDelta({ session_id: 'runtime-1', profile: 'other-profile', payload: { text: 'secret' } })
  streaming.flushFrames()
  assert.equal(streaming.sandbox.snapshotStream().text, 'Hello!', 'another profile does not stream into this pane')

  streaming.listeners.get('message.start')[0]({ session_id: 'runtime-1', profile: 'tech' })
  assert.equal(streaming.sandbox.snapshotStream().text, '', 'a new turn clears the tail')
  messageDelta(delta('Bye'))
  streaming.flushFrames()
  streaming.listeners.get('message.complete')[0]({ session_id: 'runtime-1', profile: 'tech' })
  assert.equal(streaming.sandbox.snapshotStream().text, '', 'message.complete drops the tail: history owns the row now')
  assert.equal(findNode(streaming.sandbox.TrajectoryPanel(), 'data-trajectory-stream'), null, 'no tail is rendered between turns')

  // ── subagents ───────────────────────────────────────────────────────────
  const subs = load({ 'session.history': async () => ({ count: 0, messages: [] }) })
  await subs.sandbox.loadTrajectory('runtime-1', 'tech')
  const subEvent = (type, payload) => subs.listeners.get(type)[0]({ session_id: 'runtime-1', profile: 'tech', payload })
  assert.equal(subs.sandbox.agentRowsOf(subs.sandbox.snapshotAgents()).length, 0, 'no subagents before any event')

  subEvent('subagent.start', { subagent_id: 'a1', goal: 'audit the plugin', model: 'qwen3.8-max', depth: 1, task_index: 0, task_count: 2 })
  subEvent('subagent.spawn_requested', { subagent_id: 'a2', goal: 'draft the readme', model: 'qwen3.8-max', depth: 2, task_index: 1, task_count: 2 })
  subEvent('subagent.tool', { subagent_id: 'a1', tool_name: 'read_file', tool_count: 3 })
  const children = subs.sandbox.agentRowsOf(subs.sandbox.snapshotAgents())
  assert.equal(children.length, 2)
  assert.equal(children[0].goal, 'audit the plugin')
  assert.equal(children[0].status, 'running')
  assert.equal(children[0].toolName, 'read_file', 'the child tool name lands on its own row')
  assert.equal(children[0].toolCount, 3)
  assert.equal(children[1].taskIndex, 1, 'rows follow the task index, not arrival order')
  assert.equal(children[1].depth, 2, 'depth survives for indentation')

  subEvent('subagent.tool', { subagent_id: 'a1', tool_name: 'grep' })
  assert.equal(subs.sandbox.snapshotAgents().a1.toolCount, 4, 'a tool event without a count still counts')

  subEvent('subagent.complete', { subagent_id: 'a1', status: 'complete', duration_seconds: 42.5, output_tokens: 900 })
  const finished = subs.sandbox.agentRowsOf(subs.sandbox.snapshotAgents())[0]
  assert.equal(finished.status, 'complete')
  assert.equal(finished.durationS, 42.5)
  assert.equal(finished.outputTokens, 900)

  subs.listeners.get('subagent.start')[0]({ session_id: 'another-session', payload: { subagent_id: 'x1', goal: 'not mine' } })
  assert.equal(subs.sandbox.snapshotAgents().x1, undefined, 'another session does not add rows here')
  assert.equal(subs.sandbox.snapshotEntries().length, 0, 'subagents never become timeline entries')

  for (let index = 0; index < 25; index += 1) subEvent('subagent.start', { subagent_id: 'cap-' + index, goal: 'g', task_index: index })
  assert.equal(Object.keys(subs.sandbox.snapshotAgents()).length, 20, 'the block is capped')
  assert.equal(subs.sandbox.snapshotAgents()['cap-0'], undefined, 'the oldest row is the one dropped')

  subs.listeners.get('message.start')[0]({ session_id: 'runtime-1', profile: 'tech' })
  assert.equal(subs.sandbox.agentRowsOf(subs.sandbox.snapshotAgents()).length, 0, 'a new turn clears finished and stale children')

  subEvent('subagent.start', { subagent_id: 'a9', goal: 'visible again', task_index: 0 })
  const block = findNode(subs.sandbox.TrajectoryPanel(), 'data-trajectory-agents')
  assert.ok(block, 'the panel renders a subagent block while children run')

  // ── approvals ────────────────────────────────────────────────────
  let pending = { approvals: [
    { request_id: 'r1', command: 'rm -rf build', description: 'delete build dir' },
    { request_id: 'r2', command: 'git push', description: 'push branch' }
  ] }
  const gate = load({
    'session.history': async () => ({ count: 0, messages: [] }),
    'approval.pending': async () => pending
  })
  await gate.sandbox.loadTrajectory('runtime-1', 'tech')
  assert.equal(gate.sandbox.snapshotApprovals().length, 0, 'no banner before the first poll')

  const polls = await gate.sandbox.pollApprovals()
  assert.deepEqual(polls.map(row => row.id), ['r1', 'r2'])
  assert.equal(polls[0].command, 'rm -rf build')
  assert.deepEqual(
    gate.calls.filter(call => call.method === 'approval.pending').map(call => call.params.session_id),
    ['runtime-1'],
    'the poll asks for this session'
  )
  assert.ok(findNode(gate.sandbox.TrajectoryPanel(), 'data-trajectory-approval'), 'a pending approval is visible without opening anything')
  assert.equal(
    findNode(findNode(gate.sandbox.TrajectoryPanel(), 'data-trajectory-scroll'), 'data-trajectory-approval'),
    null,
    'the banner floats above the scroller instead of scrolling away'
  )

  pending = { approvals: [] }
  await gate.sandbox.pollApprovals()
  assert.equal(gate.sandbox.snapshotApprovals().length, 0, 'an empty queue clears the banner')
  assert.equal(findNode(gate.sandbox.TrajectoryPanel(), 'data-trajectory-approval'), null)

  pending = { approvals: [{ request_id: 'r3', command: 'kill 4242' }] }
  await gate.sandbox.pollApprovals()
  gate.listeners.get('approval.cancelled')[0]({ session_id: 'runtime-1', profile: 'tech', payload: { cancelled_count: 1, request_ids: ['r3'] } })
  assert.equal(gate.sandbox.snapshotApprovals().length, 0, 'a cancelled approval is dropped without another round trip')

  pending = { approvals: Array.from({ length: 30 }, (unused, index) => ({ request_id: 'bulk-' + index, command: 'cmd ' + index })) }
  await gate.sandbox.pollApprovals()
  assert.equal(gate.sandbox.snapshotApprovals().length, 20, 'the banner is capped')

  const broken = load({
    'session.history': async () => ({ count: 0, messages: [] }),
    'approval.pending': async () => { throw new Error('gateway down') }
  })
  await broken.sandbox.loadTrajectory('runtime-1', 'tech')
  assert.equal((await broken.sandbox.pollApprovals()).length, 0, 'a failed poll keeps the pane usable')

  // ── plan (todo.updated) ────────────────────────────────────────
  const plan = load({ 'session.history': async () => ({ count: 0, messages: [] }) })
  await plan.sandbox.loadTrajectory('runtime-1', 'tech')
  const pushTodo = payload => plan.listeners.get('todo.updated')[0]({ session_id: 'runtime-1', profile: 'tech', payload })

  pushTodo({ revision: 3, todos: [
    { id: '1', content: 'read the contract', status: 'completed' },
    { id: '2', content: 'write the test', status: 'in_progress' },
    { id: '3', content: 'ship it', status: 'pending' },
    { id: '4', content: 'bad status', status: 'unknown' },
    { id: '5', content: '   ', status: 'pending' }
  ] })
  const planned = plan.sandbox.snapshotTodos()
  assert.equal(planned.map(row => row.id).join(','), '1,2,3', 'only well-formed rows survive')
  assert.equal(planned[1].status, 'in_progress')
  assert.ok(findNode(plan.sandbox.TrajectoryPanel(), 'data-trajectory-plan'), 'the plan is visible while a turn runs')
  assert.equal(
    findNode(findNode(plan.sandbox.TrajectoryPanel(), 'data-trajectory-scroll'), 'data-trajectory-plan'),
    null,
    'the plan is pinned above the scroller, so it neither scrolls away nor pushes entries'
  )

  pushTodo({ revision: 2, todos: [{ id: '9', content: 'older', status: 'pending' }] })
  assert.equal(plan.sandbox.snapshotTodos().length, 3, 'an older revision never overwrites a newer one')

  pushTodo({ revision: 3, todos: [{ id: '2', content: 'write the test', status: 'completed' }] })
  assert.equal(plan.sandbox.snapshotTodos()[0].status, 'completed', 'an equal revision still applies')

  pushTodo({ revision: 4, todos: [] })
  assert.equal(plan.sandbox.snapshotTodos().length, 0, 'an empty snapshot at a newer revision is a real clear')
  assert.equal(findNode(plan.sandbox.TrajectoryPanel(), 'data-trajectory-plan'), null)

  pushTodo({ revision: 5, todos: [{ id: 'x', content: 'from another session', status: 'pending' }] })
  plan.listeners.get('todo.updated')[0]({ session_id: 'other-session', profile: 'tech', payload: { revision: 6, todos: [{ id: 'y', content: 'leak', status: 'pending' }] } })
  assert.equal(plan.sandbox.snapshotTodos().map(row => row.id).join(','), 'x', 'other sessions do not leak in')

  // ── i18n: every string follows the host language ───────────────
  const captured = {}
  const disposals = []
  const i18n = load({}, {
    ctx: {
      onDispose: fn => { disposals.push(fn); return () => {} },
      i18n: {
        register: bundles => {
          captured.bundles = bundles
          return () => { captured.dropped = true }
        }
      }
    }
  })
  assert.deepEqual(
    Object.keys(captured.bundles).sort(),
    ['en', 'zh', 'zh-hant'],
    'register hands en, zh and zh-hant to ctx.i18n'
  )
  assert.equal(disposals.length, 1, 'the bundles are disposed with the plugin')
  disposals[0]()
  assert.equal(captured.dropped, true, 'unloading the plugin drops its bundles')

  assert.equal(
    captured.bundles.zh.panel.title,
    '轨迹',
    'bundles are nested trees: the host resolves keys by dot-path'
  )
  assert.equal(captured.bundles.zh.panel.latest(3), '最近 3 条', 'a nested interpolator still interpolates')
  assert.equal(captured.bundles.en.panel.title, 'Trajectory')

  assert.equal(i18n.sandbox.messageFor('en', 'panel.title'), 'Trajectory')
  assert.equal(i18n.sandbox.messageFor('zh', 'panel.title'), '轨迹')
  assert.equal(i18n.sandbox.messageFor('zh-hant', 'panel.title'), '軌跡')
  assert.equal(i18n.sandbox.messageFor('zh', 'nope.key'), 'nope.key', 'an unknown key falls through to the key itself')
  assert.equal(i18n.sandbox.messageFor('zh', 'panel.latest', 7), '最近 7 条', 'a function message interpolates')
  assert.equal(i18n.sandbox.messageFor('pl', 'panel.title'), 'Trajectory', 'a locale we do not ship falls back to English')

  const historical = i18n.sandbox.fromHistoryRow({ role: 'tool', tool_call_id: 'c1', name: 'terminal', args: { command: 'pwd' } }, 0)
  assert.equal(i18n.sandbox.statusText(historical), 'Historical output not available', 'the default translator stays English')
  const zhText = i18n.sandbox.translator('zh')
  assert.match(i18n.sandbox.statusText(historical, zhText), /历史/, 'a passed translator localizes helper output')

  const holder = {}
  const localized = load({}, { usePluginI18n: () => holder.sandbox.translator('zh') })
  holder.sandbox = localized.sandbox
  const textsOf = node => {
    if (node === null || node === undefined) return []
    if (typeof node === 'string') return [node]
    if (typeof node === 'number') return [String(node)]
    if (Array.isArray(node)) return node.flatMap(textsOf)
    return node.props ? textsOf(node.props.children) : []
  }
  assert.ok(
    textsOf(localized.sandbox.TrajectoryPanel()).includes('还没有记录。'),
    'the pane renders in the host language'
  )

  console.log('PASS trajectory: history mapping, tool merge, duplicate complete, orphan complete, refresh callback, session race, degraded host, live progress, live stream, subagents, approvals, plan, i18n')
})().catch(error => { console.error(error); process.exitCode = 1 })
