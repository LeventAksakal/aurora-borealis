// usage: node theme/build.mjs   writes plugin/hooks/theme.ts from the few colors below.
// Worked out here and not when the mod loads: make-colors.js holds the app's own colors as one long string, which the
// plugin directory refuses in a mod because it cannot tell what is in it.
import { writeFileSync } from 'node:fs'
import { makeColors } from './make-colors.js'

// Dark mode only: an aurora has no daytime.
// Text and the danger button are as light and as deep as the contrast check below asks for.
const { theme, problems } = makeColors({
  label: 'Aurora Borealis',
  only: 'dark',
  roles: { accent: '#4fd1a5', danger: { seed: '#e0707a', fillShade: 500 }, success: '#5fcf8a', warning: '#d9a957', pro: '#a58cf0' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#060d16',
        'surface-1': '#0a1520',
        'surface-2': '#0d1a26',
        'surface-3': '#101e2b',
        'text-primary': '#e9f3f1',
        'text-secondary': '#b2c3c3',
        'text-muted': '#8ea3a6',
      },
    },
  },
})
if (problems.length > 0) throw new Error(problems.join('\n'))
writeFileSync(
  new URL('../plugin/hooks/theme.ts', import.meta.url),
  "// Written by theme/build.mjs: edit that file, not this one.\nimport type { ThemeColors } from 'claude-code'\n\nexport const theme: ThemeColors = " + JSON.stringify(theme, null, 2) + '\n',
)
