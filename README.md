# Aurora Borealis

A living aurora behind your conversations in the Claude Code desktop app. The curtains fold and drift the way real ones do, the stars behind them are the real ones, and the text stays easy to read.

![The colors of the aurora: green, blue, violet, red, teal and green again](docs/colors.jpg)

![Ten seconds of the aurora at real speed](docs/movement.webp)

![A shooting star beside the curtains, with Capella, Procyon and Aldebaran](docs/shooting-star.jpg)

## Install

In the desktop app, open **+** next to the prompt box, then **Plugins** and **Add marketplace**. Enter `LeventAksakal/aurora-borealis` and install **Aurora Borealis**.

Or type this in Claude Code:

```
/plugin install aurora-borealis --marketplace LeventAksakal/aurora-borealis
```

The aurora appears in the next session you open.

## Make it yours

Type `/sky` and pick one:

- **Colors drift every few minutes** (the default). Green, blue, violet, red and teal, three minutes each, melting into one another.
- **Colors follow Claude.** See from across the room what your session is doing.
- **No aurora.** Keeps the dark theme with a plain night-blue background.

## When the colors follow Claude

![One session as its context fills up](docs/follow.jpg)

| Color | What it means |
| --- | --- |
| Gold, breathing slowly | Claude is waiting for you |
| Violet | Claude is thinking |
| Teal | Claude is using a tool |
| Green | Claude is writing, or done |
| Magenta and red creeping in | The context is filling up |

While you use another window, the color changes only when Claude starts to work, waits for you or is done.

In both modes the sky also moves with the session: it is brighter and faster while Claude works, more curtains appear as the context fills or subagents run, and a shooting star crosses the dark part of the sky when an answer is finished.

## If something looks off

- **The aurora stands still.** It rests to save power while you use another window, and after five minutes in which nothing happens. It moves again when you come back or Claude starts to work.
- **There is no aurora.** Open a new session. The background stays a plain night blue when Reduce Motion is on, on phones, and on graphics cards too slow for it. Terminals and editor extensions cannot show a background, so there you get nothing.
- **It is always dark.** That is on purpose: an aurora has no daytime.

Anything else: [open an issue](https://github.com/LeventAksakal/aurora-borealis/issues). For a security problem, use [a private report](https://github.com/LeventAksakal/aurora-borealis/security/advisories/new).

## Privacy

It reads how full the context is, what Claude is doing and whether the Claude window is in use. It never reads your messages and sends nothing. It keeps your `/sky` choice and the last version shown on your computer.

## How it works

The curtains are a plasma simulation on your graphics card, with colors from the heights where oxygen and nitrogen really glow. The 64 brightest stars come from NASA's star catalog, each with its real place, brightness and temperature, as seen from Poker Flat in Alaska on a December midnight. [How the sky is made](docs/how-it-works.md) explains the method and [the physics](docs/aurora-physics.md) lists the sources. To change the sky, edit `shader/sky.ts` and run `node shader/build.mjs`, then `node check.mjs`.

## License

[MIT](LICENSE). `theme/make-colors.js` is Anthropic's palette helper for mods.
