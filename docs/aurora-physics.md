# Aurora physics used by the shader

Read on 23 December 2026.

| Fact | Used for | Source |
| --- | --- | --- |
| Ionisation by electrons of 100 eV to 1 MeV, equations and table of 32 coefficients | `physics/`, emission heights | Fang et al. 2010, Geophys. Res. Lett. 37, L22106, doi 10.1029/2010GL045406. Coefficients read from the open-source copy in [pyeppaurora](https://github.com/st-bender/pyeppaurora) (secondary) |
| Green 557.7 nm peaks at 114.8 km on average, blue 427.8 nm at 116.6 km | Check on `physics/`, which gives 109 to 119 km for 1 to 3 keV | [Ann. Geophys. 41, 1, 2023](https://angeo.copernicus.org/articles/41/1/2023/) (primary, read through a search summary) |
| The green line's oxygen state lasts about 0.7 s, the red line's about 110 s | Red is a slow, smooth glow; green trails for 0.7 s (`AFTERGLOW`), which softens fast rays | [arXiv 2112.09432](https://arxiv.org/pdf/2112.09432) (review, read through a search summary) |
| Curls are under 10 km, folds about 20 km, spirals over 50 km; curls come from the Kelvin-Helmholtz instability of the sheet | Size of the simulation's cells and arcs | Hallinan and Davis 1970, as cited by later reviews (secondary) |
| Nitrogen gives the pink lower edge near 100 km and violet high up; red oxygen light is quenched low down | The four colors and their order | NASA and US National Park Service pages (secondary) |

From memory and not checked against a source: the US Standard Atmosphere 1976 densities and the reaction rates in `physics/src/main.rs`. The densities add up to the standard's mass density at 110, 120, 150 and 200 km.

## Where the shader departs from `physics/`

- **Violet** falls off more slowly (0.4 against 0.15 in ln height). Tall violet tops are nitrogen lit by the sun above the Earth's shadow, which `physics/` does not model.
- **Colors** are the look of the emissions in photographs, not their exact spectral color, which no screen can show.
- **Size.** Folds, rays and patches are 1.6 times smaller than life (`CLOSE` in `shader/sky.ts`), so the speeds below, worked out before that, are 1.6 times lower now.
- **Speed.** See below, and `how-it-works.md` for real footage.

## Speed against real auroras

Since 1.4.0 all movement is 1.3 times faster than in this table (`HASTE` in `shader/sky.ts`).

The pace (`FLOW`, `SLIDE`) was set by eye, in pixels a second. In kilometres, worked out from the shader's own formulas on 23 December 2026:

| Movement | Here | Measured in nature |
| --- | --- | --- |
| An arc's sideways drift | median 2.8 km/s, middle half 1.3 to 4.8 | Steady arcs: 0.03 and 0.19 km/s in two cases, over 0.6 km/s in a substorm's expansion, over 1 km/s for one feature in an active period. Williams et al. 1998, Ann. Geophysicae 16, 1322 (primary; the last figure is its citation of Gazey et al. 1996) |
| Rays and bright patches along an arc | 1.0, 2.3, 5.2 and 8.9 km/s, fine to wide | Rays up to 13 km/s both ways at once: Dahlgren et al., Cascades-2 rocket poster, Dartmouth (primary) |
| Folds and curls | Follow from the plasma equations; the charge that drives them was chosen by eye | Folds 0 to 5 km/s, curls 0 to 22 km/s: Nowada et al., arXiv 2205.00244 (secondary, it cites earlier work) |

So the rays move at real speeds, and a calm arc drifts about 15 times faster than a steady real one (2.8 against 0.19 km/s), closer to a time-lapse. Kept: the slower first version was short of movement. On screen the calm sky moves like calm real-time footage, since this camera's distance and angle differ from those of the papers.

## Reference photos

Compared by eye, from Wikimedia Commons: Eielson Air Force Base (public domain), Lofoten (CC0), Tuntorp and Brastad during the G5 storm (CC BY-SA 4.0), Lucim (CC BY 4.0), "Aurora and perseids" (CC BY 4.0). None is included here.
