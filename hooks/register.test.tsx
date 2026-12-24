import type { CommandRunInput, SessionContextBreakdown } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const BACKDROP = {
  plugin: 'aurora-borealis',
  component: 'Backdrop',
  surface: 'desktop',
  props: { plugin: 'aurora-borealis', scene: 'aurora-borealis-1-1-0', glass: false },
} as const

const spinner = (mode: 'requesting' | 'thinking' | 'responding' | 'tool-use') =>
  ({ plugin: 'claude-code', component: 'Spinner', surface: 'desktop', props: { word: 'Working', message: null, suffix: '', mode } }) as const

test('the sky follows the context window, the turn and the subagents', async ($, on) => {
  // A window of a million tokens that compacts itself at 400,000: 160,000 is 40% full.
  const breakdown = { autoCompactThreshold: 400_000 } as SessionContextBreakdown
  const context = { window: 1_000_000, tokens: 160_000, percent: 16, breakdown }
  on('session.usage', () => ({ value: { startedAt: 0, context, rateLimits: [] } }))
  const store = new Map<string, unknown>([['version', '1.1.0'], ['colors', 'follow']])
  mock.clock(on)
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => ({ value: void store.set(e.key, e.value) }))
  on('command.register', () => ({ value: { command: 'sky' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'theme' } }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  const sky = async () => {
    const ui = await $.ui.mount(BACKDROP)
    const shader = await ui.find({ type: 'Shader' })
    await ui.unmount()

    return shader?.props.values
  }

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await sky()).toMatchObject({ storm: 0.4, act: 0, agents: 0, meteor: 0 })

  for (const [mode, act] of [['requesting', 2], ['thinking', 3], ['tool-use', 5], ['requesting', 5], ['responding', 4]] as const) {
    const row = await $.ui.mount(spinner(mode))
    await row.unmount()
    expect(await sky()).toMatchObject({ act })
  }

  await $.session.measure({ context: { window: 1_000_000, tokens: 248_000, percent: 25 }, rateLimits: [], changed: ['context'] })
  expect(await sky()).toMatchObject({ storm: 0.62 })

  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await sky()).toMatchObject({ act: 1 })
})

test('the colors drift on their own, and /sky asks one question and keeps the answer', async ($, on) => {
  const context = { window: 200_000, tokens: 0, percent: 0, breakdown: { autoCompactThreshold: 180_000 } as SessionContextBreakdown }
  on('session.usage', () => ({ value: { startedAt: 0, context, rateLimits: [] } }))
  const clock = mock.clock(on, { now: 180_000 * 10 })
  const store = new Map<string, unknown>()
  const toasts: unknown[] = []
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => ({ value: void store.set(e.key, e.value) }))
  on('command.register', () => ({ value: { command: 'sky' } }))
  on('ui.toast', (_, e) => ({ value: void toasts.push(e.text) }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'theme' } }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  let offered: string[] = []
  let pick = 0
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const [asked] = e.questions
    offered = asked!.options.map(o => o.label)

    return pick < 0 ? { deny: 'closed' } : { result: { questions: e.questions, answers: { [asked!.question]: offered[pick]! } } } as never
  })
  const sky = async () => {
    const ui = await $.ui.mount(BACKDROP)
    const shader = await ui.find({ type: 'Shader' })
    await ui.unmount()

    const { tone, glide } = (shader?.props.values ?? {}) as { tone: number; glide: number }

    return shader && { file: shader.props.module, tone, glide }
  }
  const choose = async (n: number) => {
    pick = n
    const answer = await $.command.run({ command: 'sky', args: '' } as CommandRunInput)
    expect(answer.text).toBeUndefined()
  }

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(toasts.length).toBe(1)
  expect(await sky()).toEqual({ file: 'hooks/sky.ts', tone: 1, glide: 1 })
  await clock.advance(180_000)
  expect(await sky()).toMatchObject({ tone: 3 })
  // What Claude is doing leaves the cycle's color alone.
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await sky()).toMatchObject({ tone: 3 })

  await choose(1)
  expect(offered[0]).toContain('(now)')
  expect(await sky()).toEqual({ file: 'hooks/sky.ts', tone: 6, glide: 0 })
  expect(store.get('colors')).toBe('follow')
  await choose(2)
  expect(await sky()).toEqual({ file: 'hooks/sky-low.ts', tone: 6, glide: 0 })
  await choose(-1)
  expect(store.get('low')).toBe(true)
  await choose(3)
  expect(await sky()).toBeUndefined()

  // Back to the cycle: the answer shows at once, and the next change is slow again.
  await choose(0)
  expect(await sky()).toEqual({ file: 'hooks/sky-low.ts', tone: 3, glide: 0 })
  await clock.advance(180_000)
  expect(await sky()).toMatchObject({ tone: 4, glide: 1 })
})
