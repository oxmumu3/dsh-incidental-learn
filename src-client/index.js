// Client assembly for @oxmumu3/dsh-incidental-learn (`顺带私教`).
// Bundled by scripts/build-client.mjs together with shared/schema.js and src-client/styles.js
// inside window.__ModuleLoader__.load(...) with zero ESM export statements.

var VIEW_URL = '/api/incidental_learn/view'
var ACTION_URL = '/api/incidental_learn/action'
var COACH_CHAT_URL = '/api/incidental_learn/coach_chat'
var WORKBENCH_MASTERY_LABELS = ['0/4 待看', '1/4 已记下', '2/4 测过', '3/4 能复述', '4/4 已吃透']

function loadReact() {
  try {
    var mod = require('react')
    return mod && mod.createElement ? mod : (mod && mod.default) || null
  } catch (_e) {
    return null
  }
}

function getHostService(ctx, name) {
  try {
    return (ctx && typeof ctx.get === 'function' ? ctx.get(name, false) : null) || (ctx && ctx[name]) || null
  } catch (_e) {
    return (ctx && ctx[name]) || null
  }
}

function ensureStyleInjected() {
  if (typeof document === 'undefined') return
  if (document.getElementById(ILP_STYLE_ID)) return
  var el = document.createElement('style')
  el.id = ILP_STYLE_ID
  el.textContent = ILP_CSS
  ;(document.head || document.documentElement).appendChild(el)
}

function fetchJson(url, options) {
  return fetch(url, options).then(function (res) {
    return res.json().catch(function () { return {} }).then(function (data) {
      if (!res.ok || (data && data.ok === false)) {
        throw new Error((data && data.error) || ('HTTP ' + res.status))
      }
      return data
    })
  })
}

function postLearnAction(action, payload) {
  var body = Object.assign({ action: action }, payload || {})
  return fetchJson(ACTION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
}

// Reactive client snapshot store shared by workbench, pill, fences, and right-sidebar drawer.
var AUTO_CAPTURED_KEYS = new Set()

function createClientLedgerBridge() {
  var snapshot = null
  var workspaces = []
  var loading = false
  var error = null
  var listeners = new Set()
  var versionSeen = null

  function emit() {
    listeners.forEach(function (fn) {
      try { fn({ snapshot: snapshot, workspaces: workspaces, loading: loading, error: error }) } catch (_e) {}
    })
  }

  function setSnapshot(next, nextWorkspaces) {
    if (!next) return
    if (typeof versionSeen === 'number' && next.version < versionSeen) return
    snapshot = next
    if (Array.isArray(nextWorkspaces)) workspaces = nextWorkspaces
    versionSeen = next.version
    error = null
    loading = false
    emit()
  }

  function refresh(force) {
    var qs = (!force && typeof versionSeen === 'number') ? ('?sinceVersion=' + versionSeen) : ''
    loading = !snapshot
    return fetchJson(VIEW_URL + qs, { headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (!res.unchanged && res.snapshot) {
          setSnapshot(res.snapshot, res.workspaces)
        } else {
          if (Array.isArray(res.workspaces)) workspaces = res.workspaces
          loading = false
          error = null
          emit()
        }
        return res
      })
      .catch(function (err) {
        loading = false
        error = err && err.message ? err.message : String(err)
        emit()
        throw err
      })
  }

  function runAction(action, payload) {
    return postLearnAction(action, payload).then(function (res) {
      if (res && res.snapshot) setSnapshot(res.snapshot, res.workspaces)
      return res
    })
  }

  function subscribe(fn) {
    listeners.add(fn)
    return function () { listeners.delete(fn) }
  }

  return {
    getState: function () { return { snapshot: snapshot, workspaces: workspaces, loading: loading, error: error } },
    refresh: refresh,
    runAction: runAction,
    subscribe: subscribe,
    setSnapshot: setSnapshot,
  }
}

// A drawer points to one card and keeps its own side-chat history.
function createCoachSessionStore() {
  var cards = new Map()
  var chatStates = new Map()
  var nextKey = 0
  var listeners = new Set()

  function notify() {
    listeners.forEach(function (fn) {
      try { fn() } catch (_e) {}
    })
  }

  return {
    setPayload: function (sessionId, cardKey, cardData) {
      var record = { sessionId: sessionId || '', cardKey: cardKey || '', card: cardData, entryId: String(++nextKey) }
      cards.set(record.entryId, record)
      if (cards.size > 128) {
        var oldestKey = cards.keys().next().value
        cards.delete(oldestKey)
        chatStates.delete(oldestKey)
      }
      notify()
      return record
    },
    getPayload: function (sessionId, cardKey, entryId) {
      if (entryId) {
        var exact = cards.get(entryId)
        return exact && exact.sessionId === sessionId && exact.cardKey === cardKey ? exact : null
      }
      if (!sessionId) return null
      // Older tabs did not carry an entry id. Only match in the same session.
      var found = null
      cards.forEach(function (row) {
        if (row.sessionId === sessionId && (!cardKey || row.cardKey === cardKey)) found = row
      })
      return found
    },
    getChatState: function (entryId) {
      return (entryId && chatStates.get(entryId)) || { messages: [], graduated: false, receipt: null }
    },
    setChatState: function (entryId, nextState) {
      if (!entryId) return
      chatStates.set(entryId, nextState)
    },
    subscribe: function (fn) {
      listeners.add(fn)
      return function () { listeners.delete(fn) }
    },
  }
}

function buildSideStarterChips(card) {
  var probe = card && typeof card.probe === 'string' ? card.probe.trim() : ''
  var firstChip = (probe && probe.length <= 38) ? probe : '把核心原因用大白话讲透'
  return [
    firstChip,
    '什么时候不该用这套方案？举个反例',
    '换个场景考我一题',
  ]
}

function renderInlineRichSegments(h, line, keyPrefix) {
  var out = []
  var re = /(`[^`]+`|\*\*[^*]+\*\*)/g
  var lastIndex = 0
  var match
  var idx = 0
  while ((match = re.exec(line)) !== null) {
    if (match.index > lastIndex) {
      out.push(line.slice(lastIndex, match.index))
    }
    var token = match[0]
    if (token.charAt(0) === '`') {
      out.push(h('code', { key: keyPrefix + '-c-' + (idx++) }, token.slice(1, -1)))
    } else {
      out.push(h('strong', { key: keyPrefix + '-b-' + (idx++) }, token.slice(2, -2)))
    }
    lastIndex = re.lastIndex
  }
  if (lastIndex < line.length) {
    out.push(line.slice(lastIndex))
  }
  return out
}

function renderSideRichText(h, text) {
  var raw = String(text || '').replace(/\r\n/g, '\n')
  var paragraphs = raw.split(/\n{2,}/)
  return paragraphs.map(function (para, pIdx) {
    var lines = para.split('\n')
    var children = []
    lines.forEach(function (line, lIdx) {
      if (lIdx > 0) children.push(h('br', { key: 'br-' + pIdx + '-' + lIdx }))
      var segs = renderInlineRichSegments(h, line, 'p' + pIdx + 'l' + lIdx)
      segs.forEach(function (seg) { children.push(seg) })
    })
    return h('p', { key: 'p-' + pIdx }, children)
  })
}

function streamCoachChat(options) {
  var card = options.card
  var messages = options.messages
  var signal = options.signal
  var onDelta = options.onDelta

  return fetch(COACH_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify({
      card: {
        title: card.title,
        why: card.why,
        rejected: card.rejected,
        probe: card.probe,
        trackId: card.trackId,
      },
      messages: messages,
      stream: true,
    }),
    signal: signal,
  }).then(function (res) {
    var ctype = (res.headers && res.headers.get && res.headers.get('content-type')) || ''
    if (!res.ok) {
      return res.json().catch(function () { return {} }).then(function (data) {
        var err = new Error((data && data.error) || ('HTTP ' + res.status))
        if (data && data.code) err.code = data.code
        throw err
      })
    }
    if (ctype.toLowerCase().indexOf('text/event-stream') >= 0 && res.body && typeof res.body.getReader === 'function') {
      var reader = res.body.getReader()
      var decoder = new TextDecoder('utf-8')
      var buffer = ''
      var accumulated = ''
      var finished = false
      var finalReply = ''
      var finalModel = ''

      function handleLine(rawLine) {
        var line = rawLine.trim()
        if (line.indexOf('data:') !== 0) return
        var jsonStr = line.slice(5).trim()
        if (!jsonStr) return
        var evt
        try { evt = JSON.parse(jsonStr) } catch (_e) { return }
        if (!evt || typeof evt !== 'object') return
        if (evt.type === 'delta' && typeof evt.text === 'string') {
          accumulated += evt.text
          if (typeof onDelta === 'function') onDelta(evt.text, accumulated)
        } else if (evt.type === 'done') {
          finished = true
          finalReply = typeof evt.text === 'string' && evt.text ? evt.text : accumulated
          finalModel = evt.model || ''
        } else if (evt.type === 'error') {
          var err = new Error(evt.error || '模型请求失败，请重试。')
          if (evt.code) err.code = evt.code
          throw err
        }
      }

      function pump() {
        return reader.read().then(function (chunk) {
          if (chunk.done) {
            buffer += decoder.decode()
            if (buffer) {
              buffer.split('\n').forEach(handleLine)
              buffer = ''
            }
            var replyText = (finalReply || accumulated).trim()
            if (!finished || !replyText) {
              throw new Error('回复流提前中断，请重试。')
            }
            return { reply: replyText, model: finalModel }
          }
          buffer += decoder.decode(chunk.value, { stream: true })
          var parts = buffer.split('\n')
          buffer = parts.pop() || ''
          parts.forEach(handleLine)
          return pump()
        })
      }

      return pump()
    }

    return res.json().then(function (data) {
      if (!data || data.ok === false || typeof data.reply !== 'string' || !data.reply.trim()) {
        var err = new Error((data && data.error) || '模型回复格式异常，请重试。')
        if (data && data.code) err.code = data.code
        throw err
      }
      if (typeof onDelta === 'function') onDelta(data.reply, data.reply)
      return { reply: data.reply, model: data.model || '' }
    })
  })
}

function makeMasteryMeter(h, tier, customLabel) {
  var isZero = tier === 0 || tier === '0'
  var safeTier = isZero ? 0 : clampTier(tier || 1)
  var label = customLabel || (isZero ? '0/4 新抓到 · 未看' : (MASTERY_LABELS[safeTier] || MASTERY_LABELS[1]))
  return h('span', { className: 'ilp-meter', 'data-tier': String(safeTier) },
    h('span', { className: 'ilp-bars', 'aria-hidden': 'true' },
      h('span', null),
      h('span', null),
      h('span', null),
      h('span', null),
    ),
    h('span', { className: 'ilp-meter-label' }, label),
  )
}

function renderBlindOptions(h, quiz, testIdPrefix, selectedKey, revealed, onPick) {
  return h('div', { className: 'ilp-quiz-opts' },
    quiz.options.map(function (opt) {
      var cls = 'ilp-quiz-opt'
      if (selectedKey === opt.key) cls += opt.correct ? ' is-correct' : ' is-wrong'
      else if (selectedKey && opt.correct) cls += ' is-correct-hint'
      return h('button', {
        key: opt.key,
        type: 'button',
        className: cls,
        'data-testid': testIdPrefix + opt.key,
        'aria-pressed': selectedKey === opt.key,
        'aria-label': opt.key + ' ' + opt.label + (selectedKey && opt.correct ? '（正确选项）' : ''),
        disabled: revealed,
        onClick: function () { onPick(opt) },
      },
        h('span', { className: 'ilp-opt-key' }, opt.key),
        h('span', { className: 'ilp-opt-body' }, opt.label),
      )
    }),
  )
}

function sourceTag(h, source) {
  var info = SOURCE_META[normalizeSource(source)] || SOURCE_META.manual
  return h('span', { className: 'ilp-tag outline' }, info.label)
}

function epistemicTag(h, epistemic) {
  var norm = normalizeEpistemic(epistemic)
  var info = EPISTEMIC_META[norm] || EPISTEMIC_META.inferred
  var tone = norm === 'verified' ? 'ok' : (norm === 'explicit' ? 'run' : 'wait')
  return h('span', { className: 'ilp-tag ' + tone }, info.label)
}

function hashCardKey(parsed, sessionId) {
  // Keep the old key for looking up decisions made before session scoping.
  var base = sessionId
    ? JSON.stringify([sessionId, parsed.id, parsed.title, parsed.trackId, parsed.why, parsed.rejected, parsed.probe])
    : (parsed.id || parsed.title || 'shield-card')
  var second = 1
  var hVal = 0
  for (var i = 0; i < base.length; i += 1) {
    hVal = ((hVal << 5) - hVal + base.charCodeAt(i)) | 0
    second = (Math.imul(second, 16777619) ^ base.charCodeAt(i)) >>> 0
  }
  if (sessionId) return 'card2-' + (hVal >>> 0).toString(36) + '-' + second.toString(36)
  return 'card-' + Math.abs(hVal).toString(36)
}

function samePracticeTarget(a, b) {
  return a && b && a.id === b.id && a.path === b.path && a.environmentId === b.environmentId &&
    a.directoryRevision === b.directoryRevision && Array.isArray(a.directories) && a.directories.length && JSON.stringify(a.directories) === JSON.stringify(b.directories)
}

function practiceLabel(ws) {
  return ws.name + ' · ' + (ws.directories && ws.directories.length ? ws.directories.join(' → ') : '目录不可用')
}

async function confirmPracticeWorkspace(selection, sessionId) {
  // null means the user saw an empty list. Never silently use a newly added project.
  if (selection === undefined) throw new Error('请先在工作台选择练习目录。')
  try {
    var res = await postLearnAction('ensure_practice_workspace', { selection: selection, sessionId: sessionId })
    var ws = res && res.workspace
    if (ws && ws.id && ws.workspaceId === ws.id && samePracticeTarget(selection || ws, ws)) return ws
  } catch (_e) {}
  var err = new Error('无法确认练习目录，请在工作台重新选择。')
  err.practiceChanged = true
  throw err
}

async function openDeepLearnSession(ctx, item, selection, sourceSessionId) {
  var prompt = (item && typeof item.promptOverride === 'string')
    ? item.promptOverride
    : buildDeepLearnStarterPrompt(item)
  var layout = getHostService(ctx, 'layout')
  var ui = getHostService(ctx, 'uiWorkspace')
  var sessions = getHostService(ctx, 'sessions')
  if (!sessions || typeof sessions.create !== 'function' || typeof sessions.retain !== 'function' ||
      typeof sessions.binding !== 'function' || !ui || typeof ui.openSession !== 'function') {
    throw new Error('暂时无法打开独立学习会话，没有发送。')
  }
  var target = await confirmPracticeWorkspace(selection, sourceSessionId)
  var id = await sessions.create({ workspaceId: target.id, agentPreset: 'standard' })
  if (typeof id !== 'string' || !id) throw new Error('未确认新会话，没有发送。')
  var ref = sessions.retain(id, { source: 'controllerOperation', facets: { conversation: true } })
  try {
    await ref.ready
    await confirmPracticeWorkspace(target, id)
    var binding = ref.binding
    if (!binding || binding.sessionId !== id || sessions.binding(id) !== binding ||
        !binding.session || typeof binding.session.prompt !== 'function') {
      throw new Error('学习会话连接已变化，没有发送。')
    }
    // Send only the generated prompt. Never initialize, replace or submit a
    // shared composer draft, even if another tab is opened while we wait.
    var result = await binding.session.prompt([{ type: 'text', text: prompt }], 'queue')
    if (!result || result.ok !== true || !result.value || result.value.accepted !== true) {
      throw new Error('未确认学习会话已接收，请先查看会话记录。')
    }
    try {
      await ui.openSession(id)
      if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(null)
    } catch (_e) {
      throw new Error('学习内容已发送，请在会话列表中打开新会话。')
    }
  } finally {
    ref.release()
  }
}

function renderBrandSproutPaths(h) {
  return [
    h('path', { key: 'bowl', d: 'M4.2 12 C3.4 12.8 3 13.8 3.2 15 C3.6 16.6 5 17.6 6.8 18 L6.2 21.2 L11 18 H16.6 C19 18 20.8 16.2 20.8 14 C20.8 13.2 20.5 12.5 20 12' }),
    h('path', { key: 'sprout', d: 'M12 12.6 V9.2 C8.5 9.2 6.5 6.8 6.2 3.2 C9.8 3.2 12 5.4 12 9.2 C12 5.4 14.2 3.2 17.8 3.2 C17.5 6.8 15.5 9.2 12 9.2' }),
  ]
}

// 1. Sidebar icon (`sidebar.panellist`)
function makeIconComponent(React) {
  return function IncidentalLearnIcon(props) {
    var h = React.createElement
    var size = (props && props.size) || 18
    var active = !!(props && props.active)
    return h('svg', {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: active ? '2' : '1.75',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    }, renderBrandSproutPaths(h))
  }
}

// Native <dialog closedby="any"> Modal #1: Experience Card Details & Evidence
function makeEvidenceDialog(React) {
  return function EvidenceDialog(props) {
    var h = React.createElement
    var dlgRef = React.useRef(null)
    var item = props.item

    React.useEffect(function () {
      var el = dlgRef.current
      if (!el) return
      if (item) {
        if (!el.open && typeof el.showModal === 'function') {
          try { el.showModal() } catch (_e) {}
        }
      } else if (el.open && typeof el.close === 'function') {
        try { el.close() } catch (_e) {}
      }
    }, [item])

    function handleNativeClose() {
      if (props.onClose) props.onClose()
    }

    function handleDialogClick(e) {
      var el = dlgRef.current
      if (!el || !item) return
      // Fallback light-dismiss only where browser lacks HTMLDialogElement closedBy support
      if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        var rect = el.getBoundingClientRect()
        var inside = e.clientX >= rect.left && e.clientX <= rect.right &&
          e.clientY >= rect.top && e.clientY <= rect.bottom
        if (!inside && props.onClose) props.onClose()
      }
    }

    var stages = ['1/4 攒下了', '2/4 讲过一轮', '3/4 能复述', '4/4 能接住追问']
    var currTier = item ? clampTier(item.masteryTier || 1) : 1
    var trackTitle = (item && item.trackTitle) || ''

    return h('dialog', {
      ref: dlgRef,
      id: 'ilp-skill-dialog',
      className: 'ilp-dialog',
      'data-testid': 'ilp-skill-dialog',
      closedby: 'any',
      'aria-labelledby': item ? 'ilp-dlg-heading' : undefined,
      onClose: handleNativeClose,
      onClick: handleDialogClick,
    },
      item ? h(React.Fragment, null,
        h('div', { className: 'ilp-dlg-head' },
          h('div', null,
            h('div', { className: 'ilp-eyebrow' },
              (trackTitle ? (trackTitle + ' · ') : '') + '经验手卡',
            ),
            h('h2', { id: 'ilp-dlg-heading', className: 'ilp-dlg-title', style: { marginTop: '3px' } }, item.title),
          ),
          h('button', {
            type: 'button',
            className: 'ilp-btn ghost sm',
            'data-testid': 'ilp-skill-dialog-x',
            onClick: function () { if (props.onClose) props.onClose() },
          }, '关闭'),
        ),
        h('div', { className: 'ilp-dlg-body' },
          h('div', { className: 'ilp-item-badges', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' } },
            sourceTag(h, item.source),
            epistemicTag(h, item.epistemic),
            makeMasteryMeter(h, item.masteryTier),
          ),
          h('div', { className: 'ilp-stage-track' },
            stages.map(function (lbl, idx) {
              var n = idx + 1
              var cls = 'ilp-stage-node'
              if (n < currTier || (n === 4 && currTier >= 4)) cls += ' done'
              else if (n === currTier) cls += ' curr'
              return h('div', { key: String(n), className: cls }, lbl)
            }),
          ),
          (item.why || item.rejected) ? h('div', { className: 'ilp-compare-grid' },
            item.why ? h('div', { className: 'ilp-compare-card good' },
              h('div', { className: 'ilp-compare-k' }, '核心取舍'),
              item.why,
            ) : null,
            item.rejected ? h('div', { className: 'ilp-compare-card bad' },
              h('div', { className: 'ilp-compare-k' }, '被排除的坑'),
              item.rejected,
            ) : null,
          ) : null,
          item.probe ? h('div', { className: 'ilp-drawer-q' },
            h('span', { className: 'ilp-shield-k', style: { marginRight: '6px' } }, '顺手想一下'),
            item.probe,
          ) : null,
          item.evidenceSummary ? h('div', { className: 'ilp-drawer-fb' },
            h('div', { className: 'ilp-shield-k' }, '学习与过关记录'),
            h('p', null, item.evidenceSummary),
          ) : null,
        ),
        h('div', { className: 'ilp-dlg-foot' },
          h('div', { className: 'ilp-dlg-foot-main' },
            h('button', {
              type: 'button',
              className: 'ilp-btn solid sm',
              'data-testid': 'ilp-skill-dialog-drill',
              onClick: function () {
                var chosen = item
                if (props.onClose) props.onClose()
                if (props.onStartDrill) props.onStartDrill(chosen)
              },
            }, '去会话 1 对 1 闯关升级'),
            h('button', {
              type: 'button',
              className: 'ilp-btn ghost sm',
              'data-testid': 'ilp-skill-dialog-copy',
              onClick: function () {
                var summaryText = [item.title, item.why ? ('核心取舍：' + item.why) : '', item.rejected ? ('避开的坑：' + item.rejected) : ''].filter(Boolean).join('\n')
                if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                  navigator.clipboard.writeText(summaryText).catch(function () {})
                }
                if (props.onCopied) props.onCopied(item.title)
              },
            }, '复制手卡摘要'),
          ),
          h('button', {
            type: 'button',
            className: 'ilp-btn line sm',
            'data-testid': 'ilp-skill-dialog-close',
            onClick: function () { if (props.onClose) props.onClose() },
          }, '完成收起'),
        ),
      ) : null,
    )
  }
}

// Native <dialog closedby="any"> Modal #2: 15-Minute Cross-Topic Sprint Action (replaces old separate Tab)
function makeSprintDialog(React) {
  return function SprintDialog(props) {
    var h = React.createElement
    var dlgRef = React.useRef(null)
    var open = !!(props && props.open)
    var stations = (props && Array.isArray(props.stations)) ? props.stations : []

    React.useEffect(function () {
      var el = dlgRef.current
      if (!el) return
      if (open && stations.length > 0) {
        if (!el.open && typeof el.showModal === 'function') {
          try { el.showModal() } catch (_e) {}
        }
      } else if (el.open && typeof el.close === 'function') {
        try { el.close() } catch (_e) {}
      }
    }, [open, stations.length])

    function handleNativeClose() {
      if (props.onClose) props.onClose()
    }

    function handleDialogClick(e) {
      var el = dlgRef.current
      if (!el || !open) return
      if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        var rect = el.getBoundingClientRect()
        var inside = e.clientX >= rect.left && e.clientX <= rect.right &&
          e.clientY >= rect.top && e.clientY <= rect.bottom
        if (!inside && props.onClose) props.onClose()
      }
    }

    var totalMins = Math.max(5, stations.length * 5)

    return h('dialog', {
      ref: dlgRef,
      id: 'ilp-sprint-dialog',
      className: 'ilp-dialog',
      'data-testid': 'ilp-sprint-dialog',
      closedby: 'any',
      'aria-labelledby': open ? 'ilp-sprint-heading' : undefined,
      onClose: handleNativeClose,
      onClick: handleDialogClick,
    },
      open && stations.length > 0 ? h(React.Fragment, null,
        h('div', { className: 'ilp-dlg-head' },
          h('div', null,
            h('h2', { id: 'ilp-sprint-heading', className: 'ilp-dlg-title' },
              '连抽 ' + stations.length + ' 条考考我（约 ' + totalMins + ' 分钟）',
            ),
          ),
          h('button', {
            type: 'button',
            className: 'ilp-btn ghost sm',
            onClick: function () { if (props.onClose) props.onClose() },
          }, '关闭'),
        ),
        h('div', { className: 'ilp-dlg-body' },
          stations.map(function (st, idx) {
            return h('div', { key: String(st.itemId || idx), className: 'ilp-station' },
              h('div', { className: 'ilp-station-num' }, String(st.station || (idx + 1))),
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: '13.5px', fontWeight: 600, color: 'var(--ilp-ink)', overflowWrap: 'anywhere' } }, st.title),
                h('div', { className: 'ilp-row-sub' }, (st.masteryLabel || '') + ' · ' + (st.focus || '盲测澄清关键取舍')),
              ),
              h('span', { className: 'ilp-eyebrow' }, '约 ' + (st.durationMin || 5) + ' 分钟'),
            )
          }),
        ),
        h('div', { className: 'ilp-dlg-foot' },
          h('button', {
            type: 'button',
            className: 'ilp-btn solid sm',
            'data-testid': 'ilp-sprint-start-btn',
            onClick: function () {
              var picked = stations.slice()
              if (props.onClose) props.onClose()
              if (props.onStartSprint) props.onStartSprint(picked)
            },
          }, '去新会话连考这几条 ->'),
          h('button', {
            type: 'button',
            className: 'ilp-btn line sm',
            'data-testid': 'ilp-sprint-close-btn',
            onClick: function () { if (props.onClose) props.onClose() },
          }, '先不考'),
        ),
      ) : null,
    )
  }
}

async function openStarterChatSession(ctx, selection) {
  var layout = getHostService(ctx, 'layout')
  var uiWorkspace = getHostService(ctx, 'uiWorkspace')
  var sessions = getHostService(ctx, 'sessions')
  var conv = getHostService(ctx, 'conversation') || getHostService(ctx, 'conversations')
  var starterPrompt = '帮我检查一下当前项目的结构与改动方案，如果遇到值得留心的反直觉踩坑或架构设计取舍，干完顺手附一张顺带学习卡。'
  var target = await confirmPracticeWorkspace(selection)
  if (uiWorkspace && typeof uiWorkspace.openWorkspace === 'function') {
    var id
    await uiWorkspace.openWorkspace(target.id, function (sessionId) { id = sessionId })
    if (id && sessions && typeof sessions.binding === 'function' && conv && conv.input &&
        typeof conv.input.requestDraftInitialization === 'function') {
      await confirmPracticeWorkspace(target, id)
      var binding = sessions.binding(id)
      if (!binding || binding.sessionId !== id) throw new Error('会话已变化，没有写入草稿。')
      conv.input.requestDraftInitialization(binding, { prompt: starterPrompt, whenDraftExists: 'preserve' })
    }
  } else if (uiWorkspace && typeof uiWorkspace.startSession === 'function' && target.environmentId === null) {
    uiWorkspace.startSession(target.id, { prompt: starterPrompt, whenDraftExists: 'preserve' })
  } else throw new Error('暂时无法打开练习会话。')
  if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(null)
}

function makeVisualGuideComponent(React) {
  return function VisualGuide(props) {
    var h = React.createElement
    var isEmpty = !!(props && props.isEmpty)
    function makeConnectorSvg(key) {
      return h('div', { key: key, className: 'ilp-step-connector ' + key, 'aria-hidden': 'true' },
        h('span', { className: 'ilp-conn-badge' },
          h('svg', {
            width: 13,
            height: 13,
            viewBox: '0 0 16 16',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: '1.8',
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
            h('path', { d: 'M3.5 8h9' }),
            h('path', { d: 'M9 4.5L12.5 8 9 11.5' }),
          ),
        ),
      )
    }

    return h('div', {
      className: 'ilp-guide-stack',
      'data-testid': 'ilp-visual-guide',
      'data-guide-mode': isEmpty ? 'empty' : 'accumulated',
    },
      // Tier 1: Open Editorial Hero
      h('section', { className: 'ilp-hero' },
        h('div', { className: 'ilp-hero-top' },
          h('span', { className: 'ilp-hero-kicker' }, isEmpty ? '快速上手' : '工作原理'),
          !isEmpty && props && props.onClose ? h('button', {
            type: 'button',
            className: 'ilp-btn ghost xs',
            'data-testid': 'ilp-close-guide-btn',
            onClick: props.onClose,
          }, '收起原理图') : null,
        ),
        h('h2', { className: 'ilp-hero-lead' }, '平时跟 Agent 协作干活，顺手攒下关键经验、10 秒测成自己的本事'),
        h('p', { className: 'ilp-hero-sub' }, '学习卡直接落进同一本手账。单会话限频 · 未看封顶 ' + MAX_AUTO_TRIAGE + ' 条 · 超 ' + MAX_DIRECT_UNREAD + ' 条自动折叠'),
        h('div', { className: 'ilp-onb-cta' },
          h('button', {
            type: 'button',
            className: isEmpty ? 'ilp-btn solid sm' : 'ilp-btn line sm',
            'data-testid': 'ilp-start-chat-cta',
            onClick: function () { if (props && props.onStartChat) props.onStartChat() },
          },
            h('svg', {
              width: 14,
              height: 14,
              viewBox: '0 0 16 16',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: '1.8',
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
              'aria-hidden': 'true',
            }, h('path', { d: 'M3 13l1.2-3.6L11.4 2.2a1.4 1.4 0 0 1 2 2L6.2 11.4 3 13z' })),
            h('span', null, '去新会话派个活试试'),
          ),
          isEmpty ? h('button', {
            type: 'button',
            className: 'ilp-btn line sm',
            'data-testid': 'ilp-load-samples-btn',
            onClick: function () { if (props && props.onLoadSamples) props.onLoadSamples() },
          }, '载入示例数据看看（不耗 Token）') : null,
        ),
      ),

      // Tier 2: Connected 3-Step Visual Storyboard (01 -> 02 -> 03 with subgrid)
      h('div', { className: 'ilp-story-grid' },
        h('article', { className: 'ilp-onb-step ilp-step-col-1' },
          h('div', { className: 'ilp-scene', 'aria-hidden': 'true' },
            h('div', { className: 'ilp-wf-user' },
              h('span', { className: 'ilp-wf-u-pill' },
                h('span', { className: 'ilp-wf-dot-role' }, '你'),
                '帮修列表滚动卡顿',
              ),
              h('span', { className: 'ilp-wf-quiet' }, '普通杂活 0 打扰'),
            ),
            h('div', { className: 'ilp-wf-card' },
              h('div', { className: 'ilp-wf-card-head' },
                h('span', null, '顺带学习卡 · 严选'),
                h('svg', {
                  width: 12,
                  height: 12,
                  viewBox: '0 0 24 24',
                  fill: 'none',
                  stroke: 'currentColor',
                  strokeWidth: '1.9',
                  strokeLinecap: 'round',
                  strokeLinejoin: 'round',
                }, renderBrandSproutPaths(h)),
              ),
              h('div', { className: 'ilp-wf-lines' },
                h('span', { className: 'ilp-wf-skel w82' }),
                h('span', { className: 'ilp-wf-skel w62' }),
              ),
              h('div', { className: 'ilp-wf-btn-row' },
                h('span', { className: 'ilp-wf-mini-btn' }, '右侧深聊'),
                h('span', { className: 'ilp-wf-mini-btn' }, '存进手账'),
                h('span', { className: 'ilp-wf-mini-btn' }, '已掌握'),
              ),
            ),
          ),
          h('header', { className: 'ilp-step-head' },
            h('span', { className: 'ilp-onb-num' }, '01 · 严选不刷屏'),
            h('h3', { className: 'ilp-onb-step-h' }, '回答末尾附张小学习卡'),
          ),
          h('p', { className: 'ilp-onb-step-p' }, '只在遇到反直觉踩坑或跨项目取舍时附卡（单会话限频去重），日常改字查资料不打扰。'),
        ),

        makeConnectorSvg('ilp-conn-col-1'),

        h('article', { className: 'ilp-onb-step ilp-step-col-2' },
          h('div', { className: 'ilp-scene', 'aria-hidden': 'true' },
            h('div', { className: 'ilp-branch-diag' },
              h('div', { className: 'ilp-branch-in' },
                h('span', { className: 'ilp-branch-in-k' }, '看到小卡'),
                h('div', { className: 'ilp-branch-dots' },
                  h('span', null),
                  h('span', null),
                  h('span', null),
                ),
              ),
              h('svg', {
                className: 'ilp-branch-svg',
                width: 22,
                height: 76,
                viewBox: '0 0 22 76',
                fill: 'none',
              },
                h('path', { d: 'M0 38 C 9 38, 10 17, 20 17', stroke: 'var(--ilp-run)', strokeWidth: '1.5', strokeLinecap: 'round' }),
                h('path', { d: 'M16.5 13.8 L20.5 17 L16.5 20.2', stroke: 'var(--ilp-run)', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }),
                h('path', { d: 'M0 38 C 9 38, 10 59, 20 59', stroke: 'var(--ilp-wait)', strokeWidth: '1.6', strokeLinecap: 'round' }),
                h('path', { d: 'M16.5 55.8 L20.5 59 L16.5 62.2', stroke: 'var(--ilp-wait)', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round' }),
              ),
              h('div', { className: 'ilp-branch-outs' },
                h('div', { className: 'ilp-branch-pill' },
                  h('b', null, '有空顺手点'),
                  h('span', null, '右侧栏免建会话深聊'),
                ),
                h('div', { className: 'ilp-branch-pill is-idle' },
                  h('b', null, '正忙先不管'),
                  h('span', null, '落入顶部 · 限铺 3'),
                ),
              ),
            ),
          ),
          h('header', { className: 'ilp-step-head' },
            h('span', { className: 'ilp-onb-num' }, '02 · 统一落入手账'),
            h('h3', { className: 'ilp-onb-step-h' }, '直接落进同一列表顶栏'),
          ),
          h('p', { className: 'ilp-onb-step-p' }, '新卡片直接落在手账顶部，超过 3 张自动收起较早条目。'),
        ),

        makeConnectorSvg('ilp-conn-col-2'),

        h('article', { className: 'ilp-onb-step ilp-step-col-3' },
          h('div', { className: 'ilp-scene', 'aria-hidden': 'true' },
            h('div', { className: 'ilp-funnel-sources' },
              h('span', { className: 'ilp-source-badge is-local' },
                h('span', { className: 'ilp-source-dot' }),
                'DSH',
              ),
              h('span', { className: 'ilp-source-badge' }, 'Antigravity'),
              h('span', { className: 'ilp-source-badge' }, 'Codex'),
            ),
            h('svg', {
              className: 'ilp-funnel-svg',
              viewBox: '0 0 220 18',
              preserveAspectRatio: 'none',
              fill: 'none',
            },
              h('path', { d: 'M30 0 C30 10, 110 7, 110 15', stroke: 'currentColor', strokeWidth: '1.2' }),
              h('path', { d: 'M110 0 L110 15', stroke: 'currentColor', strokeWidth: '1.2' }),
              h('path', { d: 'M190 0 C190 10, 110 7, 110 15', stroke: 'currentColor', strokeWidth: '1.2' }),
              h('path', { d: 'M106 11 L110 16 L114 11', stroke: 'currentColor', strokeWidth: '1.3', strokeLinecap: 'round', strokeLinejoin: 'round' }),
            ),
            h('div', { className: 'ilp-delta-track' },
              h('div', { className: 'ilp-delta-node' },
                makeMasteryMeter(h, 0, '0/4 新抓到'),
              ),
              h('div', { className: 'ilp-delta-mid' },
                h('span', null, '10s 快测'),
                h('svg', {
                  width: 14,
                  height: 10,
                  viewBox: '0 0 14 10',
                  fill: 'none',
                  stroke: 'currentColor',
                  strokeWidth: '1.4',
                  strokeLinecap: 'round',
                  strokeLinejoin: 'round',
                },
                  h('path', { d: 'M1 5h11' }),
                  h('path', { d: 'M9 2l3 3-3 3' }),
                ),
              ),
              h('div', { className: 'ilp-delta-node' },
                makeMasteryMeter(h, 2, '2/4 测过'),
              ),
            ),
          ),
          h('header', { className: 'ilp-step-head' },
            h('span', { className: 'ilp-onb-num' }, '03 · 测过才算数'),
            h('h3', { className: 'ilp-onb-step-h' }, '10 秒快测或 1 对 1 闯关'),
          ),
          h('p', { className: 'ilp-onb-step-p' }, '手账行内答对盲选题升 2/4；右侧深聊记证据升 3/4；新会话迁移追问升 4/4。'),
        ),
      ),

    )
  }
}

// 2. Main Workbench (`main`, key: 'incidental-learn') — Plan A Unified Single-Ledger Workbench
function makeWorkbenchComponent(React, ctx, bridge) {
  var EvidenceDialog = makeEvidenceDialog(React)
  var SprintDialog = makeSprintDialog(React)
  var VisualGuide = makeVisualGuideComponent(React)

  return function IncidentalLearnWorkbench() {
    var h = React.createElement
    var stateTuple = React.useState(bridge.getState())
    var bridgeState = stateTuple[0]
    var setBridgeState = stateTuple[1]

    var directTopicTuple = React.useState('')
    var directTopic = directTopicTuple[0]
    var setDirectTopic = directTopicTuple[1]

    var selectedWsTuple = React.useState(undefined)
    var selected = selectedWsTuple[0]
    var setSelected = selectedWsTuple[1]

    var startingDirectTuple = React.useState(false)
    var startingDirect = startingDirectTuple[0]
    var setStartingDirect = startingDirectTuple[1]

    var statusFilterTuple = React.useState('all')
    var statusFilter = statusFilterTuple[0]
    var setStatusFilter = statusFilterTuple[1]

    var trackFilterTuple = React.useState('all')
    var trackFilter = trackFilterTuple[0]
    var setTrackFilter = trackFilterTuple[1]

    var olderOpenTuple = React.useState(false)
    var olderUnreadOpen = olderOpenTuple[0]
    var setOlderUnreadOpen = olderOpenTuple[1]

    var expandedQuizTuple = React.useState(null)
    var expandedQuizId = expandedQuizTuple[0]
    var setExpandedQuizId = expandedQuizTuple[1]

    var quizAnsTuple = React.useState({})
    var quizAnswers = quizAnsTuple[0]
    var setQuizAnswers = quizAnsTuple[1]
    var [quizPeeks, setQuizPeeks] = React.useState({})

    var sprintOpenTuple = React.useState(false)
    var sprintOpen = sprintOpenTuple[0]
    var setSprintOpen = sprintOpenTuple[1]

    var sprintStationsTuple = React.useState([])
    var sprintStations = sprintStationsTuple[0]
    var setSprintStations = sprintStationsTuple[1]

    var modalItemTuple = React.useState(null)
    var modalItem = modalItemTuple[0]
    var setModalItem = modalItemTuple[1]

    var toastTuple = React.useState(null)
    var toast = toastTuple[0]
    var setToast = toastTuple[1]

    var exportTextTuple = React.useState(null)
    var exportInfo = exportTextTuple[0]
    var setExportInfo = exportTextTuple[1]

    var previewSamplesTuple = React.useState(false)
    var isPreviewSamples = previewSamplesTuple[0]
    var setIsPreviewSamples = previewSamplesTuple[1]

    var guideOpenTuple = React.useState(false)
    var guideOpen = guideOpenTuple[0]
    var setGuideOpen = guideOpenTuple[1]

    var intentInputRef = React.useRef(null)
    var workbenchRef = React.useRef(null)

    React.useEffect(function () {
      var workbench = workbenchRef.current
      if (!workbench) return undefined
      function closeMenus(event) {
        workbench.querySelectorAll('.ilp-more-menu[open]').forEach(function (menu) {
          var inside = menu.contains(event.target)
          if (event.type === 'click' && inside) return
          menu.open = false
          if (event.key === 'Escape' && inside) menu.querySelector('summary').focus()
        })
      }
      function handleEscape(event) {
        if (event.key === 'Escape') closeMenus(event)
      }
      document.addEventListener('click', closeMenus)
      document.addEventListener('keydown', handleEscape)
      return function () {
        document.removeEventListener('click', closeMenus)
        document.removeEventListener('keydown', handleEscape)
      }
    }, [])

    React.useEffect(function () {
      ensureStyleInjected()
      var off = bridge.subscribe(function (next) { setBridgeState(next) })
      bridge.refresh(true).catch(function () {})
      var timer = setInterval(function () {
        bridge.refresh(false).catch(function () {})
      }, 15000)
      return function () {
        off()
        clearInterval(timer)
      }
    }, [])

    function showToast(text, canUndo) {
      setToast({ text: text, canUndo: !!canUndo })
    }

    var workspaces = Array.isArray(bridgeState.workspaces) ? bridgeState.workspaces : []
    // Retain the exact row the user saw, even when the list is refreshed.
    var effectiveWs = selected
      ? workspaces.find(function (ws) { return samePracticeTarget(selected, ws) })
      : (!workspaces.length ? null : (selected === undefined && workspaces.length === 1 ? workspaces[0] : undefined))
    React.useEffect(function () {
      if (selected === undefined && effectiveWs) setSelected(effectiveWs)
    }, [selected, effectiveWs])
    function practiceError(err) {
      if (err.practiceChanged) {
        setSelected(null)
        bridge.refresh(true).catch(function () {})
      }
      return err.message
    }
    function startPractice(action, payload, fallback) {
      return confirmPracticeWorkspace(effectiveWs).then(function (target) {
        if (effectiveWs === null) bridge.setSnapshot(bridge.getState().snapshot, [target])
        return bridge.runAction(action, payload).then(function (res) {
          return openDeepLearnSession(ctx, (res && res.item) || fallback, target).catch(function (err) {
            if (action !== 'save_explicit' || !res || !res.item || !res.item.id) throw err
            var notice = new Error('学习卡已保存。' + ((err && err.message) || '请检查会话记录。'))
            notice.practiceChanged = err && err.practiceChanged
            throw notice
          })
        })
      })
    }

    var DIRECT_TOPICS = [
      '复盘刚才改过的关键取舍',
      'CSS 容器查询与 Flex 避坑',
      '接口边界与并发写盘',
      'Agent 提示词省流',
    ]

    function handleStartDirectStudy(e) {
      if (e && e.preventDefault) e.preventDefault()
      if (startingDirect) return
      var topicTitle = directTopic.trim() || '结合当前工作区最近一次关键改动，挑一个核心取舍带我专心闯关'
      setStartingDirect(true)
      startPractice('save_explicit', {
        payload: {
          title: topicTitle,
          trackId: inferTrackIdFromTopic(topicTitle),
          source: 'manual',
          epistemic: 'explicit',
          why: '',
        },
      }, { title: topicTitle }).then(function () {
        setDirectTopic(function (now) { return now === directTopic ? '' : now })
        setStartingDirect(false)
      }).catch(function (err) {
        setStartingDirect(false)
        showToast('开启专心学习失败：' + practiceError(err), false)
      })
    }

    function handleDrillRow(row) {
      if (!row) return
      if (row.kind === 'unread') {
        startPractice('triage_item', { id: row.id, decision: 'accept' }, row.raw).catch(function (err) {
          showToast('开启专心学习失败：' + practiceError(err), false)
        })
        return
      }
      openDeepLearnSession(ctx, row.raw, effectiveWs).catch(function (err) {
        showToast('打开闯关会话失败：' + practiceError(err), false)
      })
    }

    function handleLoadSamples() {
      bridge.runAction('load_sample_pack', {}).then(function () {
        setIsPreviewSamples(true)
        setGuideOpen(false)
        setStatusFilter('all')
        setTrackFilter('all')
        setOlderUnreadOpen(false)
        setExpandedQuizId(null)
        showToast('已载入示例数据', true)
      }).catch(function (err) {
        showToast('加载失败：' + err.message, false)
      })
    }

    function handleResetEmpty() {
      bridge.runAction('reset_empty', {}).then(function () {
        setIsPreviewSamples(false)
        setGuideOpen(false)
        setSprintOpen(false)
        setExportInfo(null)
        setOlderUnreadOpen(false)
        setExpandedQuizId(null)
        setQuizAnswers({})
        setQuizPeeks({})
        setStatusFilter('all')
        setTrackFilter('all')
        setDirectTopic('')
        showToast('已清空恢复空台账', true)
      }).catch(function () {})
    }

    function handleDeleteUnread(row) {
      if (!row) return
      bridge.runAction('triage_item', { id: row.id, decision: 'skip' }).then(function (res) {
        if (expandedQuizId === row.id) setExpandedQuizId(null)
        showToast('已从手账删掉该条', !!(res && res.snapshot && res.snapshot.canUndo))
      }).catch(function (err) {
        showToast('删除失败：' + err.message, false)
      })
    }

    function handleClearAllUnread() {
      bridge.runAction('triage_batch', { mode: 'clear_all' }).then(function (res) {
        var count = (res && res.affected) || 0
        setStatusFilter('all')
        setOlderUnreadOpen(false)
        setExpandedQuizId(null)
        showToast('已清掉 ' + count + ' 条未看', true)
      }).catch(function (err) {
        showToast('清理失败：' + err.message, false)
      })
    }

    function handleClearOlderUnread() {
      bridge.runAction('triage_batch', { mode: 'clear_older', keep: MAX_DIRECT_UNREAD }).then(function (res) {
        var count = (res && res.affected) || 0
        setOlderUnreadOpen(false)
        showToast('已清掉 ' + count + ' 条较早未看，保留最新 ' + MAX_DIRECT_UNREAD + ' 条', true)
      }).catch(function (err) {
        showToast('清理失败：' + err.message, false)
      })
    }

    function handleUpgradeInlineQuiz(row, ans) {
      if (!row || !ans) return
      var note = '在手账行内 10 秒快测选出 ' + ans.key + '：' + (ans.fb || row.why || '已拆清核心取舍与避开的坑。')
      bridge.runAction('record_micro_drill', {
        candId: row.id,
        card: row.raw,
        correct: !!ans.ok,
        toTier: 2,
        selectedKey: ans.key,
        evidenceNote: note,
      }).then(function (res) {
        setExpandedQuizId(null)
        setQuizAnswers(function (prev) {
          var next = Object.assign({}, prev)
          delete next[row.id]
          return next
        })
        showToast('已记为 2/4 讲过一轮', !!(res && res.snapshot && res.snapshot.canUndo))
      }).catch(function (err) {
        showToast('升级记录失败：' + err.message, false)
      })
    }

    function handleOpenSprintModal() {
      bridge.runAction('build_course', {}).then(function (res) {
        var course = res && res.course
        var stations = (course && Array.isArray(course.stations) && course.stations.length > 0)
          ? course.stations
          : []
        setSprintStations(stations)
        setSprintOpen(true)
      }).catch(function (err) {
        showToast('连抽生成失败：' + err.message, false)
      })
    }

    function handleExportNotes() {
      bridge.runAction('export_markdown', {}).then(function (res) {
        setExportInfo(res && res.exported ? res.exported : null)
        if (res && res.exported && res.exported.fileName) {
          showToast('已导出笔记：' + res.exported.fileName, false)
        }
      }).catch(function (err) {
        showToast('导出失败：' + err.message, false)
      })
    }

    function handleUndo() {
      bridge.runAction('undo_last', {}).then(function (res) {
        if (res && res.undone) {
          showToast('已撤销：' + (res.label || '上一步操作'), !!(res.snapshot && res.snapshot.canUndo))
        } else {
          setToast(null)
        }
      }).catch(function (err) {
        showToast('撤销失败：' + err.message, false)
      })
    }

    var snap = bridgeState.snapshot
    if (!snap) {
      return h('div', { className: 'ilp-wb' },
        h('div', { className: 'ilp-wb-inner' },
          h('h1', { className: 'ilp-h1' }, '顺带私教'),
          bridgeState.error
            ? h('div', { className: 'ilp-empty-card' },
                h('p', null, '读取个人技能手账失败：' + bridgeState.error),
                h('button', {
                  type: 'button',
                  className: 'ilp-btn line sm',
                  onClick: function () { bridge.refresh(true).catch(function () {}) },
                }, '重试'),
              )
            : h('p', { className: 'ilp-summary' }, '正在同步本地记录…'),
        ),
      )
    }

    var tracks = Array.isArray(snap.tracks) ? snap.tracks : DEFAULT_TRACKS
    var triage = Array.isArray(snap.triage) ? snap.triage : []
    var items = Array.isArray(snap.items) ? snap.items : []

    var unreadRows = triage.map(function (c) {
      var trackObj = tracks.find(function (t) { return t.id === c.trackId })
      var srcMeta = SOURCE_META[normalizeSource(c.source)] || SOURCE_META.manual
      var safeQuiz = c.quiz || sanitizeQuizBlock(null, c.title, c.why, c.rejected, c.probe)
      return {
        id: c.id,
        kind: 'unread',
        raw: c,
        trackId: c.trackId,
        trackTitle: trackObj ? trackObj.title : '',
        source: c.source,
        epistemic: c.epistemic || 'inferred',
        sourceLabel: srcMeta.label + ' · 自动记录',
        masteryTier: 0,
        masteryLabel: WORKBENCH_MASTERY_LABELS[0],
        title: c.title,
        why: c.why,
        rejected: c.rejected,
        probe: c.probe,
        evidenceSummary: '对话中踩坑或做取舍时自动记下，等待 10 秒快测或 1 对 1 闯关。',
        quiz: safeQuiz,
      }
    })

    var savedRows = items.map(function (it) {
      var tier = clampTier(it.masteryTier || 1)
      var trackObj = tracks.find(function (t) { return t.id === it.trackId })
      var srcMeta = SOURCE_META[normalizeSource(it.source)] || SOURCE_META.manual
      var epMeta = EPISTEMIC_META[normalizeEpistemic(it.epistemic)] || EPISTEMIC_META.explicit
      return {
        id: it.id,
        kind: 'saved',
        raw: it,
        trackId: it.trackId,
        trackTitle: trackObj ? trackObj.title : '',
        source: it.source,
        epistemic: it.epistemic || 'explicit',
        sourceLabel: srcMeta.label + ' · ' + epMeta.label,
        masteryTier: tier,
        masteryLabel: WORKBENCH_MASTERY_LABELS[tier],
        title: it.title,
        why: it.why,
        rejected: it.rejected,
        probe: it.probe,
        evidenceSummary: it.evidenceSummary,
        quiz: it.quiz,
      }
    })

    var learningRows = savedRows.filter(function (r) { return r.masteryTier >= 1 && r.masteryTier < 4 })
    var spotlight = snap.spotlight && learningRows.find(function (r) { return r.id === snap.spotlight.id })
    if (spotlight) {
      savedRows.splice(savedRows.indexOf(spotlight), 1)
      savedRows.unshift(spotlight)
    }
    var allRows = unreadRows.concat(savedRows)
    var masteredRows = savedRows.filter(function (r) { return r.masteryTier >= 4 })
    var sprintPool = (snap.sprint15m && Array.isArray(snap.sprint15m.stations)) ? snap.sprint15m.stations : []
    var isCompletelyEmpty = allRows.length === 0

    var activeStatus = statusFilter
    if (activeStatus === 'unread' && unreadRows.length === 0) activeStatus = 'all'
    if (activeStatus === 'learning' && learningRows.length === 0) activeStatus = 'all'
    if (activeStatus === 'mastered' && masteredRows.length === 0) activeStatus = 'all'

    var populatedTrackMeta = tracks.map(function (t) {
      return {
        id: t.id,
        title: t.title,
        count: allRows.filter(function (r) { return r.trackId === t.id }).length,
      }
    }).filter(function (t) { return t.count > 0 })

    var activeTrack = (trackFilter !== 'all' && populatedTrackMeta.some(function (t) { return t.id === trackFilter }))
      ? trackFilter
      : 'all'

    var filteredRows = allRows.filter(function (r) {
      if (activeStatus === 'unread' && r.masteryTier !== 0) return false
      if (activeStatus === 'learning' && !(r.masteryTier >= 1 && r.masteryTier < 4)) return false
      if (activeStatus === 'mastered' && r.masteryTier < 4) return false
      if (activeTrack !== 'all' && r.trackId !== activeTrack) return false
      return true
    })

    var statText = isCompletelyEmpty
      ? '手账 0 条'
      : ('共 ' + allRows.length + ' 条 · ' + unreadRows.length + ' 待看 · ' + masteredRows.length + ' 已吃透')

    function renderRowMarkup(row) {
      var isUnread = row.kind === 'unread'
      var isExp = expandedQuizId === row.id
      var ans = quizAnswers[row.id] || null
      var peeked = !!quizPeeks[row.id]
      var revealed = !!ans || peeked
      var summary = isUnread ? row.probe || row.why : row.why
      var isPriority = !isUnread && !!spotlight && row.id === spotlight.id

      function closeMenuAfterAction(event) {
        if (!event.target.closest('button')) return
        var menu = event.currentTarget
        menu.open = false
        menu.querySelector('summary').focus()
      }
      var metaLine = [row.trackTitle, row.sourceLabel].filter(Boolean).join(' · ')

      return h('div', { key: row.id, className: 'ilp-row-wrap', 'data-testid': 'ilp-row-wrap-' + row.id },
        h('div', {
          className: 'ilp-row' + (isUnread ? ' is-unread' : ''),
          'data-testid': 'ilp-row-' + row.id,
          'data-row-kind': row.kind,
        },
          h('div', { className: 'ilp-meter-col' },
            makeMasteryMeter(h, row.masteryTier, row.masteryLabel),
          ),
          h('div', { className: 'ilp-row-body' },
            h('div', { className: 'ilp-row-heading' },
              h('button', {
                type: 'button',
                className: 'ilp-row-title-btn',
                'data-testid': 'ilp-row-title-' + row.id,
                onClick: function () { setModalItem(row) },
              }, row.title),
              isPriority ? h('span', { className: 'ilp-tag priority', 'data-testid': 'ilp-priority-badge' }, '优先吃透') : null,
            ),
            summary ? h('div', { className: 'ilp-row-summary' }, summary) : null,
            metaLine ? h('div', { className: 'ilp-row-sub' }, metaLine) : null,
          ),
          h('div', { className: 'ilp-row-acts' },
            isUnread ? h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-row-quiz-btn-' + row.id,
              'aria-expanded': isExp,
              onClick: function () { setExpandedQuizId(isExp ? null : row.id) },
            }, isExp ? '收起快测' : '10 秒快测') : h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-row-card-' + row.id,
              onClick: function () { setModalItem(row) },
            }, '看手卡'),
            h('details', { className: 'ilp-more-menu', 'data-testid': 'ilp-row-more-' + row.id, onClick: closeMenuAfterAction },
              h('summary', { 'aria-label': '更多操作' },
                h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': 'true' },
                  h('circle', { cx: 3, cy: 8, r: 1.2 }),
                  h('circle', { cx: 8, cy: 8, r: 1.2 }),
                  h('circle', { cx: 13, cy: 8, r: 1.2 }),
                ),
              ),
              h('div', { className: 'ilp-more-pop' },
                h('button', {
                  type: 'button',
                  className: 'ilp-btn ghost xs',
                  'data-testid': 'ilp-row-drill-' + row.id,
                  'data-action-priority': isPriority ? 'true' : undefined,
                  onClick: function () { handleDrillRow(row) },
                }, row.masteryTier >= 4 ? '换景复测' : '去 1 对 1 闯关'),
                isUnread ? h('button', {
                  type: 'button',
                  className: 'ilp-btn ghost xs',
                  'data-testid': 'ilp-row-card-' + row.id,
                  onClick: function () { setModalItem(row) },
                }, '看经验手卡') : null,
                isUnread ? h('button', {
                  type: 'button',
                  className: 'ilp-btn ghost xs hover-danger',
                  'data-testid': 'ilp-row-del-' + row.id,
                  onClick: function () { handleDeleteUnread(row) },
                }, '从手账移除') : null,
              ),
            ),
          ),
        ),
        isUnread && isExp ? h('div', { className: 'ilp-inline-quiz', 'data-testid': 'ilp-inline-quiz-' + row.id },
          h('div', { className: 'ilp-quiz-head' },
            h('div', { className: 'ilp-quiz-q' }, row.quiz.question),
            !revealed ? h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs',
              'data-testid': 'ilp-inline-peek-' + row.id,
              onClick: function () {
                setQuizPeeks(function (prev) { return Object.assign({}, prev, { [row.id]: true }) })
              },
            }, '直接看结论') : null,
          ),
          renderBlindOptions(h, row.quiz, 'ilp-inline-opt-' + row.id + '-', ans && ans.key, revealed, function (opt) {
            setQuizAnswers(function (prev) {
              return Object.assign({}, prev, { [row.id]: {
                key: opt.key,
                ok: !!opt.correct,
                fb: opt.feedback || row.why,
              } })
            })
          }),
          ans ? h('div', { className: 'ilp-quiz-fb', 'data-testid': 'ilp-inline-fb-' + row.id, 'aria-live': 'polite' },
            h('span', { style: { flex: '1 1 200px' } }, ans.ok ? '答对了。' : '答错了。', ans.fb),
            h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-inline-upgrade-' + row.id,
              onClick: function () { handleUpgradeInlineQuiz(row, ans) },
            }, '记入已测 · 升至 2/4'),
          ) : null,
          revealed ? h('div', { className: 'ilp-compare-grid' },
            h('div', { className: 'ilp-compare-card good' },
              h('div', { className: 'ilp-compare-k' }, '核心取舍'),
              row.why || '已基于当前项目约束选择更稳妥方案。',
            ),
            h('div', { className: 'ilp-compare-card bad' },
              h('div', { className: 'ilp-compare-k' }, '避开的坑'),
              row.rejected || '已排除脆弱或高维护成本备选方案。',
            ),
          ) : null,
        ) : null,
      )
    }

    function renderOverflowBar(extraCount) {
      return h('div', { className: 'ilp-overflow-bar', 'data-testid': 'ilp-overflow-bar' },
        h('div', { className: 'ilp-overflow-msg' },
          h('span', null,
            '还有 ',
            h('strong', null, String(extraCount) + ' 条'),
            ' 较早未看已收起',
          ),
        ),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h('button', {
            type: 'button',
            className: 'ilp-btn line sm',
            'data-testid': 'ilp-toggle-older-unread',
            'aria-expanded': olderUnreadOpen ? 'true' : 'false',
            onClick: function () { setOlderUnreadOpen(function (v) { return !v }) },
          }, olderUnreadOpen ? ('收起较早的 ' + extraCount + ' 条未看') : ('展开其余 ' + extraCount + ' 条')),
          h('button', {
            type: 'button',
            className: 'ilp-btn ghost xs hover-danger',
            'data-testid': 'ilp-clear-older-unread',
            onClick: handleClearOlderUnread,
          }, '清掉这 ' + extraCount + ' 条旧未看'),
        ),
      )
    }

    function renderDirectStudyBox() {
      return h('form', {
        className: 'ilp-direct-island',
        'data-testid': 'ilp-direct-study',
        onSubmit: handleStartDirectStudy,
      },
        h('div', { className: 'ilp-intent-main' },
          h('input', {
            ref: intentInputRef,
            type: 'text',
            className: 'ilp-intent-input',
            'data-testid': 'ilp-direct-topic-input',
            'aria-label': '输入想专心学习的主题',
            placeholder: '自己输入话题专心闯关，或点下方尝试推荐…',
            value: directTopic,
            onChange: function (e) { setDirectTopic(e.target.value) },
          }),
          h('div', { className: 'ilp-intent-controls' },
            h('select', {
              className: 'ilp-ws-pill',
              'data-testid': 'ilp-direct-ws-select',
              'aria-label': '选择学习关联的工作区',
              value: effectiveWs && effectiveWs.id || '',
              title: effectiveWs ? practiceLabel(effectiveWs) : undefined,
              disabled: workspaces.length === 0,
              onChange: function (e) {
                var id = e.target.value
                setSelected(workspaces.find(function (ws) { return ws.id === id }) || null)
              },
            },
              !effectiveWs ? h('option', { value: '', disabled: true }, workspaces.length ? '选择练习目录' : '练习工作区') : null,
              workspaces.map(function (ws) {
                return h('option', { key: ws.id, value: ws.id, disabled: !ws.directories || !ws.directories.length }, practiceLabel(ws))
              }),
            ),
            h('button', {
              type: 'submit',
              className: isCompletelyEmpty && !directTopic.trim() ? 'ilp-btn line sm' : 'ilp-btn solid sm',
              'data-testid': 'ilp-direct-start-btn',
              disabled: startingDirect,
            }, startingDirect ? '开启中…' : '开启专心闯关'),
          ),
        ),
        h('div', { className: 'ilp-chip-row' },
          h('span', { className: 'ilp-chip-prefix' }, '尝试推荐'),
          DIRECT_TOPICS.map(function (chip, idx) {
            return h('button', {
              key: String(idx),
              type: 'button',
              className: 'ilp-chip',
              'data-testid': 'ilp-direct-chip-' + idx,
              onClick: function () {
                setDirectTopic(chip)
                if (intentInputRef.current && typeof intentInputRef.current.focus === 'function') {
                  intentInputRef.current.focus()
                }
              },
            }, chip)
          }),
        ),
      )
    }

    var sheetChildren = []
    if (activeStatus === 'all') {
      var unreadFiltered = filteredRows.filter(function (r) { return r.kind === 'unread' })
      var savedFiltered = filteredRows.filter(function (r) { return r.kind === 'saved' })
      if (unreadFiltered.length > MAX_DIRECT_UNREAD) {
        unreadFiltered.slice(0, MAX_DIRECT_UNREAD).forEach(function (r) { sheetChildren.push(renderRowMarkup(r)) })
        var extraUnread = unreadFiltered.slice(MAX_DIRECT_UNREAD)
        if (olderUnreadOpen) {
          extraUnread.forEach(function (r) { sheetChildren.push(renderRowMarkup(r)) })
        }
        sheetChildren.push(renderOverflowBar(extraUnread.length))
      } else {
        unreadFiltered.forEach(function (r) { sheetChildren.push(renderRowMarkup(r)) })
      }
      savedFiltered.forEach(function (r) { sheetChildren.push(renderRowMarkup(r)) })
    } else {
      filteredRows.forEach(function (r) { sheetChildren.push(renderRowMarkup(r)) })
    }

    return h('div', { className: 'ilp-wb', ref: workbenchRef, 'data-testid': 'ilp-workbench' },
      h('div', { className: 'ilp-wb-inner' },
        h('header', { className: 'ilp-header' },
          h('div', { className: 'ilp-title-row' },
            h('h1', { className: 'ilp-h1' }, '顺带私教'),
            h('span', { className: 'ilp-summary', 'data-testid': 'ilp-summary-line' }, statText),
          ),
          h('div', { className: 'ilp-header-acts' },
            !isCompletelyEmpty ? h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs',
              'data-testid': 'ilp-toggle-guide-btn',
              'aria-expanded': guideOpen,
              onClick: function () { setGuideOpen(function (v) { return !v }) },
            }, guideOpen ? '收起原理' : '工作原理') : null,
            savedRows.length > 0 ? h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs',
              'data-testid': 'ilp-export-notes-btn',
              onClick: handleExportNotes,
            }, '导出笔记') : null,
            !isCompletelyEmpty ? h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs hover-danger',
              'data-testid': 'ilp-reset-empty-btn',
              onClick: handleResetEmpty,
            }, '清空') : null,
          ),
        ),

        renderDirectStudyBox(),

        isPreviewSamples && allRows.length > 0 ? h('div', { className: 'ilp-preview-banner', 'data-testid': 'ilp-preview-banner' },
          h('span', null, '当前展示的是示例数据（不耗 Token），随时可清空恢复空手账。'),
          h('button', {
            type: 'button',
            className: 'ilp-btn line xs',
            'data-testid': 'ilp-clear-preview-btn',
            onClick: handleResetEmpty,
          }, '恢复初始空页面'),
        ) : null,

        // Visual Onboarding / On-Demand Principle Diagram
        (isCompletelyEmpty || guideOpen)
          ? (isCompletelyEmpty
              ? h('div', { 'data-testid': 'ilp-empty-onboarding' },
                  h(VisualGuide, {
                    isEmpty: true,
                    onStartChat: function () {
                      openStarterChatSession(ctx, effectiveWs).catch(function (err) {
                        showToast('打开会话失败：' + practiceError(err), false)
                      })
                    },
                    onLoadSamples: handleLoadSamples,
                  }),
                )
              : h(VisualGuide, {
                  isEmpty: false,
                  onStartChat: function () {
                    openStarterChatSession(ctx, effectiveWs).catch(function (err) {
                      showToast('打开会话失败：' + practiceError(err), false)
                    })
                  },
                  onClose: function () { setGuideOpen(false) },
                }))
          : null,

        // Plan A Toolbar (Filter Pills + Action Triggers, NO parallel tabs)
        allRows.length > 0 ? h('div', { className: 'ilp-toolbar', 'data-testid': 'ilp-toolbar' },
          h('div', { className: 'ilp-filter-row', role: 'group', 'aria-label': '按状态筛选' },
            h('button', {
              type: 'button',
              className: 'ilp-filter-pill',
              'data-testid': 'ilp-filter-all',
              'aria-pressed': activeStatus === 'all' ? 'true' : 'false',
              onClick: function () { setStatusFilter('all') },
            }, '全部 · ' + allRows.length),
            unreadRows.length > 0 ? h('button', {
              type: 'button',
              className: 'ilp-filter-pill',
              'data-testid': 'ilp-filter-unread',
              'aria-pressed': activeStatus === 'unread' ? 'true' : 'false',
              onClick: function () { setStatusFilter('unread') },
            }, '待看 · ' + unreadRows.length) : null,
            learningRows.length > 0 ? h('button', {
              type: 'button',
              className: 'ilp-filter-pill',
              'data-testid': 'ilp-filter-learning',
              'aria-pressed': activeStatus === 'learning' ? 'true' : 'false',
              onClick: function () { setStatusFilter('learning') },
            }, '学习中 · ' + learningRows.length) : null,
            masteredRows.length > 0 ? h('button', {
              type: 'button',
              className: 'ilp-filter-pill',
              'data-testid': 'ilp-filter-mastered',
              'aria-pressed': activeStatus === 'mastered' ? 'true' : 'false',
              onClick: function () { setStatusFilter('mastered') },
            }, '已吃透 · ' + masteredRows.length) : null,
            populatedTrackMeta.length >= 2 ? h('select', {
              className: 'ilp-track-select',
              'data-testid': 'ilp-track-select',
              'aria-label': '按能力分类筛选',
              value: activeTrack,
              onChange: function (e) { setTrackFilter(e.target.value) },
            },
              h('option', { value: 'all' }, '全部分类'),
              populatedTrackMeta.map(function (tr) {
                return h('option', { key: tr.id, value: tr.id }, tr.title + ' (' + tr.count + ')')
              }),
            ) : null,
          ),
          h('div', { className: 'ilp-toolbar-acts' },
            unreadRows.length > 0 ? h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs hover-danger',
              'data-testid': 'ilp-triage-clear-all',
              onClick: handleClearAllUnread,
            }, '清空待看') : null,
            sprintPool.length >= 2 ? h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-sprint-open-btn',
              onClick: handleOpenSprintModal,
            }, '连抽 ' + sprintPool.length + ' 条复盘') : null,
          ),
        ) : null,

        // Optional Export Receipt Box
        exportInfo ? h('section', { className: 'ilp-course-box', 'data-testid': 'ilp-export-box' },
          h('div', { className: 'ilp-toprow' },
            h('span', { style: { fontWeight: 600 } }, '已生成 Markdown 学习笔记：' + exportInfo.fileName),
            h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs',
              onClick: function () { setExportInfo(null) },
            }, '收起'),
          ),
          h('pre', { className: 'ilp-code-pre', style: { maxHeight: '160px', overflowY: 'auto' } }, exportInfo.markdown),
        ) : null,

        // Unified Single Ledger Sheet (Unread at Top + >3 Overflow Fold + Saved Items Below; ZERO 0/0 empty shells!)
        allRows.length > 0 ? h('section', { className: 'ilp-sheet', 'data-testid': 'ilp-sheet', 'aria-label': '一本手账列表' },
          sheetChildren.length > 0
            ? sheetChildren
            : h('div', { className: 'ilp-empty-sheet' }, '当前筛选条件下暂无条目。'),
        ) : null,

        // Compact Non-Wrapping Undo Toast
        toast ? h('div', { className: 'ilp-toast', role: 'status', 'aria-live': 'polite', 'data-testid': 'ilp-toast' },
          h('span', { className: 'ilp-toast-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'ilp-toast-text' }, toast.text),
          toast.canUndo ? h('button', {
            type: 'button',
            'data-testid': 'ilp-toast-undo',
            onClick: handleUndo,
          }, '撤销') : null,
          h('button', {
            type: 'button',
            'data-testid': 'ilp-toast-close',
            onClick: function () { setToast(null) },
          }, '关闭'),
        ) : null,

        h('footer', { className: 'ilp-colophon', 'data-testid': 'ilp-colophon' },
          h('span', null, '顺带私教 · 开源本地插件 · MIT'),
          h('nav', { className: 'ilp-colophon-links', 'aria-label': '开源项目链接' },
            h('a', { href: 'https://github.com/oxmumu3/dsh-incidental-learn', target: '_blank', rel: 'noopener noreferrer' }, 'GitHub 开源页'),
            h('a', { href: 'https://github.com/oxmumu3/dsh-incidental-learn/releases', target: '_blank', rel: 'noopener noreferrer' }, '更新日志'),
            h('a', { href: 'https://github.com/oxmumu3/dsh-incidental-learn/issues', target: '_blank', rel: 'noopener noreferrer' }, '问题反馈'),
          ),
        ),
      ),

      h(EvidenceDialog, {
        item: modalItem,
        onClose: function () { setModalItem(null) },
        onStartDrill: handleDrillRow,
        onCopied: function (title) { showToast('已复制手卡摘要：' + String(title || '').slice(0, 14), false) },
      }),

      h(SprintDialog, {
        open: sprintOpen,
        stations: sprintStations,
        onClose: function () { setSprintOpen(false) },
        onStartSprint: function (picked) {
          var promptText = buildSprintStarterPrompt(picked)
          openDeepLearnSession(ctx, { promptOverride: promptText }, effectiveWs).catch(function (err) {
            showToast('开启连续闯关失败：' + practiceError(err), false)
          })
        },
      }),
    )
  }
}

function bookmarkSvg(h) {
  return h('svg', {
    width: '12',
    height: '12',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.9',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  }, renderBrandSproutPaths(h))
}

function chevronDownSvg(h) {
  return h('svg', {
    className: 'ilp-strip-chevron',
    width: '12',
    height: '12',
    viewBox: '0 0 12 12',
    fill: 'none',
    'aria-hidden': 'true',
  },
    h('path', {
      d: 'M3 4.5L6 7.5L9 4.5',
      stroke: 'currentColor',
      strokeWidth: '1.4',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
  )
}

// 3a. Markdown Fence: `shield` (Option A Muted-Gray Collapsible 3s Direct-Read Strip)
function makeShieldFenceComponent(React, ctx, bridge, coachStore) {
  return function ShieldFence(props) {
    var h = React.createElement
    var snapTuple = React.useState(bridge.getState())
    var bridgeState = snapTuple[0]
    var setBridgeState = snapTuple[1]

    var openAfterRestoreTuple = React.useState(false)
    var openAfterRestore = openAfterRestoreTuple[0]
    var setOpenAfterRestore = openAfterRestoreTuple[1]

    var feedbackTuple = React.useState(null)
    var feedback = feedbackTuple[0]
    var setFeedback = feedbackTuple[1]

    var detailsRef = React.useRef(null)

    var isStreaming = Boolean(props && props.streaming)
    var parsed = isStreaming ? null : parseShieldFence(props && props.code)
    var cardKey = parsed ? hashCardKey(parsed, (props && props.sessionId) || '') : ''
    var snap = bridgeState.snapshot || null
    var dismissedList = (snap && snap.dismissedCardKeys) || []
    var autoCapturedList = (snap && snap.autoCapturedKeys) || []
    var legacyKey = parsed ? hashCardKey(parsed, '') : ''
    // Old dismissals have no session information. Do not silently reopen them.
    if (usesLegacyCardKey(snap, legacyKey, parsed)) cardKey = legacyKey
    var isDismissed = !!(parsed && dismissedList.includes(cardKey))
    var explicitInSnap = Boolean(
      parsed && snap && Array.isArray(snap.items) && snap.items.some(function (it) {
        return it && (it.cardKey ? it.cardKey === cardKey : sameShieldContent(it, parsed)) && it.epistemic === 'explicit'
      }),
    )
    var isCaptured = explicitInSnap
    var isPending = snap && Array.isArray(snap.triage) && snap.triage.some(function (it) { return it.cardKey === cardKey })

    React.useEffect(function () {
      ensureStyleInjected()
      var off = bridge.subscribe(function (next) { setBridgeState(next) })
      return off
    }, [])

    React.useEffect(function () {
      if (isStreaming || !parsed || !parsed.title || !cardKey || isDismissed) return
      if (AUTO_CAPTURED_KEYS.has(cardKey)) return
      if (autoCapturedList.indexOf(cardKey) >= 0) {
        AUTO_CAPTURED_KEYS.add(cardKey)
        return
      }
      AUTO_CAPTURED_KEYS.add(cardKey)
      bridge.runAction('capture_candidate', {
        auto: true,
        cardKey: cardKey,
        payload: Object.assign({}, parsed, { legacyCardKey: legacyKey }),
      }).catch(function () {
        AUTO_CAPTURED_KEYS.delete(cardKey)
      })
    }, [isStreaming, cardKey, isDismissed])

    React.useEffect(function () {
      if (openAfterRestore === cardKey && !isDismissed && detailsRef && detailsRef.current) {
        detailsRef.current.open = true
        setOpenAfterRestore(false)
      }
    }, [openAfterRestore, isDismissed])

    var psHeader = h('div', { className: 'ilp-ps-head' },
      h('span', { className: 'ilp-ps-label' }, '附 · 顺带补充'),
      h('span', { className: 'ilp-ps-line', 'aria-hidden': 'true' }),
      h('span', { className: 'ilp-ps-archive' }, isDismissed ? '已收起' : isCaptured ? '已存进手账' : isPending ? '已放进手账未看' : '按需展开'),
    )

    if (isStreaming) {
      return h('div', { className: 'ilp-fence is-shield' },
        psHeader,
        h('div', { className: 'ilp-strip-streaming', 'data-testid': 'ilp-shield-streaming' },
          h('span', { className: 'ilp-badge-card' }, bookmarkSvg(h), '顺带学习卡'),
          h('span', { className: 'ilp-strip-topic' }, '正在顺手记下这轮的关键做法…'),
        ),
      )
    }

    if (!parsed) {
      return (props && props.children) || null
    }

    if (isDismissed) {
      return h('div', { className: 'ilp-fence is-shield' },
        psHeader,
        h('div', { className: 'ilp-dismissed-strip' },
          h('span', { className: 'ilp-strip-topic' }, '已收起 · ' + parsed.title),
          h('button', {
            type: 'button',
            className: 'ilp-quiet-btn is-ghost',
            'data-testid': 'ilp-shield-restore-btn',
            onClick: function () {
              bridge.runAction('dismiss_card', { cardKey: cardKey, title: parsed.title, restore: true }).then(function () {
                setOpenAfterRestore(cardKey)
              }).catch(function () {})
            },
          }, '重新展开'),
        ),
      )
    }

    function handleOpenCoach() {
      var entry = coachStore.setPayload(props && props.sessionId, cardKey, Object.assign({}, parsed, { cardKey: cardKey }))
      var sr = getHostService(ctx, 'sidebarRight')
      if (sr && typeof sr.openTab === 'function') {
        sr.openTab(COACH_TAB_KIND, {
          params: {
            cardKey: cardKey,
            entryId: entry.entryId,
            sessionId: (props && props.sessionId) || '',
          },
        })
      } else {
        setFeedback('右侧栏暂未就绪')
      }
    }

    function handleSaveDirect() {
      AUTO_CAPTURED_KEYS.add(cardKey)
      bridge.runAction('save_explicit', {
        payload: Object.assign({}, parsed, { cardKey: cardKey, epistemic: 'explicit' }),
      }).then(function (res) {
        if (res && res.created === false) {
          setFeedback('已在技能手账中')
        } else {
          setFeedback('已存进顺带私教手账，随时可开练')
        }
      }).catch(function (err) {
        setFeedback('保存失败：' + err.message)
      })
    }

    function handleDismiss() {
      setOpenAfterRestore(false)
      AUTO_CAPTURED_KEYS.add(cardKey)
      bridge.runAction('dismiss_card', { cardKey: cardKey, title: parsed.title, restore: false }).catch(function () {})
    }

    return h('div', { className: 'ilp-fence is-shield' },
      psHeader,
      h('details', {
        className: 'ilp-strip-details',
        ref: detailsRef,
        'data-testid': 'ilp-shield-card',
        'data-card-key': cardKey,
      },
        h('summary', { className: 'ilp-strip-summary', 'data-testid': 'ilp-strip-summary' },
          h('span', { className: 'ilp-strip-left' },
            chevronDownSvg(h),
            h('span', { className: 'ilp-badge-card' }, bookmarkSvg(h), '顺带学习卡'),
            h('span', { className: 'ilp-strip-topic' }, parsed.title),
          ),
          h('span', { className: 'ilp-strip-hint' },
            h('span', { className: 'ilp-hint-closed' }, '点开看底牌'),
            h('span', { className: 'ilp-hint-open' }, '收起'),
          ),
        ),
        h('div', { className: 'ilp-strip-body' },
          h('div', { className: 'ilp-facts-compact' },
            h('div', null,
              h('span', { className: 'ilp-fact-k' }, '为什么这么做：'),
              parsed.why,
            ),
            h('div', null,
              h('span', { className: 'ilp-fact-k' }, '避开的坑：'),
              parsed.rejected,
            ),
            parsed.probe ? h('div', { className: 'ilp-hook-line' },
              h('span', { className: 'ilp-fact-k' }, '顺手想一层：'),
              parsed.probe,
            ) : null,
          ),
          h('div', { className: 'ilp-acts-quiet' },
            h('button', {
              type: 'button',
              className: 'ilp-quiet-btn is-soft-accent',
              'data-testid': 'ilp-shield-coach-btn',
              onClick: handleOpenCoach,
            }, '在右侧深聊'),
            h('button', {
              type: 'button',
              className: 'ilp-quiet-btn',
              'data-testid': 'ilp-shield-capture-btn',
              'aria-pressed': isCaptured ? 'true' : 'false',
              onClick: handleSaveDirect,
            }, isCaptured ? '已存进手账' : '存进手账'),
            h('button', {
              type: 'button',
              className: 'ilp-quiet-btn is-ghost',
              'data-testid': 'ilp-shield-dismiss-btn',
              onClick: handleDismiss,
            }, '收起这张卡'),
            feedback ? h('span', { className: 'ilp-card-receipt', 'data-testid': 'ilp-shield-feedback' }, feedback) : null,
          ),
        ),
      ),
    )
  }
}

// 3b. Markdown Fence: `learn-quiz` (Native Interactive Blind Test + Composer Draft Guard)
function makeLearnQuizFenceComponent(React) {
  return function LearnQuizFence(props) {
    var h = React.createElement
    var pickedTuple = React.useState(null)
    var picked = pickedTuple[0]
    var setPicked = pickedTuple[1]

    var guardOptTuple = React.useState(null)
    var guardOpt = guardOptTuple[0]
    var setGuardOpt = guardOptTuple[1]

    var copiedNoteTuple = React.useState(null)
    var copiedNote = copiedNoteTuple[0]
    var setCopiedNote = copiedNoteTuple[1]

    React.useEffect(function () {
      ensureStyleInjected()
    }, [])

    var currentDraft = (props && typeof props.useInput === 'function')
      ? String(props.useInput(function (s) { return s ? s.draft : '' }) || '')
      : ''
    var inputPhase = (props && typeof props.useInput === 'function')
      ? String(props.useInput(function (s) { return s ? s.phase : 'plain' }) || 'plain')
      : 'plain'

    if (props && props.streaming) {
      return h('div', { className: 'ilp-fence' },
        h('div', { className: 'ilp-card streaming' },
          h('span', { className: 'ilp-summary' }, '顺带私教 · 正在生成第 1 关盲测题…'),
        ),
      )
    }

    var quiz = parseLearnQuizFence(props && props.code)
    if (!quiz) {
      return (props && props.children) || null
    }

    function formatChoiceMessage(opt) {
      return '我选 ' + opt.key + '：' + opt.label
    }

    function sendOptionThroughComposer(opt) {
      var msg = formatChoiceMessage(opt)
      setPicked(opt.key)
      setGuardOpt(null)
      if (props && props.inputActions && typeof props.inputActions.setDraft === 'function') {
        props.inputActions.setDraft(msg)
        if (typeof props.inputActions.submit === 'function') {
          props.inputActions.submit()
          setCopiedNote('已发送选择：' + opt.key)
          return
        }
      }
      setCopiedNote('已选 ' + opt.key + '，当前无法自动发送，请手动回复')
    }

    function handlePickOption(opt) {
      if (currentDraft.trim().length > 0) {
        // Native composer draft protection: NEVER overwrite user's unsent text!
        setGuardOpt(opt)
        setCopiedNote(null)
        return
      }
      if (inputPhase !== 'plain') {
        setCopiedNote('当前正在发送上一轮消息，请稍候或手动发送')
        return
      }
      sendOptionThroughComposer(opt)
    }

    return h('div', { className: 'ilp-fence' },
      h('article', { className: 'ilp-card', 'data-testid': 'ilp-learn-quiz-card' },
        h('div', { className: 'ilp-card-head' },
          h('span', { className: 'ilp-card-title' }, quiz.title),
          h('div', { className: 'ilp-item-badges', style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            h('span', { className: 'ilp-tag run' }, '第 ' + quiz.step + ' / ' + quiz.totalSteps + ' 关 · 先探后讲'),
            h('span', { className: 'ilp-tag outline' }, quiz.trackTitle),
          ),
        ),
        quiz.scenario ? h('p', { className: 'ilp-spot-desc' }, quiz.scenario) : null,
        (quiz.before || quiz.after) ? h('div', { className: 'ilp-compare-grid' },
          quiz.before ? h('div', { className: 'ilp-code-box' },
            h('div', { className: 'ilp-code-label' }, quiz.before.label),
            h('pre', { className: 'ilp-code-pre' }, quiz.before.code),
          ) : null,
          quiz.after ? h('div', { className: 'ilp-code-box' },
            h('div', { className: 'ilp-code-label' }, quiz.after.label),
            h('pre', { className: 'ilp-code-pre' }, quiz.after.code),
          ) : null,
        ) : null,
        h('div', { style: { fontWeight: 600, fontSize: '13.5px' } }, quiz.question),
        quiz.analogy ? h('details', { className: 'ilp-analogy' },
          h('summary', null, quiz.analogy.title),
          h('p', null, quiz.analogy.body),
        ) : null,
        h('div', { className: 'ilp-quiz-opts' },
          quiz.options.map(function (opt) {
            var isPicked = picked === opt.key
            return h('button', {
              key: opt.key,
              type: 'button',
              className: 'ilp-quiz-opt' + (isPicked ? ' is-picked' : ''),
              'data-testid': 'ilp-quiz-opt-' + opt.key,
              onClick: function () { handlePickOption(opt) },
            },
              h('span', { className: 'ilp-opt-key' }, opt.key),
              h('span', { className: 'ilp-opt-body' },
                h('span', { style: { fontWeight: 500 } }, opt.label),
                opt.detail ? h('span', { style: { fontSize: '12px', color: 'var(--ilp-ink2)' } }, opt.detail) : null,
              ),
            )
          }),
        ),
        guardOpt ? h('div', { className: 'ilp-draft-guard', 'data-testid': 'ilp-draft-guard' },
          h('div', { style: { fontWeight: 600 } }, '底部输入框已有未发送草稿，为防覆盖未自动替换：'),
          h('div', { className: 'ilp-draft-guard-acts' },
            h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-draft-guard-keep',
              onClick: function () {
                var txt = formatChoiceMessage(guardOpt)
                if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                  navigator.clipboard.writeText(txt).catch(function () {})
                }
                setPicked(guardOpt.key)
                setGuardOpt(null)
                setCopiedNote('已保留原草稿，并复制选择文本：' + txt)
              },
            }, '保留草稿仅复制选项'),
            h('button', {
              type: 'button',
              className: 'ilp-btn solid xs',
              'data-testid': 'ilp-draft-guard-replace',
              onClick: function () { sendOptionThroughComposer(guardOpt) },
            }, '替换草稿并发送'),
          ),
        ) : null,
        copiedNote ? h('div', { className: 'ilp-status-note', 'data-testid': 'ilp-quiz-status' }, copiedNote) : null,
      ),
    )
  }
}

// 3c. Markdown Fence: `learn-pass` (Permanent Graduation Card unaffected by foldCompletedTurns)
function makeLearnPassFenceComponent(React, ctx, bridge) {
  return function LearnPassFence(props) {
    var h = React.createElement
    var exportMsgTuple = React.useState(null)
    var exportMsg = exportMsgTuple[0]
    var setExportMsg = exportMsgTuple[1]

    React.useEffect(function () {
      ensureStyleInjected()
    }, [])

    if (props && props.streaming) {
      return h('div', { className: 'ilp-fence' },
        h('div', { className: 'ilp-card streaming' },
          h('span', { className: 'ilp-summary' }, '顺带私教 · 正在归档过关记录…'),
        ),
      )
    }

    var pass = parseLearnPassFence(props && props.code)
    if (!pass) {
      return (props && props.children) || null
    }

    return h('div', { className: 'ilp-fence' },
      h('article', { className: 'ilp-card pass', 'data-testid': 'ilp-learn-pass-card' },
        h('div', { className: 'ilp-card-head' },
          h('span', { className: 'ilp-card-title' }, pass.title),
          h('span', { className: 'ilp-tag ok' }, '学懂过关 · 掌握度提升'),
        ),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' } },
          h('span', { className: 'ilp-tag outline' }, pass.trackTitle),
          h('span', { className: 'ilp-summary' },
            (MASTERY_LABELS[pass.fromTier] || '') + ' -> ' + (MASTERY_LABELS[pass.toTier] || ''),
          ),
          makeMasteryMeter(h, pass.toTier),
        ),
        h('div', { className: 'ilp-drawer-fb' },
          h('div', { className: 'ilp-shield-k' }, '过关证据（永久入账）'),
          h('p', null, pass.evidenceSummary),
        ),
        h('div', { className: 'ilp-card-acts' },
          h('button', {
            type: 'button',
            className: 'ilp-btn solid sm',
            'data-testid': 'ilp-pass-back-btn',
            onClick: function () {
              var layout = getHostService(ctx, 'layout')
              if (layout && typeof layout.selectPanel === 'function') {
                layout.selectPanel(PANEL_KEY)
              }
            },
          }, '回顺带私教手账'),
          h('button', {
            type: 'button',
            className: 'ilp-btn line sm',
            'data-testid': 'ilp-pass-export-btn',
            onClick: function () {
              bridge.runAction('export_markdown', { trackId: pass.trackId || undefined }).then(function (res) {
                setExportMsg('已保存：' + ((res && res.exported && res.exported.fileName) || 'notes.md'))
              }).catch(function (err) {
                setExportMsg('导出失败：' + err.message)
              })
            },
          }, '导出本节笔记'),
          exportMsg ? h('span', { className: 'ilp-status-note' }, exportMsg) : null,
        ),
      ),
    )
  }
}

// 4. Right Sidebar Multi-Turn Deep-Dive Tab (`sidebar.right.pane.tab`, key: COACH_TAB_ID)
function makeCoachDrawerComponent(React, ctx, bridge, coachStore) {
  return function CoachDrawerBody(props) {
    var h = React.createElement
    var storeTickTuple = React.useState(0)
    var setStoreTick = storeTickTuple[1]

    React.useEffect(function () {
      ensureStyleInjected()
      return coachStore.subscribe(function () { setStoreTick(function (v) { return v + 1 }) })
    }, [])

    var tabInfo = props && typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
    var params = (tabInfo && tabInfo.tab && tabInfo.tab.navigation && tabInfo.tab.navigation.params) || {}
    var sessionId = (props && props.sessionId) || params.sessionId || ''
    var mismatch = params.sessionId && params.sessionId !== sessionId
    var payload = mismatch ? null : coachStore.getPayload(sessionId, params.cardKey, params.entryId)
    var card = payload && payload.card

    if (!card) {
      return h('div', { className: 'ilp-drawer is-empty', 'data-testid': 'ilp-coach-drawer-empty' },
        h('div', { className: 'ilp-drawer-box' },
          h('div', { className: 'ilp-card-title' }, '顺带学习栏'),
          h('p', { className: 'ilp-summary' }, '点开对话末尾的顺带学习卡，再点「在右侧深聊」，就能免建新会话在右侧多轮追问，不打乱左边正在输入的草稿。'),
        ),
      )
    }

    return h(SideCoachChat, { key: payload.entryId, entryId: payload.entryId, card: card, sessionId: sessionId, tabInfo: tabInfo })
  }

  function SideCoachChat(props) {
    var h = React.createElement
    var entryId = props.entryId
    var card = props.card
    var tabInfo = props.tabInfo
    var initial = coachStore.getChatState(entryId)

    var [messages, setMessages] = React.useState(function () { return (initial && initial.messages) || [] })
    var [draft, setDraft] = React.useState('')
    var [streaming, setStreaming] = React.useState(false)
    var [streamingText, setStreamingText] = React.useState('')
    var [chatError, setChatError] = React.useState('')
    var [lastFailedMsgs, setLastFailedMsgs] = React.useState(null)
    var [graduated, setGraduated] = React.useState(function () { return Boolean(initial && initial.graduated) })
    var [receipt, setReceipt] = React.useState(function () { return (initial && initial.receipt) || null })
    var [graduating, setGraduating] = React.useState(false)
    var [opening, setOpening] = React.useState(false)
    var [openError, setOpenError] = React.useState('')

    var abortRef = React.useRef(null)
    var streamScrollRef = React.useRef(null)
    var mountedRef = React.useRef(true)

    React.useEffect(function () {
      mountedRef.current = true
      return function () {
        mountedRef.current = false
        if (abortRef.current) {
          try { abortRef.current.abort() } catch (_e) {}
          abortRef.current = null
        }
      }
    }, [])

    React.useEffect(function () {
      coachStore.setChatState(entryId, {
        messages: messages,
        graduated: graduated,
        receipt: receipt,
      })
    }, [entryId, messages, graduated, receipt])

    React.useEffect(function () {
      var el = streamScrollRef && streamScrollRef.current
      if (el) {
        try { el.scrollTop = el.scrollHeight } catch (_e) {}
      }
    }, [messages.length, streamingText, graduated])

    function handleCloseDrawer() {
      if (tabInfo && tabInfo.tab && tabInfo.tab.actions && typeof tabInfo.tab.actions.close === 'function') {
        tabInfo.tab.actions.close()
      }
    }

    function handleOpenWorkbench() {
      var layout = getHostService(ctx, 'layout')
      if (layout && typeof layout.selectPanel === 'function') {
        layout.selectPanel(PANEL_KEY)
      }
    }

    // The drawer belongs to the source session, never to the first project.
    var list = getHostService(ctx, 'workspaces')
    var current = list && list.list && list.list.getSnapshot && list.list.getSnapshot()
    var owners = current && current.items && current.items.filter(function (ws) {
      return Array.isArray(ws.sessionIds) && ws.sessionIds.includes(props.sessionId)
    })
    var owner = owners && owners.length === 1 && owners[0]
    function sourceWorkspace() {
      if (!owner) return undefined
      return bridge.getState().workspaces.find(function (ws) {
        return ws.id === owner.workspaceId && ws.path === owner.path && ws.environmentId === (owner.defaultEnvironmentId || null)
      })
    }
    var drawerWs = sourceWorkspace()
    async function openFromSource() {
      // A drawer can open before the workspace list has loaded.
      if (owner && !drawerWs && !bridge.getState().snapshot) await bridge.refresh(true)
      if (mountedRef.current) await openDeepLearnSession(ctx, card, drawerWs || sourceWorkspace(), props.sessionId)
    }

    function handleOpenNewSession() {
      if (opening) return
      setOpening(true)
      setOpenError('')
      openFromSource().catch(function (err) {
        if (mountedRef.current) setOpenError((err && err.message) || '暂时无法打开学习会话。')
      }).finally(function () {
        if (mountedRef.current) setOpening(false)
      })
    }

    function runTurn(nextMessages) {
      if (abortRef.current) {
        try { abortRef.current.abort() } catch (_e) {}
        abortRef.current = null
      }
      var controller = typeof AbortController === 'function' ? new AbortController() : null
      abortRef.current = controller
      setStreaming(true)
      setStreamingText('')
      setChatError('')
      setLastFailedMsgs(null)
      setGraduated(false)
      setReceipt(null)

      streamCoachChat({
        card: card,
        messages: nextMessages,
        signal: controller ? controller.signal : undefined,
        onDelta: function (_delta, full) {
          if (mountedRef.current && abortRef.current === controller) {
            setStreamingText(full)
          }
        },
      }).then(function (res) {
        if (!mountedRef.current || abortRef.current !== controller) return
        var replyText = (res && res.reply) || ''
        var updated = nextMessages.concat([{ role: 'assistant', text: replyText }])
        setMessages(updated)
        coachStore.setChatState(entryId, { messages: updated, graduated: false, receipt: null })
        setStreamingText('')
        setStreaming(false)
        abortRef.current = null
      }).catch(function (err) {
        if (!mountedRef.current || abortRef.current !== controller) return
        var isAbort = err && (err.name === 'AbortError' || err.code === 'model_aborted')
        if (!isAbort) {
          setChatError((err && err.message) || '模型请求失败，请重试。')
          setLastFailedMsgs(nextMessages)
        }
        setStreamingText('')
        setStreaming(false)
        abortRef.current = null
      })
    }

    function handleSend(overrideText) {
      if (streaming) return
      var text = String(overrideText !== undefined ? overrideText : draft).trim()
      if (!text) return
      if (overrideText === undefined) setDraft('')
      var nextMessages = messages.concat([{ role: 'user', text: text }])
      setMessages(nextMessages)
      coachStore.setChatState(entryId, { messages: nextMessages, graduated: false, receipt: null })
      runTurn(nextMessages)
    }

    function handleStop() {
      if (abortRef.current) {
        try { abortRef.current.abort() } catch (_e) {}
        abortRef.current = null
      }
      setStreaming(false)
      setStreamingText('')
    }

    function handleGraduate() {
      if (graduating || graduated || streaming || !hasCompletedTurn) return
      setGraduating(true)
      setChatError('')
      bridge.runAction('record_side_chat_graduation', {
        itemId: card.cardKey ? undefined : card.id || undefined,
        card: card,
        messages: messages,
      }).then(function (res) {
        if (!mountedRef.current) return
        var nextReceipt = {
          version: res && res.snapshot && res.snapshot.version,
          unchanged: Boolean(res && res.unchanged),
          fromTier: (res && res.fromTier) || 1,
          toTier: (res && res.toTier) || 3,
          evidenceSummary: (res && res.evidenceSummary) || '已在右侧深聊厘清核心取舍与避坑边界。',
        }
        setGraduated(true)
        setReceipt(nextReceipt)
        coachStore.setChatState(entryId, { messages: messages, graduated: true, receipt: nextReceipt })
      }).catch(function (err) {
        if (mountedRef.current) setChatError('入账失败：' + ((err && err.message) || '请重试。'))
      }).finally(function () {
        if (mountedRef.current) setGraduating(false)
      })
    }

    function handleUndoGraduation() {
      if (!receipt || !Number.isInteger(receipt.version)) return
      bridge.runAction('undo_last', { expectedVersion: receipt.version }).then(function (res) {
        if (!mountedRef.current) return
        if (!res || !res.undone) throw new Error('手账没有可撤回的记录。')
        setGraduated(false)
        setReceipt(null)
        coachStore.setChatState(entryId, { messages: messages, graduated: false, receipt: null })
      }).catch(function (err) {
        if (mountedRef.current) setChatError('撤回失败：' + ((err && err.message) || '请重试。'))
      })
    }

    var starterChips = buildSideStarterChips(card)
    var followUpChips = ['换个场景考我一题', '举个容易踩坑的反例']
    var hasCompletedTurn = messages.length >= 2 && messages[messages.length - 1].role === 'assistant'

    return h('aside', { className: 'ilp-drawer', 'data-testid': 'ilp-coach-drawer' },
      h('div', { className: 'ilp-side-anchor-wrap' },
        h('div', { className: 'ilp-side-anchor' },
          h('div', { className: 'ilp-side-anchor-top' },
            h('span', { className: 'ilp-side-badge' }, '免建会话 · 卡片深聊'),
            h('div', { className: 'ilp-side-top-right' },
              h('span', { className: 'ilp-side-zero-note' }, '左稿零打扰'),
              h('button', {
                type: 'button',
                className: 'ilp-btn ghost xs',
                'data-testid': 'ilp-drawer-close-btn',
                onClick: handleCloseDrawer,
              }, '收起'),
            ),
          ),
          h('h3', { className: 'ilp-card-title ilp-side-title' }, card.title),
          h('details', { className: 'ilp-side-anchor-details', 'data-testid': 'ilp-drawer-anchor-details' },
            h('summary', { 'data-testid': 'ilp-drawer-anchor-toggle' },
              h('span', null, '查看底牌要点'),
              chevronDownSvg(h),
            ),
            h('div', { className: 'ilp-side-anchor-body' },
              h('div', null,
                h('span', { className: 'ilp-compare-k' }, '为什么这么做：'),
                card.why,
              ),
              h('div', null,
                h('span', { className: 'ilp-compare-k' }, '避开的坑：'),
                card.rejected,
              ),
            ),
          ),
        ),
      ),

      h('div', { className: 'ilp-side-stream', ref: streamScrollRef, 'data-testid': 'ilp-side-stream' },
        messages.length === 0 ? h(React.Fragment, null,
          h('div', { className: 'ilp-side-msg is-coach' },
            h('p', null, '左边任务继续推进，这里只围绕这张卡多轮追问。可以直接打字，或点下面一句开始。'),
          ),
          h('div', { className: 'ilp-side-chips-wrap' },
            h('div', { className: 'ilp-side-chips-label' }, '点一句顺手深聊：'),
            h('div', { className: 'ilp-side-chips' },
              starterChips.map(function (chipText, idx) {
                return h('button', {
                  key: 's-' + idx,
                  type: 'button',
                  className: 'ilp-side-chip',
                  'data-testid': 'ilp-side-chip-' + idx,
                  disabled: streaming,
                  onClick: function () { handleSend(chipText) },
                }, chipText)
              }),
            ),
          ),
        ) : null,

        messages.map(function (msg, idx) {
          var isUser = msg.role === 'user'
          return h('div', {
            key: 'm-' + idx,
            className: 'ilp-side-msg ' + (isUser ? 'is-user' : 'is-coach'),
            'data-testid': 'ilp-side-msg-' + msg.role,
          }, isUser ? msg.text : renderSideRichText(h, msg.text))
        }),

        streaming ? h('div', { className: 'ilp-side-msg is-coach is-streaming', 'data-testid': 'ilp-side-streaming' },
          streamingText ? renderSideRichText(h, streamingText) : h('p', { className: 'ilp-side-thinking' }, '正在思考…'),
        ) : null,

        (!streaming && hasCompletedTurn && !graduated) ? h('div', { className: 'ilp-side-chips' },
          followUpChips.map(function (chipText, idx) {
            return h('button', {
              key: 'f-' + idx,
              type: 'button',
              className: 'ilp-side-chip',
              'data-testid': 'ilp-side-followup-' + idx,
              onClick: function () { handleSend(chipText) },
            }, chipText)
          }),
        ) : null,

        chatError ? h('div', { className: 'ilp-side-error', 'data-testid': 'ilp-side-error', role: 'alert' },
          h('p', null, chatError),
          h('div', { className: 'ilp-card-acts' },
            lastFailedMsgs ? h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-side-retry-btn',
              onClick: function () { runTurn(lastFailedMsgs) },
            }, '重试') : null,
            h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs',
              title: drawerWs ? practiceLabel(drawerWs) : undefined,
              onClick: handleOpenNewSession,
            }, '转去新会话实操'),
          ),
        ) : null,

        (graduated && receipt) ? h('div', { className: 'ilp-side-receipt', 'data-testid': 'ilp-side-receipt', 'aria-live': 'polite' },
          h('div', { className: 'ilp-side-receipt-head' },
            h('span', { className: 'ilp-tag ok' }, receipt.unchanged ? '保留原有过关证据' : '已沉淀过关证据'),
            makeMasteryMeter(h, receipt.toTier, receipt.unchanged ? MASTERY_LABELS[receipt.toTier] : receipt.fromTier + '/4 -> ' + receipt.toTier + '/4 能复述'),
          ),
          h('p', { className: 'ilp-side-receipt-text' }, receipt.evidenceSummary),
          h('div', { className: 'ilp-card-acts' },
            h('button', {
              type: 'button',
              className: 'ilp-btn line xs',
              'data-testid': 'ilp-side-open-wb-btn',
              onClick: handleOpenWorkbench,
            }, '去手账查看'),
            receipt.unchanged ? null : h('button', {
              type: 'button',
              className: 'ilp-btn ghost xs',
              'data-testid': 'ilp-side-undo-btn',
              onClick: handleUndoGraduation,
            }, '撤回入账'),
          ),
        ) : null,
      ),

      h('div', { className: 'ilp-side-composer' },
        h('div', { className: 'ilp-side-grad-bar' },
          (hasCompletedTurn && !streaming && !graduated) ? h('button', {
            type: 'button',
            className: 'ilp-side-grad-btn',
            'data-testid': 'ilp-side-graduate-btn',
            disabled: graduating,
            onClick: handleGraduate,
          }, graduating ? '正在入账…' : '聊透了，记入手账') : h('span', { className: 'ilp-side-spacer' }),
          h('button', {
            type: 'button',
            className: 'ilp-btn ghost xs',
            'data-testid': 'ilp-side-deep-session-btn',
            disabled: opening,
            title: drawerWs ? practiceLabel(drawerWs) : undefined,
            onClick: handleOpenNewSession,
          }, opening ? '正在打开…' : '转去新会话实操'),
        ),
        openError ? h('div', { className: 'ilp-side-open-err', role: 'alert' }, openError) : null,
        h('div', { className: 'ilp-side-input-box' },
          h('textarea', {
            className: 'ilp-side-textarea',
            'data-testid': 'ilp-side-input',
            rows: 1,
            value: draft,
            placeholder: '针对这张卡继续追问…（Enter 发送）',
            onChange: function (e) { setDraft(e.target.value) },
            onKeyDown: function (e) {
              var composing = e.nativeEvent && e.nativeEvent.isComposing
              if (e.key === 'Enter' && !e.shiftKey && !composing) {
                e.preventDefault()
                handleSend()
              }
            },
          }),
          h('button', {
            type: 'button',
            className: 'ilp-side-send-btn' + (streaming ? ' is-stop' : ''),
            'data-testid': 'ilp-side-send-btn',
            'aria-label': streaming ? '停止回复' : '发送追问',
            disabled: !streaming && !draft.trim(),
            onClick: streaming ? handleStop : function () { handleSend() },
          },
            streaming
              ? h('svg', { width: 11, height: 11, viewBox: '0 0 12 12', fill: 'currentColor', 'aria-hidden': 'true' },
                  h('rect', { x: 2, y: 2, width: 8, height: 8, rx: 1.5 }),
                )
              : h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: '2.2', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                  h('path', { d: 'M12 19V5' }),
                  h('path', { d: 'M5 12l7-7 7 7' }),
                ),
          ),
        ),
        h('div', { className: 'ilp-side-hint' }, '直连宿主默认模型 · 仅围绕本卡追问 · 关闭不留左侧会话'),
      ),
    )
  }
}

// 5. Composer Right Digest Pill (`conversation.input.right`)
function makeComposerPillComponent(React, ctx, bridge) {
  return function ComposerDigestPill() {
    var h = React.createElement
    var stateTuple = React.useState(bridge.getState())
    var bridgeState = stateTuple[0]
    var setBridgeState = stateTuple[1]

    React.useEffect(function () {
      ensureStyleInjected()
      var off = bridge.subscribe(function (next) { setBridgeState(next) })
      if (!bridge.getState().snapshot) {
        bridge.refresh(true).catch(function () {})
      }
      return off
    }, [])

    var snap = bridgeState.snapshot
    var count = (snap && snap.stats && snap.stats.digestCount) || 0
    if (count <= 0) return null

    return h('button', {
      type: 'button',
      className: 'ilp-pill',
      'data-testid': 'ilp-composer-pill',
      onClick: function () {
        var layout = getHostService(ctx, 'layout')
        if (layout && typeof layout.selectPanel === 'function') {
          layout.selectPanel(PANEL_KEY)
        }
      },
    }, '顺带学习 · 待学 ' + count + ' 张')
  }
}

// 6. Compact 1-line tool receipts (`tool.call.toolview`)
function makeToolViewReceipt(React, toolName, labelByPhase) {
  return function LearnToolViewReceipt(props) {
    var h = React.createElement
    var phase = props && props.phase
    var block = props && props.block
    var receipt = block && block.meta && block.meta.learnReceipt
    var text = '结果未确认，请在手账核对'
    var success = false
    // The host settles both errors and successes as result. Use the recorded
    // receipt only; rendering history must never trigger an extra ledger read.
    if (phase === 'preparing' || phase === 'start') {
      text = labelByPhase[phase]
    } else if (phase === 'result' && block) {
      if (block.isError || block.error) {
        text = '操作失败，请检查输入后重试'
      } else if (block.meta && block.meta.stopped) {
        text = '操作已停止，请在手账核对'
      } else if (block.isError === false && receipt && toolName === 'learn_' + receipt.kind) {
        if (receipt.kind === 'triage') {
          if (receipt.found === false) text = '未找到这张卡，手账未更新'
          else if (receipt.affected === 0) text = '没有需要整理的卡片'
          else success = receipt.found === true || receipt.affected > 0
        } else if (receipt.unchanged) {
          text = '已保留原有等级和证据'
        } else {
          success = Boolean(receipt.itemId)
        }
        if (success) text = labelByPhase.result
      }
    }
    return h('div', { className: 'ilp-tool' },
      h('span', { className: success ? 'ilp-tag ok' : 'ilp-tag' }, '顺带私教'),
      h('span', null, text),
    )
  }
}

exports.inject = ['slots']

exports.apply = function apply(ctx) {
  var React = loadReact()
  if (!React) return

  var bridge = createClientLedgerBridge()
  var coachStore = createCoachSessionStore()

  ctx.effect(function () {
    ensureStyleInjected()
    var cleanups = []

    // 1. Register Right Sidebar Tab Definition (`sidebarRightTabs`)
    var registerRightDef = function (srTabs) {
      if (!srTabs || typeof srTabs.register !== 'function') return undefined
      return srTabs.register({
        id: COACH_TAB_ID,
        kind: COACH_TAB_KIND,
        title: function () { return '顺带学习栏' },
        guide: [{
          id: 'incidental-learn-coach-guide',
          order: 95,
          title: function () { return '顺带学习栏' },
          description: function () { return '免建新会话在右侧多轮追问，不打乱左边正在输入的草稿。' },
        }],
      })
    }

    var directSrTabs = getHostService(ctx, 'sidebarRightTabs')
    if (directSrTabs) {
      var offSrDefDirect = registerRightDef(directSrTabs)
      if (typeof offSrDefDirect === 'function') cleanups.push(offSrDefDirect)
    } else if (ctx && typeof ctx.inject === 'function') {
      try {
        var offSrInject = ctx.inject(['sidebarRightTabs'], function (scope) {
          var sr = getHostService(scope, 'sidebarRightTabs') || getHostService(ctx, 'sidebarRightTabs')
          return registerRightDef(sr)
        })
        if (typeof offSrInject === 'function') cleanups.push(offSrInject)
      } catch (_e) {}
    }

    // 2. Register Right Sidebar Tab Body under `definition.id` (`COACH_TAB_ID`)
    var offRightBody = ctx.slots.inject('sidebar.right.pane.tab', function () {
      return ctx.slots.register(
        { name: 'sidebar.right.pane.tab', key: COACH_TAB_ID },
        makeCoachDrawerComponent(React, ctx, bridge, coachStore),
      )
    })
    if (typeof offRightBody === 'function') cleanups.push(offRightBody)

    // 3. Register Chat Markdown Fences (`shield`, `learn-quiz`, `learn-pass`)
    var offFenceShield = ctx.slots.inject('conversation.chat.markdown.fence', function () {
      return ctx.slots.register(
        { name: 'conversation.chat.markdown.fence', key: 'shield', id: '@oxmumu3/dsh-incidental-learn/fence/shield' },
        makeShieldFenceComponent(React, ctx, bridge, coachStore),
      )
    })
    if (typeof offFenceShield === 'function') cleanups.push(offFenceShield)

    var offFenceQuiz = ctx.slots.inject('conversation.chat.markdown.fence', function () {
      return ctx.slots.register(
        { name: 'conversation.chat.markdown.fence', key: 'learn-quiz', id: '@oxmumu3/dsh-incidental-learn/fence/learn-quiz' },
        makeLearnQuizFenceComponent(React),
      )
    })
    if (typeof offFenceQuiz === 'function') cleanups.push(offFenceQuiz)

    var offFencePass = ctx.slots.inject('conversation.chat.markdown.fence', function () {
      return ctx.slots.register(
        { name: 'conversation.chat.markdown.fence', key: 'learn-pass', id: '@oxmumu3/dsh-incidental-learn/fence/learn-pass' },
        makeLearnPassFenceComponent(React, ctx, bridge),
      )
    })
    if (typeof offFencePass === 'function') cleanups.push(offFencePass)

    // 4. Register Composer Right Digest Pill
    var offInputPill = ctx.slots.inject('conversation.input.right', function () {
      return ctx.slots.register(
        { name: 'conversation.input.right', id: '@oxmumu3/dsh-incidental-learn/input-pill', order: 40 },
        makeComposerPillComponent(React, ctx, bridge),
      )
    })
    if (typeof offInputPill === 'function') cleanups.push(offInputPill)

    // 5. Register Tool Call Receipts (`tool.call.toolview`)
    var toolSpecs = [
      ['learn_save', { preparing: '准备保存盲区…', start: '正在记入顺带私教…', result: '已存入顺带私教手账' }],
      ['learn_checkpoint', { preparing: '准备归档过关证据…', start: '正在记录过关掌握度…', result: '过关证据与掌握度已写入账本' }],
      ['learn_triage', { preparing: '准备整理手账未看…', start: '正在处理未看条目…', result: '手账列表已更新' }],
    ]
    toolSpecs.forEach(function (pair) {
      var offTool = ctx.slots.inject('tool.call.toolview', function () {
        return ctx.slots.register(
          { name: 'tool.call.toolview', key: pair[0] },
          makeToolViewReceipt(React, pair[0], pair[1]),
        )
      })
      if (typeof offTool === 'function') cleanups.push(offTool)
    })

    // 6. Register Left Sidebar Entry & Main Workbench Panel
    var offMain = ctx.slots.inject('main', function () {
      return ctx.slots.register(
        { name: 'main', key: PANEL_KEY },
        makeWorkbenchComponent(React, ctx, bridge),
      )
    })
    if (typeof offMain === 'function') cleanups.push(offMain)

    var offSidebar = ctx.slots.inject('sidebar.panellist', function () {
      return ctx.slots.register(
        { name: 'sidebar.panellist', id: PANEL_KEY, order: 95, label: function () { return '顺带私教' } },
        makeIconComponent(React),
      )
    })
    if (typeof offSidebar === 'function') cleanups.push(offSidebar)

    return function () {
      while (cleanups.length) {
        var fn = cleanups.pop()
        try { fn() } catch (_e) {}
      }
    }
  })
}
