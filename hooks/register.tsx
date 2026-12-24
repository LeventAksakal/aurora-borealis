import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'
import { STILL } from './still'

// Shown once after an update, so it is clear which version is on screen.
const VERSION = '1.1.0'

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

// The dark blue the sky starts from: all there is when the aurora is off.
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

let window = 0 // the context window `compactAt` was read for
let compactAt = 1 // tokens at which the session compacts itself, or the whole window
let colors: Colors = 'cycle'
let low = false // less work for the graphics card
let tone: number = CYCLE[0]
let glide = 1 // 0 right after a choice, so its answer shows at once
let doing: keyof typeof ACTS = 'idle'
let fill = 0 // how near the session is to compacting itself, 0 to 1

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
    compactAt = usage.context.breakdown?.autoCompactThreshold ?? window
  }

  return Math.min((context.tokens ?? 0) / compactAt, 1)
}

export const register: Register = on => {
  let meteor = 0
  const seed = Math.floor(Math.random() * 1024)
  const agents = new Set<string>()

  on('session.start', async ($, e, next) => {
    try {
      await $.theme.set(LOOK)
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error))
      await $.theme.set({ colors: LOOK.colors, backdrop: LOOK.backdrop, overrideColorScheme: 'dark' })
    }
    const kept = await $.store.get('colors')
    colors = isColors(kept) ? kept : 'cycle'
    low = (await $.store.get('low')) === true
    tone = toneAt(await $.clock.now())
    $.clock.every(EACH, async () => {
      tone = toneAt(await $.clock.now())
      glide = 1
      if (colors === 'cycle') {
        $.ui.invalidate('ui.render')
      }
    })
    const { context } = await $.session.usage()
    fill = await load($, context)
    $.ui.invalidate('ui.render')
    try {
      await $.command.register({ name: 'sky', immediate: true, description: 'Aurora: choose its colors, save power or turn it off' })
    } catch (error) {
      $.ui.log('aurora-borealis: ' + String(error)) // another mod has /sky: the aurora shows all the same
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
      $.ui.invalidate('ui.render')
      await $.store.set('low', low)
    } else if (picked !== undefined) {
      colors = picked
      glide = 0
      $.ui.invalidate('ui.render')
      await $.store.set('colors', colors)
    }

    return {}
  })

  on('session.measure', async ($, e, next) => {
    const now = await load($, e.context)
    // Steps of 2%: the sky does not need every message.
    if (Math.abs(now - fill) >= 0.02) {
      fill = now
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('session.state', ($, e, next) => {
    const now = e.status === 'busy' ? (doing === 'idle' || doing === 'waiting' ? 'requesting' : doing) : e.status
    if (now !== doing) {
      doing = now
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  // The app's own progress row says which part of the turn is running. Asking the
  // model again between two steps lasts a moment, so the sky keeps its look through it.
  on('ui.render', { component: 'Spinner' }, ($, e, next) => {
    const { mode } = e.props
    const passing = mode === 'requesting' && doing !== 'idle' && doing !== 'waiting'
    if (e.surface === 'desktop' && mode !== doing && !passing) {
      doing = mode
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId !== undefined) {
      agents.add(e.agentId)
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    if (e.agentId !== undefined) {
      agents.delete(e.agentId)
      $.ui.invalidate('ui.render')
    } else {
      doing = 'idle'
      if (e.reason === 'answer') {
        meteor = (meteor + 1) % 64
      }
      $.ui.invalidate('ui.render')
    }

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== LOOK_SCENE) {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)
    const values = { storm: fill, act: ACTS[doing], agents: Math.min(agents.size, 4), meteor, seed, tone: toneNow(), glide: colors === 'cycle' ? glide : 0 }
    const alt = 'Aurora and stars'
    if (e.surface === 'mobile' || colors === 'off') {
      return <Svg source={colors === 'off' ? DUSK : STILL} alt={alt} />
    }

    // A shader's file has to be written out in its element.
    return low ? <Shader module="./sky-low.ts" values={values}><Svg source={STILL} alt={alt} /></Shader> : <Shader module="./sky.ts" values={values}><Svg source={STILL} alt={alt} /></Shader>
  })
}
