// Written by shader/build.mjs from shader/sky.ts: edit that file, not this one.
import type { Buffer } from 'claude-code/shader'
import { abs, atan, buffer, clamp, cos, dot, dt, dx, dy, exp, floor, fract, length, log, max, min, mix, mod, picture, pow, shader, shapes, sin, size, smoothstep, sqrt, step, table, time, turn, values, vec2, vec3, vec4 } from 'claude-code/shader'

// Aurora Borealis: computed from the plasma up. docs/how-it-works.md explains
// the method and docs/aurora-physics.md gives the source of each physical number.

// What the session is doing, sent by register.tsx.
// Few and slow on purpose: the app restarts the plasma after many changes.
const v = values({
  storm: [0, 1], // context window fill
  act: [0, 5], // a row of ACTS
  agents: [0, 4], // subagents running
  meteor: [0, 63], // counts finished turns
  seed: [0, 1023], // a different sky for each session
  tone: [0, 6], // a color of the cycle (toneOf), 0 for the one that follows the session
  glide: [0, 1], // 1: colors change over a minute or two, 0: within seconds
  rest: [0, 1], // 1: nobody is looking, so everything comes to a standstill
})

// How each thing the session does looks: power, speed, mood, breathing. Mood is
// -1 cold teal, 0 emerald, 1 violet. Chosen by eye against the reference photos.
const ACTS = table([
  [0.65, 0.8, 0, 0], // idle
  [0.65, 0.75, 0, 1], // waiting on the person
  [0.7, 0.95, 0.4, 0], // asking the model
  [0.75, 1.1, 1, 0], // thinking
  [1, 1.5, 0, 0], // writing
  [0.85, 1.3, -1, 0], // running a tool
])

// A color of the cycle as mood, red and gold: emerald, teal, violet, rose, crimson, gold.
const toneOf = (k: number): vec3 =>
  k < 1.5 ? vec3(0) : k < 2.5 ? vec3(-1, 0, 0) : k < 3.5 ? vec3(1, 0.1, 0) : k < 4.5 ? vec3(1, 0.62, 0) : k < 5.5 ? vec3(0.45, 1, 0) : vec3(0, 0, 1)

// ---- Noise -----------------------------------------------------------------

const hash = (p: vec2, s: number): number => {
  let q = vec3(fract(vec3(p.x, p.y, p.x + s) * vec3(0.1031, 0.103, 0.0973)))
  q = vec3(q + dot(q, vec3(q.y, q.z, q.x) + 33.33))
  return fract((q.x + q.y) * q.z)
}

const grain = buffer({ size: [256, 256], float: 16, filter: 'linear', wrap: 'repeat', once: true }, p =>
  vec4(hash(p.cell, 1.7), hash(p.cell, 19.3), hash(p.cell, 47.1), hash(p.cell, 83.9)),
)

// Four smooth noise fields for one lookup.
const noise = (p: vec2): vec4 => {
  const i = vec2(floor(p))
  const f = vec2(p - i)
  return grain.sample(vec2(i + 0.5 + f * f * (3 - 2 * f)) / 256)
}

// The same, blended by hand. The card blends in steps of 1/256, which would move
// a whole arc in jumps of a kilometre: use this for anything that sets position.
const steady = (p: vec2): vec4 => {
  const i = vec2(floor(p))
  const f = vec2(p - i)
  const w = vec2(f * f * (3 - 2 * f))
  const a = vec2(mod(i, 256))
  const b = vec2(mod(i + 1, 256))
  const low = vec4(mix(grain.at(a), grain.at(vec2(b.x, a.y)), w.x))
  const high = vec4(mix(grain.at(vec2(a.x, b.y)), grain.at(b), w.x))
  return vec4(mix(low, high, w.y))
}

// ---- Clocks ----------------------------------------------------------------
// Texel 0: flow clock, ray clock, gold, and 1 on the
// first frame, 2 after it: the app may clear every buffer in mid-show, and then each
// pass starts from the state it would have settled in.
// Texel 1: last act, seconds since a tool last started, last meteor count, its age.
// Texels 2 and 3: storm, power, mood, breathe; agents, exposure, speed, red. Eased here, so
// the sky turns over seconds however fast the session changes what it is doing.
// Texel 4: where the last shooting star lights up and which way it goes.
// Texel 5: the sky's own time, the seconds it has stood still, its pace (1 moving, 0 at a standstill), and its seed.
// Texel 6: the last count of finished answers as the app hands it over.
// Texels 7 and 8: where each shooting star lights up, how far its head has come, and how bright the head is.

// Seconds in which the sky loses two thirds of its pace. Chosen: soft enough not to look like a hang, and still in 7 s.
const SLOW = 1.5

// Pace of the arcs, and of the rays along them, against measured ones: docs/aurora-physics.md.
// 1.3 times the pace up to 1.3.0, which looked slow. Chosen by eye.
const HASTE = 1.3
const FLOW = 1.6 * HASTE
const SLIDE = 1.7 * HASTE

// Seconds in which a color of the cycle covers two thirds of the way to the next.
// Chosen: each lasts 180 s (register.tsx), so it settles just as the next one starts.
const DRIFT = 45
const ease = (s: number): number => mix(s, DRIFT, v.glide)

// Shooting stars, when an answer is finished: one, and two times in five a fainter one behind it on nearly the same line,
// as in a shower. They fly far behind the curtains, over the darkest piece of sky there is at that moment.
// 0.22 of the diagonal is 39 degrees of sky: in one second that is a Leonid, 71 km/s, seen from 110 km.
const FLIGHT = 1 // s from first light to last
const REACH = 0.22
const LATER = 0.45 // s the second one comes behind the first
// Light along the path, 0 to 1: it brightens as the air thickens, flares, and is gone.
const burn = (s: number): number => (0.12 + 0.88 * smoothstep(0, 0.72, s)) * smoothstep(1, 0.86, s) * (1 + 0.9 * exp(-(s - 0.8) * (s - 0.8) * 500))

const clock: Buffer = buffer({ size: [9, 1], float: 32, filter: 'nearest' }, p => {
  const a = clock.at(vec2(0, 0))
  const b = clock.at(vec2(1, 0))
  const alive = a.w > 0.5
  const act = floor(v.act + 0.5)
  const plan = ACTS.at(act)
  const own = step(0.5, v.tone)
  const tone = toneOf(v.tone)
  const own5 = clock.at(vec2(5, 0))
  const goal = v.rest > 0.5 ? 0 : 1
  let run = alive ? mix(goal, own5.z, exp(-dt / SLOW)) : goal
  run = run < 0.01 ? 0 : run
  // Standing still, the last moment is kept as it is: counting the lost seconds would round differently each frame.
  const lost = alive ? (run > 0 ? own5.y + dt * (1 - run) : time - own5.x) : 0
  const moment = alive && run <= 0 ? own5.x : time - lost
  // The app keeps the sky when the person goes to another session, and glides every value over to the new one. Glided,
  // a seed sweeps the clocks through hours within a second. So the seed of the first frame stays.
  const seed = alive ? own5.w : v.seed
  // The app glides from count to count, a share of 1 - exp(-dt / 0.3) each frame: from two frames follows the count it
  // is on its way to. One more is a finished answer. Any other change is another session, and nothing falls.
  const was = clock.at(vec2(6, 0)).x
  const count = floor(was + (v.meteor - was) / (1 - exp(-dt / 0.3)) + 0.5)
  const more = mod(count - b.z + 64, 64)
  const fall = more > 0.5 && more < 1.5
  const id = alive ? (more > 0.5 ? count : b.z) : v.meteor
  const age = alive ? (fall ? 0 : min(b.w + dt, 99)) : 99
  if (p.cell.x < 0.5) {
    // Both drifts follow time alone: when the app clears the buffers, the arcs stay
    // where they were, or move on by the seconds the sky has stood still. Both wrap where every drift that uses them has come round a
    // whole number of times, so days of uptime cost no precision.
    return vec4(
      mod(40 + seed * 11 + moment * FLOW, 256000),
      mod(40 + seed * 7 + moment * SLIDE, 25600),
      alive ? mix(tone.z * own, a.z, exp(-dt / ease(2.2))) : tone.z * own,
      alive ? 2 : 1,
    )
  }
  if (p.cell.x > 6.5) {
    const second = p.cell.x > 7.5
    const s = (age - (second ? LATER : 0)) / FLIGHT
    const from = vec2(clock.at(vec2(4, 0)).xy + (second ? size * vec2(0.17, 0.02) : vec2(0)))
    const is = s > 0 && s < 1 && (!second || hash(vec2(id, 11), 8.9) > 0.6)
    return vec4(from, clamp(s, 0, 1), is ? burn(s) * (second ? 0.55 : 1) : 0)
  }
  if (p.cell.x > 5.5) {
    return vec4(v.meteor, 0, 0, 0)
  }
  if (p.cell.x > 4.5) {
    return vec4(moment, lost, run, seed)
  }
  if (p.cell.x > 3.5) {
    if (!fall) {
      return clock.at(vec2(4, 0))
    }
    // Ten ways across the sky, 14 to 37 degrees down, and the one with the least aurora along it.
    let best = vec4(0, 0, 1, 0)
    let least = 99
    for (let i = 0; i < 10; i++) {
      const n = vec2(id, i)
      const slope = -0.25 - 0.5 * hash(n, 4.7)
      const way = vec2(vec2(hash(n, 6.1) > 0.5 ? 1 : -1, slope) / sqrt(1 + slope * slope))
      const from = vec2(size * vec2(0.08 + 0.84 * hash(n, 1.1), 0.97 - 0.45 * hash(n, 2.3)))
      const to = vec2((from + way * REACH * length(size)) / size)
      // Out of the picture counts as the brightest curtain.
      let light = to.x < 0.03 || to.x > 0.97 ? 9 : 0
      for (let j = 0; j < 4; j++) {
        light += dot(beam.sample(vec2(mix(from / size, to, j / 3)), -0.62 + 5).rgb, vec3(0.3, 0.5, 0.2))
      }
      if (light < least) {
        least = light
        best = vec4(from, way)
      }
    }
    return best
  }
  if (p.cell.x > 1.5) {
    // The camera meters the scene: a storm is exposed for, as a photographer would.
    // On the first frame it has nothing to read yet and takes a usual sky.
    let scene = 0.06
    if (alive) {
      // Twelve wide readings, not the smallest copy: that one leaves out part of the window, more at some sizes.
      scene = 0
      for (let i = 0; i < 12; i++) {
        scene += dot(beam.sample(vec2((mod(i, 4) + 0.5) / 4, (floor(i / 4) + 0.5) / 3), -0.62 + 7.5).rgb, vec3(0.3, 0.45, 0.25)) / 12
      }
    }
    const want = p.cell.x < 2.5 ? vec4(v.storm, plan.x, mix(plan.z, tone.x, own), plan.w) : vec4(v.agents, (0.29 + 0.1 * plan.x) * (1 - 0.3 * v.storm) / (0.62 + 6 * scene), plan.y, mix(v.storm, tone.y, own))
    const lag = p.cell.x < 2.5 ? vec4(4, 1.2, ease(2.2), 1.5) : vec4(3, 1.5, 1.5, ease(3))
    return alive ? vec4(mix(want, clock.at(p.cell), exp(-dt / lag))) : want
  }
  if (!alive) {
    return vec4(act, 99, v.meteor, 99)
  }
  const hit = act > 4.5 && b.x < 4.5
  return vec4(act, hit ? 0 : min(b.y + dt, 99), id, age)
})

// Everything that moves goes by the sky's own time, never by the app's. After 90 frames in which no pixel changes the
// app draws 4 frames a second instead of 30, so at rest the picture has to be exactly the same from frame to frame.
const now = (): number => clock.at(vec2(5, 0)).x
const pace = (): number => clock.at(vec2(5, 0)).z
const seedOf = (): number => clock.at(vec2(5, 0)).w

// ---- The plasma, seen from above -------------------------------------------
// Ground plane in km: x east, y north of the camera.

const BOX = vec2(1440, 720)
const LOW = vec2(-720, -320)
const MEMORY = 22 // s an eddy lasts before the arc straightens

const toMap = (km: vec2): vec2 => vec2((km - LOW) / BOX)

// One arc's share of four values.
const lane = (four: vec4, k: number): number => (k < 0.5 ? four.x : k < 1.5 ? four.y : k < 2.5 ? four.z : four.w)

// How much smaller than life the folds, rays and patches are, while the arcs keep their places and heights.
// At life size one fold fills the window and reads as a blur. Chosen by eye at the size the window shows: at 1.6
// (1.0.1 and 1.0.2) the rays ran long and straight past every fold, at 2.2 the folds are what one sees.
const CLOSE = 2.2

// Resting line of each arc, km north. More arcs, and nearer, as the storm grows.
const arcHome = (k: number, storm: number): number => (mix(58, 40, storm) + (k < 0.5 ? 0 : k < 1.5 ? 52 : k < 2.5 ? -70 : 165)) * CLOSE
const arcLit = (k: number, storm: number, agents: number): number => {
  const n = storm * 2.2 + agents
  return k < 0.5 ? 1 : k < 1.5 ? 0.55 + 0.3 * clamp(n, 0, 1) : k < 2.5 ? 0.85 * smoothstep(0.7, 2, n) : 0.12 + 0.6 * smoothstep(1.2, 3.5, n)
}
// Wander of all four arcs at once, one lane each.
const meander = (x: number, t: number): vec4 => {
  const a = steady(vec2(x / 380 + t * 0.012, t * 0.021))
  const b = steady(vec2(x / 150 - 5 * sin(t * 0.013081846), 90 + t * 0.03))
  const d = steady(vec2(x / 46 + 8.3 * sin(t * 0.017205189), 170 + t * 0.05))
  return vec4((a - 0.5) * vec4(130, 150, 160, 240) + (b - 0.5) * 42 + (d - 0.5) * 13)
}

// Slow convection of the whole sky, wide enough to double an arc back on itself.
const convect = (km: vec2, t: number, storm: number): vec2 => {
  const n = steady(vec2(km.x / 210 + t * 0.016, km.y / 170 - t * 0.024))
  return vec2(vec2(n.x - 0.5, n.y - 0.5) * vec2(170, 80) * (0.7 + 0.6 * storm))
}

// Both kept as small maps, since they are smooth and every pass needs them.
const course = buffer({ size: [1024, 1], float: 32, filter: 'nearest' }, p => meander((p.uv.x - 0.5) * 3200, clock.at(vec2(0, 0)).x))
const breeze = buffer({ size: [160, 80], float: 32, filter: 'nearest' }, p =>
  vec4(convect(vec2(LOW + p.uv * BOX), clock.at(vec2(0, 0)).x, clock.at(vec2(2, 0)).x), 0, 0),
)

// The app never blends 32-bit buffers, whatever their filter says: read as they are, these two step every few
// kilometres, and each step cut a thin dark line through the curtains, evenly spaced. So they are blended here.
const wanderAt = (x: number): vec4 => {
  const q = clamp((x / 3200 + 0.5) * 1024 - 0.5, 0, 1022.9)
  const i = floor(q)
  return vec4(mix(course.at(vec2(i, 0)), course.at(vec2(i + 1, 0)), q - i))
}
const breezeAt = (uv: vec2): vec2 => {
  const q = vec2(clamp(uv * vec2(160, 80) - 0.5, vec2(0), vec2(158.9, 78.9)))
  const i = vec2(floor(q))
  const f = vec2(q - i)
  return vec2(mix(mix(breeze.at(i).xy, breeze.at(vec2(i.x + 1, i.y)).xy, f.x), mix(breeze.at(vec2(i.x, i.y + 1)).xy, breeze.at(vec2(i.x + 1, i.y + 1)).xy, f.x), f.y))
}

// Sideways push the plasma has had since it left its arc: xy in km.
const stream: Buffer = buffer({ size: [192, 96], float: 16, filter: 'linear', repeat: 10 }, p => {
  const c = p.cell
  const d = plume.sample(p.uv)
  const near = stream.at(vec2(c.x - 1, c.y)).x + stream.at(vec2(c.x + 1, c.y)).x + stream.at(vec2(c.x, c.y - 1)).x + stream.at(vec2(c.x, c.y + 1)).x
  // Screened Poisson: cells of 7.5 km, screening length 75 km.
  return vec4((near - 56.25 * d.z) / 4.01, 0, 0, 1)
})

// Drag of the air: a quarter of each step is read with a smoothing cubic. Ripples of a
// texel or two (4.5 to 9 km) die at once instead of marking the arcs with a comb; folds
// over 70 km live 4 s and more, and are fed all the time.
const DRAG = 0.25

const plume: Buffer = buffer({ size: [320, 160], float: 16, filter: 'linear' }, p => {
  // At a standstill the map is handed on untouched: even a step of no time smooths it a little.
  if (pace() <= 0) {
    return plume.at(p.cell)
  }
  const c = clock.at(vec2(0, 0))
  const w = clock.at(vec2(2, 0))
  const extra = clock.at(vec2(3, 0)).x
  const km = vec2(LOW + p.uv * BOX)
  const h = vec2(1 / 192, 1 / 96)
  const s = min(dt, 0.05) * HASTE * (0.4 + 1.3 * clock.at(vec2(3, 0)).z) * pace()
  // E x B drift is the curl of the potential.
  // Read over 30 km. Read over 15, the shortest folds grew fastest and rolled each arc into a row
  // of even curls 25 km apart, which from below is a comb. Those over 60 km, the forks, stay.
  const ne = stream.sample(vec2(p.uv + h * vec2(1, 2))).x
  const nw = stream.sample(vec2(p.uv + h * vec2(-1, 2))).x
  const se = stream.sample(vec2(p.uv + h * vec2(1, -2))).x
  const sw = stream.sample(vec2(p.uv + h * vec2(-1, -2))).x
  const rise = (ne + nw - se - sw) / 2
  const run = (stream.sample(vec2(p.uv + h * vec2(2, 1))).x + stream.sample(vec2(p.uv + h * vec2(2, -1))).x - stream.sample(vec2(p.uv + h * vec2(-2, 1))).x - stream.sample(vec2(p.uv + h * vec2(-2, -1))).x) / 2
  const wind = noise(vec2(km / 95 + vec2(c.x * 0.05, 7)))
  const u = vec2(vec2(-rise, run) / 26 + (vec2(wind.x, wind.y) - 0.5) * 2.2)
  // Where this parcel was, read with a cubic so fine curls survive.
  const q = vec2(p.cell - u * s / 4.5)
  const i = vec2(floor(q))
  const f = vec2(q - i)
  const g = vec2(1 - f)
  const w0 = vec2(mix(f * (-0.5 + f * (1 - 0.5 * f)), g * g * g / 6, DRAG))
  const w1 = vec2(mix(1 + f * f * (1.5 * f - 2.5), (4 - 6 * f * f + 3 * f * f * f) / 6, DRAG))
  const w2 = vec2(mix(f * (0.5 + f * (2 - 1.5 * f)), (4 - 6 * g * g + 3 * g * g * g) / 6, DRAG))
  const w3 = vec2(mix(f * f * (0.5 * f - 0.5), f * f * f / 6, DRAG))
  let d = vec2(0)
  for (let y = 0; y < 4; y++) {
    const wy = y < 0.5 ? w0.y : y < 1.5 ? w1.y : y < 2.5 ? w2.y : w3.y
    for (let x = 0; x < 4; x++) {
      const wx = x < 0.5 ? w0.x : x < 1.5 ? w1.x : x < 2.5 ? w2.x : w3.x
      d = vec2(d + plume.at(vec2(i.x + x - 1, i.y + y - 1)).xy * wx * wy)
    }
  }
  const edge = smoothstep(0, 0.06, p.uv.x) * smoothstep(1, 0.94, p.uv.x) * smoothstep(0, 0.1, p.uv.y) * smoothstep(1, 0.9, p.uv.y)
  d = vec2((d - u * s) * exp(-s / MEMORY) * edge)
  const c0 = p.cell
  // Charge the arcs carry here: it drives the flow that folds them.
  const m = vec2(km + d + breezeAt(p.uv))
  const wander = wanderAt(m.x)
  let q0 = 0
  for (let k = 0; k < 4; k++) {
    const y = (m.y - arcHome(k, w.x) - lane(wander, k)) / 9
    q0 += arcLit(k, w.x, extra) * exp(-y * y)
  }
  // The red oxygen glows for minutes while the air carries it off, so it has no fine stripes.
  const spread = (plume.at(vec2(c0.x - 2, c0.y)).w + plume.at(vec2(c0.x + 2, c0.y)).w + plume.at(vec2(c0.x, c0.y - 2)).w + plume.at(vec2(c0.x, c0.y + 2)).w) / 4
  const red = mix(mix(plume.at(c0).w, spread, 0.12), q0, c.w > 1.5 ? 1 - exp(-s / 9) : 1)
  return vec4(d, -q0 * (0.35 + 0.35 * w.y), red)
})

// How far the plasma has moved, read through a cubic B-spline in four blended reads.
// Plain blending has a kink at every texel, which cut thin dark streaks into the curls.
const GRID = vec2(320, 160)
const pushAt = (uv: vec2): vec2 => {
  const q = vec2(uv * GRID - 0.5)
  const i = vec2(floor(q))
  const f = vec2(q - i)
  const g = vec2(1 - f)
  const w1 = vec2((4 - 6 * f * f + 3 * f * f * f) / 6)
  const low = vec2(g * g * g / 6 + w1)
  const a = vec2((i - 0.5 + w1 / low) / GRID)
  const b = vec2((i + 1.5 + f * f * f / 6 / (1 - low)) / GRID)
  return vec2(mix(
    mix(plume.sample(b).xy, plume.sample(vec2(a.x, b.y)).xy, low.x),
    mix(plume.sample(vec2(b.x, a.y)).xy, plume.sample(a).xy, low.x),
    low.y,
  ))
}

// ---- Electron sheets on rays from the camera --------------------------------
// Seen along the field, every line of sight is a straight line out from under
// the camera. So this map is (bearing, ln distance), and the climb through the
// air becomes a sum down one column.

const TILT = 0.23 // cot of the field's 77 degree dip
const ROWS = 352
const STEP = 4.785 / ROWS // of ln distance a row covers
const S0 = 2.2 // ln 9 km: the nearest point any line of sight reaches, 5 degrees below where the rays meet
const SPAN = ROWS * STEP // to 1080 km
const AROUND = 3.1415927 // the rays run up to a point above the picture, so no line of sight is more than 87 degrees off to a side

// The camera looks up: tan of half the vertical view (14 mm), tilt above the horizon (57
// degrees), and how far the arcs turn. shader/build.mjs fills them in.
const LENS = 0.86
const PITCH = 1
const TURN = 1.25
// The picture is 1600 x 1000, scaled to cover the window.
const unit = (): number => max(size.x / 1600, size.y / 1000)

// How far the arcs have turned from square across the picture. They wheel slowly from one
// diagonal through level to the other and back, once in 25 minutes, so no direction lasts.
// The rays keep running up to one point just above the picture: the Earth's field stays put.
const heading = (): number => TURN * sin(now() * 0.0042 + seedOf() * 2.4)

// Seconds each light outlives the electrons that made it. Green oxygen holds its
// light for about 0.7 s (docs/aurora-physics.md); nitrogen lets go at once, so its
// figure is a camera's shutter. This is most of what makes the movement smooth.
const AFTERGLOW = vec4(0.7, 0.3, 0.2, 0.2)

// Few rays are bright and most are faint.
const peak = (n: number): number => 4 * max(n - 0.35, 0) * max(n - 0.35, 0)
// A second field of the same grid drops most of them at random: left alone, a grid of rays is a comb.
const odd = (a: number, b: number): number => peak(a) * 3.4 * b * b

const sheets: Buffer = buffer({ size: [896, 352], float: 16, filter: 'linear' }, p => {
  const c = clock.at(vec2(0, 0))
  const hit = clock.at(vec2(1, 0))
  const w = clock.at(vec2(2, 0))
  const extra = clock.at(vec2(3, 0)).x
  const phi = (p.uv.x - 0.5) * AROUND + heading()
  const s = exp(S0 + p.uv.y * SPAN)
  const km = vec2(vec2(sin(phi), cos(phi)) * s * CLOSE)
  const at = toMap(km)
  // Far folds are seen end on, where a row of them is a comb: they are eased there.
  const ease = mix(1, 0.3, smoothstep(80, 340, s))
  const m = vec2(km + pushAt(at) * ease + breezeAt(at) * vec2(1, ease))
  // What a texel covers of the arc's length and width. Both grow where a curl has
  // wound the plasma tight, and the detail there widens instead of flickering.
  // Length counts along the arc as it runs in the picture: counted straight up and across the map, every arc
  // seen at a slant looked packed, lost its patches and got one even edge.
  const slant = length(vec2(dx(m.y) * 896 / AROUND, dy(m.y) * 2 / STEP))
  const pack = abs(dx(m.x) * dy(m.y) - dy(m.x) * dx(m.y)) * 896 / AROUND * 2 / STEP / max(slant, 0.001) / s
  const blur = pack * s * AROUND / 896
  // Where a fold pulls the plasma apart, a sheet of electrons does not get wider: it gets fainter, or a fold
  // overhead fills with one flat white patch.
  const spread = length(vec2(dx(m.y) * 896 / AROUND, dy(m.y) / STEP)) / s / CLOSE
  const thinned = min(1, 0.1 + 1.1 * spread * spread)
  const shear = dx(m.y) * dx(m.y) + dy(m.y) * dy(m.y)
  let green = 0
  let violet = 0
  let pink = 0
  const wander = vec4(mix((wanderAt(m.x - 65) + wanderAt(m.x + 65)) / 2, wanderAt(m.x), ease))
  // Rays are read where this column of the map crosses the nearest arc, not at the texel itself. A row is wider than a
  // ray: read at the texel, the rays jump each time the arc crosses from one row to the next, and that is a comb.
  let off = 1000
  let reach = 1000
  for (let k = 0; k < 4; k++) {
    const far = m.y - arcHome(k, w.x) - lane(wander, k)
    off = abs(far) < abs(off) ? far : off
    reach = arcLit(k, w.x, extra) > 0.1 ? min(reach, abs(far)) : reach
  }
  // The red glow is carried on the plasma's map: let it go before that map ends, or its edge shows as a straight line.
  const inMap = smoothstep(1, 0.84, at.y) * smoothstep(0, 0.1, at.y) * smoothstep(0, 0.1, at.x) * smoothstep(1, 0.9, at.x)
  // Dark at the last row, which the sums below read past.
  const top = smoothstep(1, 0.96, p.uv.y)
  const red = plume.sample(at).w * inMap
  const stay = c.w > 1.5 ? vec4(exp(-min(dt, 0.1) / AFTERGLOW)) : vec4(0)
  // Dark sky, about half of the map: nothing below reaches this far from an arc.
  if (reach > 170) {
    return vec4(mix(vec4(vec4(0, red, 0, 0) * top), sheets.at(p.cell), stay))
  }
  const climb = dy(m.y)
  const foot = m.x - clamp(off * climb / (climb * climb + 0.1), -5, 5) * dy(m.x)
  const broadA = noise(vec2(m.x / 48 - c.y * 0.06, c.y * 0.06))
  const broadB = noise(vec2(m.x / 48 + c.y * 0.06, 5.7 + c.y * 0.06))
  // Ribs of one width side by side read as a comb: the wide patches push these about, so some are three times as wide
  // as others.
  const bend = foot / 9.5 + 2.6 * (broadA.y + broadB.x) + 1.3 * sin(foot / 23)
  const slimA = noise(vec2(bend - c.y * 0.14, 31 + c.y * 0.08))
  const slimB = noise(vec2(bend + c.y * 0.14, 40.1 + c.y * 0.08))
  // Unevenly spaced: evenly spaced ones read as a comb, so each size of ray is pushed about by the next larger one.
  // Those too fine for a texel fade out instead of shimmering.
  const n3 = noise(vec2(foot / 2.6 + 2.6 * slimA.w - 20.4 * sin(c.y * 0.009817477), 77 + c.y * 0.12))
  // Where shear packs folds and rays together they even out: packed, they read as a comb.
  // The narrower the pattern, the sooner; its wide patches last, or a fold cuts a hard gap.
  // The 1.2 was chosen by eye, tried once: an arc square across the picture then keeps all its patches.
  const packed = 1.2 * pack / CLOSE
  const loose = smoothstep(5, 2.4, packed)
  const gate = vec4(mix(vec4(0.5), noise(vec2(m.x / 175 - 3.1 * sin(c.y * 0.009817477), 13 + c.x * 0.025)), smoothstep(8, 3, packed)))
  const fine = smoothstep(1.5, 0.4, blur) * loose
  // Finer still, a few hundred metres to a kilometre wide.
  const hair = noise(vec2(foot / 0.95 + 3 * n3.x + c.y * 0.05, 131 + c.y * 0.16))
  // Light and shade of a silk, not lines: every strand is soft and low in contrast, for a lone bright ray in a smooth
  // curtain reads as a ruled line.
  const strand = max(0.15, 1 + 2.4 * (fine * (2 * n3.w * (n3.z - 0.5) + 0.6 * (n3.x - 0.5)) + smoothstep(0.9, 0.3, blur) * loose * 0.8 * (hair.x - 0.5)))
  const coarse = smoothstep(5, 1.5, blur) * loose * 0.5
  // A tool call sends a bright front down the arcs.
  const front = (m.x * (1 - 2 * mod(seedOf(), 2)) + 700 - hit.y * 420) / 90
  const wave = exp(-front * front) * step(hit.y, 5)
  const v1 = noise(vec2(m.x / 26 + 3, m.y / 17 + c.y * 0.02))
    // Light in a curtain is blotchy: patches of 10 to 30 km, bent by each other so none is round.
  const v3 = noise(vec2(m.x / 8.5 + 2.4 * v1.y, m.y / 6.5 + 2.4 * v1.z + c.y * 0.05))
  const veil = mix(v1.x, v3.y, 0.45 * loose)
  const blot = 0.15 + 2.2 * smoothstep(0.25, 0.75, v1.w * 0.5 + v3.z * 0.3 + mix(0.5, v3.x, loose) * 0.2)
  // Two lookups serve four arcs: a pair reads the same four fields in opposite order, so no two arcs look alike.
  const wideA = vec4(mix(vec4(0.5), broadA, loose))
  const wideB = vec4(mix(vec4(0.5), broadB, loose))
  for (let k = 0; k < 4; k++) {
    const n1 = k < 0.5 ? wideA : k < 1.5 ? wideB : k < 2.5 ? vec4(wideA.w, wideA.z, wideA.y, wideA.x) : vec4(wideB.w, wideB.z, wideB.y, wideB.x)
    const n2 = k < 0.5 ? slimA : k < 1.5 ? slimB : k < 2.5 ? vec4(slimA.w, slimA.z, slimA.y, slimA.x) : vec4(slimB.w, slimB.z, slimB.y, slimB.x)
    // An arc fades in whole. A faint one shows only its brightest patches, which hang cut off in the dark.
    const sharp = smoothstep(0.1, 0.5, arcLit(k, w.x, extra))
    if (sharp > 0) {
    // Harder electrons dig deeper, so the lower edge is ragged.
    const dig = s * ((n1.w - 0.5) * 0.09 + (n2.z - 0.5) * 0.004 * coarse)
    const y = m.y - arcHome(k, w.x) - lane(wander, k) - dig - (n2.x - 0.5) * 4 * n1.z * n1.z * loose
    const thin = 0.75 + 0.65 * w.x
    const plump = mix(0.7, 2.4, n1.y * n1.y)
    const wide = sqrt(thin * thin * plump * plump + 1.1 * shear)
    // The far side of a sheet is its foot in the picture and ends crisply; the near side trails off.
    const back = k > 1.5 && k < 2.5 ? -y : y
    const slope = back > 0 ? 0.7 : 1.5
    const near = 1 / (1 + y * y / (wide * wide * slope * slope))
    // An arc is a few sheets side by side: up close they part, and far off they fan out of one spot.
    const apart = lane(vec4(gate.y, gate.z, gate.w, gate.x), k)
    // All on the near side: one beyond the foot shows below it, as a dim copy of the whole band.
    const y2 = (back + 12 + 34 * apart) / wide
    const y3 = (back + 5 + 16 * apart) / wide
    const near2 = 1 / (1 + y2 * y2 * 0.4)
    const near3 = 1 / (1 + y3 * y3 * 0.7)
    const core = (near * sqrt(near) + 0.3 * near2 * sqrt(near2) * n1.y + 0.22 * near3 * sqrt(near3) * n1.z) * thin / wide
    // Behind the bright foot hangs a wide veil in patches, as slower electrons rain down around it.
    const haze = exp(-(back > 0 ? y * y / 60 : abs(y) / 42)) * smoothstep(170, 110, abs(y))
    const swell = smoothstep(0.12, 0.88, n1.x) * smoothstep(0.22 - 0.15 * w.x, 0.74, lane(gate, k))
    // Quiet arcs are smooth; busy ones break into rays, in patches.
    const rayed = (0.7 + 0.3 * w.y) * mix(0.12, 1, smoothstep(0.3, 0.7, n1.z))
    // Broad rays add light and never take it away: dark gaps cut between them read as a comb.
    const thread = (0.34 + rayed * (0.45 * peak(n2.y) + 0.45 * odd(n2.y, n2.z)) * coarse) * mix(1, strand, rayed)
    const ray = thinned * arcLit(k, w.x, extra) * (0.3 + 0.85 * swell * sqrt(swell)) * (0.4 + 0.6 * w.y + 1.3 * wave)
    // The share of nitrogen light changes on its own, so equal brightness comes in deep and in pale green.
    // Mostly along the arc: across it, a pale body gets a green rim.
    const pale = 2.5 * smoothstep(0.2, 0.86, n1.y * 0.5 + v1.y * 0.3 + v3.w * 0.2) * (1 - 0.6 * max(w.z, 0)) + 0.75 * max(w.z, 0)
    // Hard electrons light nitrogen low down, where the air also puts out the green: a little turns the
    // bright foot white, a lot makes a patch of magenta hem.
    const hard = smoothstep(0.42, 0.8, n1.z * 0.85 + v3.w * 0.15) * smoothstep(0.1, 0.7, swell) * smoothstep(0.3, 0.6, lane(gate, k))
    green += ray * (sharp * core * blot * (0.1 + 2.1 * thread) * (1 - 0.2 * hard) + sharp * haze * 0.08 * (0.1 + 2.6 * veil * veil))
    violet += sharp * ray * pale * (core * (thread * 1.6 + 0.15) * smoothstep(0.1, 0.8, n1.y) + haze * 0.05)
    pink += ray * near * sqrt(near) * thin / wide * blot * sharp * (0.18 * pale + 2.3 * hard * (0.8 + 0.4 * n2.y))
    }
  }
  return vec4(mix(vec4(vec4(green, red, violet, pink) * top), sheets.at(p.cell), stay))
})

// Emission against height, for 557.7 nm green, 630 nm red, violet N2+ and pink
// N2, is a rise and a fall in ln(height): two one-sided exponentials. 
// They are summed exactly by reaching 8 times further each run, so 5 runs do
// the work of a march of 32768 steps. WEIGHT is what one hop leaves, exp(-hop x
// (SPAN / ROWS) / width), for widths 0.12 0.45 0.25 0.09 (fall), 0.017 0.18 0.0287 0.025 (rise).
// Green falls off more slowly above and starts more sharply below than one kind of electron
// makes it, as a mix of fast and slow ones does: that is what makes a band read as a curtain.
const hopOf = (run: number): number => (run < 0.5 ? 1 : run < 1.5 ? 8 : run < 2.5 ? 64 : run < 3.5 ? 1 : 8)
const WEIGHT = table([
  [0.8929, 0.9702, 0.9471, 0.8598],
  [0.404, 0.7853, 0.6473, 0.2987],
  [0.0007, 0.1447, 0.0308, 0.0001],
  [0.4495, 0.9273, 0.6227, 0.5806],
  [0.0017, 0.5465, 0.0226, 0.0129],
])

// The four lights start at different heights. Moved to one height here, a line of sight reads them all at once.
const LINE0 = vec4(4.581, 4.95, 4.635, 4.56) // ln of each emission's lower edge, km
const level: Buffer = buffer({ size: [896, 352], float: 16, filter: 'linear' }, p => {
  const up = vec4((LINE0 - 4.56) / SPAN)
  // Slow electrons stop high up, where they have drifted apart: the tall lights have no fine rays, only the low ones do.
  const veil = max(0.0016, 1 / 896)
  let tall = 0
  let all = 0
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.9
    const w = exp(-x * x / 2)
    tall += sheets.sample(vec2(p.uv.x + x * veil, p.uv.y + up.z)).z * w
    all += w
  }
  // Slopes in the map above are worked out for two columns at a time, which leaves a row of fine teeth along an edge.
  // Two reads half a column apart on either side cancel exactly that.
  const half = 0.5 / 896
  const low = (sheets.sample(vec2(p.uv.x - half, p.uv.y + up.x)).x + sheets.sample(vec2(p.uv.x + half, p.uv.y + up.x)).x) / 2
  const hem = (sheets.sample(vec2(p.uv.x - half, p.uv.y)).w + sheets.sample(vec2(p.uv.x + half, p.uv.y)).w) / 2
  return vec4(low, sheets.sample(vec2(p.uv.x, p.uv.y + up.y)).y, tall / all, hem)
})

const curtain: Buffer = buffer({ size: [896, 352], float: 16, filter: 'linear', repeat: 5 }, p => {
  const hop = hopOf(turn)
  const w1 = WEIGHT.at(turn)
  const w2 = vec4(w1 * w1)
  const w3 = vec4(w1 * w2)
  const w4 = vec4(w2 * w2)
  const w5 = vec4(w2 * w3)
  const w6 = vec4(w3 * w3)
  const w7 = vec4(w3 * w4)
  if (turn < 0.5) {
    return vec4(level.at(p.cell) + level.at(vec2(p.cell.x, p.cell.y + hop)) * w1 + level.at(vec2(p.cell.x, p.cell.y + hop * 2)) * w2 + level.at(vec2(p.cell.x, p.cell.y + hop * 3)) * w3 + level.at(vec2(p.cell.x, p.cell.y + hop * 4)) * w4 + level.at(vec2(p.cell.x, p.cell.y + hop * 5)) * w5 + level.at(vec2(p.cell.x, p.cell.y + hop * 6)) * w6 + level.at(vec2(p.cell.x, p.cell.y + hop * 7)) * w7)
  }
  return vec4(curtain.at(p.cell) + curtain.at(vec2(p.cell.x, p.cell.y + hop)) * w1 + curtain.at(vec2(p.cell.x, p.cell.y + hop * 2)) * w2 + curtain.at(vec2(p.cell.x, p.cell.y + hop * 3)) * w3 + curtain.at(vec2(p.cell.x, p.cell.y + hop * 4)) * w4 + curtain.at(vec2(p.cell.x, p.cell.y + hop * 5)) * w5 + curtain.at(vec2(p.cell.x, p.cell.y + hop * 6)) * w6 + curtain.at(vec2(p.cell.x, p.cell.y + hop * 7)) * w7)
})

// Turns those sums back into averages: (1 - fall)(1 - rise) for one row.
const EVEN = vec4(0.05896, 0.00216, 0.01997, 0.0588)

// ---- The eye ---------------------------------------------------------------

const lookUp = (uv: vec2): vec3 => {
  const q = vec2(vec2((uv.x - 0.5) * size.x, (uv.y - 0.5) * size.y) / max(500 * unit(), 1) * LENS)
  return vec3(q.x, sin(PITCH) + q.y * cos(PITCH), cos(PITCH) - q.y * sin(PITCH))
}

// The line of sight at a point of the window: bearing, ln slope, path length
// through the glow, and height above the horizon.
const aim = (uv: vec2): vec4 => {
  const d = lookUp(uv)
  const len = length(d)
  const up = d.y / len
  // Distance to 110 km up over a round Earth, as a slope.
  const flat = max(length(vec2(d.x, d.z)), 0.0001)
  const rise = max(up, 0)
  const run = (sqrt(6371 * 6371 * rise * rise + 2 * 6371 * 110) - 6371 * rise) * (flat / len) / 110
  const k = vec2(vec2(d.x, d.z) / flat * run + vec2(0, TILT))
  return vec4(atan(k.x, k.y) / AROUND + 0.5, log(length(k)), min(sqrt(1 + dot(k, k) * 0.25), 3), up)
}

const emission = (a: vec4): vec4 => {
  return vec4(curtain.sample(vec2(a.x, (4.56 - S0 + a.y) / SPAN)) * EVEN * a.z)
}

// Slow electrons stop high up and stretch the rays: this much green follows the tall violet light.
const TALL = 1.8
const light = (a: vec4): vec3 => {
  const e = emission(a)
  const w = clock.at(vec2(2, 0))
  const s = clock.at(vec2(3, 0)).w
  const gold = clock.at(vec2(0, 0)).z
  // Arcs overhead fill the top of the window, so they are held back a little there.
  const breath = (1 - 0.35 * w.w * (0.5 + 0.5 * sin(now() * 0.9)))
  const cold = max(-w.z, 0)
  const deep = max(w.z, 0)
  // Low down the light comes through thick air: it loses blue and turns yellow-green.
  const low = exp(-max(a.w, 0) * 7)
  const calm = vec3(mix(mix(vec3(0.06, 1, 0.2), vec3(0.03, 0.82, 0.85), cold * 0.8), vec3(0.3, 1, 0.16), low * (0.8 - 0.4 * cold)))
  const green = vec3(mix(mix(calm, vec3(0.3, 1, 0.08), smoothstep(0.55, 1, s) * 0.8), vec3(1, 0.56, 0.05), gold * 0.9))
  const nitrogen = vec3(mix(vec3(0.3, 0.16, 1), vec3(0.85, 0.06, 1), smoothstep(0.35, 0.85, s)) * (1 - 0.8 * gold))
  const g = (e.x + e.z * TALL) * mix(9, 5, s) * (1 - 0.5 * deep)
  const r = e.y * (0.05 + 3.2 * smoothstep(0.42, 1, s)) * smoothstep(0, 0.24, a.w)
  const b = e.z * (2.4 + 4 * smoothstep(0.1, 0.6, s) + 26 * deep)
  const n = e.w * (7 + 5 * w.y) * (1 - 0.85 * deep) * (1 - 0.7 * cold) * (1 - 0.6 * gold)
  // Nitrogen's red bands mix grey into the green where slower electrons fall, so hue changes on its own.
  const grey = vec3(vec3(0.85, 0.3, 0.75) * e.z * 6 * (1 - s) * (1 - deep) * (1 - 0.7 * gold) * (1 - 0.6 * cold))
  return vec3((green * g + grey + vec3(1, 0.03, 0.12) * r + nitrogen * b * (1 - 0.7 * low) + vec3(1, 0.08, 0.8) * n * (1 - 0.6 * low)) * breath * 1.85 * exp(-0.22 / (max(a.w, 0) + 0.04)) * smoothstep(-0.004, 0.02, a.w))
}

// Curtains sway, so no ray is a ruled line: the picture is bent by a slow, wide swell.
// Widths and strengths chosen by eye at true size: at 0.09 alone rays still ran straight for half a window, and a
// strong small sway (0.22 of the wide one) looked like smoke in water.
const BEND = 0.11 // of 1000 points
const sway = (uv: vec2): vec2 => {
  const t = now()
  const wide = vec2(size / unit() / 1000)
  const n = noise(vec2((uv - 0.5) * wide * 1.7 + vec2(40 + 3 * sin(t * 0.0043 + seedOf()), 20 + 3 * cos(t * 0.0031 + seedOf() * 1.7))))
  const f = noise(vec2((uv - 0.5) * wide * 6.3 + vec2(90 + n.z * 1.5 - t * 0.011, 60 + n.w * 1.5 + t * 0.007)))
  return vec2(uv + ((vec2(n.x, n.y) - 0.5) * 2 * BEND + (vec2(f.x, f.y) - 0.5) * 0.24 * BEND) / wide)
}

// The aurora has no edge finer than a point of the window, so it is worked out at 0.65 of that. Its smaller
// copies are what the lens and the air scatter, and what the camera meters.
const beam = buffer({ scale: 0.65, float: 16, filter: 'mipmap' }, p => vec4(light(aim(sway(p.uv))), 1))

// ---- Stars -----------------------------------------------------------------
// The brightest are the real ones, from NASA's copy of the Bright Star Catalogue: place, brightness and temperature. The
// thousands of faint ones are scattered, with the catalog's spread of temperatures, and 3.2 times as many for each
// magnitude fainter, as counted in the real sky. shader/build.mjs has the sources. Drawn once: rgb is starlight, a is
// the star's twinkle phase.

// Place in half heights of the picture, light against a star of magnitude 0, share of all stars that are cooler.
const STARS = table([
  [0.085, 0.284, 0.929, 0.42],
  [0.169, -0.999, 0.895, 0.83],
  [-0.74, -0.577, 0.705, 0.53],
  [-0.084, -0.542, 0.631, 0],
  [0.331, -0.318, 0.457, 0.08],
  [-0.601, -0.01, 0.35, 0.32],
  [0.084, -0.568, 0.221, 0.99],
  [0.061, -0.077, 0.219, 0.94],
  [0.023, -0.773, 0.209, 0.98],
  [0.486, 0.484, 0.192, 0.5],
  [-0.072, 0.261, 0.174, 0.76],
  [-0.297, -0.323, 0.169, 0.79],
  [-0.519, 0.059, 0.161, 0.76],
  [1.261, 0.071, 0.158, 0.22],
  [-0.005, -0.795, 0.151, 0.99],
  [1.522, 0.659, 0.15, 0.06],
  [0.632, 0.319, 0.142, 0.85],
  [0.048, -0.747, 0.128, 0.99],
  [0.956, 0.536, 0.125, 0.14],
  [1.07, -0.596, 0.097, 0.03],
  [-0.08, 0.1, 0.09, 0.88],
  [1.441, 0.041, 0.088, 0.69],
  [0.184, 0.025, 0.084, 0.08],
  [0.029, -0.919, 0.078, 1],
  [0.206, -0.894, 0.077, 0.69],
  [0.476, 0.048, 0.072, 0.69],
  [0.557, -0.112, 0.071, 0.9],
  [-0.206, -0.195, 0.07, 0.03],
  [-0.519, 0.059, 0.07, 0.75],
  [0.414, 0.216, 0.07, 0.98],
  [-0.63, -0.497, 0.069, 0.9],
  [0.527, 0.608, 0.067, 0.43],
  [-1.598, 0.211, 0.064, 0.42],
  [-0.301, -0.131, 0.064, 0.13],
  [0.143, 0.243, 0.064, 0.47],
  [0.011, -0.232, 0.063, 0.98],
  [1.041, 0.348, 0.063, 0.68],
  [0.428, 0.406, 0.063, 0.94],
  [-1.453, 0.876, 0.06, 0.05],
  [-1.432, -0.504, 0.057, 0.32],
  [-1.127, 0.374, 0.056, 0.07],
  [-0.778, 0.604, 0.055, 0.65],
  [0.13, 0.187, 0.054, 0.98],
  [-0.88, 0.814, 0.054, 0.51],
  [0.284, -0.549, 0.053, 0.52],
  [-0.167, -0.198, 0.049, 0.05],
  [0.096, -0.809, 0.045, 0.97],
  [-0.35, -0.4, 0.045, 0.52],
  [-0.499, 0.819, 0.045, 0.42],
  [-1.324, -0.496, 0.044, 0.44],
  [0.667, 0.279, 0.044, 0.03],
  [0.373, -0.329, 0.044, 0.66],
  [1.267, 0.28, 0.043, 0.49],
  [-1.364, 0.868, 0.042, 0.76],
  [1.275, -0.616, 0.041, 0.71],
  [0.552, -0.394, 0.041, 0.93],
  [-0.99, -0.438, 0.039, 0.1],
  [0.36, -0.254, 0.039, 0.31],
  [-0.501, -0.172, 0.039, 0.57],
  [0.026, -0.481, 0.038, 0.98],
  [-0.622, -0.092, 0.037, 0.38],
  [0.988, 0.788, 0.037, 0.16],
  [-0.521, -0.297, 0.037, 0.7],
  [0.146, -0.951, 0.036, 0.92],
])
const HEATS = table([
  [1, 0.47, 0.17], // 3677 K
  [1, 0.59, 0.3], // 4270 K
  [1, 0.67, 0.42], // 4719 K
  [1, 0.81, 0.71], // 5671 K
  [0.84, 0.83, 1], // 7101 K
  [0.58, 0.66, 1], // 8748 K
  [0.46, 0.57, 1], // 10252 K
  [0.39, 0.51, 1], // 11920 K
])
const hueOf = (share: number): vec3 => {
  const i = clamp(share * 8 - 0.5, 0, 7)
  return vec3(mix(HEATS.at(floor(i)), HEATS.at(floor(i) + 1), fract(i)))
}

const starsIn = (pt: vec2, cell: number, odds: number, low: number, seed: number): vec4 => {
  const c = vec2(floor(pt / cell))
  const at = vec2((c + 0.12 + 0.76 * vec2(hash(c, seed), hash(c, seed + 5.3))) * cell)
  const off = vec2(pt - at)
  const flux = low * pow(max(hash(c, seed + 9.1), 0.01), -0.79)
  const spot = exp(-dot(off, off) * 2.6)
  return vec4(hueOf(hash(c, seed + 13.7)) * flux * spot * step(1 - odds, hash(c, seed + 21.9)), hash(c, seed + 3.3) * step(0.02, spot * flux))
}

const cloud = (p: vec2): number => noise(p).x * 0.5 + noise(vec2(p * 2.1 + 17)).y * 0.27 + noise(vec2(p * 4.3 + 5)).z * 0.15 + noise(vec2(p * 9.1 + 41)).w * 0.08

const stars = buffer({ filter: 'linear', once: true }, p => {
  const ray = lookUp(p.uv)
  // Sine of the height above the plane of the Milky Way.
  const high = dot(ray, vec3(-0.847, 0.299, -0.439)) / length(ray)
  const q = vec2(p.point / max(size.y, 1))
  const lane = high / 0.17 + (cloud(vec2(q * 3)) - 0.5) * 0.9
  const band = exp(-lane * lane)
  const dust = smoothstep(0.42, 0.62, cloud(vec2(q * 5.5 + 3)))
  const milk = band * (0.35 + 0.9 * cloud(vec2(q * 8 + 9))) * (1 - 0.75 * dust * exp(-lane * lane * 6))
  const a = starsIn(p.point, 7, 0.05 + 0.25 * band, 0.012, 11)
  const b = starsIn(p.point, 27, 0.3, 0.05, 37)
  let sum = vec3(a.rgb + b.rgb + vec3(0.6, 0.68, 0.95) * milk * 0.016)
  let phase = max(a.a, b.a)
  const here = vec2(p.point - size / 2)
  for (let i = 0; i < STARS.length; i++) {
    const s = STARS.at(i)
    const off = vec2(here - s.xy * 500 * unit())
    const d2 = dot(off, off)
    if (d2 < 900) {
      // Film: a brighter star is a wider spot, with a faint glow from the lens around it.
      const lit = 5.5 * pow(s.z, 0.75)
      sum = vec3(sum + hueOf(s.w) * lit * (exp(-d2 * 1.7 / (1 + 1.4 * sqrt(s.z))) + 0.03 * exp(-d2 / (6 + 40 * s.z))))
      phase = d2 < 9 ? fract(i * 0.618) : phase
    }
  }
  // Kept as a root, so 8 bits hold both the faintest and the brightest.
  return vec4(sqrt(sum / 9), phase)
})

// ---- The picture -----------------------------------------------------------

// What each shooting star leaves along its path, one row each: rgb is light, a is how thick the line is there. Kept as a
// small map, since worked out for every pixel it cost as much as the rest of this pass and weak cards lost the sky.
const COMA = 0.13 // s the white-hot tail outlives the head
const WAKE = 0.55 // s the green oxygen in the wake glows on. Chosen by eye: at 1 s it read as a scratch on the window.
const trail = buffer({ size: [256, 2], float: 16, filter: 'linear' }, p => {
  const s = p.uv.x
  const second = p.cell.y > 0.5
  const since = clock.at(vec2(1, 0)).w - (second ? LATER : 0) - s * FLIGHT // seconds since the head was here
  const id = clock.at(vec2(1, 0)).z
  if (since < 0 || since > 4 || (second && hash(vec2(id, 11), 8.9) <= 0.6)) {
    return vec4(0, 0, 0, 1)
  }
  // Oxygen's green first, then white-hot metal.
  const hue = vec3(mix(vec3(0.45, 1, 0.82), vec3(1, 0.97, 0.9), smoothstep(0.1, 0.6, s)))
  const lit = vec3((hue * exp(-since / COMA) * 1.3 + vec3(0.25, 1, 0.55) * exp(-since / WAKE) * 0.22) * burn(s) * (second ? 0.55 : 1))
  return vec4(lit, 0.9 + 0.9 * exp(-since / 0.05))
})

const meteor = (pt: vec2): vec3 => {
  const way = clock.at(vec2(4, 0)).zw
  let sum = vec3(0)
  for (let i = 0; i < 2; i++) {
    const head = clock.at(vec2(7 + i, 0))
    const far = (1 - 0.4 * i) * REACH * length(size)
    const off = vec2(pt - head.xy)
    const along = dot(off, way)
    const side = off.x * way.y - off.y * way.x
    const line = trail.sample(vec2(along / far, 0.25 + 0.5 * i))
    const ahead = along - head.z * far
    const glare = 1 / (1 + (ahead * ahead + side * side) * 0.13)
    sum = vec3(sum + line.rgb * exp(-side * side / (line.a * line.a)) * step(0, along) * step(along, far) + vec3(0.85, 1, 0.97) * head.w * glare * glare)
  }
  return vec3(min(sum, vec3(1)))
}

// What the window shows before the sky is ready: the look's own darkest surface, #060d16.
// Sky, stars and land all rise from it together, half a second in.
const DARK = vec3(0.0235, 0.051, 0.0863)


// Film, worked out at the light's own size: rgb is the finished sky, a is how much of the stars it lets through.
const film = buffer({ scale: 0.65, float: 16, filter: 'linear' }, p => {
  const ray = lookUp(p.uv)
  const up = ray.y / length(ray)
  const expose = clock.at(vec2(3, 0)).y
  const beams = vec3(beam.at(p.cell).rgb + beam.sample(p.uv, -0.62 + 5).rgb * 0.07 + beam.sample(p.uv, -0.62 + 7.5).rgb * 0.08)
  const sky = vec3(mix(vec3(0.02, 0.031, 0.042), vec3(0.0058, 0.0062, 0.0108), smoothstep(0, 0.8, sqrt(max(up, 0)))))
  let lit = vec3(beams * expose + sky)
  // Corners a little darker, as a lens leaves them.
  const edge = vec2(p.uv - 0.5)
  lit = vec3(lit * (1 - 0.55 * dot(edge, edge)))
  // The meter reads the whole sky, so one bright fold in a dark one would burn out to white: past 0.35 light
  // is held back as a whole, which keeps its color. Never above 0.35 + 1 / 5.
  const bright = dot(lit, vec3(0.3, 0.5, 0.2))
  const hot = smoothstep(0.6, 1.8, bright)
  const over = max(bright - 0.35, 0)
  lit = vec3(lit * (min(bright, 0.35) + over / (1 + 5 * over)) * (1 - 0.4 * hot) / max(bright, 0.001))
  // Film: colors bleed a little as they get bright, so cores go pale, then
  // the ACES curve (Narkowicz 2015) gives the deep shadows of a night photo.
  const x = vec3(mix(lit, vec3(dot(lit, vec3(0.3, 0.5, 0.2)) * vec3(1.02, 1.06, 0.88)), mix(0.05 + 0.48 * smoothstep(0.1, 0.45, dot(lit, vec3(0.3, 0.5, 0.2))) * (1 - 0.75 * hot), 0.08, smoothstep(0.3, 0.8, clock.at(vec2(2, 0)).x))))
  const film = vec3(clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0, 1))
  // Words sit on this: hold the brightest light down and keep its color. The
  // share of the window that keeps text above 4.5:1 is in docs/how-it-works.md.
  const luma = dot(film, vec3(0.2126, 0.7152, 0.0722))
  // A plain cut at zero left a line round every deep green patch, where red and blue run out: this bends instead.
  const deeper = vec3(luma + (film - luma) * 1.4)
  const rich = vec3((deeper + sqrt(deeper * deeper + 0.008 * luma * luma)) * 0.5 / (1 + 0.65 * luma))
  const out = vec3(pow(rich, 1 / 2.2))
  return vec4(out, smoothstep(0.03, 0.4, up) / (1 + 10 * dot(beams, vec3(0.3, 0.5, 0.2)) * expose))
})

const view = picture(p => {
  const sky = film.sample(p.uv)
  const st = stars.sample(p.uv)
  const twinkle = 1 + 0.22 * sin(now() * (0.7 + 1.9 * fract(st.a * 7.3)) + 6.283 * st.a)
  const falling = clock.at(vec2(1, 0)).w < 4 ? meteor(p.point) : vec3(0)
  const s = vec3((st.rgb * st.rgb * 5.4 * twinkle + falling * 3) * sky.a)
  // Starlight is added as the film would show it, in squares, which are close to light.
  const out = vec3(sqrt(sky.rgb * sky.rgb + s * (1.6 * s + 0.2) / (s * (1.6 * s + 0.9) + 0.25)))
  return vec4(mix(DARK, out + (hash(p.pixel, 3.1) - 0.5) / 160, smoothstep(0.5, 2.1, time)), 1)
})

export default shader({ fps: 30, passes: [grain, clock, course, breeze, stream, plume, sheets, level, curtain, beam, film, stars, trail, view] })
