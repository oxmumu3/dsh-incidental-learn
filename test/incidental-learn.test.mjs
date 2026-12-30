// Gate 1 unit, security, schema, prompt byte-budget, CLI, locale, and zero-emoji tests
// for @oxmumu3/dsh-incidental-learn (`顺带私教`).

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createLedgerStore } from '../lib/ledger.js'
import { COACH_CHAT_PATH, handleCoachChatRequest, validateCoachChatPayload } from '../lib/coach-chat.js'
import { LEARN_PROMPT_MAX_BYTES, LEARN_SYSTEM_PROMPT, registerLearnPrompt } from '../lib/prompt.js'
import { handleActionRequest, handleViewRequest } from '../lib/routes.js'
import { createLearnTools } from '../lib/tools.js'
import {
  buildDeepLearnStarterPrompt,
  buildSprintStarterPrompt,
  inferTrackIdFromTopic,
  MAX_AUTO_TRIAGE,
  parseLearnPassFence,
  parseLearnQuizFence,
  parseShieldFence,
  STARTER_SAMPLE_PACK,
} from '../shared/schema.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function makeTempHome(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ilp-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('fence parsers handle JSON, 4-line text SHIELD fallback, quiz, and pass blocks cleanly', () => {
  const shieldJson = parseShieldFence(JSON.stringify({
    title: '容器查询级联顺序',
    why: '@container 不加权重，写在多列基础规则之后才能在窄宽下覆盖',
    rejected: '使用 @media(max-width:768px) 猜测分屏宽度',
    probe: '如果写在多列网格之前会怎样？',
    trackId: 'track-frontend',
  }))
  assert.equal(shieldJson.title, '容器查询级联顺序')
  assert.equal(shieldJson.quiz.options.length, 3)

  const shieldText = parseShieldFence([
    '标题：原生弹窗显隐边界',
    '- 为什么这么做：将 display: flex 仅挂在 dialog[open]',
    '- 被排除的差方案：直接在 dialog 选择器无条件写 display: flex',
    '- 一句话摸底：为什么原生关闭状态会被破坏？',
  ].join('\n'))
  assert.equal(shieldText.title, '原生弹窗显隐边界')
  assert.match(shieldText.why, /dialog\[open\]/)
  assert.match(shieldText.rejected, /无条件/)

  const shieldPlain = parseShieldFence([
    '顺带学习卡：长列表容器为什么需要 min-height: 0',
    '- 为什么这么做：Flex 子项默认最小高度按内容算，补 min-height: 0 才允许内部出滚动条',
    '- 避开的坑：直接写死 height: 600px 在窄分屏下容易裁切或冒出双滚动条',
    '- 顺手想一下：父容器没给 min-height: 0 时，里面的 overflow-y: auto 为啥没反应？',
  ].join('\n'))
  assert.equal(shieldPlain.title, '长列表容器为什么需要 min-height: 0')
  assert.match(shieldPlain.rejected, /height: 600px/)
  assert.match(shieldPlain.probe, /overflow-y: auto/)

  assert.equal(parseShieldFence('hello plain text without fields'), null)

  const quiz = parseLearnQuizFence(JSON.stringify({
    step: 1,
    totalSteps: 2,
    title: '第一关盲测',
    question: '下面哪种写法在 390px 下依然会横向溢出？',
    before: { label: '错误顺序', code: '@container (max-width:580px){...}\n.grid{grid-template-columns:1fr 1fr}' },
    after: { label: '正确顺序', code: '.grid{grid-template-columns:1fr 1fr}\n@container (max-width:580px){...}' },
    options: [
      { key: 'A', label: '错误顺序', correct: true },
      { key: 'B', label: '正确顺序', correct: false },
    ],
    analogy: { title: '类比', body: '后面盖的章会覆掉前面同一行写的规定。' },
  }))
  assert.equal(quiz.step, 1)
  assert.equal(quiz.before.label, '错误顺序')
  assert.equal(quiz.options.length, 2)

  const pass = parseLearnPassFence(JSON.stringify({
    title: '容器查询级联顺序',
    fromTier: 2,
    toTier: 4,
    evidenceSummary: '独立定位分屏溢出并在制片台右栏场景迁移答对',
  }))
  assert.equal(pass.fromTier, 2)
  assert.equal(pass.toTier, 4)

  const starter = buildDeepLearnStarterPrompt({ id: 'x1', title: 'Test', masteryTier: 2 })
  assert.ok(starter.startsWith('[顺带私教·专心闯关]'))
  assert.ok(starter.includes('这是我主动发起的专心学习主题'))
  const fullStarter = buildDeepLearnStarterPrompt({
    id: 'x2',
    title: 'Card',
    masteryTier: 1,
    rejected: 'Opt A',
    probe: 'Why?',
  })
  assert.ok(fullStarter.startsWith('[顺带私教·专心闯关]'))
  assert.ok(fullStarter.includes('曾经对比过的坑：Opt A'))
  assert.ok(fullStarter.includes('摸底种子：Why?'))
  assert.ok(!fullStarter.includes('这是我主动发起的专心学习主题'))
  assert.equal(inferTrackIdFromTopic('CSS Grid 容器查询'), 'track-frontend')
  assert.equal(inferTrackIdFromTopic('Agent Prompt 工具调用'), 'track-ai')
  assert.equal(inferTrackIdFromTopic('产品增长与定价转化'), 'track-product')
  assert.equal(inferTrackIdFromTopic('API 架构与并发事务'), 'track-engineering')
})

test('atomic ledger, external mtimeMs reload, triage batch >5 & undoStack work across two writers', async t => {
  const home = makeTempHome(t)
  const storeA = createLedgerStore({ dshHome: home }).ensureInitialized()
  const storeB = createLedgerStore({ dshHome: home }).ensureInitialized()

  const initSnap = storeA.getSnapshot().snapshot
  assert.equal(initSnap.stats.totalItems, 0)
  assert.equal(initSnap.triage.length, 0)

  const sampleSnap = await storeA.loadSamplePack()
  assert.equal(sampleSnap.tracks.length, 4)
  assert.equal(sampleSnap.triageOverCap, true, 'starter sample pack carries 6 triage candidates to surface batch sweep')

  // External process (storeB) writes an item without notifying storeA in memory
  await storeB.saveExplicitItem({
    title: '外部 CLI 追加盲区',
    why: '并发修改前比对 mtimeMs 避免覆盖',
    source: 'antigravity',
    trackId: 'track-ai',
  })

  // Ensure mtime granularity notice if same millisecond
  const statBefore = fs.statSync(storeA.ledgerFile)
  fs.utimesSync(storeA.ledgerFile, new Date(statBefore.atimeMs), new Date(statBefore.mtimeMs + 1000))

  // Now storeA mutates; it must reload storeB's item before writing!
  const sweepRes = await storeA.triageBatch({ mode: 'sweep_low_value' })
  assert.ok(sweepRes.affected >= 2)
  const mergedTitles = sweepRes.snapshot.items.map(it => it.title)
  assert.ok(mergedTitles.includes('外部 CLI 追加盲区'), 'storeA must not clobber external storeB item')

  // Undo restores the swept low-value candidates
  const undone = await storeA.undoLast()
  assert.equal(undone.undone, true)
  assert.equal(undone.snapshot.triage.length, 6)

  // Micro-drill & checkpoint progression
  const drillRes = await storeA.recordMicroDrill({
    itemId: 'item-container-cascade',
    card: { id: 'item-container-cascade', title: '容器查询必须在基础多列规则之后声明' },
    correct: true,
    selectedKey: 'A',
  })
  assert.equal(drillRes.toTier, 3)

  const checkRes = await storeA.recordCheckpoint({
    itemId: 'item-container-cascade',
    title: '容器查询必须在基础多列规则之后声明',
    toTier: 4,
    evidenceSummary: '在新项目右侧窄栏复述出规则先后顺序并当场答对追问',
  })
  assert.equal(checkRes.toTier, 4)

  const exported = storeA.exportMarkdown()
  assert.ok(fs.existsSync(exported.filePath))
  assert.match(exported.markdown, /在新项目右侧窄栏复述出规则先后顺序/)
})

test('external CLI bridge add / status / export reads & mutates isolated $DSH_HOME cleanly', t => {
  const home = makeTempHome(t)
  const cli = path.join(ROOT, 'bin', 'incidental-learn-cli.mjs')
  const outNote = path.join(home, 'notes.md')

  const addRes = spawnSync('node', [
    cli, 'add',
    '--dsh-home', home,
    '--source', 'codex',
    '--track', 'track-harness',
    '--title', 'CLI 外部注入盲区',
    '--why', '通过独立 CLI 与 DSH 桌面端共享同一 ledger.json',
    '--rejected', '每个工具各自维护互不相通的本地笔记',
    '--probe', '为什么共享 ledger.json 需要先看 mtimeMs？',
  ], { encoding: 'utf8' })
  assert.equal(addRes.status, 0, addRes.stderr)
  const addJson = JSON.parse(addRes.stdout)
  assert.equal(addJson.ok, true)
  assert.equal(addJson.stats.triageCount, 1)

  const statusRes = spawnSync('node', [cli, 'status', '--dsh-home', home, '--json'], { encoding: 'utf8' })
  assert.equal(statusRes.status, 0, statusRes.stderr)
  assert.equal(JSON.parse(statusRes.stdout).snapshot.triage.length, 1)

  const expRes = spawnSync('node', [cli, 'export', '--dsh-home', home, '--out', outNote], { encoding: 'utf8' })
  assert.equal(expRes.status, 0, expRes.stderr)
  assert.ok(fs.existsSync(outNote))
})

test('legacy v0.1.x ledger tracks migrate seamlessly to universal 4 categories without dropping items', t => {
  const home = makeTempHome(t)
  const dir = path.join(home, 'incidental-learn')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'ledger.json'), JSON.stringify({
    schemaVersion: 1,
    version: 9,
    updatedAt: Date.now(),
    tracks: [
      { id: 'track-frontend', title: '前端与交互品味', order: 1 },
      { id: 'track-harness', title: 'Agent 架构与 DSH Harness 六格主线', order: 2 },
      { id: 'track-growth', title: '增长分发与内容渠道适配', order: 3 },
    ],
    items: [
      { id: 'old-h1', trackId: 'track-harness', title: '旧版 AI 取舍卡', why: '保留旧数据', masteryTier: 3 },
      { id: 'old-g1', trackId: 'track-growth', title: '旧版增长取舍卡', why: '保留增长数据', masteryTier: 2 },
    ],
    triage: [
      { id: 'old-t1', trackId: 'track-harness', title: '旧版待分诊 AI 卡', why: '保留待分诊' },
    ],
  }, null, 2))

  const store = createLedgerStore({ dshHome: home }).ensureInitialized()
  const { snapshot } = store.getSnapshot()
  assert.deepEqual(snapshot.tracks.map(tr => tr.id), ['track-frontend', 'track-engineering', 'track-ai', 'track-product'])
  assert.equal(snapshot.stats.totalItems, 2)
  assert.equal(snapshot.triage.length, 1)
  assert.equal(snapshot.tracks.find(tr => tr.id === 'track-ai').items[0].title, '旧版 AI 取舍卡')
  assert.equal(snapshot.tracks.find(tr => tr.id === 'track-product').items[0].title, '旧版增长取舍卡')
  assert.equal(snapshot.triage[0].trackId, 'track-ai')
})

test('HTTP routes enforce CSRF/403, Content-Type/415, 256KB/413 guards & sinceVersion caching', async t => {
  const home = makeTempHome(t)
  const store = createLedgerStore({ dshHome: home }).ensureInitialized()
  const mockCtx = { workspaceRegistry: { list: () => [{ id: 'ws-1', name: 'Demo', path: home }] } }

  const view1 = await handleViewRequest({
    request: new Request('http://127.0.0.1/api/incidental_learn/view'),
    ctx: mockCtx,
    store,
  })
  assert.equal(view1.status, 200)
  const v1Body = await view1.json()
  assert.equal(v1Body.unchanged, false)

  const viewUnchanged = await handleViewRequest({
    request: new Request(`http://127.0.0.1/api/incidental_learn/view?sinceVersion=${v1Body.snapshot.version}`),
    ctx: mockCtx,
    store,
  })
  const vSame = await viewUnchanged.json()
  assert.equal(vSame.unchanged, true)

  // Cross-site Origin rejected -> 403
  const crossSite = await handleActionRequest({
    request: new Request('http://127.0.0.1/api/incidental_learn/action', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'load_sample_pack' }),
    }),
    ctx: mockCtx,
    store,
  })
  assert.equal(crossSite.status, 403)

  // Sec-Fetch-Site: cross-site rejected -> 403
  const secFetch = await handleActionRequest({
    request: new Request('http://127.0.0.1/api/incidental_learn/action', {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'load_sample_pack' }),
    }),
    ctx: mockCtx,
    store,
  })
  assert.equal(secFetch.status, 403)

  // Non-JSON Content-Type rejected -> 415
  const badType = await handleActionRequest({
    request: new Request('http://127.0.0.1/api/incidental_learn/action', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '{"action":"load_sample_pack"}',
    }),
    ctx: mockCtx,
    store,
  })
  assert.equal(badType.status, 415)

  // Oversized body > 256KB rejected -> 413
  const huge = await handleActionRequest({
    request: new Request('http://127.0.0.1/api/incidental_learn/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'load_sample_pack', pad: 'a'.repeat(270 * 1024) }),
    }),
    ctx: mockCtx,
    store,
  })
  assert.equal(huge.status, 413)

  // Same-origin valid request succeeds
  const okPost = await handleActionRequest({
    request: new Request('http://127.0.0.1/api/incidental_learn/action', {
      method: 'POST',
      headers: { Origin: 'dsh-app://app', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'load_sample_pack' }),
    }),
    ctx: mockCtx,
    store,
  })
  assert.equal(okPost.status, 200)
  const okBody = await okPost.json()
  assert.equal(okBody.snapshot.tracks.length, 4)
})

test('tool schemas omit required:false and share live mutations cleanly', async t => {
  const home = makeTempHome(t)
  const store = createLedgerStore({ dshHome: home }).ensureInitialized()
  const tools = createLearnTools({ store })
  assert.deepEqual(tools.map(x => x.name), ['learn_board', 'learn_save', 'learn_checkpoint', 'learn_triage'])

  function checkNoRequiredFalse(node, at) {
    if (!node || typeof node !== 'object') return
    if (Object.prototype.hasOwnProperty.call(node, 'required') && typeof node.required === 'boolean') {
      assert.fail(`Schema property at ${at} has invalid boolean required`)
    }
    for (const [k, v] of Object.entries(node)) {
      if (v && typeof v === 'object') checkNoRequiredFalse(v, `${at}.${k}`)
    }
  }
  for (const tl of tools) {
    checkNoRequiredFalse(tl.parameters, tl.name)
  }

  const saveTool = tools.find(x => x.name === 'learn_save')
  const checkTool = tools.find(x => x.name === 'learn_checkpoint')
  const boardTool = tools.find(x => x.name === 'learn_board')

  const saveRes = await saveTool.execute({ title: '测试明存条目', why: '用户明确开口要求保存' })
  assert.equal(saveRes.meta.learnReceipt.kind, 'save')

  const cpRes = await checkTool.execute({
    itemId: saveRes.meta.learnReceipt.itemId,
    title: '测试明存条目',
    toTier: 4,
    evidenceSummary: '在新会话完成跨项目追问并准确复述边界',
  })
  assert.equal(cpRes.meta.learnReceipt.toTier, 4)

  const boardOut = await boardTool.execute({})
  assert.match(boardOut, /测试明存条目/)
  assert.match(boardOut, /4\/4 能接住追问/)
})

test('systemPrompt stays within strict 1150 UTF-8 byte budget and toggles by turn scope', () => {
  const bytes = Buffer.byteLength(LEARN_SYSTEM_PROMPT, 'utf8')
  assert.ok(bytes <= LEARN_PROMPT_MAX_BYTES, `Expected prompt <= ${LEARN_PROMPT_MAX_BYTES} bytes, got ${bytes}`)
  assert.match(LEARN_SYSTEM_PROMPT, /写法甲\s*\/\s*写法乙/)
  assert.match(LEARN_SYSTEM_PROMPT, /A\/B\/C/)

  let registeredSpec = null
  const mockCtx = {
    get: name => name === 'tools' ? ({ get: (toolName, scope) => (scope?.allowLearn ? { name: toolName } : null) }) : null,
    inject: (_deps, fn) => fn({ systemPrompt: { section: spec => { registeredSpec = spec; return () => {} } } }),
  }
  registerLearnPrompt(mockCtx)
  assert.ok(registeredSpec)
  assert.equal(registeredSpec.text({ scope: { allowLearn: false } }), '')
  assert.equal(registeredSpec.text({ scope: { allowLearn: true } }), LEARN_SYSTEM_PROMPT)
})

test('locale zh/en key parity holds and entire repository contains zero emoji characters', () => {
  const zh = JSON.parse(fs.readFileSync(path.join(ROOT, 'locale', 'zh.json'), 'utf8'))
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locale', 'en.json'), 'utf8'))

  const collectKeys = (obj, prefix = '') => {
    const out = []
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k
      if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...collectKeys(v, p))
      else out.push(p)
    }
    return out.sort()
  }
  assert.deepEqual(collectKeys(zh), collectKeys(en), 'locale/zh.json and locale/en.json must have identical keys')

  const emojiRe = /[\p{Extended_Pictographic}\uFE0F]/u
  const scanDir = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) scanDir(full)
      else if (/\.(js|mjs|cjs|json|yml|md)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8')
        assert.equal(emojiRe.test(text), false, `Found prohibited emoji in ${path.relative(ROOT, full)}`)
      }
    }
  }
  scanDir(ROOT)
})

test('zero-click auto-staging deduplicates, avoids undo pollution, and cleans up on dismiss', async t => {
  const home = makeTempHome(t)
  const store = createLedgerStore({ dshHome: home }).ensureInitialized()

  const payload = {
    trackId: 'track-frontend',
    title: 'Flex 列表容器滚动失效',
    source: 'dsh-chat',
    epistemic: 'inferred',
    why: 'Flex 子项默认 min-height: auto 会被内容撑开，导致 overflow-y: auto 无法触发内部滚动',
    rejected: '直接写死 height: 600px，分屏下会截断',
    probe: '为什么写了 overflow-y: auto 还要补 min-height: 0？',
  }

  const first = await store.captureCandidate(payload, { auto: true, cardKey: 'card-flex-scroll-1' })
  assert.equal(first.deduplicated, false)
  assert.equal(first.autoCaptured, true)
  assert.equal(first.snapshot.triage.length, 1)
  assert.equal(first.snapshot.triage[0].cardKey, 'card-flex-scroll-1')
  assert.equal(first.snapshot.canUndo, false, 'auto-capture must not pollute undoStack')
  assert.ok(first.snapshot.autoCapturedKeys.includes('card-flex-scroll-1'))

  // Re-mounting / re-rendering same cardKey must no-op without duplicating triage
  const second = await store.captureCandidate(payload, { auto: true, cardKey: 'card-flex-scroll-1' })
  assert.equal(second.deduplicated, true)
  assert.equal(second.autoSkipped, true)
  assert.equal(second.snapshot.triage.length, 1)

  // Clicking "已掌握，收起" dismisses the card AND removes it from triage inbox
  const dismissed = await store.dismissCard({ cardKey: 'card-flex-scroll-1', title: payload.title, restore: false })
  assert.ok(dismissed.snapshot.dismissedCardKeys.includes('card-flex-scroll-1'))
  assert.equal(dismissed.snapshot.triage.length, 0)

  // Re-evaluating dismissed card must still skip auto-capture
  const third = await store.captureCandidate(payload, { auto: true, cardKey: 'card-flex-scroll-1' })
  assert.equal(third.autoSkipped, true)
  assert.equal(third.snapshot.triage.length, 0)

  // Auto-staged second card promoted via explicit save cleanly removes duplicate from triage
  const payload2 = { ...payload, title: 'Dialog 原生顶层关闭机制' }
  await store.captureCandidate(payload2, { auto: true, cardKey: 'card-dialog-2' })
  const saved = await store.saveExplicitItem({ ...payload2, epistemic: 'explicit' })
  assert.equal(saved.snapshot.items.some(it => it.title === payload2.title), true)
  assert.equal(saved.snapshot.triage.some(c => c.title === payload2.title), false, 'saveExplicitItem must clear auto-staged candidate from triage')
})

test('triage clear_all supports undoLast and skip records cardKey in dismissedCardKeys', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ilp-triage-clear-'))
  try {
    const store = await createLedgerStore({ dshHome: dir, locale: 'zh' })

    const c1 = await store.captureCandidate(
      { title: '第一张待整理卡', trackId: 'track-frontend', why: 'reason 1' },
      { auto: true, cardKey: 'ck-clear-1' }
    )
    const c2 = await store.captureCandidate(
      { title: '第二张待整理卡', trackId: 'track-ai', why: 'reason 2' },
      { auto: true, cardKey: 'ck-clear-2' }
    )
    assert.equal(c2.snapshot.triage.length, 2)

    // Skip first card -> records cardKey in dismissedCardKeys and suppresses duplicate auto capture
    const skipped = await store.triageDecision({ id: c1.candidate.id, decision: 'skip' })
    assert.equal(skipped.snapshot.triage.length, 1)
    const rawAfterSkip = JSON.parse(fs.readFileSync(path.join(dir, 'incidental-learn', 'ledger.json'), 'utf8'))
    assert.ok(Array.isArray(rawAfterSkip.dismissedCardKeys) && rawAfterSkip.dismissedCardKeys.includes('ck-clear-1'))

    // Clear all remaining triage cards -> pushes undo snapshot and records remaining dismissedCardKeys
    const cleared = await store.triageBatch({ mode: 'clear_all' })
    assert.equal(cleared.affected, 1)
    assert.equal(cleared.snapshot.triage.length, 0)
    const rawAfterClear = JSON.parse(fs.readFileSync(path.join(dir, 'incidental-learn', 'ledger.json'), 'utf8'))
    assert.ok(rawAfterClear.dismissedCardKeys.includes('ck-clear-2'))

    // Undo restores the cleared triage card
    const undone = await store.undoLast()
    assert.equal(undone.undone, true)
    assert.equal(undone.snapshot.triage.length, 1)
    assert.equal(undone.snapshot.triage[0].title, '第二张待整理卡')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('V5 Plan A 3-layer precision guard: low-quality skip, 8-cap FIFO eviction, clear_older & inline 2/4 promotion', async t => {
  const home = makeTempHome(t)
  const store = createLedgerStore({ dshHome: home }).ensureInitialized()

  // Seed 1 explicit learned item so we verify eviction never touches items
  await store.saveExplicitItem({
    id: 'saved-keep-1',
    title: '不可被未看淘汰挤掉的已学条目',
    why: '已入账学习条目长期保留',
    trackId: 'track-engineering',
  })

  // Layer 1b: auto quality gate rejects lowValue: true and generic/empty placeholder cards
  const lowSkipped = await store.captureCandidate({
    title: '调试日志清理',
    why: '顺手删掉一行打印',
    lowValue: true,
  }, { auto: true, cardKey: 'ck-low-val' })
  assert.equal(lowSkipped.autoSkipped, true)
  assert.equal(lowSkipped.lowQuality, true)
  assert.equal(lowSkipped.snapshot.triage.length, 0)

  const genericSkipped = await store.captureCandidate({
    title: '占位通用卡片',
    why: '已基于当前项目边界做出取舍。',
    rejected: '已排除高维护成本或脆弱实现方案。',
  }, { auto: true, cardKey: 'ck-generic' })
  assert.equal(genericSkipped.autoSkipped, true)
  assert.equal(genericSkipped.lowQuality, true)
  assert.equal(genericSkipped.snapshot.triage.length, 0)

  // Layer 2: MAX_AUTO_TRIAGE = 8 rolling FIFO cap evicts oldest untouched unread item on 9th capture
  for (let i = 1; i <= MAX_AUTO_TRIAGE + 1; i += 1) {
    await store.captureCandidate({
      title: `严选经验条-${i}`,
      why: `真实架构边界原因 ${i}`,
      rejected: `排除方案 ${i}`,
      trackId: 'track-frontend',
    }, { auto: true, cardKey: `ck-cap-${i}` })
  }
  const snapAfter9 = store.getSnapshot().snapshot
  assert.equal(snapAfter9.triage.length, MAX_AUTO_TRIAGE)
  assert.equal(snapAfter9.triage[0].title, '严选经验条-9')
  assert.equal(snapAfter9.triage.some(c => c.title === '严选经验条-1'), false, 'oldest auto candidate evicted at >8 cap')
  assert.equal(snapAfter9.items.some(it => it.id === 'saved-keep-1'), true, 'saved items must never be evicted')

  // Sprint builder combines unmastered items + unread triage up to 3 stations
  assert.ok(snapAfter9.sprint15m && snapAfter9.sprint15m.stations.length === 3)
  const sprintPrompt = buildSprintStarterPrompt(snapAfter9.sprint15m.stations)
  assert.ok(sprintPrompt.startsWith('[顺带私教·专心闯关]'))
  assert.ok(sprintPrompt.includes('第 1 站：'))

  // Layer 3 backend helper: clear_older keeps newest 3 and supports undoLast
  const clearedOlder = await store.triageBatch({ mode: 'clear_older', keep: 3 })
  assert.equal(clearedOlder.affected, 5)
  assert.equal(clearedOlder.snapshot.triage.length, 3)
  assert.deepEqual(clearedOlder.snapshot.triage.map(c => c.title), ['严选经验条-9', '严选经验条-8', '严选经验条-7'])

  const undoneOlder = await store.undoLast()
  assert.equal(undoneOlder.undone, true)
  assert.equal(undoneOlder.snapshot.triage.length, MAX_AUTO_TRIAGE)

  // Inline 10s quick quiz upgrades unread triage candidate in-place to 2/4 and supports undoLast
  const targetCand = undoneOlder.snapshot.triage[0]
  const promoted = await store.recordMicroDrill({
    candId: targetCand.id,
    card: targetCand,
    correct: true,
    toTier: 2,
    selectedKey: 'A',
    evidenceNote: '行内 10 秒快测答对，原地记为 2/4',
  })
  assert.equal(promoted.toTier, 2)
  assert.equal(promoted.snapshot.triage.some(c => c.id === targetCand.id), false)
  assert.equal(promoted.snapshot.items.some(it => it.title === targetCand.title && it.masteryTier === 2), true)

  const undonePromo = await store.undoLast()
  assert.equal(undonePromo.undone, true)
  assert.equal(undonePromo.snapshot.triage.some(c => c.title === targetCand.title), true)
})

test('starter samples provide three choices and vary the correct key', () => {
  for (const cards of [STARTER_SAMPLE_PACK.items, STARTER_SAMPLE_PACK.triage]) {
    const correctKeys = new Set()
    for (const { id, quiz } of cards) {
      assert.ok(quiz, `Missing quiz for ${id}`)
      assert.deepEqual(quiz.options.map(opt => opt.key), ['A', 'B', 'C'])
      const correct = quiz.options.filter(opt => opt.correct)
      assert.equal(correct.length, 1, id)
      correctKeys.add(correct[0].key)
    }
    assert.deepEqual(correctKeys, new Set(['A', 'B', 'C']))
  }
})

async function loadCompiledClient(snapshot = { tracks: [], triage: [], items: [] }, workspaces = [], host = {}, customFetch = null) {
  const vm = await import('node:vm')
  const code = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8')
  let loaded = null
  let activeMount = null
  const requests = []
  const opened = []
  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false && c !== true),
    }),
    useState: init => {
      const { state } = activeMount
      const idx = activeMount.index++
      if (!(idx in state)) {
        const val = typeof init === 'function' ? init() : init
        state[idx] = val && typeof val === 'object' && Object.hasOwn(val, 'snapshot')
          ? { ...val, loading: false, snapshot, workspaces }
          : val
      }
      return [state[idx], next => { state[idx] = typeof next === 'function' ? next(state[idx]) : next }]
    },
    useEffect: effect => { if (activeMount) activeMount.effects.push(effect) },
    useRef: init => ({ current: init }),
    useMemo: fn => fn(),
    useCallback: fn => fn,
  }
  vm.runInNewContext(code, {
    window: { __ModuleLoader__: { load: entry => { loaded = entry } } },
    document: { createElement: () => ({ dataset: {}, textContent: '', remove() {} }), head: { appendChild() {} }, getElementById: () => null },
    AbortController, AbortSignal, TextDecoder, setTimeout, clearTimeout, URL, console,
    fetch: async (url, options) => {
      const parsedBody = options?.body ? JSON.parse(options.body) : null
      if (parsedBody) requests.push(parsedBody)
      if (customFetch) return customFetch(url, options, parsedBody)
      if (!parsedBody && String(url).includes('/view')) return { ok: true, json: async () => ({ snapshot, workspaces }) }
      if (String(url).includes('/coach_chat')) {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({ ok: true, reply: '因为 Flex 默认 `min-height: auto`，必须补 `min-height: 0`。', model: 'mock-model' }),
        }
      }
      const target = parsedBody?.selection || { id: 'ws-fallback', name: 'Practice', path: '/practice', directories: ['/practice'], environmentId: null }
      return { ok: true, json: async () => ({ ok: true, workspace: { ...target, workspaceId: target.id } }) }
    },
  })
  const mod = loaded.factory(name => (name === 'react' ? React : {}))
  const regs = []
  mod.apply({
    layout: { selectPanel() {} },
    uiWorkspace: { openWorkspace(id) { opened.push(id) } },
    sidebarRight: { openTab() {} },
    ...host,
    effect: fn => fn(),
    sidebarRightTabs: { register: () => () => {} },
    slots: { inject: (_n, fn) => fn(), register: (opts, Comp) => { regs.push({ opts, Comp }); return () => {} }, entriesOfSlot: () => [], subscribe: () => () => {} },
    workspaces: host.workspaces || { list: { getSnapshot: () => ({ items: [] }), subscribe: () => () => {} } },
  })
  const expand = n => {
    if (!n || typeof n !== 'object') return n
    if (Array.isArray(n)) return n.map(expand)
    if (typeof n.type === 'function') return expand(n.type({ ...(n.props || {}), children: n.children }))
    return { ...n, children: (n.children || []).map(expand) }
  }

  function mount(name, key, props = {}) {
    const { Comp } = regs.find(r => r.opts.name === name && r.opts.key === key)
    const instance = { state: [], effects: [], index: 0 }
    let tree
    function render() {
      activeMount = instance
      instance.index = 0
      instance.effects = []
      try {
        tree = expand(React.createElement(Comp, props))
      } finally {
        activeMount = null
      }
      return tree
    }
    render()
    return {
      render,
      runMountEffects: () => instance.effects.forEach(effect => effect()),
      byId: id => findAll(tree, n => n.props?.['data-testid'] === id)[0],
      byClass: name => findAll(tree, n => n.props?.className?.split(' ').includes(name)),
    }
  }
  return { mount, opened, requests }
}

function findAll(n, predicate, found = []) {
  if (!n || typeof n !== 'object') return found
  if (Array.isArray(n)) {
    n.forEach(x => findAll(x, predicate, found))
    return found
  }
  if (predicate(n)) found.push(n)
  for (const child of n.children || []) findAll(child, predicate, found)
  return found
}

test('compiled client welcomes with one primary CTA and opens the selected workspace', async () => {
  const row = { id: 'ws-test', name: 'Test', path: '/test', directories: ['/test'], environmentId: null }
  const { mount, opened, requests } = await loadCompiledClient(undefined, [row])
  const main = mount('main', 'incidental-learn')
  const startChat = main.byId('ilp-start-chat-cta')
  startChat.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(opened, ['ws-test'])
  assert.deepEqual(requests, [{ action: 'ensure_practice_workspace', selection: row }])
  assert.deepEqual(main.byClass('solid'), [startChat])
  assert.equal(findAll(main.byClass('ilp-header-acts')[0], n => n.type === 'button').length, 0)
  assert.equal(main.byId('ilp-toggle-guide-btn'), undefined)
  assert.equal(main.byId('ilp-welcome-preview'), undefined)
  assert.ok(main.byId('ilp-direct-study'))
  assert.equal(main.byId('ilp-direct-ws-select').props.value, 'ws-test')
  for (let idx = 0; idx < 4; idx++) assert.ok(main.byId('ilp-direct-chip-' + idx))
  main.byId('ilp-direct-chip-0').props.onClick()
  main.render()
  assert.equal(main.byId('ilp-direct-start-btn').props.className, 'ilp-btn solid sm')
  const footer = main.byId('ilp-colophon')
  assert.ok(footer)
  const links = findAll(footer, n => n.type === 'a')
  assert.deepEqual(links.map(a => [a.props.href, a.props.target, a.props.rel]), [
    ['https://github.com/oxmumu3/dsh-incidental-learn', '_blank', 'noopener noreferrer'],
    ['https://github.com/oxmumu3/dsh-incidental-learn/releases', '_blank', 'noopener noreferrer'],
    ['https://github.com/oxmumu3/dsh-incidental-learn/issues', '_blank', 'noopener noreferrer'],
  ])

  const freshClient = await loadCompiledClient()
  const freshMain = freshClient.mount('main', 'incidental-learn')
  assert.equal(freshMain.byId('ilp-direct-ws-select').props.disabled, true)
  freshMain.byId('ilp-start-chat-cta').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(freshClient.opened, ['ws-fallback'])
  assert.deepEqual(freshClient.requests, [{ action: 'ensure_practice_workspace', selection: null }])
})

test('populated ledger pins the priority row and keeps quick drill blind until answer or peek', async () => {
  const [unread, secondUnread] = STARTER_SAMPLE_PACK.triage
  const [saved, otherSaved, priority] = STARTER_SAMPLE_PACK.items
  const { mount, requests } = await loadCompiledClient({
    tracks: STARTER_SAMPLE_PACK.tracks,
    triage: [unread, secondUnread],
    items: [saved, otherSaved, priority],
    spotlight: priority,
  })
  const main = mount('main', 'incidental-learn')
  assert.ok(main.byId('ilp-direct-study'))
  assert.ok(main.byId('ilp-track-select'))
  assert.deepEqual(main.byClass('ilp-row').filter(n => n.props['data-row-kind'] === 'saved').map(n => n.props['data-testid']),
    [priority, saved, otherSaved].map(row => 'ilp-row-' + row.id))
  assert.equal(main.byClass('priority').length, 1)
  assert.equal(main.byId('ilp-row-drill-' + priority.id).props['data-action-priority'], 'true')
  assert.equal(main.byClass('ilp-row-summary')[0].children[0], unread.probe)

  main.byId('ilp-row-quiz-btn-' + unread.id).props.onClick()
  main.render()
  assert.equal(main.byClass('ilp-compare-grid').length, 0)
  assert.equal(main.byClass('ilp-quiz-opt').length, 3)
  const wrong = main.byId('ilp-inline-opt-' + unread.id + '-A')
  wrong.props.onClick()
  main.render()
  assert.equal(main.byClass('is-wrong').length, 1)
  assert.equal(main.byClass('is-correct-hint').length, 1)
  assert.equal(main.byClass('ilp-compare-grid').length, 1)
  main.byId('ilp-inline-upgrade-' + unread.id).props.onClick()
  assert.equal(requests[0].action, 'record_micro_drill')
  assert.equal(requests[0].candId, unread.id)
  assert.equal(requests[0].correct, false)
  assert.equal(requests[0].toTier, 2)
  await new Promise(resolve => setImmediate(resolve))

  main.render()
  main.byId('ilp-row-quiz-btn-' + secondUnread.id).props.onClick()
  main.render()
  main.byId('ilp-inline-peek-' + secondUnread.id).props.onClick()
  main.render()
  assert.equal(main.byClass('ilp-compare-grid').length, 1)
  assert.equal(main.byId('ilp-inline-upgrade-' + secondUnread.id), undefined)
  assert.equal(requests.length, 1, 'Peeking writes no mastery evidence')
})

test('shield card shows 3s direct-read facts without quiz, and right drawer opens multi-turn side-chat with graduation & undo', async () => {
  const card = STARTER_SAMPLE_PACK.triage[0]
  const encoder = new TextEncoder()
  const { mount, requests } = await loadCompiledClient(undefined, [], {}, async (url, _options, body) => {
    if (String(url).includes(COACH_CHAT_PATH)) {
      const chunks = [
        encoder.encode('data: ' + JSON.stringify({ type: 'delta', text: '核心是 ' }) + '\n\n'),
        encoder.encode('data: ' + JSON.stringify({ type: 'delta', text: '`min-height: 0` 允许收缩，**不脱流**。' }) + '\n\n'),
        encoder.encode('data: ' + JSON.stringify({ type: 'done', text: '核心是 `min-height: 0` 允许收缩，**不脱流**。', model: 'mock-sse' }) + '\n\n'),
      ]
      let i = 0
      return {
        ok: true,
        headers: { get: k => (String(k).toLowerCase() === 'content-type' ? 'text/event-stream; charset=utf-8' : '') },
        body: {
          getReader: () => ({
            read: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined }),
          }),
        },
      }
    }
    if (body?.action === 'record_side_chat_graduation') {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          fromTier: 1,
          toTier: 3,
          evidenceSummary: '在右侧深聊厘清了不覆盖草稿的原因。',
          snapshot: { version: 2, tracks: [], triage: [], items: [] },
        }),
      }
    }
    if (body?.action === 'undo_last') {
      return { ok: true, json: async () => ({ ok: true, undone: true, snapshot: { version: 3, tracks: [], triage: [], items: [] } }) }
    }
    return { ok: true, json: async () => ({ ok: true, workspace: { workspaceId: 'ws-fallback' } }) }
  })

  const shield = mount('conversation.chat.markdown.fence', 'shield', { sessionId: 'test', code: JSON.stringify(card) })
  assert.equal(shield.byId('ilp-shield-card').props.open, undefined)
  assert.equal(shield.byClass('ilp-facts-compact').length, 1, 'expanded body shows 3s direct-read facts immediately')
  assert.equal(shield.byId('ilp-shield-opt-A'), undefined, 'in-chat shield must not force an A/B/C quiz')
  assert.equal(shield.byId('ilp-shield-opt-B'), undefined)
  shield.runMountEffects()
  assert.equal(requests[0].action, 'capture_candidate')
  assert.equal(requests[0].auto, true)
  shield.byId('ilp-shield-coach-btn').props.onClick()

  const drawer = mount('sidebar.right.pane.tab', '@oxmumu3/dsh-incidental-learn/coach', { sessionId: 'test' })
  assert.ok(drawer.byId('ilp-coach-drawer'))
  assert.ok(drawer.byId('ilp-side-input'))
  assert.ok(drawer.byId('ilp-drawer-anchor-details'))
  assert.equal(drawer.byClass('ilp-compare-k').length, 2)
  assert.equal(requests.length, 1, 'Opening drawer writes no mastery evidence')

  drawer.byId('ilp-side-chip-0').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 20))
  const afterChat = drawer.render()
  assert.equal(drawer.byClass('is-user').length, 1)
  assert.equal(drawer.byClass('is-coach').length, 1)
  assert.equal(findAll(afterChat, n => n.type === 'code').length, 1, 'inline backticks render safely as <code>')
  assert.equal(findAll(afterChat, n => n.type === 'strong').length, 1, 'bold markers render safely as <strong>')
  assert.ok(drawer.byId('ilp-side-graduate-btn'))

  drawer.byId('ilp-side-graduate-btn').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 20))
  drawer.render()
  const gradReq = requests.find(r => r.action === 'record_side_chat_graduation')
  assert.ok(gradReq, 'graduate button must call record_side_chat_graduation')
  assert.equal(gradReq.messages.length, 2)
  assert.ok(drawer.byId('ilp-side-receipt'))

  drawer.byId('ilp-side-undo-btn').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 20))
  drawer.render()
  assert.ok(requests.some(r => r.action === 'undo_last'))
  assert.equal(drawer.byId('ilp-side-receipt'), undefined)
})

test('brand icon manifest and client bundle use chat-sprout glyph without legacy shield', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.icon, './icon.svg')
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('icon.svg'))

  const iconSvg = fs.readFileSync(path.join(ROOT, 'icon.svg'), 'utf8')
  assert.match(iconSvg, /M4\.2 12/)

  const clientJs = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8')
  assert.match(clientJs, /M4\.2 12/)
  assert.equal(clientJs.includes('M12 3L4.5'), false)
})

test('drawer stays on the requested session and card even when the latest card changes', async () => {
  const shown = []
  const { mount, requests } = await loadCompiledClient(undefined, [], { sidebarRight: { openTab(_, info) { shown.push(info.params) } } })
  function show(sessionId, title) {
    const card = { ...STARTER_SAMPLE_PACK.triage[0], title, id: 'test-' + title }
    const shield = mount('conversation.chat.markdown.fence', 'shield', { sessionId, code: JSON.stringify(card) })
    shield.byId('ilp-shield-coach-btn').props.onClick()
  }
  function drawer(sessionId, params) {
    return mount('sidebar.right.pane.tab', '@oxmumu3/dsh-incidental-learn/coach', { sessionId, useTabInfo: () => ({ tab: { navigation: { params } } }) })
  }
  show('A', '第一张')
  assert.ok(drawer('B', {}).byId('ilp-coach-drawer-empty'))
  assert.ok(drawer('B', shown[0]).byId('ilp-coach-drawer-empty'))
  show('A', '第二张')
  show('B', '第三张')
  const first = drawer('A', shown[0])
  assert.equal(first.byClass('ilp-side-title')[0].children[0], '第一张')
  assert.equal(drawer('A', shown[1]).byClass('ilp-side-title')[0].children[0], '第二张')
  first.byId('ilp-side-chip-0').props.onClick()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(requests.at(-1).card.title, '第一张')
})

test('deep study submits only the generated text to a verified new binding and never touches the composer', async () => {
  for (const mode of ['success', 'mismatch', 'unbound', 'rejected']) {
    let submitted = 0, touched = 0, opened = 0, released = 0
    const binding = {
      sessionId: 'fresh',
      session: {
        async prompt(parts, method) {
          submitted++
          assert.equal(method, 'queue')
          assert.match(parts[0].text, new RegExp(STARTER_SAMPLE_PACK.triage[0].title.slice(0, 3)))
          return { ok: true, value: { accepted: mode !== 'rejected' } }
        },
      },
    }
    const host = {
      workspaces: { list: { getSnapshot: () => ({ phase: 'ready', items: [
        { workspaceId: 'wrong', title: 'Practice', path: '/other', sessionIds: ['B'] },
        { workspaceId: 'ws-fallback', title: 'Practice', path: '/practice', sessionIds: ['A'] },
      ] }) } },
      conversation: { input: { requestDraftInitialization() { touched++ }, shell() { touched++ } } },
      sessions: {
        async create({ workspaceId }) { assert.equal(workspaceId, 'ws-fallback'); return 'fresh' },
        retain(id) { return { binding: mode === 'unbound' ? null : binding, ready: Promise.resolve(), release() { released++ } } },
        binding() { return mode === 'mismatch' ? {} : binding },
      },
      uiWorkspace: { openWorkspace() { touched++ }, openSession(id) { assert.equal(id, 'fresh'); opened++ } },
    }
    const practice = { id: 'ws-fallback', path: '/practice', environmentId: null, directories: ['/practice'], directoryRevision: 'fixture' }
    const { mount, requests } = await loadCompiledClient(undefined, [practice], host)
    const shield = mount('conversation.chat.markdown.fence', 'shield', { sessionId: 'A', code: JSON.stringify(STARTER_SAMPLE_PACK.triage[0]) })
    shield.byId('ilp-shield-coach-btn').props.onClick()
    const drawer = mount('sidebar.right.pane.tab', '@oxmumu3/dsh-incidental-learn/coach', { sessionId: 'A' })
    drawer.byId('ilp-side-deep-session-btn').props.onClick()
    await new Promise(r => setImmediate(r))
    const tree = drawer.render()
    assert.equal(requests[0]?.selection?.directoryRevision, 'fixture')
    assert.equal(submitted, ['success', 'rejected'].includes(mode) ? 1 : 0, mode)
    assert.equal(opened, mode === 'success' ? 1 : 0, mode)
    assert.equal(touched, 0)
    assert.equal(released, 1)
    assert.equal(findAll(tree, n => n.props?.role === 'alert').length, mode === 'success' ? 0 : 1)
  }
})

test('coach_chat endpoint enforces security guards, 503 fallback, SSE streaming, JSON mode & tool-call refusal', async () => {
  const sampleCard = { title: 'Flex 滚动容器', why: 'min-height: 0 允许收缩', rejected: 'absolute inset: 0 易遮挡' }
  assert.equal(validateCoachChatPayload({ card: sampleCard, messages: [{ role: 'assistant', text: 'hi' }] }).errorStatus, 400)
  assert.equal(validateCoachChatPayload({ card: sampleCard, messages: [{ role: 'user', text: 'hi' }] }).card.title, 'Flex 滚动容器')

  // Security guards: 403 / 415 / 413 / 400
  const r403 = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ card: sampleCard, messages: [{ role: 'user', text: 'hi' }] }),
    }),
    ctx: {},
  })
  assert.equal(r403.status, 403)

  const r415 = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '{}',
    }),
    ctx: {},
  })
  assert.equal(r415.status, 415)

  const r413 = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(270 * 1024) }),
    }),
    ctx: {},
  })
  assert.equal(r413.status, 413)

  const r400 = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ card: {}, messages: [] }),
    }),
    ctx: {},
  })
  assert.equal(r400.status, 400)

  // Missing host default model -> 503
  const r503 = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ card: sampleCard, messages: [{ role: 'user', text: '为什么？' }] }),
    }),
    ctx: {},
  })
  assert.equal(r503.status, 503)
  assert.equal((await r503.json()).code, 'model_unavailable')

  const makeMockCtx = chunks => ({
    get: name => {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'mock-flash' }) }
      if (name === 'llm') {
        return {
          prepareCall: async config => ({
            config,
            async *stream(input) {
              assert.deepEqual(input.tools, [])
              for (const c of chunks) yield c
            },
          }),
        }
      }
      return undefined
    },
  })

  // Buffered JSON success
  const okJsonRes = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ card: sampleCard, messages: [{ role: 'user', text: '为什么？' }], stream: false }),
    }),
    ctx: makeMockCtx([
      { type: 'text-delta', index: 0, text: '因为默认 ' },
      { type: 'text-delta', index: 0, text: '`min-height: auto`' },
      { type: 'finish', reason: { kind: 'stop' } },
    ]),
  })
  assert.equal(okJsonRes.status, 200)
  const okJson = await okJsonRes.json()
  assert.equal(okJson.ok, true)
  assert.equal(okJson.reply, '因为默认 `min-height: auto`')

  // SSE streaming success
  const sseRes = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ card: sampleCard, messages: [{ role: 'user', text: 'Grid 呢？' }] }),
    }),
    ctx: makeMockCtx([
      { type: 'text-delta', index: 0, text: '用 minmax(0, 1fr)' },
      { type: 'finish', reason: { kind: 'stop' } },
    ]),
  })
  assert.equal(sseRes.status, 200)
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/)
  const sseBody = await sseRes.text()
  assert.match(sseBody, /"type":"delta"/)
  assert.match(sseBody, /"type":"done"/)

  // Refuses unexpected tool-call chunks cleanly
  const toolRes = await handleCoachChatRequest({
    request: new Request('http://127.0.0.1' + COACH_CHAT_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ card: sampleCard, messages: [{ role: 'user', text: 'hi' }], stream: false }),
    }),
    ctx: makeMockCtx([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
    ]),
  })
  assert.equal(toolRes.status, 502)
  assert.equal((await toolRes.json()).code, 'model_tool_refused')
})

test('recordSideChatGraduation promotes card to 3/4 with human evidence and reverts cleanly via undoLast', async t => {
  const home = makeTempHome(t)
  const store = createLedgerStore({ dshHome: home }).ensureInitialized()
  const cand = await store.captureCandidate(
    {
      trackId: 'track-frontend',
      title: 'Flex 子项 min-height: 0',
      why: 'Flex 子项默认 min-height: auto 会阻止内部溢出滚动',
      rejected: '用 position: absolute 脱离文档流硬占高度',
    },
    { auto: true, cardKey: 'ck-grad-1' },
  )
  assert.equal(cand.snapshot.triage.length, 1)

  const grad = await store.recordSideChatGraduation({
    candId: cand.candidate.id,
    card: {
      title: 'Flex 子项 min-height: 0',
      trackId: 'track-frontend',
      why: 'Flex 子项默认 min-height: auto 会阻止内部溢出滚动',
      rejected: '用 position: absolute 脱离文档流硬占高度',
    },
    messages: [
      { role: 'user', text: '为什么加了 overflow-y: auto 还是滚不动？' },
      { role: 'assistant', text: '因为默认 min-height: auto' },
    ],
  })
  assert.equal(grad.toTier, 3)
  assert.equal(grad.snapshot.triage.length, 0)
  assert.equal(grad.snapshot.items.length, 1)
  assert.equal(grad.snapshot.items[0].masteryTier, 3)
  assert.match(grad.evidenceSummary, /右侧深聊/)

  const undone = await store.undoLast()
  assert.equal(undone.undone, true)
  assert.equal(undone.snapshot.items.length, 0)
  assert.equal(undone.snapshot.triage.length, 1)
})

const frozen = Date.parse('2026-12-20T11:00:00Z')
const left = { id: 'reused', title: '缓存失效', why: '更新后撤销旧索引', rejected: '盲目复用', probe: '如何替换旧索引？' }
const right = { ...left, why: '签名变化后释放旧资源', probe: '如何释放旧资源？' }
const turns = [{ role: 'user', text: left.probe }, { role: 'assistant', text: left.why }]
const flush = () => new Promise(resolve => setImmediate(resolve))

async function isolation(t, options = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: frozen })
  const home = makeTempHome(t)
  const reload = () => createLedgerStore({ dshHome: home }).ensureInitialized()
  const store = reload()
  const snapshot = () => reload().getSnapshot().snapshot
  const client = async () => {
    const ui = await loadCompiledClient(snapshot(), [], {}, async (url, init, body) => {
      const request = new Request('http://127.0.0.1' + url, init)
      if (url === COACH_CHAT_PATH) {
        if (options.broken) return new Response('data: {"type":"delta","text":"partial"}\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } })
        return handleCoachChatRequest({ request, ctx: {
          get(name) {
            if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'mock', model: 'mock' }) }
            if (name === 'llm') return { prepareCall: async config => ({ config, async *stream() {
              yield { type: 'text-delta', index: 0, text: body.card.why }
              if (!options.interrupted) yield { type: 'finish', reason: { kind: 'stop' } }
            } }) }
          },
        } })
      }
      if (body) return handleActionRequest({ request, store, ctx: {} })
      return handleViewRequest({ request, store, ctx: {} })
    })
    const show = async (sessionId, card) => {
      const view = ui.mount('conversation.chat.markdown.fence', 'shield', { sessionId, code: JSON.stringify(card) })
      view.runMountEffects()
      await flush()
      view.render()
      return view
    }
    const talk = async (view, sessionId) => {
      view.byId('ilp-shield-coach-btn').props.onClick()
      const drawer = ui.mount('sidebar.right.pane.tab', '@oxmumu3/dsh-incidental-learn/coach', { sessionId })
      assert.equal(drawer.byId('ilp-side-graduate-btn'), undefined)
      await click(drawer, 'ilp-side-chip-0')
      return drawer
    }
    return { ...ui, show, talk }
  }
  return { client, snapshot, store, reload }
}

async function click(view, id) {
  const button = view.byId(id)
  assert.ok(button, id)
  button.props.onClick()
  await flush()
  view.render()
}

test('scope: ignore A, reopen and show B with the same generated title and id', async t => {
  const f = await isolation(t)
  const ui = await f.client()
  const a = await ui.show('a', left)
  await click(a, 'ilp-shield-dismiss-btn')
  const fresh = await f.client()
  const ignored = await fresh.show('a', left)
  const b = await fresh.show('b', right)
  const rows = f.snapshot().triage
  t.diagnostic(JSON.stringify({ aHidden: !!ignored.byId('ilp-shield-restore-btn'), bVisible: !!b.byId('ilp-shield-card'), unread: rows.map(x => x.why) }))
  assert.ok(ignored.byId('ilp-shield-restore-btn'))
  assert.ok(b.byId('ilp-shield-card'))
  assert.deepEqual(rows.map(x => x.why), [right.why])
  await click(ignored, 'ilp-shield-restore-btn')
  await click(ignored, 'ilp-shield-dismiss-btn')
  assert.deepEqual(f.snapshot().triage.map(x => x.why), [right.why])
})

test('scope: capture, save and graduate two same-title cards independently through the client', async t => {
  const f = await isolation(t)
  const ui = await f.client()
  const a = await ui.show('a', left)
  const b = await ui.show('b', right)
  const rows = f.snapshot().triage
  t.diagnostic(JSON.stringify({ unread: rows.length, distinctIds: new Set(rows.map(row => row.id)).size }))
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].id, rows[1].id)
  await click(a, 'ilp-shield-capture-btn')
  b.render()
  assert.deepEqual(f.snapshot().triage.map(x => x.why), [right.why])
  const drawer = await ui.talk(b, 'b')
  await click(drawer, 'ilp-side-graduate-btn')
  const { items, triage } = f.snapshot()
  assert.equal(triage.length, 0)
  assert.deepEqual(items.map(x => [x.why, x.masteryTier]), [[right.why, 3], [left.why, 1]])
  assert.notEqual(items[0].id, items[1].id)
  assert.ok(items[0].evidenceSummary.includes(right.probe))
  assert.ok(!items[1].evidenceSummary)
  const fresh = await f.client()
  await fresh.show('a', left)
  await fresh.show('b', right)
  assert.equal(f.snapshot().triage.length, 0)
})

test('scope: stale drawer cannot promote a card ignored from the workbench', async t => {
  const f = await isolation(t)
  const ui = await f.client()
  const a = await ui.show('a', left)
  const drawer = await ui.talk(a, 'a')
  await f.store.triageDecision({ id: f.snapshot().triage[0].id, decision: 'skip' })
  const prior = f.snapshot()
  await click(drawer, 'ilp-side-graduate-btn')
  t.diagnostic(JSON.stringify({ receipt: !!drawer.byId('ilp-side-receipt'), mastered: f.snapshot().stats.masteredItems }))
  assert.equal(f.snapshot().items.length, 0)
  assert.equal(f.snapshot().version, prior.version)
  assert.ok(!drawer.byId('ilp-side-receipt'))
  assert.ok(drawer.byId('ilp-side-error'))
})

test('scope: undo in A cannot pop a later save in B', async t => {
  const f = await isolation(t)
  const ui = await f.client()
  const drawer = await ui.talk(await ui.show('a', left), 'a')
  await click(drawer, 'ilp-side-graduate-btn')
  assert.ok(drawer.byId('ilp-side-receipt'))
  await f.store.saveExplicitItem({ title: '另一条记录', why: '先写临时文件再替换' })
  const next = f.snapshot()
  await click(drawer, 'ilp-side-undo-btn')
  t.diagnostic(JSON.stringify({ preservedB: f.snapshot().items.some(x => x.title === '另一条记录'), receipt: !!drawer.byId('ilp-side-receipt') }))
  assert.deepEqual(f.snapshot(), next)
  assert.ok(drawer.byId('ilp-side-receipt'))
  assert.ok(drawer.byId('ilp-side-error'))
})

test('scope: stale drawer undo cannot roll back a later silent capture or dismissal', async t => {
  const f = await isolation(t)
  const ui = await f.client()
  const drawer = await ui.talk(await ui.show('a', left), 'a')
  await click(drawer, 'ilp-side-graduate-btn')
  const b = await ui.show('b', { ...right, id: 'other', title: '独立话题' })
  await click(b, 'ilp-shield-dismiss-btn')
  const prior = f.snapshot()
  assert.equal(prior.dismissedCardKeys.length, 1)
  await click(drawer, 'ilp-side-undo-btn')
  t.diagnostic(JSON.stringify({ dismissedAfterUndo: f.snapshot().dismissedCardKeys.length }))
  assert.deepEqual(f.snapshot().dismissedCardKeys, prior.dismissedCardKeys)
  assert.equal(f.snapshot().version, prior.version)
})

for (const failure of ['broken', 'interrupted']) {
  test('scope: ' + failure + ' stream does not unlock graduation and a completed retry counts once', async t => {
    const settings = { [failure]: true }
    const f = await isolation(t, settings)
    const ui = await f.client()
    const a = await ui.show('a', left)
    assert.equal(ui.requests.filter(r => r.messages).length, 0)
    const drawer = await ui.talk(a, 'a')
    t.diagnostic(JSON.stringify({ graduate: !!drawer.byId('ilp-side-graduate-btn'), retry: !!drawer.byId('ilp-side-retry-btn') }))
    assert.ok(!drawer.byId('ilp-side-graduate-btn'))
    assert.ok(drawer.byId('ilp-side-retry-btn'))
    settings[failure] = false
    await click(drawer, 'ilp-side-retry-btn')
    await click(drawer, 'ilp-side-graduate-btn')
    assert.equal(f.snapshot().stats.masteredItems, 1)
    assert.match(f.snapshot().items[0].evidenceSummary, /追问 1 轮/)
    await click(drawer, 'ilp-side-undo-btn')
    assert.equal(f.snapshot().items.length, 0)
    assert.equal(f.snapshot().triage.length, 1)
  })
}

test('scope: graduation route cannot invent an answered question from empty or interrupted turns', async t => {
  const f = await isolation(t)
  const results = []
  for (const messages of [[], turns.slice(0, 1), turns.slice(1), [...turns, turns[0]]]) {
    const res = await handleActionRequest({ store: f.store, ctx: {}, request: new Request('http://127.0.0.1/api/incidental_learn/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'record_side_chat_graduation', card: left, messages }),
    }) })
    results.push(res.status)
  }
  t.diagnostic(JSON.stringify({ statuses: results, mastered: f.snapshot().stats.masteredItems }))
  assert.deepEqual(results, [400, 400, 400, 400])
  assert.equal(f.snapshot().items.length, 0)
})

test('scope: a lower tier cannot replace the evidence for 4/4', async t => {
  const f = await isolation(t)
  const proof = '已独立完成换场景验证'
  const { item } = await f.store.recordCheckpoint({ title: left.title, toTier: 4, evidenceSummary: proof })
  await f.store.recordSideChatGraduation({ itemId: item.id, card: left, messages: turns })
  const result = f.snapshot().items[0]
  t.diagnostic(JSON.stringify({ tier: result.masteryTier, retained: result.evidenceSummary === proof }))
  assert.equal(result.masteryTier, 4)
  assert.equal(result.evidenceSummary, proof)
  await f.store.recordMicroDrill({ itemId: item.id, card: left, toTier: 2 })
  assert.equal(f.snapshot().items[0].evidenceSummary, proof)
})

test('scope: delayed duplicate graduation after reload adds no undo and no second evidence', async t => {
  const f = await isolation(t)
  const payload = { card: { ...left, id: '', cardKey: 'scope-a' }, messages: turns }
  const first = await f.store.recordSideChatGraduation(payload)
  const again = await f.reload().recordSideChatGraduation(payload)
  t.diagnostic(JSON.stringify({ sameVersion: first.snapshot.version === again.snapshot.version, unchanged: again.unchanged === true }))
  assert.equal(again.snapshot.version, first.snapshot.version)
  assert.equal(again.unchanged, true)
  const result = await f.reload().undoLast({ expectedVersion: first.snapshot.version })
  assert.equal(result.snapshot.items.length, 0)
})

test('scope: a replacement ledger with identical mtime keeps its dismissal on the next write', async t => {
  const f = await isolation(t)
  const file = f.store.ledgerFile
  await f.store.captureCandidate(left, { auto: true, cardKey: 'scope-a' })
  fs.utimesSync(file, frozen / 1000, frozen / 1000)
  const loaded = f.reload()
  await f.store.dismissCard({ cardKey: 'scope-a', title: left.title })
  fs.utimesSync(file, frozen / 1000, frozen / 1000)
  await loaded.saveExplicitItem({ title: '另一张卡', why: '独立记录' })
  const snap = f.snapshot()
  t.diagnostic(JSON.stringify({ dismissed: snap.dismissedCardKeys.length, unread: snap.triage.length }))
  assert.deepEqual(snap.dismissedCardKeys, ['scope-a'])
  assert.equal(snap.triage.length, 0)
})

test('scope: ambiguous checkpoint or empty proof must never mark a topic mastered', async t => {
  const f = await isolation(t)
  const a = await f.store.captureCandidate(left, { auto: true, cardKey: 'scope-a' })
  await f.store.captureCandidate(right, { auto: true, cardKey: 'scope-b' })
  const record = { title: left.title, toTier: 4, evidenceSummary: '独立迁移后验证' }
  await assert.rejects(f.store.recordCheckpoint(record), /同名/)
  await assert.rejects(f.store.recordCheckpoint({ ...record, itemId: a.candidate.id, evidenceSummary: '  ' }), /证据/)
  assert.equal(f.snapshot().stats.masteredItems, 0)
  await f.store.recordCheckpoint({ ...record, itemId: a.candidate.id })
  const after = f.snapshot()
  assert.deepEqual(after.triage.map(row => row.cardKey), ['scope-b'])
  assert.equal(after.items[0].cardKey, 'scope-a')
  assert.equal(after.items[0].evidenceSummary, record.evidenceSummary)
})

test('scope: a legacy dismissal stays quiet on upgrade without a new ledger version', async t => {
  const f = await isolation(t)
  // Hash used by v0.3.0 for the legacy generated id "reused".
  await f.store.dismissCard({ cardKey: 'card-fgarv4', title: left.title })
  const prior = f.snapshot()
  const ui = await f.client()
  const original = await ui.show('a', left)
  assert.ok(original.byId('ilp-shield-restore-btn'))
  assert.equal(f.snapshot().version, prior.version)
  assert.equal(f.snapshot().triage.length, 0)
  assert.equal(ui.requests.length, 0)
})

test('scope: the client preserves a low-value veto without blocking an explicit save', async t => {
  const f = await isolation(t)
  const ui = await f.client()
  const a = await ui.show('routine', { title: '例行整理', why: '顺手纠正格式', lowValue: true })
  const seen = f.snapshot()
  t.diagnostic(JSON.stringify({ unread: seen.triage.length, saved: seen.items.length }))
  assert.equal(seen.triage.length, 0)
  assert.equal(seen.items.length, 0)
  assert.equal(ui.requests.filter(r => r.messages).length, 0)
  await click(a, 'ilp-shield-capture-btn')
  assert.equal(f.snapshot().items[0].masteryTier, 1)
})

test('scope: same-title batch promotion, later quiz and explicit checkpoint keep distinct identities', async t => {
  const f = await isolation(t)
  const a = await f.store.captureCandidate(left, { auto: true, cardKey: 'scope-a' })
  await f.store.captureCandidate(right, { auto: true, cardKey: 'scope-b' })
  const batch = await f.store.triageBatch({ mode: 'accept_all' })
  t.diagnostic(JSON.stringify({ promoted: batch.affected }))
  assert.equal(batch.affected, 2)
  const saved = f.snapshot().items
  assert.equal(new Set(saved.map(it => it.cardKey)).size, 2)
  await f.store.undoLast()
  const { item } = await f.store.recordMicroDrill({ candId: a.candidate.id, card: a.candidate, toTier: 2 })
  assert.deepEqual(f.snapshot().triage.map(x => x.cardKey), ['scope-b'])
  await f.store.dismissCard({ cardKey: 'scope-a', title: left.title })
  await f.store.recordCheckpoint({ itemId: item.id, title: item.title, toTier: 4, evidenceSummary: '在另一个场景独立完成' })
  assert.equal(f.snapshot().items[0].masteryTier, 4)
  assert.deepEqual(f.snapshot().triage.map(x => x.cardKey), ['scope-b'])
})

test('scope: a legacy unread row does not absorb a new decision with different content', async t => {
  const f = await isolation(t)
  await f.store.captureCandidate(left, { auto: true, cardKey: 'card-fgarv4' })
  const ui = await f.client()
  await ui.show('a', left)
  const b = await ui.show('b', right)
  t.diagnostic(JSON.stringify({ unreadAfterUpgrade: f.snapshot().triage.length }))
  assert.deepEqual(f.snapshot().triage.map(x => x.why), [right.why, left.why])
  await click(b, 'ilp-shield-capture-btn')
  assert.deepEqual(f.snapshot().triage.map(x => x.why), [left.why])
  assert.deepEqual(f.snapshot().items.map(x => x.why), [right.why])
})

function receiptFixture(t) {
  const store = createLedgerStore({ dshHome: makeTempHome(t) }).ensureInitialized()
  const tools = Object.fromEntries(createLearnTools({ store }).map(tool => [tool.name, tool.execute]))
  return { store, tools, snapshot: () => store.getSnapshot().snapshot }
}

test('host: declared title and reason are mandatory before saving a card', async t => {
  const { tools, snapshot } = receiptFixture(t)
  const start = snapshot().version
  for (const args of [{ title: '缺字段' }, { title: '无理由', why: '  ' }, { title: 2, why: '原因' }]) {
    await assert.rejects(tools.learn_save(args))
  }
  assert.equal(snapshot().version, start)
})

test('host: an unsupported triage choice cannot promote a pending card', async t => {
  const { store, tools, snapshot } = receiptFixture(t)
  const { candidate } = await store.captureCandidate(left, { auto: true, cardKey: 'lesson-test' })
  await assert.rejects(tools.learn_triage({ mode: 'ignore', id: candidate.id }))
  assert.equal(snapshot().triage[0].id, candidate.id)
  assert.equal(snapshot().items.length, 0)
})

test('host: missing, zero or invalid checkpoint grades never become perfect scores', async t => {
  const { tools, snapshot } = receiptFixture(t)
  const start = snapshot().version
  for (const toTier of [0, 5, undefined, null, '3', 2.5, -1, true]) {
    await assert.rejects(tools.learn_checkpoint({ title: '无效等级', evidenceSummary: '答题记录', toTier }))
  }
  assert.equal(snapshot().version, start)
})

test('host: result status alone does not prove a successful save', async () => {
  const { mount, requests } = await loadCompiledClient()
  for (const block of [{ isError: true }, { isError: false, meta: { stopped: true } }, { isError: false }, undefined]) {
    const row = mount('tool.call.toolview', 'learn_save', { phase: 'result', block })
    assert.doesNotMatch(JSON.stringify(row.render()), /已明存|已存入/)
    assert.equal(row.byClass('ok').length, 0)
  }
  assert.deepEqual(requests, [])
})

test('host: tool receipts distinguish nonexistent, empty and changed triage results', async t => {
  const { tools } = receiptFixture(t)
  const { mount, requests } = await loadCompiledClient()
  for (const args of [{ mode: 'skip', id: 'missing' }, { mode: 'accept_all' }]) {
    const { meta } = await tools.learn_triage(args)
    const row = mount('tool.call.toolview', 'learn_triage', { phase: 'result', block: { isError: false, meta } })
    assert.doesNotMatch(JSON.stringify(row.render()), /手账列表已更新/)
    assert.equal(row.byClass('ok').length, 0)
  }
  assert.deepEqual(requests, [])
})

test('host: a lower grade preserves the prior evidence without claiming a new write', async t => {
  const { tools, snapshot } = receiptFixture(t)
  const { mount, requests } = await loadCompiledClient()
  const first = await tools.learn_checkpoint({ title: '换场景', evidenceSummary: '第一次的证据', toTier: 4 })
  const stored = snapshot().version
  const { text, meta } = await tools.learn_checkpoint({ title: '换场景', itemId: first.meta.learnReceipt.itemId, evidenceSummary: '第二次的证据', toTier: 2 })
  assert.equal(snapshot().version, stored)
  assert.equal(snapshot().items[0].evidenceSummary, '第一次的证据')
  assert.match(text, /保留/)
  const row = mount('tool.call.toolview', 'learn_checkpoint', { phase: 'result', block: { isError: false, meta } })
  assert.match(JSON.stringify(row.render()), /保留/)
  assert.deepEqual(requests, [])
})

test('host: real successful save still has a positive receipt and no ledger fetch', async t => {
  const { tools } = receiptFixture(t)
  const { mount, requests } = await loadCompiledClient()
  const { meta } = await tools.learn_save({ title: '保存测试', why: '只核对当前回执' })
  const row = mount('tool.call.toolview', 'learn_save', { phase: 'result', block: { isError: false, meta } })
  assert.equal(row.byClass('ok').length, 1)
  assert.deepEqual(requests, [])
})

test('host: stale and empty triage operations do not advance the ledger or invalidate undo', async t => {
  const { tools, snapshot } = receiptFixture(t)
  await tools.learn_save({ title: '保留撤销', why: '未命中不应污染版本' })
  const start = snapshot().version
  await tools.learn_triage({ mode: 'skip', id: 'already-gone' })
  await tools.learn_triage({ mode: 'accept_all' })
  assert.equal(snapshot().version, start)
})

test('host: the input reminder counts pending study, not all saved cards', async () => {
  const { mount } = await loadCompiledClient({ stats: { digestCount: 1, totalItems: 2 } })
  const pill = mount('conversation.input.right', undefined)
  assert.match(JSON.stringify(pill.render()), /待学 1 张/)
})

// Same visible title, unchanged id, changed directories. Use the shipped bundle
// and both HTTP handlers with local fixture directories. No model calls.
for (const change of ['unchanged', 'before', 'ready', 'session', 'cwd', 'starter', 'draft', 'none', 'missing', 'redirect', 'replace', 'secondary', 'write']) {
  test('practice target stays bound / ' + change, async t => {
    const home = makeTempHome(t)
    const store = createLedgerStore({ dshHome: home }).ensureInitialized()
    const a = path.join(home, 'one', 'app'), b = path.join(home, 'two', 'app')
    fs.mkdirSync(a, { recursive: true })
    fs.mkdirSync(b, { recursive: true })
    let dirs = [b, a, home]
    const other = { id: 'w1', title: '同名', path: a, sessionIds: [] }
    const ws = { id: 'w2', title: '同名', defaultEnvironmentId: 'summer', sessionIds: ['fresh'],
      getSessionHeaders: () => [{ id: 'fresh', cwd: change === 'cwd' ? a : b }] }
    const ctx = { workspaceRegistry: {
      list: () => [other, ws],
      environments: {
        require: id => ({ id, resources: dirs.map(path => ({ kind: 'dir', path })) }),
        mainDirectory: () => dirs[0],
      },
    } }
    const read = () => handleViewRequest({ ctx, store, request: new Request('http://localhost/view') })
    const { workspaces, snapshot } = await (await read()).json()
    const calls = []
    const binding = { sessionId: 'fresh', session: { prompt() {
      calls.push('prompt')
      return { ok: true, value: { accepted: true } }
    } } }
    const host = {
      sessions: {
        async create({ workspaceId }) { calls.push('create ' + workspaceId); return 'fresh' },
        retain() {
          return { binding, ready: Promise.resolve().then(() => {
            if (change === 'ready') dirs = [b, home, a]
            if (change === 'session') { ws.sessionIds = []; other.sessionIds.push('fresh') }
          }), release() { calls.push('release') } }
        },
        binding: () => binding,
      },
      uiWorkspace: {
        openWorkspace(id, cb) {
          calls.push('workspace ' + id)
          if (change === 'draft') dirs = [b, a]
          cb('fresh')
        },
        openSession(id) { calls.push('open ' + id) },
      },
      conversation: { input: { requestDraftInitialization(_, opts) { calls.push('draft ' + opts.whenDraftExists) } } },
    }
    const { mount } = await loadCompiledClient(snapshot, workspaces, host, (url, opts) =>
      opts.method === 'POST' ? handleActionRequest({ ctx, store, request: new Request('http://localhost/action', opts) }) : read())
    const main = mount('main', 'incidental-learn')
    const select = main.byId('ilp-direct-ws-select')
    if (change !== 'none') select.props.onChange({ target: { value: 'w2' } })
    main.render()
    if (change === 'before') dirs = [b, home, a]
    if (['missing', 'redirect', 'replace', 'secondary'].includes(change)) {
      const dir = change === 'secondary' ? a : b
      fs.renameSync(dir, dir + '.old')
      if (change === 'redirect') fs.symlinkSync(a, b, 'dir')
      if (change === 'replace' || change === 'secondary') fs.mkdirSync(dir)
    }
    if (change === 'write') fs.writeFileSync(path.join(b, 'example'), 'changed')
    if (change === 'draft' || change === 'starter') main.byId('ilp-start-chat-cta').props.onClick()
    else main.byId('ilp-direct-study').props.onSubmit()
    await new Promise(resolve => setImmediate(resolve))
    main.render()
    assert.deepEqual(calls, {
      unchanged: ['create w2', 'prompt', 'open fresh', 'release'],
      write: ['create w2', 'prompt', 'open fresh', 'release'],
      missing: [], redirect: [], replace: [], secondary: [],
      starter: ['workspace w2', 'draft preserve'],
      before: [], none: [], ready: ['create w2', 'release'], session: ['create w2', 'release'], cwd: ['create w2', 'release'], draft: ['workspace w2'],
    }[change])
    if (change === 'unchanged') {
      const option = select.children.find(n => n.props.value === 'w2')
      assert.ok(option.children.join('').includes('同名'))
      assert.ok(option.children.join('').includes(b))
      assert.ok(option.children.join('').includes(a))
    }
    if (!calls.length) assert.equal(store.getSnapshot().snapshot.version, snapshot.version)
  })
}

test('practice creation never adopts an unrelated project on failure', async t => {
  const home = makeTempHome(t)
  const store = createLedgerStore({ dshHome: home }).ensureInitialized()
  const rows = []
  let creates = 0
  const registry = {
    list: () => rows,
    create: async () => {
      creates++
      rows.push({ id: 'other', path: home, title: '练习工作区' })
      throw new Error('concurrent')
    },
  }
  const ensure = () => handleActionRequest({
    ctx: { workspaceRegistry: registry }, store,
    request: new Request('http://localhost/action', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ensure_practice_workspace', selection: null }) }),
  })
  assert.equal((await ensure()).status, 400)
  assert.equal(creates, 1)
  assert.equal((await ensure()).status, 400)
  assert.equal(creates, 1)
})
