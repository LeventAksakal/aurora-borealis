
// Dev-only: claude-code/shader (TS subset) -> GLSL ES 3.00, enough to preview the real file.
import ts from 'typescript'
import { existsSync, readFileSync } from 'node:fs'
const W = { float: 1, vec2: 2, vec3: 3, vec4: 4 }
const T = n => (n === 1 ? 'float' : 'vec' + n)
const lit = s => { let v = Number(s); let t = String(v); if (/^-?\d+$/.test(t)) t += '.0'; return t.includes('e') && !t.includes('.') ? t.replace('e', '.0e') : t }
export function compile(path) {
  const src = readFileSync(path, 'utf8')
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true)
  const K = ts.SyntaxKind
  const fns = new Map(), consts = new Map(), buffers = new Map(), vals = new Map(), tables = new Map()
  let header = [], passes = [], opts = null, order = null, picture = null
  const err = (n, m) => { const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf)); throw new Error((line + 1) + ': ' + m + ' :: ' + n.getText(sf).slice(0, 120)) }
  const typeOf = n => { const t = n?.getText(sf).trim(); return t === 'number' ? 'float' : t }
  const UNI = { time: ['float', 'uTime'], dt: ['float', 'uDt'], frame: ['float', 'uFrame'], first: ['bool', '(uFrame<0.5)'], fresh: ['bool', 'uFresh'], turn: ['float', 'uTurn'], still: ['float', '0.0'], size: ['vec2', 'uSize'], res: ['vec2', 'uRes'], px: ['float', '(1.0/uDpr)'], composer: ['vec4', 'uComposer'], PI: ['float', '3.14159265358979'], pixel: ['vec2', 'gl_FragCoord.xy'] }
  const ONE = new Set('abs sign floor trunc fract sqrt sin cos exp log tanh normalize dx dy fwidth'.split(' '))
  const MULTI = new Set('min max mod pow step atan mix clamp smoothstep quot'.split(' '))
  const swz = s => /^[xyzwrgba]{1,4}$/.test(s)
  const up = (e, w) => (e.t === 'float' && w > 1 ? { t: T(w), c: T(w) + '(' + e.c + ')' } : e)
  function call(n, env) {
    const f = n.expression
    if (ts.isPropertyAccessExpression(f)) {
      const o = f.expression.getText(sf), m = f.name.text
      if (o === 'scene') return { t: 'vec4', c: 'textureLod(T_scene,' + ex(n.arguments[0], env).c + ',0.0)' }
      if (buffers.has(o)) {
        const a = n.arguments.map(x => ex(x, env))
        if (m === 'at') return { t: 'vec4', c: 'fetchAt(' + 'T_' + o + ',' + a[0].c + ')' }
        if (m === 'sample') return { t: 'vec4', c: 'textureLod(T_' + o + ',' + a[0].c + ',' + (a[1]?.c ?? '0.0') + ')' }
      }
      if (tables.has(o)) { const tb = tables.get(o); return { t: tb.t, c: 'TB_' + o + '[clamp(int(' + ex(n.arguments[0], env).c + '),0,' + (tb.n - 1) + ')]' } }
      err(n, 'call')
    }
    const name = f.text, a = n.arguments.map(x => ex(x, env))
    if (/^vec[234]$/.test(name)) { if (a.length === 1 && a[0].t === name) return a[0]; return { t: name, c: name + '(' + a.map(x => x.c).join(',') + ')' } }
    if (name === 'int') return { t: 'int', c: 'int(' + a[0].c + ')' }
    if (name === 'signed') return { t: 'float', c: 'float(' + a[0].c + ')' }
    if (name === 'unsigned') return { t: 'float', c: 'float(uint(' + a[0].c + '))' }
    if (name === 'length') return { t: 'float', c: 'length(' + a[0].c + ')' }
    if (name === 'dot') return { t: 'float', c: 'dot(' + a[0].c + ',' + a[1].c + ')' }
    if (ONE.has(name)) { const g = { dx: 'dFdx', dy: 'dFdy' }[name] ?? name; if (name === 'log') return { t: a[0].t, c: 'log(max(' + a[0].c + ',1e-30))' }; if (name === 'sqrt') return { t: a[0].t, c: 'sqrt(max(' + a[0].c + ',0.0))' }; if (name === 'normalize') return { t: a[0].t, c: '(' + a[0].c + '/max(length(' + a[0].c + '),1e-20))' }; return { t: a[0].t, c: g + '(' + a[0].c + ')' } }
    if (MULTI.has(name)) {
      const w = Math.max(...a.map(x => W[x.t])), b = a.map(x => up(x, w))
      if (name === 'pow') return { t: T(w), c: 'pow(max(' + b[0].c + ',' + T(w) + '(0.0)),' + b[1].c + ')' }
      if (name === 'quot') return { t: T(w), c: 'trunc(' + b[0].c + '/' + b[1].c + ')' }
      return { t: T(w), c: name + '(' + b.map(x => x.c).join(',') + ')' }
    }
    if (fns.has(name)) { const g = fns.get(name); g.params.forEach((q, i) => { if (a[i] && q.t !== a[i].t) { if (W[q.t] && a[i].t === 'float') a[i] = up(a[i], W[q.t]); else err(n, 'arg ' + i + ' ' + q.t + ' vs ' + a[i].t) } }); return { t: g.ret, c: 'F_' + name + '(' + a.map(x => x.c).join(',') + ')' } }
    err(n, 'unknown fn ' + name)
  }
  const OPS = { [K.PlusToken]: '+', [K.MinusToken]: '-', [K.AsteriskToken]: '*', [K.SlashToken]: '/', [K.LessThanToken]: '<', [K.GreaterThanToken]: '>', [K.LessThanEqualsToken]: '<=', [K.GreaterThanEqualsToken]: '>=', [K.EqualsEqualsEqualsToken]: '==', [K.ExclamationEqualsEqualsToken]: '!=', [K.AmpersandAmpersandToken]: '&&', [K.BarBarToken]: '||', [K.CaretToken]: '^', [K.GreaterThanGreaterThanToken]: '>>', [K.LessThanLessThanToken]: '<<', [K.AmpersandToken]: '&' }
  function ex(n, env) {
    if (ts.isParenthesizedExpression(n)) { const e = ex(n.expression, env); return { t: e.t, c: '(' + e.c + ')' } }
    if (ts.isAsExpression(n)) return ex(n.expression, env)
    if (ts.isNumericLiteral(n)) return { t: 'float', c: lit(n.text), int: /^\d+$/.test(n.text) ? n.text : null }
    if (n.kind === K.TrueKeyword || n.kind === K.FalseKeyword) return { t: 'bool', c: n.getText(sf) }
    if (ts.isIdentifier(n)) {
      const s = n.text
      if (env.has(s)) return { t: env.get(s), c: 'v_' + s }
      if (consts.has(s)) return { t: consts.get(s), c: 'C_' + s }
      if (UNI[s]) return { t: UNI[s][0], c: UNI[s][1] }
      err(n, 'unknown name ' + s)
    }
    if (ts.isPropertyAccessExpression(n)) {
      const o = n.expression.getText(sf), m = n.name.text
      if (vals.has(o)) return { t: 'float', c: 'U_' + m }
      if (buffers.has(o) && m === 'size') return { t: 'vec2', c: 'vec2(textureSize(T_' + o + ',0))' }
      if (tables.has(o) && m === 'length') return { t: 'float', c: lit(tables.get(o).n) }
      if (env.get(o) === 'PIXEL') return { uv: { t: 'vec2', c: 'pUv' }, point: { t: 'vec2', c: '(pUv*uSize)' }, cell: { t: 'vec2', c: 'floor(gl_FragCoord.xy)' }, pixel: { t: 'vec2', c: 'gl_FragCoord.xy' }, px: { t: 'float', c: '(1.0/uDpr)' }, a: { t: 'vec4', c: 'vA' }, b: { t: 'vec4', c: 'vB' } }[m]
      const b = ex(n.expression, env); if (W[b.t] && swz(m)) return { t: T(m.length), c: b.c + '.' + m }
      err(n, 'prop')
    }
    if (ts.isElementAccessExpression(n)) { const b = ex(n.expression, env); return { t: 'float', c: b.c + '[int(' + ex(n.argumentExpression, env).c + ')]' } }
    if (ts.isPrefixUnaryExpression(n)) { const e = ex(n.operand, env); const o = n.operator === K.MinusToken ? '-' : n.operator === K.ExclamationToken ? '!' : '+'; return { t: e.t, c: '(' + o + e.c + ')' } }
    if (ts.isConditionalExpression(n)) { let a = ex(n.whenTrue, env), b = ex(n.whenFalse, env); const w = Math.max(W[a.t] ?? 1, W[b.t] ?? 1); if (W[a.t] && W[b.t]) { a = up(a, w); b = up(b, w) } return { t: a.t, c: '(' + ex(n.condition, env).c + '?' + a.c + ':' + b.c + ')' } }
    if (ts.isCallExpression(n)) return call(n, env)
    if (ts.isBinaryExpression(n)) {
      const op = OPS[n.operatorToken.kind]; if (!op) err(n, 'op')
      let a = ex(n.left, env), b = ex(n.right, env)
      if (a.t === 'int' && b.int) b = { t: 'int', c: b.int }; if (b.t === 'int' && a.int) a = { t: 'int', c: a.int }
      if (['<', '>', '<=', '>=', '==', '!=', '&&', '||'].includes(op)) return { t: 'bool', c: '(' + a.c + op + b.c + ')' }
      const t = a.t === 'int' ? 'int' : T(Math.max(W[a.t], W[b.t]))
      if (W[a.t] > 1 && W[b.t] > 1 && a.t !== b.t) err(n, 'width ' + a.t + op + b.t)
      return { t, c: '(' + a.c + op + b.c + ')' }
    }
    err(n, 'expr ' + K[n.kind])
  }
  const ASG = { [K.EqualsToken]: '=', [K.PlusEqualsToken]: '+=', [K.MinusEqualsToken]: '-=', [K.AsteriskEqualsToken]: '*=', [K.SlashEqualsToken]: '/=' }
  function st(n, env, ret) {
    if (ts.isBlock(n)) { const e2 = new Map(env); return '{' + n.statements.map(s => st(s, e2, ret)).join('\n') + '}' }
    if (ts.isVariableStatement(n)) return n.declarationList.declarations.map(d => { const e = ex(d.initializer, env); const t = d.type ? typeOf(d.type) : e.t; const c = W[t] > 1 && e.t === 'float' ? up(e, W[t]).c : e.c; env.set(d.name.text, t); return t + ' v_' + d.name.text + '=' + c + ';' }).join('')
    if (ts.isExpressionStatement(n)) {
      const x = n.expression
      if (ts.isBinaryExpression(x) && ASG[x.operatorToken.kind]) { const a = ex(x.left, env); let b = ex(x.right, env); if (a.t !== b.t && b.t === 'float' && W[a.t] > 1) b = up(b, W[a.t]); if (a.t !== b.t) err(n, 'assign ' + a.t + '=' + b.t); return a.c + ASG[x.operatorToken.kind] + b.c + ';' }
      if (ts.isPostfixUnaryExpression(x) || ts.isPrefixUnaryExpression(x)) return ex(x.operand, env).c + (x.operator === K.PlusPlusToken ? '+=1.0;' : '-=1.0;')
      err(n, 'stmt')
    }
    if (ts.isIfStatement(n)) return 'if(' + ex(n.expression, env).c + ')' + blk(n.thenStatement, env, ret) + (n.elseStatement ? 'else ' + blk(n.elseStatement, env, ret) : '')
    if (ts.isReturnStatement(n) && ret === 'PLACE') { let o = n.expression; while (!ts.isObjectLiteralExpression(o)) o = o.expression; const m = Object.fromEntries(o.properties.map(p => [p.name.text, ex(p.initializer ?? p.name, env)])); if (!m.at) return '{gl_Position=vec4(2.,2.,2.,1.);return;}'; return '{gl_Position=' + (m.at.t === 'vec2' ? 'vec4(' + m.at.c + ',0.,1.)' : m.at.c) + ';' + (m.a ? 'vA=' + m.a.c + ';' : '') + (m.b ? 'vB=' + m.b.c + ';' : '') + (m.hide ? 'if(' + m.hide.c + ')gl_Position=vec4(2.,2.,2.,1.);' : '') + 'return;}' }
    if (ts.isReturnStatement(n)) { let e = ex(n.expression, env); if (W[ret] > 1 && e.t === 'float') e = up(e, W[ret]); if (e.t !== ret) err(n, 'return ' + e.t + ' want ' + ret); return 'return ' + e.c + ';' }
    if (ts.isForStatement(n)) { const e2 = new Map(env); const d = n.initializer.declarations[0]; e2.set(d.name.text, 'float'); const i = 'v_' + d.name.text; const inc = n.incrementor; const step = ts.isPostfixUnaryExpression(inc) || ts.isPrefixUnaryExpression(inc) ? i + '+=1.0' : i + ASG[inc.operatorToken.kind] + ex(inc.right, e2).c; return 'for(float ' + i + '=' + ex(d.initializer, env).c + ';' + ex(n.condition, e2).c + ';' + step + ')' + blk(n.statement, e2, ret) }
    if (n.kind === K.BreakStatement) return 'break;'
    if (n.kind === K.ContinueStatement) return 'continue;'
    err(n, 'stmt ' + K[n.kind])
  }
  const blk = (n, env, ret) => (ts.isBlock(n) ? st(n, env, ret) : '{' + st(n, new Map(env), ret) + '}')
  const body = (f, env, ret) => { if (ts.isBlock(f.body)) return st(f.body, env, ret); let e = ex(f.body, env); if (W[ret] > 1 && e.t === 'float') e = up(e, W[ret]); if (e.t !== ret) err(f, 'body ' + e.t + ' want ' + ret); return '{return ' + e.c + ';}' }
  const obj = o => Object.fromEntries((o?.properties ?? []).map(p => [p.name.text, p.initializer.getText(sf)]))
  const num = s => { const r = Function('return (' + s + ')'); return r() }
  const pass = (name, f, o, kind) => { passes.push({ name, kind, opts: o, glsl: null, node: f }) }
  for (const s of sf.statements) {
    if (ts.isImportDeclaration(s)) continue
    if (ts.isExportAssignment(s)) { const o = s.expression.arguments[0]; for (const p of o.properties) { if (p.name.text === 'passes') order = p.initializer.elements.map(e => e.getText(sf)); if (p.name.text === 'fps') opts = { fps: num(p.initializer.getText(sf)) } } continue }
    if (ts.isTypeAliasDeclaration(s)) continue
    if (!ts.isVariableStatement(s)) err(s, 'top')
    for (const d of s.declarationList.declarations) {
      const name = d.name.text, i = d.initializer
      if (ts.isArrowFunction(i)) { const params = i.parameters.map(p => ({ n: p.name.text, t: typeOf(p.type) })); const ret = typeOf(i.type); if (!ret) err(d, 'needs a return type'); fns.set(name, { params, ret }); const env = new Map(params.map(p => [p.n, p.t])); header.push(ret + ' F_' + name + '(' + params.map(p => p.t + ' v_' + p.n).join(',') + ')' + body(i, env, ret)); continue }
      if (ts.isCallExpression(i)) {
        const c = i.expression.getText(sf)
        if (c === 'buffer') { const o = obj(i.arguments[0]); buffers.set(name, o); if (i.arguments[1]) pass(name, i.arguments[1], o, 'buffer'); else passes.push({ name, kind: 'target', opts: o, node: null }); header.push('uniform highp sampler2D T_' + name + ';'); continue }
        if (c === 'shapes') { const o = obj(i.arguments[0]); const into = o.into; delete o.into; passes.push({ name, kind: 'shapes', into, opts: o, node: i.arguments[2], place: i.arguments[1] }); continue }
        if (c === 'picture') { pass(name, i.arguments[0], {}, 'picture'); continue }
        if (c === 'values') { const o = obj(i.arguments[0]); for (const k in o) { const r = num(o[k]); header.push('uniform float U_' + k + ';'); vals.set(name, { ...(vals.get(name) ?? {}), [k]: r }) } continue }
        if (c === 'table') { const rows = num(i.arguments[0].getText(sf)); const w = Array.isArray(rows[0]) ? rows[0].length : 1; tables.set(name, { t: T(w), n: rows.length }); header.push('const ' + T(w) + ' TB_' + name + '[' + rows.length + ']=' + T(w) + '[' + rows.length + '](' + rows.map(r => (w > 1 ? T(w) + '(' + r.map(lit).join(',') + ')' : lit(r))).join(',') + ');'); continue }
      }
      const e = ex(i, new Map()); consts.set(name, e.t); header.push('#define C_' + name + ' (' + e.c + ')')
    }
  }
  for (const p of passes) { const f = p.node; if (p.place) { const q = p.place; const env = new Map([[q.parameters[0].name.text, 'float'], [q.parameters[1].name.text, 'float']]); p.vs = 'void place(float v_' + q.parameters[0].name.text + ',float v_' + q.parameters[1].name.text + ')' + st(q.body, env, 'PLACE'); delete p.place } if (p.kind === 'target') { p.opts = Object.fromEntries(Object.entries(p.opts).map(([k, v]) => [k, /^'/.test(v) ? v.slice(1, -1) : num(v)])); continue } const env = new Map([[f.parameters[0]?.name.text ?? '_', 'PIXEL']]); p.glsl = 'vec4 shade()' + body(f, env, 'vec4'); delete p.node; p.opts = Object.fromEntries(Object.entries(p.opts).map(([k, v]) => [k, /^'/.test(v) ? v.slice(1, -1) : num(v)])) }
  const by = new Map(passes.map(p => [p.name, p]))
  const land = path.replace(/[^/\\]+$/, 'land.ts')
  const drawn = /-(forest|mountains)\.ts$/.exec(path)?.[1]
  const svg = drawn && existsSync(land) ? new RegExp(drawn.toUpperCase() + " = '(<svg.*</svg>)'").exec(readFileSync(land, 'utf8'))[1] : null
  return { svg, header: header.join('\n'), passes: [...passes.filter(p => p.kind === 'target'), ...order.filter(o => by.get(o)?.kind !== 'target')].map(o => (typeof o === 'string' ? by.get(o) : o) ?? err(sf, 'pass ' + o)), values: Object.assign({}, ...vals.values()), fps: opts?.fps ?? 30, buffers: [...buffers.keys()] }
}
if (process.argv[1].endsWith('compile.mjs')) { const r = compile(process.argv[2]); console.log(r.passes.map(p => p.name + ' ' + JSON.stringify(p.opts)).join('\n')) }
