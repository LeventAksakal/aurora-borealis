# How the sky is made

`shader/sky.ts` holds the shader. `node shader/build.mjs` writes `hooks/sky.ts` and `hooks/sky-low.ts` (low power) from it, because the app takes a shader as one file with its sizes written out. Each frame runs its passes in order.

1. **Plasma** (`stream`, `plume`). A 320 x 160 map of the plasma 110 km up, 1440 x 720 km. The arcs carry charge, the charge makes an electric potential, and the plasma drifts at right angles to it. That is what folds a real aurora into curls and forks.
2. **Electron sheets** (`sheets`). Where electrons rain down, on a map of bearing against the logarithm of distance. Four arcs, each with rays, patches and a crisp lower edge. Four channels: green oxygen, red oxygen, violet and pink nitrogen.
3. **Height without ray marching** (`curtain`). Seen along the Earth's magnetic field, every line of sight is a straight line out from under the camera, so on this map the sum through the air is a sum down one column. Emission that rises and falls exponentially with the logarithm of height is then summed in 5 passes of 8 reads, where marching needs hundreds of reads for each pixel. The heights come from `docs/physics`.
4. **Camera** (`light`, `view`). A 14 mm lens tilted 57 degrees up. The four emissions are colored, metered as a camera meters, and put through a film curve over a star field.

## What makes it look real

The shader was measured against frames of real footage until the figures met (`docs/preview-tool/match.py`): how much texture there is at each size, how much harder the lower edge of a band is than the upper, the brightest point, and how far the hue strays at one brightness.

- **Color does not follow brightness.** Nitrogen varies apart from the green, so equal brightness comes in deep green and in grey-green.
- **Magenta comes in patches.** Only the hardest electrons reach that low. An even hem looks like a drawn outline.
- **A band is crisp below and fades above.**
- **No comb.** The smallest folds grow fastest and roll an arc into a row of even curls, which from below is a comb. The flow is read over 30 km, so they never form.
- **No direction lasts.** The arcs swing from one diagonal to the other in 25 minutes.

Blind test: Claude Opus, a new reviewer for each sheet of four real frames and four renders, not told how many were real, on skies never tuned on. In version 1.0.0, before its rays were made finer, 4 of 12 renders were taken for real, and realism was scored 6.2 of 10 against 6.8 for the real frames. The version before it got 13 of 20 over five sheets, so it may have been the more convincing one; this version was kept because it removes a hard outline seen in the app. A reviewer tends to call all four renders of a sheet the same way, so this few sheets cannot settle it. The limits: small green stills, one film, a model and not people.

## Color and movement

`hooks/register.tsx` sends seven numbers: how full the context is, what Claude is doing, subagents running, finished turns, a seed for each session, a color of the cycle, and how slowly colors change. Shape and movement never depend on where the color comes from.

- **Drifting.** Each color lasts 180 seconds and is two thirds of the way to the next after 45. The order (green, blue, violet, red, teal) was chosen so that every color in between is one a real aurora has. All sessions read the same clock, so they show the same color.
- **Following Claude.** The colors change within seconds. Gold is kept for the one state that asks something of you.

## Size and cost

The app draws a backdrop at no more than 1512 x 945 points' worth of pixels and stretches it over the window. A full 2560 x 1440 window is drawn at about 1621 x 881, worked out from where the stars land in a screenshot. So judge the sky at that size, enlarged to the window: small pictures of it look sharper than the window does. That is why folds, rays and patches are drawn 1.6 times smaller than life (`CLOSE`): at life size one fold fills the window and reads as a blur. `docs/preview-tool` draws at that size by default.

At that size an integrated Radeon takes 2.7 ms a frame, low power 1.2, at 30 frames a second (`docs/preview-tool/bench.mjs`). By the app's own estimate low power also runs on weak graphics cards. Where no shader runs, a still picture of the same sky shows (`hooks/still.ts`, written by `shader/still.py`).
