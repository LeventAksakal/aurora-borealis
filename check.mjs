// usage: node check.mjs [--directory-only] [plugin folder]
// Everything to pass before a push or a submission: the mod's tests, Claude Code's own checks, and the rules Anthropic's
// plugin directory applies to a mod. `claude plugin validate --profile directory` says of itself that it applies none of
// those last ones, so they are written here from what the portal reported on 26 December 2026. The portal has the last word.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const args = process.argv.slice(2)
const only = args.includes('--directory-only')
const root = args.find(a => !a.startsWith('--')) ?? join(here, 'plugin')
const claude = process.env.CLAUDE_BIN ?? 'claude'
let failed = 0
const told = new Set()
// The first of each kind in a file is enough to find the rest.
const fail = (rule, where, why) => {
  const key = rule + where.replace(/:\d+$/, '')
  if (told.has(key)) return
  told.add(key)
  failed++
  console.log(`FAIL  ${rule}  ${where}: ${why}`)
}

const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => join(f.parentPath, f.name))
  .filter(f => !/[\\/](\.git|node_modules)[\\/]|\.claude-plugin[\\/]types[\\/]/.test(f))
const IMAGE = /\.(png|jpe?g|gif|webp|ico)$/i
const CODE = /\.(m|c)?[jt]sx?$/
const PLAIN = /\.(md|txt|json|ya?ml|svg)$|^LICENSE$|^\.gitignore$/i
const PACKAGES = /^(package(-lock)?\.json|pnpm-workspace\.yaml|requirements\.txt|Cargo\.toml|CMakeLists\.txt|Taskfile\.yml|compose\.yaml|\.npmrc|CLAUDE(\.local)?\.md|AGENTS\.md)$/i
// The code a mod is made of. Any other kind of file has no place in what people install.
const isMod = f => /^hooks[\\/]/.test(relative(root, f)) && CODE.test(f) && !/\.test\./.test(f)

let weight = 0
for (const f of files) {
  const name = basename(f), at = relative(root, f).replaceAll('\\', '/')
  if (IMAGE.test(name)) continue
  weight += statSync(f).size
  if (PACKAGES.test(name) || (!PLAIN.test(name) && !isMod(f))) fail('LOCAL_CODE_FILE_TYPE', at, 'not a file the directory takes in a plugin; keep it outside the plugin folder')
  if (!CODE.test(name)) continue
  const source = readFileSync(f, 'utf8')
  // Comments out, line numbers kept.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/.*$/gm, '$1')
  const each = (rule, pattern, why) => {
    for (const m of code.matchAll(pattern)) fail(rule, `${at}:${code.slice(0, m.index).split('\n').length}`, why)
  }
  each('MOD_DYNAMIC_CODE', /\beval\s*\(|\bFunction\s*\(|\bAsyncFunction\b/g, 'code made from a string')
  each('MOD_ENCODED_PAYLOAD', /["'`]([0-9a-f]{512,}|[A-Za-z0-9+/=]{512,})["'`]/gi, 'a long string that looks like encoded data')
  each('MOD_IMPORT_DYNAMIC_COMPUTED', /\bimport\s*\(\s*(?!["'])/g, 'an import whose path is not one fixed string')
  each('MOD_IMPORT_DYNAMIC_COMPUTED', /<Client\b|\{[^{}]*\bClient\b[^{}]*\}\s*=|\bh\(\s*(?!"Client", \{ module: "\.\/[^"]+")/g, 'write it as h("Client", { module: "./file.tsx", ... })')
  each('MOD_IMPORT_DYNAMIC_COMPUTED', /<Shader\b(?!\s+module="\.\/[^"]+")/g, 'the module has to come first, as one fixed string')
  each('MOD_AMBIENT_GLOBAL', /(?<![.\w$])(process|document|globalThis|localStorage|require|Buffer|fetch|XMLHttpRequest|WebSocket)\s*[.(]/g, 'a global of Node or the browser; use the calls on $')
  each('MOD_RUNS_COMMAND', /\$\.command\.run\s*\(/g, 'the mod runs a slash command itself')
  // What this mod may call. A new name is a decision: say in README.md what it reads or sends, then add it.
  const CALLS = new Set('clock.after clock.now command.register session.usage store.get store.set theme.set ui.ask ui.invalidate ui.log ui.resolve ui.toast'.split(' '))
  for (const m of code.matchAll(/\$\.(\w+\.\w+)\s*\(/g)) if (!CALLS.has(m[1]) && m[1] !== 'command.run') fail('MOD_UNKNOWN_CALL', `${at}:${code.slice(0, m.index).split('\n').length}`, `$.${m[1]} is not among the calls this mod is known to make`)
}
if (weight > 500 * 1024) fail('LOCAL_CODE_FILE_TYPE', '.', `${Math.round(weight / 1024)} KiB besides images; the directory takes 500`)
const readme = join(root, 'README.md')
if (!existsSync(readme) || readFileSync(readme, 'utf8').replace(/```[\s\S]*?```/g, '').split(/\s+/).length < 40) fail('README', 'README.md', 'missing or under 40 words')

const run = (label, list) => {
  const began = Date.now()
  const out = spawnSync(claude, list, { encoding: 'utf8' })
  const text = (out.stdout ?? '') + (out.stderr ?? '')
  const isGood = out.status === 0
  if (!isGood) { failed++; console.log(text.trim().split('\n').slice(-40).join('\n')) }
  console.log(`${isGood ? 'ok   ' : 'FAIL '} ${label}, ${((Date.now() - began) / 1000).toFixed(1)} s`)
}
if (!only) {
  run('claude plugin validate, plugin', ['plugin', 'validate', '--profile', 'directory', '--strict', root])
  run('claude plugin validate, marketplace', ['plugin', 'validate', '--strict', here])
  // The tests run inside the plugin folder but never ship with it: the directory reads them as part of the mod.
  const lent = join(root, 'hooks', 'register.test.tsx')
  copyFileSync(join(here, 'test', 'register.test.tsx'), lent)
  try { run('tests', ['plugin', 'test', root]) } finally { rmSync(lent) }
}
console.log(failed ? `${failed} to fix` : 'All passed. Known and not fixable here: the directory takes a mod only from an organization Anthropic has verified.')
process.exit(failed ? 1 : 0)
