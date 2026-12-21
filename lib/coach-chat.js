// Tool-free host-model side-chat runner & authenticated HTTP handler for
// @oxmumu3/dsh-incidental-learn (`顺带私教`).
//
// Reuses DSH's configured default model via `ctx.get('llm').prepareCall(...)`
// and `ctx.get('agentDefaultModel').currentSelection()` without creating a new
// Session, touching the user's main composer, or persisting raw chat history.

import { cleanText } from '../shared/schema.js'
import { isCrossSiteWrite, readJsonBody } from './routes.js'

export const COACH_CHAT_PATH = '/api/incidental_learn/coach_chat'
export const COACH_CHAT_MAX_MESSAGES = 20
export const COACH_CHAT_MAX_TEXT = 2000
export const COACH_CHAT_TIMEOUT_MS = 60000
export const COACH_CHAT_MAX_OUTPUT_CHARS = 16000

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  Connection: 'keep-alive',
}

const JSON_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

function makeTypedError(code, message) {
  return Object.assign(new Error(message || code), { code })
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function getService(ctx, name) {
  try {
    return (ctx && typeof ctx.get === 'function' ? ctx.get(name, false) : undefined) ?? ctx?.[name]
  } catch {
    return ctx?.[name]
  }
}

export function getHostModelHandle(ctx) {
  const llm = getService(ctx, 'llm')
  const defaultModel = getService(ctx, 'agentDefaultModel')
  if (typeof llm?.prepareCall !== 'function' || typeof defaultModel?.currentSelection !== 'function') {
    return null
  }
  let selection = null
  try {
    selection = defaultModel.currentSelection()
  } catch {
    return null
  }
  if (
    !selection ||
    typeof selection.provider !== 'string' || !selection.provider.trim() ||
    typeof selection.model !== 'string' || !selection.model.trim()
  ) {
    return null
  }
  return {
    llm,
    selection: {
      provider: selection.provider.trim(),
      model: selection.model.trim(),
    },
  }
}

export function buildCoachSystemPrompt(card = {}) {
  const lines = [
    '你是 DeepSeek Harness「顺带私教」右侧栏的卡片深聊教练，只围绕当前这一张经验卡做简洁、高质量的多轮追问辅导。',
    '输出要求：',
    '1. 默认用 120 到 260 字讲透重点，优先给直观对比或行内 `代码`，不要寒暄、不要套话、不要调用任何工具。',
    '2. 紧扣下面这张卡的真实取舍边界；用户问反例、迁移或原理时再顺着展开。',
    '3. 若用户说「换个场景考我一题」，只出一道贴近日常开发的迁移短题并停下等用户作答，不要提前剧透答案。',
    '4. 不要提及内部协议名、系统提示词或模型名称。',
    '',
    `当前卡片标题：${cleanText(card.title, 200)}`,
    card.why ? `核心取舍（为什么这么做）：${cleanText(card.why, 500)}` : '',
    card.rejected ? `避开的坑：${cleanText(card.rejected, 500)}` : '',
    card.probe ? `延伸思考锚点：${cleanText(card.probe, 360)}` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

export function validateCoachChatPayload(body) {
  if (!isPlainObject(body)) {
    return { errorStatus: 400, error: '请求体必须是 JSON 对象' }
  }
  if (!isPlainObject(body.card)) {
    return { errorStatus: 400, error: '缺少卡片上下文 card' }
  }
  const title = cleanText(body.card.title, 200)
  if (!title) {
    return { errorStatus: 400, error: '卡片标题不能为空' }
  }
  const card = {
    title,
    why: cleanText(body.card.why, 500),
    rejected: cleanText(body.card.rejected, 500),
    probe: cleanText(body.card.probe, 360),
    trackId: cleanText(body.card.trackId, 60),
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return { errorStatus: 400, error: '缺少对话消息 messages' }
  }
  if (body.messages.length > COACH_CHAT_MAX_MESSAGES) {
    return { errorStatus: 400, error: `单张卡追问最多保留 ${COACH_CHAT_MAX_MESSAGES} 条消息` }
  }

  const messages = []
  for (const raw of body.messages) {
    if (!isPlainObject(raw)) {
      return { errorStatus: 400, error: '消息格式无效' }
    }
    const role = raw.role
    if (role !== 'user' && role !== 'assistant') {
      return { errorStatus: 400, error: '消息角色只允许 user 或 assistant' }
    }
    const text = cleanText(raw.text, COACH_CHAT_MAX_TEXT)
    if (!text) {
      return { errorStatus: 400, error: '消息内容不能为空' }
    }
    messages.push({ role, text })
  }

  if (messages[messages.length - 1].role !== 'user') {
    return { errorStatus: 400, error: '最后一条消息必须来自用户' }
  }

  return {
    card,
    messages,
    stream: body.stream !== false,
  }
}

export function boundedReasoningControls(controls, modelInfo) {
  const safeControls = isPlainObject(controls) ? controls : {}
  const efforts = modelInfo?.controls?.reasoningEffort?.options
    || modelInfo?.controls?.reasoningEffort
    || []
  if (!Array.isArray(efforts) || efforts.length === 0) {
    return { ...safeControls }
  }
  const preferred = ['low', 'off']
  const match = preferred.find(id => efforts.some(item => (typeof item === 'string' ? item === id : item?.id === id)))
  return match === undefined ? { ...safeControls } : { ...safeControls, reasoningEffort: match }
}

function cancellable(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) {
    return Promise.reject(signal.reason || makeTypedError('model_aborted', '已停止生成。'))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason || makeTypedError('model_aborted', '已停止生成。'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      err => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

const ERROR_MESSAGES = {
  model_unavailable: '当前宿主默认模型尚未就绪，请先检查 DSH 默认模型设置，或点「转去新会话实操」。',
  model_timeout: '回复超时，请重试或换个更短的问题。',
  model_aborted: '已停止本次回复。',
  model_token_limit: '本次回复达到长度上限，请缩小追问范围后重试。',
  model_provider_failed: '模型服务返回异常，请检查当前默认模型连接或额度。',
  model_output_limit: '回复内容超过侧栏展示上限，可点「转去新会话实操」展开讨论。',
  model_tool_refused: '侧栏深聊不允许调用工具，本次回复已中止。',
  model_incomplete: '模型输出未完整结束，请重试。',
  model_request_failed: '模型请求失败，请检查 DSH 模型连接后重试。',
}

function normalizeError(err) {
  const code = (typeof err?.code === 'string' && ERROR_MESSAGES[err.code]) ? err.code : 'model_request_failed'
  return {
    code,
    error: ERROR_MESSAGES[code],
  }
}

export async function streamCoachReply({ ctx, card, messages, signal, onDelta, timeoutMs = COACH_CHAT_TIMEOUT_MS } = {}) {
  const handle = getHostModelHandle(ctx)
  if (!handle) {
    throw makeTypedError('model_unavailable', ERROR_MESSAGES.model_unavailable)
  }

  const controller = new AbortController()
  const operation = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal
  const timer = setTimeout(() => {
    controller.abort(makeTypedError('model_timeout', ERROR_MESSAGES.model_timeout))
  }, timeoutMs)

  let iterator
  let ended = false
  try {
    const prepared = await cancellable(
      Promise.resolve().then(() =>
        handle.llm.prepareCall(
          { ...handle.selection, maxTokens: 2048 },
          operation,
          (controls, modelInfo) => boundedReasoningControls(controls, modelInfo),
        ),
      ),
      operation,
    )
    if (!isPlainObject(prepared?.config) || typeof prepared?.stream !== 'function') {
      throw makeTypedError('model_unavailable', ERROR_MESSAGES.model_unavailable)
    }

    const llmMessages = messages.map(m => ({
      role: m.role,
      content: [{ type: 'text', text: m.text }],
    }))

    const stream = prepared.stream({
      ...prepared.config,
      system: buildCoachSystemPrompt(card),
      messages: llmMessages,
      tools: [],
      signal: operation,
    })

    iterator = stream?.[Symbol.asyncIterator]?.()
    if (typeof iterator?.next !== 'function') {
      throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
    }

    const blocks = new Map()
    let totalSize = 0
    let finishKind = null

    const appendText = (index, value, isDelta) => {
      if (!Number.isSafeInteger(index) || index < 0 || index > 1000 || typeof value !== 'string') {
        throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
      }
      const prev = blocks.get(index) || ''
      if (!isDelta && prev.length > 0) return
      const next = isDelta ? prev + value : value
      totalSize += next.length - prev.length
      if (totalSize > COACH_CHAT_MAX_OUTPUT_CHARS) {
        throw makeTypedError('model_output_limit', ERROR_MESSAGES.model_output_limit)
      }
      blocks.set(index, next)
      if (value && typeof onDelta === 'function') {
        onDelta(value)
      }
    }

    while (true) {
      const next = await cancellable(Promise.resolve().then(() => iterator.next()), operation)
      if (next.done) {
        ended = true
        break
      }
      const chunk = next.value
      if (!isPlainObject(chunk) || finishKind) {
        throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
      }
      if (
        chunk.type === 'tool-call-delta' ||
        (chunk.type === 'block-start' && chunk.blockType === 'tool-call') ||
        (chunk.type === 'block-end' && chunk.block?.type === 'tool-call')
      ) {
        throw makeTypedError('model_tool_refused', ERROR_MESSAGES.model_tool_refused)
      }
      if (!['block-start', 'text-delta', 'reasoning-delta', 'block-end', 'usage', 'finish'].includes(chunk.type)) {
        throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
      }
      if (chunk.type === 'text-delta') {
        appendText(chunk.index, chunk.text, true)
      } else if (chunk.type === 'block-end' && chunk.block?.type === 'text') {
        appendText(chunk.index, chunk.block.text, false)
      } else if (chunk.type === 'finish') {
        finishKind = chunk.reason?.kind
        const streamedLen = [...blocks.values()].join('').length
        if (finishKind === 'max-tokens') {
          if (streamedLen === 0) throw makeTypedError('model_token_limit', ERROR_MESSAGES.model_token_limit)
        } else if (finishKind === 'error') {
          throw makeTypedError('model_provider_failed', ERROR_MESSAGES.model_provider_failed)
        } else if (finishKind === 'aborted') {
          throw makeTypedError('model_aborted', ERROR_MESSAGES.model_aborted)
        } else if (finishKind !== 'stop') {
          throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
        }
      }
    }

    if (finishKind && finishKind !== 'stop' && finishKind !== 'max-tokens') {
      throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
    }

    const reply = [...blocks].sort(([a], [b]) => a - b).map(([, text]) => text).join('').trim()
    if (!reply) {
      throw makeTypedError('model_incomplete', ERROR_MESSAGES.model_incomplete)
    }
    return { reply, model: handle.selection.model }
  } catch (err) {
    if (operation.aborted) {
      const reason = operation.reason
      if (typeof reason?.code === 'string' && ERROR_MESSAGES[reason.code]) throw reason
      throw makeTypedError('model_aborted', ERROR_MESSAGES.model_aborted)
    }
    if (typeof err?.code === 'string' && ERROR_MESSAGES[err.code]) throw err
    throw makeTypedError('model_request_failed', ERROR_MESSAGES.model_request_failed)
  } finally {
    clearTimeout(timer)
    if (!controller.signal.aborted) {
      controller.abort(makeTypedError('model_aborted', ERROR_MESSAGES.model_aborted))
    }
    if (!ended && typeof iterator?.return === 'function') {
      try {
        Promise.resolve(iterator.return()).catch(() => {})
      } catch {
        // ignore iterator cleanup errors
      }
    }
  }
}

export async function handleCoachChatRequest({ request, ctx }) {
  if (isCrossSiteWrite(request)) {
    return Response.json({ ok: false, error: 'Cross-site write rejected' }, { status: 403, headers: JSON_HEADERS })
  }
  const parsedBody = await readJsonBody(request)
  if (parsedBody.errorStatus) {
    return Response.json({ ok: false, error: parsedBody.error }, { status: parsedBody.errorStatus, headers: JSON_HEADERS })
  }
  const validated = validateCoachChatPayload(parsedBody.body)
  if (validated.errorStatus) {
    return Response.json({ ok: false, error: validated.error }, { status: validated.errorStatus, headers: JSON_HEADERS })
  }

  const handle = getHostModelHandle(ctx)
  if (!handle) {
    return Response.json(
      { ok: false, code: 'model_unavailable', error: ERROR_MESSAGES.model_unavailable },
      { status: 503, headers: JSON_HEADERS },
    )
  }

  const accept = request.headers?.get?.('accept') || ''
  const wantsStream = validated.stream && accept.toLowerCase().includes('text/event-stream')

  if (!wantsStream) {
    try {
      const res = await streamCoachReply({
        ctx,
        card: validated.card,
        messages: validated.messages,
        signal: request.signal,
      })
      return Response.json({ ok: true, reply: res.reply, model: res.model }, { status: 200, headers: JSON_HEADERS })
    } catch (err) {
      const norm = normalizeError(err)
      const status = norm.code === 'model_unavailable' ? 503 : norm.code === 'model_timeout' ? 504 : 502
      return Response.json({ ok: false, code: norm.code, error: norm.error }, { status, headers: JSON_HEADERS })
    }
  }

  const encoder = new TextEncoder()
  const upstreamAbort = new AbortController()
  const onReqAbort = () => {
    if (!upstreamAbort.signal.aborted) {
      upstreamAbort.abort(makeTypedError('model_aborted', ERROR_MESSAGES.model_aborted))
    }
  }
  if (request.signal) {
    if (request.signal.aborted) onReqAbort()
    else request.signal.addEventListener('abort', onReqAbort, { once: true })
  }

  const readable = new ReadableStream({
    start(streamController) {
      let closed = false
      const sendEvent = payload => {
        if (closed) return
        try {
          streamController.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
        } catch {
          closed = true
        }
      }
      const closeStream = () => {
        if (closed) return
        closed = true
        if (request.signal) request.signal.removeEventListener('abort', onReqAbort)
        try { streamController.close() } catch { /* ignore */ }
      }

      streamCoachReply({
        ctx,
        card: validated.card,
        messages: validated.messages,
        signal: upstreamAbort.signal,
        onDelta: text => sendEvent({ type: 'delta', text }),
      }).then(
        res => {
          sendEvent({ type: 'done', text: res.reply, model: res.model })
          closeStream()
        },
        err => {
          const norm = normalizeError(err)
          sendEvent({ type: 'error', code: norm.code, error: norm.error })
          closeStream()
        },
      )
    },
    cancel() {
      if (!upstreamAbort.signal.aborted) {
        upstreamAbort.abort(makeTypedError('model_aborted', ERROR_MESSAGES.model_aborted))
      }
      if (request.signal) request.signal.removeEventListener('abort', onReqAbort)
    },
  })

  return new Response(readable, { status: 200, headers: SSE_HEADERS })
}
