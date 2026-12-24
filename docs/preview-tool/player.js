
// Sizes as the app has them: points are capped at the area of 1512 x 945, the picture at 3.2 million pixels.
window.boot = async (prog, wide, high, density, pref) => {
  const fit = Math.min(1, Math.sqrt(1512 * 945 / (wide * high))), W = wide * fit, H = high * fit
  const dpr = Math.min(density / fit, 2, Math.sqrt(3.2e6 / (W * H)))
  const cv = document.createElement('canvas'); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); document.body.appendChild(cv)
  const gl = cv.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, powerPreference: pref, alpha: false })
  gl.getExtension('EXT_color_buffer_float'); const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const VS = '#version 300 es\nout vec2 pUv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);pUv=p;gl_Position=vec4(p*2.-1.,0,1);}'
  const UNI = 'uniform float uTime,uDt,uFrame,uTurn,uDpr;uniform bool uFresh;uniform vec2 uSize,uRes;uniform vec4 uComposer;uniform highp sampler2D T_scene;in vec2 pUv;out vec4 oC;\nvec4 fetchAt(highp sampler2D s,vec2 c){ivec2 z=textureSize(s,0);return texelFetch(s,clamp(ivec2(floor(c)),ivec2(0),z-1),0);}\n'
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) { const l = gl.getShaderInfoLog(o); const m = /0:(\d+)/.exec(l); throw new Error(l.slice(0, 400) + '\n' + (m ? s.split('\n').slice(m[1] - 2, +m[1] + 1).join('\n').slice(0, 900) : '')) } return o }
  const bufs = {}
  // The picture of the Svg under the shader, as the app hands it over.
  const land = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, land); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  if (prog.svg) { const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(prog.svg.replace('<svg ', '<svg width="' + cv.width + '" height="' + cv.height + '" ')); await im.decode(); const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(im, 0, 0); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false) }
  for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x)
  const evalSize = o => { if (o.size) return o.size; const s = o.scale ?? dpr; return [Math.max(1, Math.round(W * s)), Math.max(1, Math.round(H * s))] }
  const make = p => { const [w, h] = evalSize(p.opts), fl = p.opts.float; const IF = fl === 16 ? gl.RGBA16F : gl.RGBA8; const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, IF, w, h); for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); bufs[p.name] = { a: { t, f }, b: { t, f }, w, h } }
  for (const p of prog.passes) if (p.kind === 'target') make(p)
  const passes = prog.passes.filter(p => p.kind !== 'target').map(p => {
    const fs = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n' + (p.vs ? UNI.replace('in vec2 pUv;', 'in vec2 pUv;in vec4 vA,vB;') : UNI) + prog.header + '\n' + p.glsl + '\nvoid main(){oC=shade();' + (p.kind === 'picture' ? 'oC.a=1.;' : '') + '}'
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, p.vs ? '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n' + UNI.replace('in vec2 pUv;out vec4 oC;', 'out vec2 pUv;out vec4 vA,vB;') + prog.header + '\n' + p.vs + '\nvoid main(){place(float(gl_VertexID),float(gl_InstanceID));pUv=gl_Position.xy*.5+.5;}' : VS)); try { gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)) } catch (e) { throw new Error('pass ' + p.name + ': ' + e.message) }
    const t0 = performance.now(); gl.linkProgram(pr); const linked = gl.getProgramParameter(pr, gl.LINK_STATUS); if (performance.now() - t0 > 400) console.log('compile ' + p.name + ' ' + Math.round(performance.now() - t0) + ' ms'); if (!linked) throw new Error(p.name + gl.getProgramInfoLog(pr))
    if (p.kind === 'buffer') {
      const [w, h] = evalSize(p.opts), fl = p.opts.float; const IF = fl === 32 ? gl.RGBA32F : fl === 16 ? gl.RGBA16F : gl.RGBA8
      const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); const mip = p.opts.filter === 'mipmap'; gl.texStorage2D(gl.TEXTURE_2D, mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, IF, w, h); /* The app never blends 32-bit buffers, whatever their filter says. */ const lin = p.opts.float !== 32 && (p.opts.filter === 'linear' || mip); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : lin ? gl.LINEAR : gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST); const wr = p.opts.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f } }
      bufs[p.name] = { a: mk(), b: mk(), w, h, mip: p.opts.filter === 'mipmap' }
    }
    return { ...p, pr, loc: new Map() }
  })
  const U = (p, n) => { if (!p.loc.has(n)) p.loc.set(n, gl.getUniformLocation(p.pr, n)); return p.loc.get(n) }
  let frame = 0, time = 0; const cost = {}
  const draw = (p, turn, dt, vals) => {
    const b = bufs[p.into ?? p.name]; const w = b ? b.w : cv.width, h = b ? b.h : cv.height
    gl.useProgram(p.pr)
    let u = 0
    for (const n in bufs) { const l = U(p, 'T_' + n); if (l) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, bufs[n].a.t); gl.uniform1i(l, u++) } }
    { const l = U(p, 'T_scene'); if (l) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, land); gl.uniform1i(l, u++) } }
    gl.uniform1f(U(p, 'uTime'), time); gl.uniform1f(U(p, 'uDt'), dt); gl.uniform1f(U(p, 'uFrame'), frame); gl.uniform1f(U(p, 'uTurn'), turn); gl.uniform1f(U(p, 'uDpr'), dpr); gl.uniform1i(U(p, 'uFresh'), frame === 0 ? 1 : 0); gl.uniform2f(U(p, 'uSize'), W, H); gl.uniform2f(U(p, 'uRes'), w, h); gl.uniform4f(U(p, 'uComposer'), 0.3, 0.03, 0.8, 0.12)
    for (const k in prog.values) gl.uniform1f(U(p, 'U_' + k), vals[k] ?? prog.values[k][0])
    gl.bindFramebuffer(gl.FRAMEBUFFER, b ? b.b.f : null); gl.viewport(0, 0, w, h)
    if (p.vs) { if (p.opts.clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT) } gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(p.opts.draw === 'strip' ? gl.TRIANGLE_STRIP : gl.TRIANGLES, 0, p.opts.count, p.opts.instances ?? 1); gl.disable(gl.BLEND); return }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (b) { [b.a, b.b] = [b.b, b.a]; if (b.mip) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.a.t); gl.generateMipmap(gl.TEXTURE_2D) } }
  }
  const px = new Uint8Array(4)
  const sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
  return {
    gl, cv,
    gpu: gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    wipe() { for (const k in bufs) if (!passes.find(p => p.name === k)?.opts.once) for (const s of [bufs[k].a, bufs[k].b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, s.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT) } },
    step(dt, vals) { for (const p of passes) { if (p.opts.once && frame > 0) continue; for (let t = 0; t < (p.opts.repeat ?? 1); t++) draw(p, t, dt, vals) } frame++; time += dt },
    bench(n, dt, vals) { sync(); const t0 = performance.now(); for (let i = 0; i < n; i++) this.step(dt, vals); sync(); return (performance.now() - t0) / n },
    benchPass(n, dt, vals) { const r = {}; for (const p of passes) { if (p.opts.once) continue; sync(); const t0 = performance.now(); for (let i = 0; i < n; i++) for (let t = 0; t < (p.opts.repeat ?? 1); t++) draw(p, t, dt, vals); sync(); r[p.name] = +((performance.now() - t0) / n).toFixed(3) } return r },
    peek(name) { const b = bufs[name]; const o = new Float32Array(b.w * b.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, b.a.f); gl.readPixels(0, 0, b.w, b.h, gl.RGBA, gl.FLOAT, o); let mn = [1e9, 1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9, -1e9], s = [0, 0, 0, 0], bad = 0; for (let i = 0; i < o.length; i++) { const v = o[i]; if (!isFinite(v)) { bad++; continue } const c = i & 3; if (v < mn[c]) mn[c] = v; if (v > mx[c]) mx[c] = v; s[c] += v } return { min: mn.map(v => +v.toPrecision(4)), max: mx.map(v => +v.toPrecision(4)), mean: s.map(v => +(v / (b.w * b.h)).toPrecision(4)), bad } },
    trace(n, dt, vals, gw, gh) { const buf = new Uint8Array(cv.width * cv.height * 4), out = []; const bw = Math.floor(cv.width / gw), bh = Math.floor(cv.height / gh); for (let f = 0; f < n; f++) { this.step(dt, vals); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, cv.width, cv.height, gl.RGBA, gl.UNSIGNED_BYTE, buf); const g = new Float32Array(gw * gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let s = 0, c = 0; for (let j = 0; j < bh; j += 6) for (let i = 0; i < bw; i += 6) { const o = ((y * bh + j) * cv.width + x * bw + i) * 4; const l = k => Math.pow(buf[o + k] / 255, 2.2); s += 0.2126 * l(0) + 0.7152 * l(1) + 0.0722 * l(2); c++ } g[y * gw + x] = s / c } out.push(g) }
      let over25 = 0; let worst = 0, swings = 0, maxStep = 0, mean = 0; const N = gw * gh; for (let q = 0; q < N; q++) { let dir = 0, ext = out[0][q], cnt = 0; for (let f = 1; f < n; f++) { const v = out[f][q]; mean += v; const st = Math.abs(v - out[f - 1][q]); if (st > maxStep) { maxStep = st; window.where = [f, q % gw, Math.floor(q / gw)] } if (dir > 0 && v > ext) ext = v; else if (dir < 0 && v < ext) ext = v; else if (Math.abs(v - ext) > Math.max(0.1 * Math.max(v, ext), 0.012)) { dir = v > ext ? 1 : -1; ext = v; cnt++ } } swings += cnt; if (cnt / (n * dt) > 2.5) over25++; if (cnt > worst) { worst = cnt; window.wq = q } } const secs = n * dt; return { over25, worstSwingsPerSec: +(worst / secs).toFixed(2), meanSwingsPerSec: +(swings / N / secs).toFixed(3), maxLumStepPerFrame: +maxStep.toFixed(4), at: window.where, series: out.slice(60, 84).map(g => +g[window.wq].toFixed(3)).join(' '), cell: [window.wq % gw, Math.floor(window.wq / gw)], meanLum: +(mean / N / (n - 1)).toFixed(4) } },
    png() { return cv.toDataURL('image/png').split(',')[1] },
  }
}
