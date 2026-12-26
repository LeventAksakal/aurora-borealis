import type { CommandRunInput, SessionContextBreakdown } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const BACKDROP = {
  plugin: 'aurora-borealis',
  component: 'Backdrop',
  surface: 'desktop',
  props: { plugin: 'aurora-borealis', scene: 'aurora-borealis-1-2-0', glass: false },
} as const

// On a computer at full load these took 12 s, against under 1 s on a free one.
const BUSY = { timeoutMs: 30_000 }

const spinner = (mode: 'requesting' | 'thinking' | 'responding' | 'tool-use') =>
  ({ plugin: 'claude-code', component: 'Spinner', surface: 'desktop', props: { word: 'Working', message: null, suffix: '', mode } }) as const

test('the sky follows the context window, the turn and the subagents', BUSY, async ($, on) => {
  // A window of a million tokens that compacts itself at 400,000: 160,000 is 40% full.
  const breakdown = { autoCompactThreshold: 400_000 } as SessionContextBreakdown
  const context = { window: 1_000_000, tokens: 160_000, percent: 16, breakdown }
  on('session.usage', () => ({ value: { startedAt: 0, context, rateLimits: [] } }))
  const store = new Map<string, unknown>([['version', '1.2.0'], ['colors', 'follow']])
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
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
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

  await $.session.state({ status: 'busy' })
  for (const [mode, act] of [['requesting', 2], ['thinking', 3], ['tool-use', 5], ['requesting', 5], ['responding', 4]] as const) {
    const row = await $.ui.mount(spinner(mode))
    await row.unmount()
    expect(await sky()).toMatchObject({ act })
  }

  await $.session.measure({ context: { window: 1_000_000, tokens: 248_000, percent: 25 }, rateLimits: [], changed: ['context'] })
  expect(await sky()).toMatchObject({ storm: 0.62 })

  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await sky()).toMatchObject({ act: 1 })
  // The progress row of the step before, drawn once more, does not undo it.
  const left = await $.ui.mount(spinner('tool-use'))
  await left.unmount()
  expect(await sky()).toMatchObject({ act: 1 })

  // A subagent that was stopped never completes its turn: its curtain goes once the session is idle.
  await $.turn.start({ agentId: 'a1', turnId: 't1' } as never)
  expect(await sky()).toMatchObject({ agents: 1 })
  await $.session.state({ status: 'idle' })
  expect(await sky()).toMatchObject({ agents: 0 })
})

test('the colors drift on their own, and /sky asks one question and keeps the answer', BUSY, async ($, on) => {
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

const WATCH = {
  plugin: 'aurora-borealis',
  component: 'BesidePrompt',
  surface: 'desktop',
  props: { maxColumns: 0, floatRows: 10, floatColumns: 80, isWorking: false, view: {} },
} as const

for (const colors of ['cycle', 'follow'] as const) {
  test(`with nobody at the window the sky stands still and hears only what matters: ${colors}`, BUSY, async ($, on) => {
    const context = { window: 200_000, tokens: 0, percent: 0, breakdown: { autoCompactThreshold: 180_000 } as SessionContextBreakdown }
    const store = new Map<string, unknown>([['version', '1.2.0'], ['colors', colors]])
    let asked = 0 // drawings the mod asked the app for
    const clock = mock.clock(on, { now: 180_000 * 10 })
    on('session.usage', () => ({ value: { startedAt: 0, context, rateLimits: [] } }))
    on('store.get', (_, e) => ({ value: store.get(e.key) }))
    on('command.register', () => ({ value: { command: 'sky' } }))
    on('theme.set', () => ({ value: { isDrawn: true, requestId: 'theme' } }))
    on('ui.invalidate', () => ({ value: void asked++ }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.state', (_, e) => ({ status: e.status }))
    on('session.measure', (_, e) => ({ changed: e.changed }))
    on('ui.message', () => ({}))
    on('ui.render', ($, e) => {
      const { Text } = $.ui.resolve(e)

      return <Text>engine</Text>
    })
    const sky = async () => {
      const ui = await $.ui.mount(BACKDROP)
      const shader = await ui.find({ type: 'Shader' })
      await ui.unmount()

      return shader?.props.values as Record<string, number>
    }
    const work = async (tokens: number) => {
      await $.session.state({ status: 'busy' })
      for (const mode of ['thinking', 'tool-use', 'responding', 'thinking'] as const) {
        const row = await $.ui.mount(spinner(mode))
        await row.unmount()
      }
      await $.session.measure({ context: { window: 200_000, tokens, percent: 0 }, rateLimits: [], changed: ['context'] })
    }

    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const watch = await $.ui.mount(WATCH)
    expect(await sky()).toMatchObject({ act: 0, rest: 0 })

    await watch.setWindowFocused(false)
    expect(await sky()).toMatchObject({ act: 0, rest: 1 })
    asked = 0
    await work(90_000)
    await clock.advance(180_000)
    // At work is news from across the room when the colors follow Claude: told once. Else nothing is.
    expect(asked).toBe(colors === 'follow' ? 1 : 0)
    expect(await sky()).toMatchObject({ rest: 1, storm: 0 })

    asked = 0
    await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
    // The watch is gone while Claude asks, so this is told in full: the person may be back already.
    expect(asked).toBe(1)
    expect(await sky()).toMatchObject({ act: 1, tone: colors === 'follow' ? 6 : 3, rest: 0 })
    await $.session.state({ status: 'busy' })
    expect(await sky()).toMatchObject({ rest: 1 })
    await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })

    // Back at the window: all that was held back shows.
    await watch.setWindowFocused(true)
    expect(await sky()).toMatchObject({ act: 1, storm: 0.5, tone: colors === 'follow' ? 6 : 3, rest: 0 })
    await watch.unmount()
  })
}

test('the sky stands still when nothing happens, and never while Claude works', BUSY, async ($, on) => {
  const context = { window: 200_000, tokens: 0, percent: 0, breakdown: { autoCompactThreshold: 180_000 } as SessionContextBreakdown }
  const clock = mock.clock(on, { now: 180_000 * 10 + 100_000 })
  on('session.usage', () => ({ value: { startedAt: 0, context, rateLimits: [] } }))
  on('session.id', () => ({ value: 'a-session' }))
  on('store.get', (_, e) => ({ value: e.key === 'version' ? '1.2.0' : undefined }))
  on('command.register', () => ({ value: { command: 'sky' } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'theme' } }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  const values = async () => {
    const ui = await $.ui.mount(BACKDROP)
    const shader = await ui.find({ type: 'Shader' })
    await ui.unmount()

    return shader?.props.values as Record<string, number>
  }
  const rest = async () => (await values()).rest

  // Started 100 s into a color: it still changes when the others do.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await values()).toMatchObject({ tone: 1, seed: [...'a-session'].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 1024, 7) })
  await clock.advance(81_000)
  expect(await values()).toMatchObject({ tone: 3 })
  await clock.advance(218_000)
  expect(await rest()).toBe(0)
  await clock.advance(2_000)
  expect(await rest()).toBe(1)

  await $.session.state({ status: 'busy' })
  expect(await rest()).toBe(0)
  await clock.advance(900_000)
  expect(await rest()).toBe(0)

  await $.session.state({ status: 'idle' })
  expect(await rest()).toBe(0)
  await clock.advance(301_000)
  expect(await rest()).toBe(1)
})

test('a session whose usage cannot be read still gets its sky and /sky', BUSY, async ($, on) => {
  mock.clock(on)
  let commands = 0
  on('session.usage', () => { throw new Error('no usage') })
  on('store.get', (_, e) => ({ value: e.key === 'version' ? '1.2.0' : undefined }))
  on('command.register', () => ({ value: (commands++, { command: 'sky' }) }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'theme' } }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(BACKDROP)
  expect((await ui.find({ type: 'Shader' }))?.props.values).toMatchObject({ storm: 0, rest: 0 })
  await ui.unmount()
  expect(commands).toBe(1)
})
