import type { EngineInterface, Register, ThemeSetArgs, Timer } from 'claude-code'

import { makeColors } from './make-colors.js'

// Shown once after an update, so it is clear which version is on screen.
const VERSION = '1.2.0'

// Where the colors come from. The shape and the movement are the same in both.
const COLORS = {
  cycle: 'Colors drift every few minutes',
  follow: 'Colors follow Claude',
  off: 'No aurora',
} as const
type Colors = keyof typeof COLORS
const isColors = (x: unknown): x is Colors => typeof x === 'string' && x in COLORS

// The cycle, as rows of toneOf in shader/sky.ts: emerald, blue, violet, crimson, teal. In this
// order every color in between is one a real aurora has. Gold is left out: there it means waiting.
const CYCLE = [1, 3, 4, 5, 2] as const
// How long each lasts. Chosen: "every few minutes", slow enough that no change is seen happening.
const EACH = 180_000

// How long nothing may happen before the sky comes to a standstill. While it moves, the app checks each frame for
// flashes on the processor; standing still it costs a ninth of that (docs/how-it-works.md, "At rest").
// Chosen: longer than a color of the cycle, so somebody reading a long answer sees the sky move and change.
const QUIET = 300_000

// The dark blue the sky rises from: shown until the shader starts, and alone where none runs or the aurora is off.
const DUSK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10" preserveAspectRatio="none"><rect width="16" height="10" fill="#060d16"/></svg>'

// Dark mode only: an aurora has no daytime.
const { theme } = makeColors({
  label: 'Aurora Borealis',
  only: 'dark',
  roles: { accent: '#4fd1a5', danger: '#e0707a', success: '#5fcf8a', warning: '#d9a957', pro: '#a58cf0' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#060d16',
        'surface-1': '#0a1520',
        'surface-2': '#0d1a26',
        'surface-3': '#101e2b',
        'text-primary': '#d9e6e4',
        'text-secondary': '#b2c3c3',
        'text-muted': '#8ea3a6',
      },
    },
  },
})

// Named for the version: when an older copy of the mod is loaded too, each draws its own.
const LOOK_SCENE = `aurora-borealis-${VERSION.replaceAll('.', '-')}`

const LOOK: ThemeSetArgs = {
  colors: theme,
  backdrop: { scene: LOOK_SCENE, glass: { blur: 0, opacity: 0.16, tint: '#060d16' } },
  overrideColorScheme: 'dark',
  style: {
    UserMessage: { backgroundColor: '#0c1a24cc', borderColor: '#4fd1a533', borderWidth: 1 },
  },
}

// Rows of ACTS in sky.ts.
const ACTS = { idle: 0, waiting: 1, requesting: 2, thinking: 3, responding: 4, 'tool-input': 5, 'tool-use': 5 } as const

let colors: Colors = 'cycle'
let low = false // less work for the graphics card
let tone: number = CYCLE[0]
let glide = 1 // 0 right after a choice, so its answer shows at once
let doing: keyof typeof ACTS = 'idle'
let fill = 0 // how near the session is to compacting itself, 0 to 1
let window = 0 // the context window `compactAt` was read for
let compactAt = 1 // tokens at which the session compacts itself, or the whole window
let isWatched = true // whether the app's window is the one in use; true until watch.tsx says otherwise
let isQuiet = false // nothing has happened for QUIET

// Gold (6) while Claude waits for the person: the one state that asks something of them.
// Otherwise 0, which leaves the color to what Claude is doing.
const toneNow = (): number => (colors === 'cycle' ? tone : doing === 'waiting' ? 6 : 0)

// Read off the wall clock, so every session shows the same color and a new one does not start over.
const toneAt = (now: number): number => CYCLE[Math.floor(now / EACH) % CYCLE.length] ?? 1

// Against the compaction point, not the window: a window of a million tokens may
// compact at 400,000, and the sky's last colors would never show.
async function load($: EngineInterface, context: { tokens?: number; window: number }): Promise<number> {
  if (context.window !== window) {
    const usage = await $.session.usage({ breakdown: 'summary' })
    window = context.window
    compactAt = usage.context.breakdown?.autoCompactThreshold || window || 1
  }

  return Math.min((context.tokens ?? 0) / compactAt, 1)
}

type Values = { storm: number; act: number; agents: number; meteor: number; seed: number; tone: number; glide: number; rest: number }

// What the person has to know from across the room: Claude waits for them, is done, or is at work.
const stageOf = (act: number): number => (act === ACTS.waiting ? 1 : act === ACTS.idle ? 0 : 2)

const start = Math.floor(Math.random() * 1e9) // tells this start of the mod from the one before a reload
let seed = start % 1024 // the shape of the sky
const agents = new Set<string>()
let meteor = 0 // finished answers
let sent: Values | undefined // what the shader was last given
let drawn = '' // the last drawing asked for
let quiet: Timer | undefined
let canWatch = true // false once watch.tsx failed

// The app stops a sky that nobody looks at after 20 seconds, but every new value starts those 20 seconds again, and
// a session at work has a new one at each step. So with nobody there the values stay as they are, but for the
// one change worth a look from across the room, and the sky comes to a standstill.
function valuesNow(): Values {
  const live = { storm: fill, act: ACTS[doing], agents: Math.min(agents.size, 4), meteor, seed, tone: toneNow(), glide: colors === 'cycle' ? glide : 0, rest: 0 }
  // While Claude waits the prompt has no room for watch.tsx, so nothing would tell that the person came back.
  if ((isWatched || doing === 'waiting') && !isQuiet) {
    return live
  }
  const isNews = colors === 'follow' && sent !== undefined && stageOf(sent.act) !== stageOf(live.act)

  return { ...(isNews ? live : (sent ?? live)), rest: 1 }
}

// Asks for a new drawing only when it would differ: each one is a round trip to the app.
function show($: EngineInterface): void {
  const values = valuesNow()
  const next = colors === 'off' ? 'off' : JSON.stringify([low, values])
  if (next !== drawn) {
    drawn = next
    sent = values
    $.ui.invalidate('ui.render')
  }
}

// Something happened: the sky moves, and the wait for the next standstill starts over. None while Claude works.
function stir($: EngineInterface): void {
  isQuiet = false
  quiet?.cancel()
  quiet = undefined
  if (agents.size === 0 && (doing === 'idle' || doing === 'waiting')) {
    quiet = $.clock.after(QUIET, () => {
      isQuiet = true
      show($)
    })
  }
  show($)
}

// At each full step of the clock, not counted from the start of the session: all sessions change color together.
async function drift($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  tone = toneAt(now)
  $.clock.after(EACH - (now % EACH), async () => {
    glide = 1
    await drift($)
    show($)
  })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.theme.set(LOOK)
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error), { to: 'debug' })
      await $.theme.set({ colors: LOOK.colors, backdrop: LOOK.backdrop, overrideColorScheme: 'dark' })
    }
    const kept = await $.store.get('colors')
    colors = isColors(kept) ? kept : 'cycle'
    low = (await $.store.get('low')) === true
    await drift($)
    try {
      // The same sky when the session is resumed or the mod is loaded again.
      seed = [...(await $.session.id())].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 1024, 7)
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error), { to: 'debug' })
    }
    try {
      const { context } = await $.session.usage()
      fill = await load($, context)
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error), { to: 'debug' }) // the sky starts as for an empty context
    }
    sent = undefined // drawn before the choices above were read
    stir($)
    try {
      await $.command.register({ name: 'sky', immediate: true, description: 'Aurora: choose its colors, save power or turn it off' })
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error), { to: 'debug' }) // another mod has /sky: the aurora shows all the same
    }
    if ((await $.store.get('version')) !== VERSION) {
      await $.store.set('version', VERSION)
      $.ui.toast(`Aurora Borealis ${VERSION} is on: /sky changes it`, { timeoutMs: 15_000 })
    }

    return next(e)
  })

  // No answer has any text, so nothing is written in the chat.
  on('command.run', { command: 'sky' }, async $ => {
    const label = (k: Colors) => (k === colors ? `${COLORS[k]} (now)` : COLORS[k])
    const power = low ? 'Low power: turn it off' : 'Low power: turn it on'
    let said: string
    try {
      said = await $.ui.ask('How should the aurora behave?', { options: [label('cycle'), label('follow'), power, label('off')], header: 'Aurora' })
    } catch {
      return {} // closed without an answer
    }
    // Sessions already open take the answer when they next start.
    const picked = (Object.keys(COLORS) as Colors[]).find(k => label(k) === said)
    if (said === power) {
      low = !low
      stir($)
      await $.store.set('low', low)
    } else if (picked !== undefined) {
      colors = picked
      glide = 0
      stir($)
      await $.store.set('colors', colors)
    }

    return {}
  })

  on('session.measure', async ($, e, next) => {
    try {
      const now = await load($, e.context)
      // Steps of 2%: the sky does not need every message.
      if (Math.abs(now - fill) >= 0.02) {
        fill = now
        show($)
      }
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error), { to: 'debug' }) // the sky keeps the last figure
    }

    return next(e)
  })

  on('session.state', ($, e, next) => {
    const now = e.status === 'busy' ? (doing === 'idle' || doing === 'waiting' ? 'requesting' : doing) : e.status
    // Idle means no subagent runs either: one that was stopped never says it is done, and its curtain would stay.
    const isOver = e.status === 'idle' && agents.size > 0
    if (isOver) {
      agents.clear()
    }
    if (now !== doing || isOver) {
      doing = now
      stir($)
    }

    return next(e)
  })

  // The app's own progress row says which part of the turn is running. Asking the
  // model again between two steps lasts a moment, so the sky keeps its look through it.
  // Outside a turn the row is a leftover: drawn once more, it must not undo waiting or idle.
  on('ui.render', { component: 'Spinner' }, ($, e, next) => {
    const { mode } = e.props
    const isWorking = doing !== 'idle' && doing !== 'waiting'
    if (e.surface === 'desktop' && isWorking && mode !== doing && mode !== 'requesting') {
      doing = mode
      stir($)
    }

    return next(e)
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId !== undefined) {
      agents.add(e.agentId)
      stir($)
    } else if (doing === 'idle' || doing === 'waiting') {
      doing = 'requesting'
      stir($)
    }

    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    if (e.agentId !== undefined) {
      agents.delete(e.agentId)
    } else {
      doing = 'idle'
      if (e.reason === 'answer') {
        meteor = (meteor + 1) % 64
      }
    }
    stir($)

    return next(e)
  })

  on('ui.message', ($, e, next) => {
    const said = (e.data as { isWatched?: unknown } | null)?.isWatched
    if (e.element === 'watch' && typeof said === 'boolean' && said !== isWatched) {
      isWatched = said
      stir($)
    }

    return next(e)
  })

  // Without the watch the sky moves as if somebody always looked, and stops when nothing happens.
  on('ui.fault', ($, e, next) => {
    if (e.element === 'watch') {
      canWatch = false
      isWatched = true
      $.ui.log('aurora-borealis: ' + e.reason, { to: 'debug' })
      stir($)
    }

    return next(e)
  })

  // A cell of no width takes no room beside the prompt.
  on('ui.render', { component: 'BesidePrompt' }, ($, e, next) => {
    if (e.surface !== 'desktop' || e.plugin !== 'aurora-borealis' || !canWatch || colors === 'off') {
      return next(e)
    }
    const { Box, Client } = $.ui.resolve(e)

    return <Box width={0} height={0}><Client key="watch" module="./watch.tsx" props={start} width={0} height={0} /></Box>
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== LOOK_SCENE) {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)
    const alt = 'Night sky'
    if (e.surface === 'mobile' || colors === 'off') {
      return <Svg source={DUSK} alt={alt} />
    }
    const values = (sent ??= valuesNow())

    // A shader's file has to be written out in its element.
    return low ? <Shader module="./sky-low.ts" values={values}><Svg source={DUSK} alt={alt} /></Shader> : <Shader module="./sky.ts" values={values}><Svg source={DUSK} alt={alt} /></Shader>
  })
}
