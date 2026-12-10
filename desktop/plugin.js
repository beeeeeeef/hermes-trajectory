/**
 * hermes-trajectory — 一场会话的轨迹：用户消息、助手回复、工具调用。
 *
 * 数据来源（全部为 Hermes Desktop 公开 SDK）：
 * - session.history：历史展示记录（用户/助手正文，工具调用参数）
 * - gateway 事件：实时消息与工具调用/结果
 *
 * 只读：不写盘、不联网、不直接访问数据库。
 */
import { atom, host, usePluginI18n, useValue } from '@hermes/plugin-sdk'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

// Every string the pane shows is keyed here and resolved against the host's
// active locale (`display.language`) — the plugin never owns the choice. `en`
// is the fallback and must stay byte-identical to the copy the screenshots and
// the README quote. A locale we do not ship falls back to `en`, then to the key.
const MESSAGES = {
  en: {
    'panel.title': 'Trajectory',
    'panel.refresh': 'Refresh',
    'panel.refreshing': 'Refreshing…',
    'panel.latest': count => `latest ${count}`,
    'panel.latestTitle': 'Only the most recent entries are shown',
    'panel.tools': count => `${count} tools`,
    'panel.footer': 'Tool output is memory-only; history keeps arguments, not outputs.',
    'panel.noSession': 'No active session',
    'panel.noSessionHint': 'Open a chat to see its trajectory.',
    'panel.empty': 'No records yet.',
    'panel.emptyHint': 'Send a message to start the ledger.',
    'row.tool': 'tool',
    'row.message': 'message',
    'row.user': 'user',
    'row.assistant': 'assistant',
    'row.context': 'context',
    'row.system': 'system',
    'row.live': 'live',
    'row.output': 'output',
    'row.argsOnly': 'args only',
    'row.failed': 'failed',
    'row.liveTitle': 'Result captured while the plugin was running',
    'row.outputTitle': 'Output came from the session history',
    'row.argsTitle': 'Arguments came from the session history; output was not stored',
    'row.expand': 'Expand',
    'row.collapse': 'Collapse',
    'row.expandAria': (action, label, preview) => `${action} ${label}: ${preview}`,
    'row.emptyOutput': '(empty output)',
    'row.noOutput': 'Tool output is not available for this record.',
    'row.historicalOutput': 'Historical output not available',
    'row.assistantNoText': 'Assistant step without text',
    'row.running': 'Running…',
    'row.commentary': text => `Commentary: ${text}`,
    'row.thinking': text => `Thinking: ${text}`,
    'section.input': 'Input',
    'section.output': 'Output',
    'section.response': 'Response',
    'section.context': 'Context',
    'section.commentary': 'Commentary',
    'section.thinking': 'Thinking',
    'notice.noRecords': 'No records in this session yet.',
    'notice.historyFailed': 'Could not read session history.',
    'notice.refreshFailed': 'History refresh failed; showing what this run observed.',
    'cost.exact': 'How long this step took',
    'cost.gap': 'Time since the previous step',
    'plan.title': 'Plan',
    'approval.waiting': 'Waiting for approval',
    'approval.waitingN': count => `Waiting for ${count} approvals`,
    'agents.count': count => `${count} subagent${count > 1 ? 's' : ''}`,
    'agents.tools': count => `${count} tools`
  },
  zh: {
    'panel.title': '轨迹',
    'panel.refresh': '刷新',
    'panel.refreshing': '刷新中…',
    'panel.latest': count => `最近 ${count} 条`,
    'panel.latestTitle': '只显示最近的记录',
    'panel.tools': count => `${count} 个工具`,
    'panel.footer': '工具输出只留在内存里；历史记录保留参数，不保留输出。',
    'panel.noSession': '没有打开的会话',
    'panel.noSessionHint': '打开一个对话就能看到它的轨迹。',
    'panel.empty': '还没有记录。',
    'panel.emptyHint': '发一条消息，账本就开始记录了。',
    'row.tool': '工具',
    'row.message': '消息',
    'row.user': '用户',
    'row.assistant': '助手',
    'row.context': '上下文',
    'row.system': '系统',
    'row.live': '实时',
    'row.output': '含输出',
    'row.argsOnly': '仅参数',
    'row.failed': '失败',
    'row.liveTitle': '插件运行期间捕获到的结果',
    'row.outputTitle': '输出来自会话历史',
    'row.argsTitle': '参数来自会话历史；输出没有保存',
    'row.expand': '展开',
    'row.collapse': '收起',
    'row.expandAria': (action, label, preview) => `${action} ${label}：${preview}`,
    'row.emptyOutput': '（空输出）',
    'row.noOutput': '这条记录没有工具输出。',
    'row.historicalOutput': '历史记录没有保存输出',
    'row.assistantNoText': '这一步没有文字内容',
    'row.running': '运行中…',
    'row.commentary': text => `说明：${text}`,
    'row.thinking': text => `思考：${text}`,
    'section.input': '输入',
    'section.output': '输出',
    'section.response': '回复',
    'section.context': '上下文',
    'section.commentary': '说明',
    'section.thinking': '思考',
    'notice.noRecords': '这个会话还没有记录。',
    'notice.historyFailed': '读取会话历史失败。',
    'notice.refreshFailed': '历史刷新失败；现在显示的是本次运行观察到的内容。',
    'cost.exact': '这一步花了多久',
    'cost.gap': '距上一步的间隔',
    'plan.title': '计划',
    'approval.waiting': '等待批准',
    'approval.waitingN': count => `等待 ${count} 项批准`,
    'agents.count': count => `${count} 个子代理`,
    'agents.tools': count => `${count} 个工具`
  },
  'zh-hant': {
    'panel.title': '軌跡',
    'panel.refresh': '重新整理',
    'panel.refreshing': '重新整理中…',
    'panel.latest': count => `最近 ${count} 筆`,
    'panel.latestTitle': '只顯示最近的紀錄',
    'panel.tools': count => `${count} 個工具`,
    'panel.footer': '工具輸出只留在記憶體裡；歷史紀錄保留參數，不保留輸出。',
    'panel.noSession': '沒有開啟的對話',
    'panel.noSessionHint': '開啟一個對話就能看到它的軌跡。',
    'panel.empty': '還沒有紀錄。',
    'panel.emptyHint': '發一則訊息，帳本就開始記錄了。',
    'row.tool': '工具',
    'row.message': '訊息',
    'row.user': '使用者',
    'row.assistant': '助理',
    'row.context': '上下文',
    'row.system': '系統',
    'row.live': '即時',
    'row.output': '含輸出',
    'row.argsOnly': '僅參數',
    'row.failed': '失敗',
    'row.liveTitle': '外掛執行期間捕獲的結果',
    'row.outputTitle': '輸出來自工作階段歷史',
    'row.argsTitle': '參數來自工作階段歷史；輸出沒有保存',
    'row.expand': '展開',
    'row.collapse': '收合',
    'row.expandAria': (action, label, preview) => `${action} ${label}：${preview}`,
    'row.emptyOutput': '（空輸出）',
    'row.noOutput': '這筆紀錄沒有工具輸出。',
    'row.historicalOutput': '歷史紀錄沒有保存輸出',
    'row.assistantNoText': '這一步沒有文字內容',
    'row.running': '執行中…',
    'row.commentary': text => `說明：${text}`,
    'row.thinking': text => `思考：${text}`,
    'section.input': '輸入',
    'section.output': '輸出',
    'section.response': '回覆',
    'section.context': '上下文',
    'section.commentary': '說明',
    'section.thinking': '思考',
    'notice.noRecords': '這個工作階段還沒有紀錄。',
    'notice.historyFailed': '讀取工作階段歷史失敗。',
    'notice.refreshFailed': '歷史重新整理失敗；現在顯示的是本次執行觀察到的內容。',
    'cost.exact': '這一步花了多久',
    'cost.gap': '距上一步的間隔',
    'plan.title': '計畫',
    'approval.waiting': '等待批准',
    'approval.waitingN': count => `等待 ${count} 項批准`,
    'agents.count': count => `${count} 個子代理`,
    'agents.tools': count => `${count} 個工具`
  }
}

/** The host resolves a key by splitting it on '.' and walking nested trees
 *  (`resolvePath` in i18n/runtime.ts), so the flat catalogue above has to be
 *  nested before registration. Only this plugin's own lookup stays flat. */
function nestMessages(messages) {
  const tree = {}
  for (const [key, value] of Object.entries(messages)) {
    const parts = key.split('.')
    let node = tree
    for (const part of parts.slice(0, -1)) node = node[part] ?? (node[part] = {})
    node[parts[parts.length - 1]] = value
  }
  return tree
}

const BUNDLES = Object.fromEntries(
  Object.entries(MESSAGES).map(([locale, messages]) => [locale, nestMessages(messages)])
)

/** Resolve one key: requested locale → this plugin's `en` → the key itself. */
function messageFor(locale, key, ...args) {
  const table = MESSAGES[locale] ?? MESSAGES.en
  const value = table[key] ?? MESSAGES.en[key]
  if (typeof value === 'function') return value(...args)
  if (typeof value === 'string') {
    return value.replace(/\{(\d+)\}/g, (match, index) => (args[index] === undefined ? match : String(args[index])))
  }
  return key
}

function translator(locale) {
  return (key, ...args) => messageFor(locale, key, ...args)
}

// English is the fallback for helpers called outside a React render (and for
// the tests). The pane root swaps it for the host's translator on every render.
let paneT = translator('en')

/**
 * The host's translator for this plugin. `usePluginI18n` re-renders on a locale
 * switch, which is the only thing that makes the pane follow `display.language`.
 * Hosts older than the i18n SDK have no provider: they keep English, and the
 * binding is resolved once at module load, so the hook order never changes.
 */
function useTranslate() {
  const translate = typeof usePluginI18n === 'function' ? usePluginI18n(ID) : null
  if (translate) paneT = translate
  return paneT
}


const ID = 'hermes-trajectory'
const MAX_ENTRIES = 100

// Hermes inserts a few synthetic `role: "user"` turns to steer the model.
// They are not human input, but the history projection has no source field for
// them; these stable openings are the recognizers Hermes itself documents.
const SYSTEM_NOTICE_PREFIXES = [
  "You've reached the maximum number of tool-calling iterations allowed.",
  'Continue from the compressed conversation context above.',
  '[System note: Your previous turn was interrupted mid-run',
  '[IMPORTANT: Background process '
]

function isSystemNotice(text) {
  const value = String(text ?? '').trimStart()
  return SYSTEM_NOTICE_PREFIXES.some(prefix => value.startsWith(prefix))
}

const $state = atom({ sessionId: null, profile: null, entries: [], notice: '', loading: false, activity: 'idle' })
// Captured before the pane mounts, or while another pane is active. Memory only.
const $liveTools = atom({})
// Text for the turn in progress. It is deliberately not an entry: the real row
// arrives from history keyed by a row id this plugin cannot predict, so a
// synthetic row would duplicate it. The buffer is plain memory, flushed at most
// once per animation frame — a store write per delta would re-render and
// re-anchor the scroll on every token.
const EMPTY_STREAM = { text: '', reasoning: '' }
const MAX_STREAM_CHARS = 20000
const $stream = atom(EMPTY_STREAM)
let streamBuffer = EMPTY_STREAM
let streamFrame = 0
// One live child per delegated task. Kept out of entries: a delegate call emits
// dozens of frames, and entries are capped at 100, so folding children into the
// timeline would push the parent's own history out of view.
const MAX_AGENTS = 20
const EMPTY_AGENTS = {}
const $agents = atom(EMPTY_AGENTS)
const MAX_BUFFERED_TOOLS = 200
let historyRequestGeneration = 0

function clip(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** Cap without flattening: tool results keep their line structure for the detail view. */
function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** 历史行 → 统一条目。工具行没有 row_id 与结果，如实标注。 */
function fromHistoryRow(row, index) {
  const role = typeof row?.role === 'string' ? row.role : 'unknown'
  const isTool = role === 'tool'
  const historicalResult = isTool && row?.content !== undefined && row.content !== null
  const text = isTool ? '' : typeof row?.text === 'string' ? row.text : typeof row?.display_content === 'string' ? row.display_content : ''
  const notice = !isTool && isSystemNotice(text)
  const reasoning = [row?.reasoning, row?.reasoning_content, row?.display_reasoning]
    .find(value => typeof value === 'string' && value.trim())
  return {
    key: isTool
      ? `tool:${typeof row.tool_call_id === 'string' ? row.tool_call_id : `history-${index}`}`
      : `row:${Number.isInteger(row?.row_id) ? row.row_id : `history-${index}`}`,
    kind: isTool ? 'tool' : notice ? 'context' : role === 'user' ? 'user' : role === 'assistant' ? 'assistant' : 'context',
    notice,
    text,
    reasoning: typeof reasoning === 'string' ? truncate(reasoning, 20000) : '',
    commentary: typeof row?.display_commentary === 'string' ? truncate(row.display_commentary, 20000) : '',
    name: isTool && typeof row?.name === 'string' ? row.name : '',
    args: isTool ? clip(typeof row?.args === 'object' ? JSON.stringify(row.args) : row?.args, 300) : '',
    result: historicalResult ? truncate(typeof row.content === 'string' ? row.content : JSON.stringify(row.content), 2000) : '',
    resultAvailable: Boolean(historicalResult),
    failure: false,
    durationS: null,
    at: typeof row?.timestamp === 'number' ? row.timestamp * 1000 : null,
    origin: 'history'
  }
}

function statusText(entry, t = paneT) {
  if (entry.kind === 'tool') {
    if (entry.status === 'running') {
      const progress = entry.progress
      if (progress) {
        const share = typeof progress.percent === 'number'
          ? `${progress.percent}%`
          : progress.total ? `${progress.done}/${progress.total}` : ''
        const parts = [progress.message, share].filter(Boolean)
        if (parts.length > 0) return parts.join(' · ')
      }
      return t('row.running')
    }
    if (entry.resultAvailable) return entry.result ? clip(entry.result, 300) : t('row.emptyOutput')
    return t('row.historicalOutput')
  }
  if (entry.text) return clip(entry.text, 300)
  if (entry.commentary) return t('row.commentary', clip(entry.commentary, 280))
  if (entry.reasoning) return t('row.thinking', clip(entry.reasoning, 280))
  return entry.kind === 'assistant' ? t('row.assistantNoText') : ''
}

function mergeEntries(existing, incoming) {
  const byKey = new Map(existing.map(entry => [entry.key, entry]))
  for (const entry of incoming) {
    const previous = byKey.get(entry.key)
    if (previous !== undefined && previous.origin === 'live' && entry.origin === 'history') {
      // History is authoritative for text and ordering, but it never carries a
      // tool result or duration. Keep what this run observed.
      byKey.set(entry.key, {
        ...entry,
        args: previous.args || entry.args,
        result: previous.resultAvailable ? previous.result : entry.result,
        resultAvailable: previous.resultAvailable || entry.resultAvailable,
        failure: previous.failure === true || entry.failure === true,
        durationS: previous.durationS ?? entry.durationS,
        status: previous.status ?? entry.status,
        progress: previous.progress ?? entry.progress,
        origin: 'live'
      })
      continue
    }
    byKey.set(entry.key, entry)
  }
  return [...byKey.values()]
    .sort((left, right) => (left.at ?? 0) - (right.at ?? 0))
    .slice(-MAX_ENTRIES)
}

function liveKey(sessionId, toolId) {
  return `${sessionId}\u0000${toolId}`
}

function rememberLiveTool(sessionId, profile, entry) {
  if (!sessionId || !entry?.key) return
  const store = { ...$liveTools.get() }
  store[liveKey(sessionId, entry.key)] = { sessionId, profile, entry }
  const entries = Object.entries(store)
  if (entries.length > MAX_BUFFERED_TOOLS) {
    entries
      .sort((left, right) => (left[1].entry.at ?? 0) - (right[1].entry.at ?? 0))
      .slice(0, entries.length - MAX_BUFFERED_TOOLS)
      .forEach(([key]) => { delete store[key] })
  }
  $liveTools.set(store)
}

function liveToolsFor(sessionId, profile) {
  return Object.values($liveTools.get())
    .filter(item => item.sessionId === sessionId && (profile === undefined || item.profile == null || item.profile === profile))
    .map(item => item.entry)
    .sort((left, right) => (left.at ?? 0) - (right.at ?? 0))
}

async function loadTrajectory(sessionId, profile, options = {}) {
  const request = options.request ?? host.request
  const replace = options.replace === true
  if (!sessionId) return false
  const generation = ++historyRequestGeneration
  const previous = $state.get()
  const sameSession = previous.sessionId === sessionId && previous.profile === profile
  $state.set({
    sessionId,
    profile,
    entries: replace || !sameSession ? [] : previous.entries,
    notice: '',
    loading: true,
    activity: previous.activity ?? 'idle'
  })
  if (!sameSession) resetStream()
  if (!sameSession) resetAgents()
  try {
    const result = await request('session.history', { session_id: sessionId, profile })
    const rows = Array.isArray(result?.messages) ? result.messages : []
    const current = $state.get()
    if (generation !== historyRequestGeneration || current.sessionId !== sessionId || current.profile !== profile) return false
    const sliceStart = Math.max(0, rows.length - MAX_ENTRIES)
    const historyEntries = rows.slice(sliceStart).map((row, offset) => fromHistoryRow(row, sliceStart + offset))
    const buffered = liveToolsFor(sessionId, profile)
    // A successful history read is the authoritative set. Merge only buffered
    // live tool detail into it; never carry forward rows the history removed.
    $state.set({
      sessionId,
      profile,
      entries: mergeEntries(historyEntries, buffered),
      notice: rows.length === 0 ? paneT('notice.noRecords') : '',
      loading: false,
      activity: current.activity ?? 'idle'
    })
    return true
  } catch {
    const current = $state.get()
    if (generation !== historyRequestGeneration || current.sessionId !== sessionId || current.profile !== profile) return false
    $state.set({
      sessionId,
      profile,
      entries: mergeEntries(current.entries, liveToolsFor(sessionId, profile)),
      notice: current.entries.length === 0
        ? paneT('notice.historyFailed')
        : paneT('notice.refreshFailed'),
      loading: false,
      activity: current.activity ?? 'idle'
    })
    return false
  }
}

function matchesSession(sessionId, profile) {
  const state = $state.get()
  if (!sessionId || state.sessionId !== sessionId) return false
  if (profile !== undefined && state.profile !== undefined && profile !== state.profile) return false
  return true
}

function applyMessageStart(event) {
  const sessionId = event?.session_id
  if (!matchesSession(sessionId, event?.profile)) return
  resetStream()
  resetAgents()
  $state.set({ ...$state.get(), activity: 'generating' })
  startApprovalWatch()
}

function applyMessageComplete(event) {
  const sessionId = event?.session_id
  if (!matchesSession(sessionId, event?.profile)) return
  resetStream()
  $state.set({ ...$state.get(), activity: 'idle' })
  stopApprovalWatch()
  resetApprovals()
}

function applyToolStart(event) {
  const payload = event?.payload
  const sessionId = event?.session_id
  if (!payload?.tool_id || !sessionId) return
  const profile = event?.profile ?? $state.get().profile
  const sameSession = matchesSession(sessionId, profile)
  const key = `tool:${payload.tool_id}`
  const current = $state.get()
  const known = (sameSession ? current.entries.find(entry => entry.key === key) : undefined)
    ?? liveToolsFor(sessionId, profile).find(entry => entry.key === key)
  if (known) return
  const entry = {
    key,
    kind: 'tool',
    text: '',
    name: typeof payload.name === 'string' ? payload.name : '',
    args: clip(typeof payload.args === 'object' ? JSON.stringify(payload.args) : payload.args_text, 300),
    result: '',
    resultAvailable: false,
    durationS: null,
    at: Date.now(),
    origin: 'live',
    status: 'running',
    progress: null
  }
  rememberLiveTool(sessionId, profile, entry)
  if (!sameSession) return
  $state.set({ ...current, entries: mergeEntries(current.entries, [entry]) })
}

function applyToolComplete(event) {
  const payload = event?.payload
  const sessionId = event?.session_id
  if (!payload?.tool_id || !sessionId) return
  const profile = event?.profile ?? $state.get().profile
  const sameSession = matchesSession(sessionId, profile)
  const key = `tool:${payload.tool_id}`
  const current = $state.get()
  const previous = (sameSession ? current.entries.find(entry => entry.key === key) : undefined)
    ?? liveToolsFor(sessionId, profile).find(entry => entry.key === key)
  const result = typeof payload.result === 'string'
    ? truncate(payload.result, 2000)
    : payload.result === undefined || payload.result === null ? '' : truncate(JSON.stringify(payload.result), 2000)
  const entry = {
    key,
    kind: 'tool',
    text: '',
    name: typeof payload.name === 'string' ? payload.name : previous?.name ?? '',
    args: previous?.args ?? clip(typeof payload.args === 'object' ? JSON.stringify(payload.args) : '', 300),
    result,
    resultAvailable: Object.prototype.hasOwnProperty.call(payload, 'result'),
    failure: toolFailure(payload),
    durationS: typeof payload.duration_s === 'number' && Number.isFinite(payload.duration_s)
      ? payload.duration_s
      : null,
    at: previous?.at ?? Date.now(),
    origin: 'live',
    status: 'done',
    progress: null
  }
  rememberLiveTool(sessionId, profile, entry)
  if (!sameSession) return
  $state.set({ ...current, entries: mergeEntries(current.entries, [entry]) })
}

/**
 * Live progress for a running tool (`tool.progress`). Only MCP-style tools report
 * it, and the gateway emits nothing at all unless the user's tool-progress
 * display setting is on, so most rows never receive one. This never creates a
 * row: the tool.start payload owns the id, and an unknown or empty id would only
 * invent an orphan that history can never reconcile.
 */
function applyToolProgress(event) {
  const payload = event?.payload
  const sessionId = event?.session_id
  if (!payload?.tool_id || !sessionId) return
  const profile = event?.profile ?? $state.get().profile
  const key = `tool:${payload.tool_id}`
  const current = $state.get()
  const sameSession = matchesSession(sessionId, profile)
  const buffered = liveToolsFor(sessionId, profile)
  const target = (sameSession ? current.entries : buffered).find(entry => entry.key === key)
    ?? buffered.find(entry => entry.key === key)
  if (target === undefined) return
  const done = Number.isFinite(payload.progress) ? payload.progress : null
  const total = Number.isFinite(payload.total) ? payload.total : null
  const entry = {
    ...target,
    status: target.status === 'done' ? 'done' : 'running',
    progress: {
      done,
      total,
      percent: Number.isFinite(payload.percent)
        ? payload.percent
        : done !== null && total ? Math.round((done / total) * 100) : null,
      message: typeof payload.message === 'string' ? payload.message.trim() : ''
    }
  }
  rememberLiveTool(sessionId, profile, entry)
  if (!sameSession) return
  const replace = current.entries.some(item => item.key === key)
  $state.set({
    ...current,
    entries: replace
      ? current.entries.map(item => (item.key === key ? entry : item))
      : mergeEntries(current.entries, [entry])
  })
}

function truncateStream(text) {
  return text.length > MAX_STREAM_CHARS ? text.slice(-MAX_STREAM_CHARS) : text
}

function flushStream() {
  streamFrame = 0
  const current = $stream.get()
  if (current.text === streamBuffer.text && current.reasoning === streamBuffer.reasoning) return
  $stream.set({ text: streamBuffer.text, reasoning: streamBuffer.reasoning })
}

function scheduleStreamFlush() {
  if (streamFrame) return
  if (typeof requestAnimationFrame !== 'function') {
    flushStream()
    return
  }
  streamFrame = requestAnimationFrame(flushStream)
}

function resetStream() {
  if (streamFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(streamFrame)
  streamFrame = 0
  if (streamBuffer.text !== '' || streamBuffer.reasoning !== '') streamBuffer = EMPTY_STREAM
  const current = $stream.get()
  if (current.text !== '' || current.reasoning !== '') $stream.set(EMPTY_STREAM)
}

/**
 * `message.delta` carries the reply, `reasoning.delta` the thinking. Neither
 * carries a message id, so a delta is appended to the turn buffer instead of
 * being matched to a row. The gateway sends nothing at all for reasoning unless
 * the session's show-reasoning display flag is on.
 */
function applyStreamDelta(kind) {
  return event => {
    const sessionId = event?.session_id
    if (!sessionId || !matchesSession(sessionId, event?.profile)) return
    const text = event?.payload?.text
    if (typeof text !== 'string' || text === '') return
    streamBuffer = { ...streamBuffer, [kind]: truncateStream(streamBuffer[kind] + text) }
    scheduleStreamFlush()
  }
}

function snapshotStream() {
  return $stream.get()
}

function snapshotEntries() {
  return $state.get().entries
}

function snapshotSessionId() {
  return $state.get().sessionId
}

function snapshotActivity() {
  return $state.get().activity
}

function statusTextOf(entry) {
  return statusText(entry)
}

/**
 * The gateway's is_error is authoritative. Older gateways may omit it, so keep
 * the structured-result fallback; raw result text is arbitrary and is not used.
 */
function toolFailure(payload) {
  if (payload?.is_error === true) return true
  const result = payload?.result
  if (!result || typeof result !== 'object' || Array.isArray(result)) return false
  if (result.success === false) return true
  return typeof result.error === 'string' && result.error.trim().length > 0
}

function isNearBottom(scrollTop, scrollHeight, clientHeight, threshold = 48) {
  return scrollHeight - (scrollTop + clientHeight) <= threshold
}

/** A closed row shows its summary; an open row already shows the full detail. */
function shouldShowPreview(open, preview) {
  return !open && Boolean(preview)
}

function formatGap(seconds) {
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`
  if (seconds < 60) return `${seconds.toFixed(1)}s`
  const total = Math.round(seconds)
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m ${total % 60}s`
}

function latestLabel(count, t = paneT) {
  return t('panel.latest', count)
}

/** Scroll delta that keeps the clicked point under the pointer after a layout change. */
function scrollAdjustment(anchor, rowTop) {
  if (!anchor) return 0
  return rowTop - (anchor.pointerY - anchor.offset)
}

/** Seconds since the nearest earlier timed event; null when either side is untimed. */
function gapBefore(entries, index) {
  const current = entries[index]
  if (typeof current?.at !== 'number') return null
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    if (typeof entries[cursor]?.at === 'number') {
      return Math.max(0, (current.at - entries[cursor].at) / 1000)
    }
  }
  return null
}

/**
 * What one stop in the timeline cost. A finished tool reports its own duration;
 * anything else is measured as wall-clock time since the previous stop, which is
 * the only honest number available — the gateway sends no duration for text.
 */
function stepCost(entries, index) {
  const current = entries[index]
  if (typeof current?.durationS === 'number') return { seconds: current.durationS, exact: true }
  if (current?.status === 'running') return null
  const gap = gapBefore(entries, index)
  return gap === null ? null : { seconds: gap, exact: false }
}

function sourceBadge(entry, t = paneT) {
  if (entry.kind !== 'tool') return ''
  if (entry.origin === 'live') return t('row.live')
  return entry.resultAvailable ? t('row.output') : t('row.argsOnly')
}

function sourceTitle(entry, t = paneT) {
  if (entry.kind !== 'tool') return ''
  if (entry.origin === 'live') return t('row.liveTitle')
  return entry.resultAvailable ? t('row.outputTitle') : t('row.argsTitle')
}

function entryLabel(entry, t = paneT) {
  if (entry.notice) return t('row.system')
  return t('row.' + entry.kind)
}

const PREVIEW_LIMIT = 140

/** The one line (or two) a closed row shows for its content. */
function previewOf(entry, t = paneT) {
  if (entry.kind === 'tool') return entry.args || statusText(entry) || ''
  if (entry.text) return entry.text
  if (entry.commentary) return t('row.commentary', entry.commentary)
  if (entry.reasoning) return t('row.thinking', entry.reasoning)
  return ''
}

/** Everything the open row reveals, in reading order. */
function detailSectionsOf(entry, t = paneT) {
  if (entry.kind === 'tool') {
    const sections = []
    if (entry.args) sections.push({ label: t('section.input'), text: entry.args, mono: true })
    sections.push({
      label: t('section.output'),
      text: entry.resultAvailable ? entry.result || t('row.emptyOutput') : t('row.noOutput'),
      mono: true
    })
    return sections
  }
  const sections = []
  if (entry.text) {
    const label = entry.notice ? t('section.context') : entry.kind === 'assistant' ? t('section.response') : null
    sections.push({ label, text: entry.text, mono: false })
  }
  if (entry.commentary) sections.push({ label: t('section.commentary'), text: entry.commentary, mono: false })
  if (entry.reasoning) sections.push({ label: t('section.thinking'), text: entry.reasoning, mono: false })
  return sections
}

/** Whether a row can open, and the label that affordance announces. */
function disclosureOf(entry, t = paneT) {
  const sections = detailSectionsOf(entry, t)
  if (sections.length === 0) return { expandable: false, label: '' }
  const preview = previewOf(entry, t)
  const extra = entry.kind !== 'tool' && Boolean(entry.reasoning || entry.commentary)
  const long = preview.length > PREVIEW_LIMIT
  return entry.kind === 'tool' || extra || long
    ? { expandable: true, label: t('row.expand') }
    : { expandable: false, label: '' }
}

function clampStyle(lines) {
  return {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: String(lines),
    overflow: 'hidden'
  }
}

function roleToneOf(entry) {
  if (entry.notice) return 'var(--ui-text-tertiary)'
  if (entry.kind === 'user') return 'var(--ui-accent)'
  if (entry.kind === 'assistant') return 'var(--ui-blue)'
  if (entry.kind === 'tool') return 'var(--ui-orange)'
  return 'var(--ui-text-tertiary)'
}

function EntryRow({ entry, cost }) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const rowRef = useRef(null)
  const anchorRef = useRef(null)
  const isTool = entry.kind === 'tool'
  const disclosure = disclosureOf(entry)
  const preview = previewOf(entry)
  const sections = detailSectionsOf(entry)
  const source = sourceBadge(entry)
  const time = typeof entry.at === 'number' ? new Date(entry.at).toLocaleTimeString() : ''
  const accent = roleToneOf(entry)
  const reduceMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const gridStyle = { display: 'grid', gridTemplateColumns: '52px minmax(0,1fr)' }

  useEffect(() => {
    if (open) {
      setMounted(true)
      if (typeof requestAnimationFrame !== 'function') {
        setExpanded(true)
        return
      }
      const frame = requestAnimationFrame(() => setExpanded(true))
      return () => cancelAnimationFrame(frame)
    }
    setExpanded(false)
    if (!disclosure.expandable || !mounted) return
    const timer = setTimeout(() => setMounted(false), 180)
    return () => clearTimeout(timer)
  }, [open, disclosure.expandable])

  const toggleOpen = event => {
    const element = rowRef.current
    const rect = element?.getBoundingClientRect?.()
    const pointerY = typeof event?.clientY === 'number' ? event.clientY : rect?.top
    anchorRef.current = rect && Number.isFinite(pointerY)
      ? { pointerY, offset: pointerY - rect.top }
      : null
    if (open) {
      setExpanded(false)
      setOpen(false)
    } else {
      setOpen(true)
    }
  }

  useLayoutEffect(() => {
    const element = rowRef.current
    if (!element || !anchorRef.current) return
    const rowTop = element.getBoundingClientRect().top
    const delta = scrollAdjustment(anchorRef.current, rowTop)
    anchorRef.current = null
    if (Math.abs(delta) < 0.5) return
    const scroller = element.closest?.('[data-trajectory-scroll]')
    if (scroller) scroller.scrollTop += delta
  }, [open, expanded])

  const content = [
    jsxs('div', { className: 'flex items-center gap-2', children: [
      jsx('span', {
        className: 'inline-flex w-16 shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6875rem] text-(--ui-text-primary)',
        style: { backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)` },
        children: [
          jsx('span', { 'aria-hidden': 'true', style: { width: '5px', height: '5px', borderRadius: '999px', flexShrink: 0, backgroundColor: accent } }),
          jsx('span', { className: 'truncate', children: entryLabel(entry) })
        ]
      }),
      jsx('span', {
        title: isTool ? entry.name || 'tool' : undefined,
        className: 'min-w-0 flex-1 truncate font-mono text-[0.75rem] text-(--ui-text-primary)',
        children: isTool ? entry.name || paneT('row.tool') : paneT('row.message')
      }),
      entry.failure
        ? jsx('span', { className: 'shrink-0 rounded-full px-1.5 py-0.5 text-[0.625rem]', style: { backgroundColor: 'color-mix(in srgb, var(--ui-red) 14%, transparent)', color: 'var(--ui-red)' }, children: paneT('row.failed') })
        : null,
      source
        ? jsx('span', {
            title: sourceTitle(entry),
            className: 'shrink-0 rounded-full px-1.5 py-0.5 text-[0.625rem] text-(--ui-text-tertiary)',
            style: { backgroundColor: 'color-mix(in srgb, var(--ui-text-tertiary) 12%, transparent)' },
            children: source
          })
        : null,
      cost
        ? jsx('span', {
            title: cost.exact ? paneT('cost.exact') : paneT('cost.gap'),
            className: 'shrink-0 text-[0.625rem] tabular-nums text-(--ui-text-quaternary)',
            children: formatGap(cost.seconds)
          })
        : null,
      disclosure.expandable
        ? jsx('span', { className: 'shrink-0 text-[0.625rem] text-(--ui-text-quaternary)', children: open ? '▾' : '▸' })
        : null
    ] }),
    shouldShowPreview(open, preview)
      ? jsx('div', { className: 'mt-1 flex items-baseline pl-[4.5rem]', children: jsx('div', {
          className: isTool
            ? 'min-w-0 truncate font-mono text-[0.6875rem] text-(--ui-text-tertiary)'
            : 'min-w-0 text-[0.75rem] text-(--ui-text-secondary)',
          style: isTool ? undefined : clampStyle(2),
          title: preview,
          children: preview
        }) })
      : null
  ]

  const body = jsxs('div', { style: gridStyle, className: 'w-full text-left', children: [
    jsx('span', { className: 'py-1.5 pr-2 text-right font-mono text-[0.625rem] tabular-nums text-(--ui-text-tertiary)', children: time }),
    jsx('span', { className: 'min-w-0 py-1.5 pl-1', children: content })
  ] })

  const startsTurn = entry.kind === 'user' && !entry.notice
  return jsxs('div', {
    ref: rowRef,
    className: 'mx-1 mb-1.5 rounded-xl border bg-(--ui-surface-background) px-2 py-1',
    style: {
      marginTop: startsTurn ? '10px' : undefined,
      borderColor: entry.failure
        ? 'color-mix(in srgb, var(--ui-red) 45%, var(--ui-stroke-secondary))'
        : 'var(--ui-stroke-secondary)'
    },
    children: [
      disclosure.expandable
        ? jsx('button', {
            type: 'button',
            'aria-expanded': open,
            'aria-label': paneT('row.expandAria', open ? paneT('row.collapse') : paneT('row.expand'), entryLabel(entry), preview.slice(0, 80)),
            className: 'block w-full rounded-lg hover:bg-(--ui-bg-tertiary) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ui-accent)',
            onClick: toggleOpen,
            onKeyDown: event => {
              if (event.key === 'Escape' && open) {
                event.preventDefault()
                toggleOpen(event)
              }
            },
            children: body
          })
        : jsx('div', { className: 'block w-full', children: body }),
      disclosure.expandable && sections.length > 0 && (open || mounted)
        ? jsx('div', {
            style: {
              display: 'grid',
              gridTemplateRows: expanded ? '1fr' : '0fr',
              transition: reduceMotion ? 'none' : 'grid-template-rows 180ms ease'
            },
            children: jsx('div', { style: { overflow: 'hidden', minHeight: 0 }, children: jsxs('div', {
              className: 'mb-1 rounded-[10px] px-2 py-1.5 ml-[4.5rem]',
              style: {
                backgroundColor: 'color-mix(in srgb, var(--ui-text-tertiary) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--ui-text-tertiary) 10%, transparent)',
                maxHeight: '50vh',
                overflowY: 'auto'
              },
              children: sections.map((section, index) => jsxs('div', { className: 'flex flex-col gap-0.5', children: [
              section.label
                ? jsx('div', { className: 'text-[0.625rem] text-(--ui-text-tertiary)', children: section.label })
                : null,
              jsx('div', {
                className: section.mono
                  ? 'whitespace-pre-wrap break-words font-mono text-[0.6875rem] text-(--ui-text-secondary)'
                  : 'whitespace-pre-wrap break-words text-[0.75rem] text-(--ui-text-secondary)',
                children: section.text
              })
            ] }, index)) }) })
          })
        : null
    ]
  })
}

function agentIdOf(payload) {
  const id = payload?.subagent_id ?? payload?.delegation_id
  return typeof id === 'string' && id !== '' ? id : ''
}

function put(target, key, value) {
  if (value === undefined || value === null || value === '') return
  target[key] = value
}

function pruneAgents(store) {
  const keys = Object.keys(store)
  if (keys.length < MAX_AGENTS) return store
  const drop = keys
    .map(key => [key, store[key].startedAt ?? 0])
    .sort((left, right) => left[1] - right[1])
    .slice(0, keys.length - MAX_AGENTS + 1)
    .map(pair => pair[0])
  const next = { ...store }
  for (const key of drop) delete next[key]
  return next
}

function upsertAgent(payload, patch) {
  const id = agentIdOf(payload)
  if (!id) return
  const store = $agents.get()
  const base = store[id] ?? {
    id,
    goal: '',
    model: '',
    depth: 1,
    taskIndex: 0,
    taskCount: 1,
    status: 'running',
    toolName: '',
    toolCount: 0,
    inputTokens: null,
    outputTokens: null,
    durationS: null,
    summary: '',
    startedAt: Date.now()
  }
  $agents.set({ ...(store[id] ? store : pruneAgents(store)), [id]: { ...base, ...patch } })
}

function applySubagentSpawn(event) {
  if (!matchesSession(event?.session_id, event?.profile)) return
  const payload = event?.payload
  const patch = { status: 'running' }
  put(patch, 'goal', typeof payload?.goal === 'string' ? payload.goal : undefined)
  put(patch, 'model', payload?.model)
  if (Number.isFinite(payload?.depth)) patch.depth = payload.depth
  if (Number.isFinite(payload?.task_index)) patch.taskIndex = payload.task_index
  if (Number.isFinite(payload?.task_count)) patch.taskCount = payload.task_count
  upsertAgent(payload, patch)
}

function applySubagentTool(event) {
  if (!matchesSession(event?.session_id, event?.profile)) return
  const payload = event?.payload
  const running = $agents.get()[agentIdOf(payload)]
  const patch = { status: 'running' }
  put(patch, 'toolName', typeof payload?.tool_name === 'string' ? payload.tool_name : undefined)
  patch.toolCount = Number.isFinite(payload?.tool_count) ? payload.tool_count : (running?.toolCount ?? 0) + 1
  if (Number.isFinite(payload?.input_tokens)) patch.inputTokens = payload.input_tokens
  if (Number.isFinite(payload?.output_tokens)) patch.outputTokens = payload.output_tokens
  upsertAgent(payload, patch)
}

function applySubagentComplete(event) {
  if (!matchesSession(event?.session_id, event?.profile)) return
  const payload = event?.payload
  const patch = { status: typeof payload?.status === 'string' && payload.status ? payload.status : 'complete' }
  if (Number.isFinite(payload?.duration_seconds)) patch.durationS = payload.duration_seconds
  if (Number.isFinite(payload?.tool_count)) patch.toolCount = payload.tool_count
  if (Number.isFinite(payload?.input_tokens)) patch.inputTokens = payload.input_tokens
  if (Number.isFinite(payload?.output_tokens)) patch.outputTokens = payload.output_tokens
  put(patch, 'summary', typeof payload?.summary === 'string' ? payload.summary : undefined)
  upsertAgent(payload, patch)
}

/** Delegated children in task order, which is the order the user asked for them. */
function agentRowsOf(store) {
  return Object.values(store ?? {}).sort((left, right) => (left.taskIndex - right.taskIndex) || (left.startedAt - right.startedAt))
}

function snapshotAgents() {
  return $agents.get()
}

function resetAgents() {
  if (Object.keys($agents.get()).length > 0) $agents.set(EMPTY_AGENTS)
  resetApprovals()
  resetTodos()
}

function formatTokens(count) {
  if (!Number.isFinite(count)) return ''
  if (count < 1000) return String(count)
  return `${(count / 1000).toFixed(1)}k`
}

function agentMeta(agent) {
  const parts = []
  if (agent.model) parts.push(agent.model)
  if (agent.toolCount) parts.push(paneT('agents.tools', agent.toolCount))
  if (Number.isFinite(agent.inputTokens) || Number.isFinite(agent.outputTokens)) {
    parts.push(`${formatTokens(agent.inputTokens ?? 0)}/${formatTokens(agent.outputTokens ?? 0)} tok`)
  }
  if (Number.isFinite(agent.durationS)) parts.push(formatGap(agent.durationS))
  return parts.join(' \u00b7 ')
}

function agentMark(agent) {
  if (agent.status === 'running') return { glyph: '\u25cf', color: 'var(--ui-accent)' }
  if (agent.status === 'complete' || agent.status === 'done') return { glyph: '\u2713', color: undefined }
  return { glyph: '\u00d7', color: 'var(--ui-danger, #e5484d)' }
}

function AgentBlock({ store }) {
  const rows = agentRowsOf(store)
  if (rows.length === 0) return null
  return jsxs('div', {
    'data-trajectory-agents': 'true',
    className: 'mx-1 mb-1 rounded-md border border-(--ui-stroke-secondary) px-1.5 py-1',
    children: [
      jsx('div', { className: 'px-0.5 pb-1 text-[0.625rem] text-(--ui-text-tertiary)', children: paneT('agents.count', rows.length) }),
      ...rows.map(agent => {
        const mark = agentMark(agent)
        return jsxs('div', {
          className: 'flex items-baseline gap-1 text-[0.6875rem]',
          style: { paddingLeft: `${Math.min(3, Math.max(1, agent.depth)) * 8}px` },
          children: [
            jsx('span', { className: 'shrink-0', style: { color: mark.color }, children: mark.glyph }),
            jsx('span', { className: 'min-w-0 truncate text-(--ui-text-secondary)', title: agent.goal || agent.id, children: agent.goal || agent.id }),
            jsx('span', { className: 'shrink-0 text-[0.625rem] text-(--ui-text-quaternary)', children: agentMeta(agent) })
          ]
        }, agent.id)
      })
    ]
  })
}

function StreamTail({ stream }) {
  return jsxs('div', {
    'data-trajectory-stream': 'true',
    className: 'mx-1 mb-1 rounded-md border border-dashed border-(--ui-stroke-secondary) px-2 py-1.5',
    children: [
      stream.reasoning
        ? jsx('div', { className: 'mb-1 whitespace-pre-wrap break-words text-[0.6875rem] italic text-(--ui-text-tertiary)', children: stream.reasoning })
        : null,
      stream.text
        ? jsx('div', { className: 'whitespace-pre-wrap break-words text-[0.75rem] text-(--ui-text-primary)', children: stream.text })
        : null
    ]
  })
}

const MAX_APPROVALS = 20
const EMPTY_APPROVALS = []
const $approvals = atom(EMPTY_APPROVALS)
let approvalRequestGeneration = 0
let approvalWatch = 0

async function pollApprovals(options = {}) {
  const request = options.request ?? host.request
  const current = $state.get()
  if (!current.sessionId) return $approvals.get()
  const generation = ++approvalRequestGeneration
  try {
    const result = await request('approval.pending', { session_id: current.sessionId, profile: current.profile })
    if (generation !== approvalRequestGeneration) return $approvals.get()
    const rows = Array.isArray(result?.approvals) ? result.approvals : []
    const mapped = rows.slice(0, MAX_APPROVALS).map(row => ({
      id: String(row?.request_id ?? ''),
      command: typeof row?.command === 'string' ? row.command : '',
      description: typeof row?.description === 'string' ? row.description : ''
    }))
    $approvals.set(mapped)
    return mapped
  } catch {
    return $approvals.get()
  }
}

function snapshotApprovals() {
  return $approvals.get()
}

function resetApprovals() {
  if ($approvals.get().length > 0) $approvals.set(EMPTY_APPROVALS)
}

function applyApprovalCancelled(event) {
  if (!matchesSession(event?.session_id, event?.profile)) return
  const cancelled = Array.isArray(event?.payload?.request_ids) ? event.payload.request_ids.map(String) : []
  const current = $approvals.get()
  if (current.length === 0) return
  const rest = cancelled.length === 0 ? EMPTY_APPROVALS : current.filter(row => !cancelled.includes(row.id))
  if (rest.length !== current.length) $approvals.set(rest)
}

function startApprovalWatch() {
  // Approvals are a queue the client has to ask about: the gateway pushes only
  // `approval.cancelled`. Poll while a turn runs so a blocked tool stays visible.
  if (approvalWatch) return
  if (typeof window === 'undefined' || typeof setInterval !== 'function') return
  void pollApprovals()
  const timer = setInterval(() => { void pollApprovals() }, 2000)
  if (typeof timer?.unref === 'function') timer.unref()
  approvalWatch = timer
}

function stopApprovalWatch() {
  if (!approvalWatch) return
  if (typeof clearInterval === 'function') clearInterval(approvalWatch)
  approvalWatch = 0
}

function ApprovalBanner({ rows }) {
  if (!rows || rows.length === 0) return null
  const first = rows[0]
  const label = first.command || first.description || first.id
  return jsxs('div', {
    'data-trajectory-approval': 'true',
    className: 'mx-1 mb-1 flex items-baseline gap-1 rounded-md border px-1.5 py-1 text-[0.6875rem]',
    style: { borderColor: 'var(--ui-warning, #d9a536)' },
    children: [
      jsx('span', { className: 'shrink-0', style: { color: 'var(--ui-warning, #d9a536)' }, children: '⏸' }),
      jsx('span', { className: 'shrink-0 font-medium', children: rows.length > 1 ? paneT('approval.waitingN', rows.length) : paneT('approval.waiting') }),
      jsx('span', { className: 'min-w-0 truncate font-mono text-(--ui-text-tertiary)', title: label, children: label })
    ]
  })
}

const MAX_TODOS = 12
const EMPTY_TODOS = []
const TODO_STATUSES = new Set(['pending', 'in_progress', 'completed', 'cancelled'])
const TODO_MARKS = { completed: '✓', in_progress: '◐', cancelled: '✕', pending: '○' }
const $todos = atom(EMPTY_TODOS)
let todoRevision = -1

function applyTodoUpdated(event) {
  if (!matchesSession(event?.session_id, event?.profile)) return
  const payload = event?.payload
  const revision = Number.isFinite(payload?.revision) ? payload.revision : 0
  if (revision < todoRevision) return
  todoRevision = revision
  const rows = Array.isArray(payload?.todos) ? payload.todos : []
  const items = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const id = String(row.id ?? '').trim()
    const content = String(row.content ?? '').trim()
    const status = typeof row.status === 'string' && TODO_STATUSES.has(row.status) ? row.status : ''
    if (!id || !content || !status) continue
    const parent = String(row.parent ?? '').trim()
    items.push({ id, content, status, nested: Boolean(parent) && parent !== id })
    if (items.length === MAX_TODOS) break
  }
  $todos.set(items)
}

function snapshotTodos() {
  return $todos.get()
}

function resetTodos() {
  todoRevision = -1
  if ($todos.get().length > 0) $todos.set(EMPTY_TODOS)
}

function PlanBlock({ items }) {
  if (!items || items.length === 0) return null
  const done = items.filter(item => item.status === 'completed').length
  return jsxs('div', {
    'data-trajectory-plan': 'true',
    className: 'mx-1 mb-1 rounded-md border border-(--ui-stroke-secondary) px-1.5 py-1',
    children: [
      jsxs('div', { className: 'flex items-baseline gap-1 text-[0.6875rem] text-(--ui-text-tertiary)', children: [
        jsx('span', { className: 'font-medium text-(--ui-text-secondary)', children: paneT('plan.title') }),
        jsx('span', { className: 'tabular-nums', children: `${done}/${items.length}` })
      ] }),
      jsx('div', { className: 'mt-0.5 flex flex-col', children: items.map(item => jsxs('div', {
        key: item.id,
        title: item.content,
        className: 'flex items-baseline gap-1 text-[0.6875rem]',
        style: { paddingLeft: item.nested ? '8px' : '0' },
        children: [
          jsx('span', {
            className: 'shrink-0',
            style: { color: item.status === 'completed' ? 'var(--ui-text-tertiary)' : item.status === 'in_progress' ? 'var(--ui-accent)' : 'var(--ui-text-quaternary)' },
            children: TODO_MARKS[item.status]
          }),
          jsx('span', {
            className: item.status === 'completed' || item.status === 'cancelled' ? 'min-w-0 truncate text-(--ui-text-tertiary)' : 'min-w-0 truncate text-(--ui-text-secondary)',
            style: item.status === 'cancelled' ? { textDecoration: 'line-through' } : undefined,
            children: item.content
          })
        ]
      }, item.id)) })
    ]
  })
}

/** The pane tab label. `title` is sampled once at register, so a localized tab
 *  has to come from `data.tabTitle`, which re-renders on a locale switch. */
function TrajectoryTabTitle() {
  useTranslate()
  return paneT('panel.title')
}

function TrajectoryPanel() {
  // Follows `display.language`: the host re-renders this pane on a locale switch.
  useTranslate()
  const state = useValue($state)
  const stream = useValue($stream)
  const agents = useValue($agents)
  const approvals = useValue($approvals)
  const todos = useValue($todos)
  const sessionId = useValue(host.state.focusedSessionId)
  const profile = useValue(host.state.focusedSessionProfile)
  const scrollRef = useRef(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    stickToBottom.current = true
    void loadTrajectory(sessionId, profile)
  }, [sessionId, profile])

  const entries = state.sessionId === sessionId ? state.entries : []
  useEffect(() => {
    const element = scrollRef.current
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight
  }, [entries, sessionId, state.loading, stream.text.length, stream.reasoning.length])

  if (!sessionId) {
    return jsxs('div', { className: 'flex h-full flex-col items-center justify-center gap-2 bg-(--ui-surface-background) px-4 text-center', children: [
      jsx('div', { className: 'text-[0.8125rem] text-(--ui-text-secondary)', children: paneT('panel.noSession') }),
      jsx('div', { className: 'text-[0.75rem] text-(--ui-text-tertiary)', children: paneT('panel.noSessionHint') })
    ] })
  }

  const toolCount = entries.filter(entry => entry.kind === 'tool').length
  const pinned = [ApprovalBanner({ rows: approvals }), PlanBlock({ items: todos })].filter(Boolean)
  return jsxs('div', {
    className: 'flex h-full flex-col bg-(--ui-surface-background) text-(--ui-text-primary)',
    children: [
    jsxs('div', { className: 'shrink-0', children: [
      jsxs('div', { className: 'flex items-center gap-2 border-b border-(--ui-stroke-secondary) px-2 py-1.5', children: [
        jsx('div', { className: 'text-sm font-semibold', children: paneT('panel.title') }),
        jsxs('div', { className: 'flex items-baseline gap-2 text-[0.6875rem] tabular-nums text-(--ui-text-tertiary)', children: [
          jsx('span', { title: paneT('panel.latestTitle'), children: latestLabel(entries.length, paneT) }),
          jsx('span', { className: 'border-l border-(--ui-stroke-secondary) pl-2', children: paneT('panel.tools', toolCount) })
        ] }),
        jsx('button', {
          type: 'button',
          disabled: state.loading,
          className: 'ml-auto min-h-7 rounded-md border border-(--ui-stroke-secondary) px-2 text-[0.75rem] text-(--ui-text-secondary) enabled:hover:bg-(--ui-bg-tertiary) disabled:opacity-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ui-accent)',
          onClick: () => { void loadTrajectory(sessionId, profile, { replace: false }) },
          children: state.loading ? paneT('panel.refreshing') : paneT('panel.refresh')
        })
      ] })
    ] }),
    jsxs('div', { className: 'relative min-h-0 flex-1', children: [
    jsxs('div', {
      ref: scrollRef,
      'data-trajectory-scroll': 'true',
      style: { overflowAnchor: 'none' },
      className: 'h-full overflow-auto',
      onScroll: event => {
        const element = event.currentTarget
        stickToBottom.current = isNearBottom(element.scrollTop, element.scrollHeight, element.clientHeight)
      },
      children: [
    state.loading && entries.length === 0
      ? jsx('div', { className: 'px-2 py-2 text-[0.75rem] text-(--ui-text-tertiary)', children: 'Reading session history…' })
      : entries.length === 0
        ? state.notice
          ? jsx('div', { className: 'px-2 py-2 text-[0.75rem] text-(--ui-text-tertiary)', children: state.notice })
          : jsxs('div', { className: 'flex flex-col gap-1 px-2 py-2', children: [
              jsx('div', { className: 'text-[0.75rem] text-(--ui-text-secondary)', children: paneT('panel.empty') }),
              jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: paneT('panel.emptyHint') })
            ] })
        : jsx('div', { className: 'px-1 pt-1', children: entries.map((entry, index) => jsx(EntryRow, { entry, cost: stepCost(entries, index) }, entry.key)) }),
    AgentBlock({ store: agents }),
    stream.text || stream.reasoning
      ? StreamTail({ stream })
      : null,
    state.activity === 'generating'
      ? jsx('div', { className: 'px-2 py-1 text-[0.6875rem] text-(--ui-accent)', children: 'Assistant is responding…' })
      : null,
    state.notice && entries.length > 0
      ? jsx('div', { className: 'px-2 py-1 text-[0.6875rem] text-(--ui-text-quaternary)', children: state.notice })
      : null,
    entries.length > 0
      ? jsx('div', { className: 'border-t border-(--ui-stroke-secondary) px-2 py-2 text-[0.6875rem] text-(--ui-text-tertiary)', children: paneT('panel.footer') })
      : null
    ] }),
    pinned.length > 0
      ? jsx('div', { className: 'pointer-events-none absolute inset-x-0 top-0 z-10', children: jsx('div', {
        className: 'pointer-events-auto flex flex-col gap-1 border-b border-(--ui-stroke-secondary) bg-(--ui-surface-background) px-1 pb-1 pt-1 shadow-[0_1px_2px_rgba(0,0,0,0.08)]',
        children: pinned
      }) })
      : null
    ] })
  ] })
}

export default {
  id: ID,
  name: 'Trajectory',
  defaultEnabled: true,
  register(ctx) {
    // Strings follow `display.language`; the host drops the bundles on unload.
    if (ctx.i18n && typeof ctx.i18n.register === 'function') {
      ctx.onDispose(ctx.i18n.register(BUNDLES))
    }
    ctx.onEvent('message.start', applyMessageStart)
    ctx.onEvent('tool.start', applyToolStart)
    ctx.onEvent('tool.complete', applyToolComplete)
    ctx.onEvent('tool.progress', applyToolProgress)
    ctx.onEvent('message.delta', applyStreamDelta('text'))
    ctx.onEvent('reasoning.delta', applyStreamDelta('reasoning'))
    ctx.onEvent('subagent.start', applySubagentSpawn)
    ctx.onEvent('subagent.spawn_requested', applySubagentSpawn)
    ctx.onEvent('subagent.tool', applySubagentTool)
    ctx.onEvent('subagent.progress', applySubagentTool)
    ctx.onEvent('subagent.complete', applySubagentComplete)
    ctx.onEvent('approval.cancelled', applyApprovalCancelled)
    ctx.onEvent('todo.updated', applyTodoUpdated)
    ctx.onEvent('message.complete', event => {
      const sessionId = event?.session_id
      const profile = event?.profile
      if (!sessionId || !matchesSession(sessionId, profile)) return
      applyMessageComplete(event)
      void loadTrajectory(sessionId, profile ?? $state.get().profile, { replace: false })
    })
    ctx.register({
      id: 'panel',
      area: 'panes',
      title: paneT('panel.title'),
      data: {
        placement: 'right',
        width: '380px',
        tabTitle: () => jsx(TrajectoryTabTitle, {}),
        tabTitleText: () => paneT('panel.title')
      },
      render: () => jsx(TrajectoryPanel, {})
    })

    // Placement repair: a pane that was once closed keeps a dismissal record
    // across restarts, so this plugin would load yet never appear. Clear it on
    // every load instead of remembering a flag — this plugin keeps no state of
    // its own, on disk or elsewhere.
    try {
      if (typeof host.undismissPane === 'function') host.undismissPane(`${ID}:panel`)
    } catch {
      // Older desktops without undismissPane: leave the layout alone.
    }
  }
}
