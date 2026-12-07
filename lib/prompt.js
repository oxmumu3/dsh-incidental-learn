// Static byte-budgeted systemPrompt section for @oxmumu3/dsh-incidental-learn (`顺带私教`).
//
// Invariants:
//   - Fixed text at module load (preserves prompt KV cache).
//   - <= LEARN_PROMPT_MAX_BYTES (1150 UTF-8 bytes), enforced by unit test.
//   - Returns '' unless `learn_board` is visible in the current turn scope.

export const LEARN_PROMPT_MAX_BYTES = 1150

export const LEARN_SYSTEM_PROMPT = [
  '[顺带私教 | SHIELD]',
  '仅遇反直觉踩坑或跨项目架构/设计取舍才在末尾附 ```shield JSON，每会话限1张；日常答疑、改字和脚本小改不附卡。',
  '字段：title,why,rejected,probe,trackId,quiz:{question,options}。why/rejected 写明取舍边界与坑；trackId 选 track-frontend/track-engineering/track-ai/track-product。',
  'quiz 与 learn-quiz 均出3个可信选项 A/B/C（key,label,correct,feedback），唯一正确且轮换位置，干扰项来自真实误区。',
  '仅用户明说保存才调 learn_save。',
  '遇 [顺带私教·专心闯关] 开头，先发 ```learn-quiz JSON（step:1,totalSteps:2,title,scenario,question,before,after,options,analogy）停下等答；before/after 各用 {label,code}，标签写法甲 / 写法乙，不剧透。再诊断并出换项目的第2道 learn-quiz；通过后调 learn_checkpoint（toTier:4,evidenceSummary 写人话），附 ```learn-pass JSON（itemId,title,fromTier,toTier,evidenceSummary,trackTitle）。',
].join('\n')

export function registerLearnPrompt(ctx, log = () => {}) {
  let disposePrompt
  const unregister = () => {
    try { disposePrompt?.() } catch { /* ignore */ }
    disposePrompt = undefined
  }

  try {
    ctx.inject(['systemPrompt'], scope => {
      try {
        const sp = scope?.systemPrompt ?? scope?.get?.('systemPrompt', false) ?? null
        if (!sp || typeof sp.section !== 'function') return undefined
        if (disposePrompt) return undefined
        disposePrompt = sp.section({
          name: 'incidental-learn:shield-protocol',
          order: 5250,
          text: ({ scope: turnScope } = {}) => {
            const tools = ctx?.get?.('tools', false)
            if (tools && typeof tools.get === 'function' && turnScope) {
              if (!tools.get('learn_board', turnScope)) return ''
            }
            return LEARN_SYSTEM_PROMPT
          },
        })
        log('systemPrompt section registered')
        return unregister
      } catch (err) {
        log(`systemPrompt registration failed: ${err instanceof Error ? err.message : String(err)}`)
        return undefined
      }
    })
  } catch (err) {
    log(`systemPrompt inject unavailable: ${err instanceof Error ? err.message : String(err)}`)
  }

  return unregister
}
