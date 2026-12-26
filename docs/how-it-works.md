# How the sky is made

`shader/sky.ts` holds the shader. `node shader/build.mjs` writes `plugin/hooks/sky.ts` from it, because the app takes a shader as one file with its sizes written out. `plugin/` is all that people install; `node check.mjs` tests it and applies the plugin directory's rules. Each frame runs its passes in order.

1. **Plasma** (`stream`, `plume`). A 320 x 160 map of the plasma 110 km up, 1440 x 720 km. The arcs carry charge, the charge makes an electric potential, and the plasma drifts at right angles to it. That is what folds a real aurora into curls and forks.
2. **Electron sheets** (`sheets`). Where electrons rain down, on a map of bearing against the logarithm of distance. Four arcs, each with rays, patches and a crisp lower edge. Four channels: green oxygen, red oxygen, violet and pink nitrogen.
3. **Height without ray marching** (`curtain`). Seen along the Earth's magnetic field, every line of sight is a straight line out from under the camera, so on this map the sum through the air is a sum down one column. Emission that rises and falls exponentially with the logarithm of height is then summed in 5 passes of 8 reads, where marching needs hundreds of reads for each pixel. The heights come from `docs/physics`.
4. **Camera** (`light`, `view`). A 14 mm lens tilted 57 degrees up. The four emissions are colored, metered as a camera meters, and put through a film curve (`film`) over a star field. A slow, wide swell bends the picture first (`sway`), as curtains sway.
5. **Stars** (`stars`, `trail`). The 64 brightest are real, from NASA's copy of the Bright Star Catalogue (HEASARC, table bsc5p, read 26 December 2026): place, brightness, and color from temperature by Planck's law. The view is south from Poker Flat, Alaska, at 5 h 40 min sidereal time. `shader/build.mjs` works them out and names the formulas; `node shader/stars.mjs` fetches the catalog again. The thousands of faint stars are scattered by chance, with the catalog's spread of temperatures and the real growth in number with faintness. A shooting star tries ten ways across the sky, takes the one with the least aurora along it, and is dimmed by curtains as the stars are.

## What makes it look real

The shader was measured against frames of real footage until the figures met (`docs/preview-tool/match.py`): how much texture there is at each size, how much harder the lower edge of a band is than the upper, the brightest point, and how far the hue strays at one brightness.

- **Color does not follow brightness.** Nitrogen varies apart from the green, so equal brightness comes in deep green and in grey-green.
- **Magenta comes in patches.** Only the hardest electrons reach that low. An even hem looks like a drawn outline.
- **A band is crisp below and fades above.**
- **No comb.** The smallest folds grow fastest and roll an arc into a row of even curls, which from below is a comb. The flow is read over 30 km, so they never form. Rays of one width side by side are a comb too: wide patches push them about, so their widths and spacing are uneven.
- **No ruled lines.** A ray follows the magnetic field, so it is a straight line, and in 1.0.2 thin bright ones ran across half the window like spokes. Now fine detail is a soft, low-contrast silk, the tall lights carry less of it than the low ones, everything bends with the swell, and the folds are smaller, so they are what one sees. `docs/preview-tool/lines.py` counts lines of 140 pixels and more: about 50 a picture in 1.0.2, 3 now.
- **No direction lasts.** The arcs swing from one diagonal to the other in 25 minutes.

Blind test: Claude Opus, a new reviewer for each sheet of four real frames and four renders, not told how many were real, on skies never tuned on. In version 1.0.0, before its rays were made finer, 4 of 12 renders were taken for real, and realism was scored 6.2 of 10 against 6.8 for the real frames. The version before it got 13 of 20 over five sheets, so it may have been the more convincing one; this version was kept because it removes a hard outline seen in the app. A reviewer tends to call all four renders of a sheet the same way, so this few sheets cannot settle it. The limits: small green stills, one film, a model and not people.

## Color and movement

`plugin/hooks/register.tsx` sends eight numbers: how full the context is, what Claude is doing, subagents running, finished turns, a seed, a color of the cycle, how slowly colors change, and whether to rest. Shape and movement never depend on where the color comes from.

When the person goes from one session to another the app keeps the sky and glides each number over to the new session's. Up to 1.2.0 the seed glided too, which swept the sky's clocks through hours in a second: it raced at some 160 times its pace, measured from frame to frame. Now a sky keeps the seed of its first frame. A count of finished turns that moves by more than one is another session as well, so no shooting star falls for it.

- **Drifting.** Each color lasts 180 seconds and is two thirds of the way to the next after 45. The order (green, blue, violet, red, teal) was chosen so that every color in between is one a real aurora has. All sessions read the same clock, so they show the same color.
- **Following Claude.** The colors change within seconds. Gold is kept for the one state that asks something of you.

## Size and cost

Read from the app's own drawing code on 24 December 2026:

- A shader sees a window of at most 1512 x 945 points, but its picture has up to 3.2 million pixels: 2426 x 1319 in a 2560 x 1392 window. The app lowers that when a frame costs more than about 14 ms on the graphics card, or comes late while it costs more than 8.4.
- 32-bit buffers are never blended, whatever their filter says. Up to 1.0.1 two maps relied on it, and each of their steps cut a thin dark line through the curtains, evenly spaced. They are blended by hand now, and `shader/build.mjs` refuses a 32-bit buffer that asks for blending.

`docs/preview-tool` follows both rules. One frame of it differs from the same frame of the app's own player by 0.7 of 255 on average, so what it shows is what the window shows.

The sky is the same in every window. Over six sizes from 700 x 480 to 3440 x 1400, average brightness is 50 to 53 of 255, and 60 in a tall window, which has more aurora in it.

What it costs, drawn flat out in a 2560 x 1392 window on an integrated Radeon: 3.0 ms a frame, against 4.7 in 1.0.2 and 4.3 in 1.0.1. Measured again at 1600 x 900, 1.4.0 takes 2.7 to 3.0 ms and 1.3.0 2.7. The saving comes from skipping the dark half of the map and the arcs that are not lit, from a film curve worked out at the size of the light instead of every pixel, and from a smaller map. At the 30 frames a second the app draws, the card slows its clock and the app's own meter reads 5.3 to 6.0 ms. By the app's own estimate it needs a fast card. The low power mode for weak ones went in 1.4.0: it spared the graphics card but no processor time, which is most of what the sky costs, and resting (below) saves both. Until the shader starts, and where none runs, the background is the plain dark that the sky then rises from.

## At rest

The simulation runs on the graphics card alone. What a moving sky costs the processor is the app's own work: it reads a small copy of each frame back and checks it for flashes, for people with photosensitive epilepsy. A plugin cannot change that or ask for fewer than 30 frames a second. It can only stop moving.

Measured on 25 December 2026 with the app's own player (app 19.39161.7), in Chrome, 2560 x 1392, on an integrated Radeon. Share of one processor core, over 10 to 12 seconds each:

| What is drawn | Frames a second | Page | Graphics process | Together |
| --- | --- | --- | --- | --- |
| The sky in 1.1.1 | 29 | 28% | 19% | 47% |
| One plain moving gradient, no simulation | 29 | 30% | 17% | 47% |
| The sky at rest | 3 | 3% | 2% | 5% |
| Paused by the app | 0 | 0% | 0% | 0% |

So the sky rests in two ways, both by rules read from the app's code (19.39161.7, and the same in 20.3155.1):

- **Nobody at the window.** The app pauses a backdrop 20 seconds after its window goes out of use, but every new value starts those 20 seconds again. Up to 1.1.1 a session at work sent one at each step, so its sky hardly ever paused. Now `plugin/hooks/watch.tsx`, a drawing of no size beside the prompt, reports whether the window is in use, and `register.tsx` holds the values back until it is. Waiting for the person always goes out, and when the colors follow Claude so do starting work and being done: the sky moves to that color and pauses again.
- **Nothing happens.** After 90 frames in which no pixel changes, the app draws 4 frames a second. So after five minutes without anything new the sky slows down and stands exactly still. Its own clock (`now` in `shader/sky.ts`) stops for that, and goes on from the same moment later. `shader/build.mjs` refuses a pass that reads the app's time instead.

While Claude works in a window that is in use, the sky keeps moving at the full cost.
