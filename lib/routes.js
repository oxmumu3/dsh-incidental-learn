// Authenticated HTTP routes for @oxmumu3/dsh-incidental-learn (`顺带私教`).
//
// Registered via connection.fetch.register under /api/incidental_learn/*:
//   GET  /api/incidental_learn/view    -> ledger snapshot (or `unchanged: true` via `?sinceVersion=`)
//   POST /api/incidental_learn/action  -> atomic ledger mutations, course plan, export, ensure_practice_workspace
//
// Security guards:
//   - Rejects cross-site POST writes (`Sec-Fetch-Site`, `Origin`) -> 403
//   - Requires JSON Content-Type on POST -> 415
//   - Enforces <= 256KB body limit -> 413

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { COACH_CHAT_PATH, getHostModelHandle, handleCoachChatRequest } from './coach-chat.js'

const MAX_BODY_BYTES = 256 * 1024

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

function jsonReply(payload, status = 200) {
  return Response.json(payload, { status, headers: BASE_HEADERS })
}

export function isCrossSiteWrite(request) {
  const fetchSite = request.headers?.get?.('sec-fetch-site') || ''
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return true
  }
  const origin = request.headers?.get?.('origin') || ''
  if (origin) {
    try {
      const o = new URL(origin)
      if (!['127.0.0.1', 'localhost', '::1'].includes(o.hostname) && !['dsh-app:', 'app:', 'file:'].includes(o.protocol)) {
        return true
      }
    } catch {
      return true
    }
  }
  return false
}

function workspaceRegistry(ctx) {
  return ctx?.get?.('workspaceRegistry', false) || ctx?.workspaceRegistry ||
    ctx?.get?.('workspaces', false) || ctx?.workspaces
}

function listWorkspaces(reg) {
  const raw = typeof reg?.list === 'function' ? reg.list() : reg?.list?.getSnapshot?.()
  const rows = Array.isArray(raw) ? raw : raw?.items
  if (!Array.isArray(rows) || (raw.phase && raw.phase !== 'ready')) throw new Error('工作区列表未就绪，请稍后再试。')
  return rows
}

function workspaceRow(reg, w) {
  const id = w.id || w.workspaceId
  const environmentId = 'defaultEnvironmentId' in w ? w.defaultEnvironmentId : null
  let main = '', directories = [], directoryRevision = null
  try {
    if ('defaultEnvironmentId' in w) {
      // The host owns the primary directory and the order of all resources.
      // A partial environment may provide a label but cannot confirm a target.
      if (typeof environmentId !== 'string' || !environmentId) throw new Error()
      const envs = reg.environments
      main = envs.mainDirectory(environmentId)
      const env = envs.require ? envs.require(environmentId) : envs.get(environmentId)
      if (env.id === environmentId) directories = env.resources.map(r => r.kind === 'dir' && r.path)
    } else {
      main = w.path
      directories = [main]
    }
    if (directories[0] !== main || directories.some(p => typeof p !== 'string' || !path.isAbsolute(p)) ||
        new Set(directories).size !== directories.length) directories = []
    if (directories.length) {
      // A workspace can outlive the directory at its canonical path. Bind the
      // selection to each directory, without invalidating edits to its files.
      const revision = createHash('sha256')
      for (const dir of directories) {
        if (fs.realpathSync.native(dir) !== dir) throw new Error()
        const st = fs.lstatSync(dir, { bigint: true })
        if (!st.isDirectory()) throw new Error()
        revision.update([st.dev, st.ino, st.birthtimeNs].join(':') + ';')
      }
      directoryRevision = revision.digest('hex')
    }
  } catch { directories = [] }
  if (typeof main !== 'string' || !path.isAbsolute(main)) main = ''
  const title = [w.title, w.name].find(s => typeof s === 'string' && s.trim())
  return { id, name: title || path.basename(main) || main || '目录不可用', path: main, environmentId, directories, directoryRevision }
}

export function resolveHostWorkspaces(ctx) {
  try {
    const reg = workspaceRegistry(ctx)
    return listWorkspaces(reg).map(w => workspaceRow(reg, w))
  } catch { return [] }
}

export async function ensurePracticeWorkspace(ctx, store, selection, sessionId) {
  const reg = workspaceRegistry(ctx)
  let rows = listWorkspaces(reg)
  let created = false
  const changed = new Error('练习目录已变化或无法核对，请在工作台重新选择。')
  if (selection !== undefined && selection !== null) {
    if (!selection.id || !Array.isArray(selection.directories)) throw changed
  } else {
    if (sessionId !== undefined || rows.length > 1 || (selection === null && rows.length)) throw changed
    if (!rows.length) {
      const dir = store.practiceWorkspaceDir
      fs.mkdirSync(dir, { recursive: true })
      const expected = fs.realpathSync(dir)
      try {
        if (!await reg.resolveByPath?.(dir)) created = Boolean(await reg.create(dir))
      } catch {
        // A concurrent create is safe only if the exact practice directory won.
      }
      rows = listWorkspaces(reg).filter(w => {
        const row = workspaceRow(reg, w)
        return row.path === expected && row.directories.length === 1
      })
      if (rows.length !== 1) throw changed
    }
    selection = workspaceRow(reg, rows[0])
  }
  const matches = rows.filter(w => (w.id || w.workspaceId) === selection.id)
  if (matches.length !== 1) throw changed
  const row = workspaceRow(reg, matches[0])
  if (!row.id || !row.directories.length || row.path !== selection.path ||
      row.environmentId !== selection.environmentId || row.directoryRevision !== selection.directoryRevision ||
      row.directories.length !== selection.directories.length ||
      row.directories.some((p, i) => p !== selection.directories[i])) throw changed
  if (sessionId !== undefined) {
    if (typeof sessionId !== 'string' || !sessionId || !matches[0].sessionIds?.includes(sessionId)) throw changed
    // Legacy membership already checks the cwd. With environments, sessions
    // remain members even after the main directory changes. Use the host's
    // in-memory header index only for the explicit session check.
    if (row.environmentId !== null &&
        matches[0].getSessionHeaders().find(h => h.id === sessionId)?.cwd !== row.path) throw changed
  }
  return { ...row, workspaceId: row.id, created }
}

export async function readJsonBody(request) {
  const contentType = request.headers?.get?.('content-type') || ''
  if (!contentType.toLowerCase().includes('application/json')) {
    return { errorStatus: 415, error: 'Content-Type must be application/json' }
  }
  const contentLenHeader = Number(request.headers?.get?.('content-length') || '0')
  if (Number.isFinite(contentLenHeader) && contentLenHeader > MAX_BODY_BYTES) {
    return { errorStatus: 413, error: 'Request payload exceeds 256KB limit' }
  }
  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return { errorStatus: 413, error: 'Request payload exceeds 256KB limit' }
  }
  try {
    const body = text ? JSON.parse(text) : {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { errorStatus: 400, error: 'JSON body must be an object' }
    }
    return { body }
  } catch {
    return { errorStatus: 400, error: 'Invalid JSON body' }
  }
}

export async function handleViewRequest({ request, ctx, store }) {
  const url = new URL(request.url, 'http://127.0.0.1')
  const rawSince = url.searchParams.get('sinceVersion')
  const sinceVersion = rawSince !== null && rawSince !== '' ? Number(rawSince) : undefined
  const res = store.getSnapshot({
    sinceVersion: Number.isInteger(sinceVersion) ? sinceVersion : undefined,
  })
  if (res.unchanged) {
    return jsonReply({ ok: true, unchanged: true, version: res.version })
  }
  return jsonReply({
    ok: true,
    unchanged: false,
    snapshot: res.snapshot,
    workspaces: resolveHostWorkspaces(ctx),
    capabilities: {
      ledgerFile: store.ledgerFile,
      exportsDir: store.exportsDir,
      modelAvailable: Boolean(getHostModelHandle(ctx)),
    },
  })
}

export async function handleActionRequest({ request, ctx, store }) {
  if (isCrossSiteWrite(request)) {
    return jsonReply({ ok: false, error: 'Cross-site write rejected' }, 403)
  }
  const parsed = await readJsonBody(request)
  if (parsed.errorStatus) {
    return jsonReply({ ok: false, error: parsed.error }, parsed.errorStatus)
  }
  const body = parsed.body
  const action = String(body.action || '').trim()
  if (!action) {
    return jsonReply({ ok: false, error: 'Missing action field' }, 400)
  }

  try {
    if (action === 'load_sample_pack') {
      const snapshot = await store.loadSamplePack()
      return jsonReply({ ok: true, action, snapshot })
    }
    if (action === 'reset_empty') {
      const snapshot = await store.resetEmpty()
      return jsonReply({ ok: true, action, snapshot })
    }
    if (action === 'capture_candidate') {
      const res = await store.captureCandidate(body.payload || body, {
        auto: Boolean(body.auto),
        cardKey: body.cardKey,
      })
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'save_explicit') {
      const res = await store.saveExplicitItem(body.payload || body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'triage_item') {
      const res = await store.triageDecision(body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'triage_batch') {
      const res = await store.triageBatch(body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'record_micro_drill') {
      const res = await store.recordMicroDrill(body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'record_side_chat_graduation') {
      const res = await store.recordSideChatGraduation(body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'record_checkpoint') {
      const res = await store.recordCheckpoint(body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'dismiss_card') {
      const res = await store.dismissCard(body)
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'undo_last') {
      const res = await store.undoLast({ expectedVersion: body.expectedVersion })
      return jsonReply({ ok: true, action, ...res })
    }
    if (action === 'build_course') {
      const { snapshot } = store.getSnapshot()
      if (!body.trackId) {
        return jsonReply({ ok: true, action, course: snapshot.sprint15m || null, snapshot })
      }
      const track = snapshot.tracks.find(t => t.id === body.trackId) || snapshot.tracks[0]
      return jsonReply({ ok: true, action, course: track ? track.course15m : null, snapshot })
    }
    if (action === 'export_markdown') {
      const exported = store.exportMarkdown({ trackId: body.trackId })
      const { snapshot } = store.getSnapshot()
      return jsonReply({ ok: true, action, exported, snapshot })
    }
    if (action === 'ensure_practice_workspace') {
      const workspace = await ensurePracticeWorkspace(ctx, store, body.selection, body.sessionId)
      return jsonReply({ ok: true, action, workspace, workspaces: resolveHostWorkspaces(ctx) })
    }
    return jsonReply({ ok: false, error: `Unknown action: ${action}` }, 400)
  } catch (err) {
    return jsonReply({ ok: false, error: err instanceof Error ? err.message : String(err) }, 400)
  }
}

function mergeRouteCtx(scope, ctx) {
  if (!scope || scope === ctx) return ctx
  if (!ctx) return scope
  const safeGet = (target, name, required) => {
    try {
      return typeof target?.get === 'function' ? target.get(name, required) : undefined
    } catch {
      return undefined
    }
  }
  const safeProp = (target, prop) => {
    try {
      return target?.[prop]
    } catch {
      return undefined
    }
  }
  return new Proxy({}, {
    get(_target, prop) {
      if (prop === 'get') {
        return (name, required = false) => {
          const fromScope = safeGet(scope, name, false)
          if (fromScope !== undefined && fromScope !== null) return fromScope
          return safeGet(ctx, name, required)
        }
      }
      const fromScope = safeProp(scope, prop)
      if (fromScope !== undefined && fromScope !== null) return fromScope
      return safeProp(ctx, prop)
    },
  })
}

export function registerLearnRoutes(scope, { ctx, store }) {
  const conn = scope?.connection ?? scope?.get?.('connection', false) ?? null
  if (!conn?.fetch?.register) return undefined
  const routeCtx = mergeRouteCtx(scope, ctx)

  const offView = conn.fetch.register({
    path: '/api/incidental_learn/view',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: request => handleViewRequest({ request, ctx: routeCtx, store }),
  })

  const offAction = conn.fetch.register({
    path: '/api/incidental_learn/action',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: request => handleActionRequest({ request, ctx: routeCtx, store }),
  })

  const offCoachChat = conn.fetch.register({
    path: COACH_CHAT_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: request => handleCoachChatRequest({ request, ctx: routeCtx }),
  })

  return () => {
    try { offView?.() } catch { /* ignore */ }
    try { offAction?.() } catch { /* ignore */ }
    try { offCoachChat?.() } catch { /* ignore */ }
  }
}
