// Fondo de la animación de nacimiento: pradera alpina al amanecer.
// Todo es SVG/CSS (sin imágenes). Se dibuja con <use> para que pese poco y
// se anima por grupos (no hoja por hoja) para que corra fluido en el visor.

type Kf = (nombre: string, pasos: Array<[number, string, string?]>) => string

// Números pseudoaleatorios determinísticos (siempre sale el mismo paisaje)
const rnd = (semilla: number) => {
  let s = semilla >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}
const r1 = (n: number) => Math.round(n * 10) / 10

// Borde de la ladera de pinos de la izquierda: [x, y]
const LADERA_I: number[][] = [[0, 140], [30, 172], [60, 212], [90, 244], [120, 268], [150, 288], [172, 299]]
const LADERA_D: number[][] = [[320, 228], [300, 250], [276, 272], [250, 290], [232, 300]]

const interp = (pts: number[][], x: number) => {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]
    if ((x >= x0 && x <= x1) || (x <= x0 && x >= x1)) return y0 + (y1 - y0) * ((x - x0) / (x1 - x0 || 1))
  }
  return pts[pts.length - 1][1]
}

export function escena(kf: Kf, D: number, S: number) {
  void D
  const defs = `
 <linearGradient id="mFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b4c9e6"/><stop offset="1" stop-color="#e9eff8"/></linearGradient>
 <linearGradient id="mMid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7f9fc9"/><stop offset="1" stop-color="#c3d6e9"/></linearGradient>
 <linearGradient id="mLad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f5a3d"/><stop offset="1" stop-color="#4f8a55"/></linearGradient>
 <linearGradient id="hA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6f09a"/><stop offset=".5" stop-color="#a6dc72"/><stop offset="1" stop-color="#6cbf56"/></linearGradient>
 <linearGradient id="hB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a1dd6c"/><stop offset=".6" stop-color="#5eb54c"/><stop offset="1" stop-color="#3f9440"/></linearGradient>
 <linearGradient id="bruma" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".55" stop-color="#fff7e0" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <linearGradient id="veloG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1744" stop-opacity="0"/><stop offset=".2" stop-color="#1b1744" stop-opacity=".5"/><stop offset="1" stop-color="#1b1744" stop-opacity=".6"/></linearGradient>
 <linearGradient id="haz" gradientUnits="userSpaceOnUse" x1="0" y1="200" x2="0" y2="470"><stop offset="0" stop-color="#fff6c0" stop-opacity=".55"/><stop offset="1" stop-color="#fff6c0" stop-opacity="0"/></linearGradient>
 <linearGradient id="hierbaF" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#23672f"/><stop offset="1" stop-color="#6cc255"/></linearGradient>
 <radialGradient id="halo"><stop offset="0" stop-color="#fff3b0" stop-opacity=".9"/><stop offset=".45" stop-color="#ffd98a" stop-opacity=".35"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
 <radialGradient id="calidoG" cx=".5" cy=".28" r=".75"><stop offset="0" stop-color="#ffd27a" stop-opacity=".42"/><stop offset="1" stop-color="#ff9b5e" stop-opacity="0"/></radialGradient>
 <radialGradient id="vig" cx=".5" cy=".5" r=".72"><stop offset=".55" stop-color="#1d1238" stop-opacity="0"/><stop offset="1" stop-color="#1d1238" stop-opacity=".42"/></radialGradient>
 <radialGradient id="sombraG"><stop offset="0" stop-color="#16301c" stop-opacity="1"/><stop offset=".6" stop-color="#16301c" stop-opacity=".55"/><stop offset="1" stop-color="#16301c" stop-opacity="0"/></radialGradient>
 <radialGradient id="boke"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".55" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
 <radialGradient id="nubeG" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e6eefb"/></radialGradient>
 <g id="pino"><rect x="-1.2" y="-5" width="2.4" height="6" fill="#4a3426"/><path d="M0 -38L-8.5 -19H-4.5L-11 -6H11L4.5 -19H8.5Z" fill="#2c5b3a"/><path d="M0 -38L8.5 -19H4.5L11 -6H0Z" fill="#3f7c49"/><path d="M0 -38L2.5 -31L0 -29Z" fill="#8fd08a" opacity=".6"/></g>
 <g id="hb"><path d="M-5 0Q-6 -7 -9 -12Q-3 -8 -2 0Z"/><path d="M-2 0Q-2 -10 -1 -17Q2 -9 1.5 0Z"/><path d="M1 0Q3 -8 7 -13Q5 -6 4.5 0Z"/><path d="M3.5 0Q6 -5 10 -7Q7 -3 6.5 0Z"/></g>
 <g id="mg"><g fill="#fff"><ellipse cy="-3.4" rx="1.2" ry="2.8"/><ellipse cy="-3.4" rx="1.2" ry="2.8" transform="rotate(60)"/><ellipse cy="-3.4" rx="1.2" ry="2.8" transform="rotate(120)"/><ellipse cy="-3.4" rx="1.2" ry="2.8" transform="rotate(180)"/><ellipse cy="-3.4" rx="1.2" ry="2.8" transform="rotate(240)"/><ellipse cy="-3.4" rx="1.2" ry="2.8" transform="rotate(300)"/></g><circle r="1.5" fill="#ffc92e"/></g>
 <g id="nube"><ellipse cx="0" cy="3" rx="36" ry="9" fill="#d5e2f4"/><ellipse cx="-14" cy="-2" rx="20" ry="11" fill="url(#nubeG)"/><ellipse cx="8" cy="-6" rx="22" ry="13" fill="url(#nubeG)"/><ellipse cx="24" cy="0" rx="15" ry="8.5" fill="url(#nubeG)"/><ellipse cx="2" cy="-12" rx="9" ry="3.4" fill="#fff" opacity=".85"/></g>
 <g id="manoHierba"><path d="M0 0C-3 -30 -14 -58 -30 -76C-14 -62 -2 -34 4 0Z"/><path d="M6 0C8 -36 6 -70 -2 -98C12 -72 16 -36 12 0Z"/><path d="M12 0C18 -26 30 -48 48 -62C34 -44 24 -22 20 0Z"/><path d="M-8 0C-16 -22 -30 -36 -48 -42C-32 -30 -20 -16 -14 0Z"/><path d="M18 0C28 -16 42 -26 58 -28C44 -20 34 -10 26 0Z"/></g>`

  // —— Capas del paisaje (detrás de las flores que brotan) ——
  const rP = rnd(7)
  const pinos = (borde: number[][], desde: number, hasta: number, n: number, prof: number) =>
    Array.from({ length: n }, () => {
      const x = desde + rP() * (hasta - desde)
      const y = interp(borde, x) + 4 + rP() * prof
      const k = 0.55 + rP() * 0.7 + (y - interp(borde, x)) / 160
      return { x: r1(x), y: r1(y), k: r1(k) }
    }).sort((a, b) => a.y - b.y)
      .map(p => `<use href="#pino" transform="translate(${p.x} ${p.y}) scale(${p.k})"/>`).join('')

  const rH = rnd(21)
  const tuftsDe = (y0: number, y1: number, n: number, colores: string[], tam: number) =>
    Array.from({ length: n }, () => {
      const x = rH() * 330 - 5, y = y0 + rH() * (y1 - y0), k = (0.5 + rH() * 0.6) * tam
      return `<use href="#hb" fill="${colores[Math.floor(rH() * colores.length)]}" transform="translate(${r1(x)} ${r1(y)}) scale(${r1(k)})"/>`
    }).join('')

  const rF = rnd(99)
  const flopitas = (y0: number, y1: number, n: number) =>
    Array.from({ length: n }, () => {
      const x = rF() * 320, y = y0 + rF() * (y1 - y0), k = 0.7 + rF() * 0.8, t = rF()
      if (t < 0.55) return `<use href="#mg" transform="translate(${r1(x)} ${r1(y)}) scale(${r1(k)})"/>`
      const c = t < 0.8 ? '#ffd23f' : '#b78cf0'
      return `<g transform="translate(${r1(x)} ${r1(y)}) scale(${r1(k)})"><path d="M0 0V-4" stroke="#4e9e45" stroke-width=".9"/><circle cy="-5" r="1.7" fill="${c}"/><circle cy="-5" r=".6" fill="#fff" opacity=".7"/></g>`
    }).join('')

  const rayosHierba = Array.from({ length: 7 }, (_, i) => {
    const x = 20 + i * 48 + (i % 2) * 10
    return `<path d="M${x} 296Q${x + 34} 304 ${x + 92} 328L${x + 58} 332Q${x + 16} 314 ${x - 20} 302Z" fill="#fff9c4" opacity=".16"/>`
  }).join('')

  const nieblaMts = `<g class="bruma"><rect x="-40" y="244" width="400" height="58" fill="url(#bruma)"/></g>`

  const cielo = `
<g class="a" style="animation-name:rayos"><circle cx="160" cy="200" r="150" fill="url(#halo)"/></g>
<g class="a" style="animation-name:nubesDia"><g class="nubes">
 <use href="#nube" transform="translate(66 84) scale(1.1)"/><use href="#nube" transform="translate(246 122) scale(.9)" opacity=".92"/>
 <use href="#nube" transform="translate(150 28) scale(.7)" opacity=".7"/><use href="#nube" transform="translate(300 40) scale(.6)" opacity=".6"/></g></g>`
  const paisaje = `
<g>
 <path d="M0 262L26 238L44 250L82 212L100 232L118 246L150 226L190 256L226 220L262 248L296 228L320 244V310H0Z" fill="url(#mFar)"/>
 <path d="M82 212L92 224L86 222L80 228L74 222Z M226 220L236 232L230 230L224 236L216 230Z M150 226L158 236L152 234L146 238L142 234Z" fill="#fff" opacity=".85"/>
 ${nieblaMts}
 <path d="M0 288L36 262L66 276L112 242L152 272L196 248L242 276L284 254L320 274V318H0Z" fill="url(#mMid)"/>
 <path d="M112 242L120 252L114 250L108 256L102 250Z M196 248L204 258L198 256L192 262L186 256Z" fill="#fff" opacity=".7"/>
</g>
<g>
 <path d="M0 132C32 164 52 206 90 240C116 262 142 282 172 298L172 340H0Z" fill="url(#mLad)"/>
 ${pinos(LADERA_I, 0, 160, 46, 46)}
 <path d="M320 224L300 248L276 270L250 290L232 302V340H320Z" fill="#3a6b45"/>
 ${pinos(LADERA_D, 240, 320, 18, 34)}
</g>
<g><rect x="-40" y="280" width="400" height="40" fill="url(#bruma)" opacity=".8"/></g>
<g>
 <path d="M0 296Q60 276 130 290T250 284T320 292V510H0Z" fill="url(#hA)"/>
 ${rayosHierba}
 ${tuftsDe(296, 318, 30, ['#78bf56', '#9bd36a', '#5fae4b'], 0.55)}
 ${flopitas(298, 318, 16)}
 <path d="M0 322Q80 300 170 316T320 306V510H0Z" fill="url(#hB)"/>
 <path d="M0 322Q80 300 170 316T320 306" fill="none" stroke="#d3f59a" stroke-width="2.4" opacity=".75"/>
 ${tuftsDe(322, 400, 70, ['#46a043', '#69bd54', '#2f8a3a'], 0.9)}
 ${flopitas(326, 420, 30)}
</g>
`
  const velos = `<rect x="-30" y="190" width="380" height="330" fill="url(#veloG)"/>`

  // —— Primer plano, partículas, luz y cámara (encima del huevo) ——
  const rG = rnd(5)
  const mechon = (x: number, y: number, k: number, d: number, color: string) =>
    `<g transform="translate(${x} ${y})"><g class="sway" style="animation-delay:${d}s"><use href="#manoHierba" fill="${color}" transform="scale(${k})"/></g></g>`
  const bokehFlor = (x: number, y: number, r: number, c: string, d: number) =>
    `<g transform="translate(${x} ${y})"><g class="sway" style="animation-delay:${d}s"><circle r="${r}" fill="url(#boke)" opacity=".85"/><circle r="${r * 0.36}" fill="${c}" opacity=".9"/></g></g>`
  const frente = `
${mechon(-6, 506, 0.9, 0, 'url(#hierbaF)')}${mechon(38, 514, 0.7, -1.1, 'url(#hierbaF)')}${mechon(300, 508, 0.95, -0.5, 'url(#hierbaF)')}${mechon(258, 516, 0.65, -1.6, 'url(#hierbaF)')}${mechon(150, 524, 0.5, -0.8, 'url(#hierbaF)')}
${bokehFlor(14, 440, 22, '#ffd23f', -0.4)}${bokehFlor(304, 428, 19, '#ff8fb8', -1.3)}${bokehFlor(280, 470, 27, '#ffd23f', -0.9)}${bokehFlor(46, 478, 24, '#b78cf0', -1.7)}`

  const motas = Array.from({ length: 10 }, () => {
    const x = rG() * 320, y = 140 + rG() * 340, r = 0.7 + rG() * 1.2, d = -rG() * 12, du = 9 + rG() * 8
    return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="#fff4c4" class="mota" style="animation-duration:${r1(du)}s;animation-delay:${r1(d)}s"/>`
  }).join('')
  const luciernagas = Array.from({ length: 6 }, () => {
    const x = 20 + rG() * 280, y = 250 + rG() * 190, d = -rG() * 6
    return `<g transform="translate(${r1(x)} ${r1(y)})"><g class="luci" style="animation-delay:${r1(d)}s"><circle r="5" fill="#ffef8a" opacity=".28"/><circle r="1.7" fill="#fff6b0"/></g></g>`
  }).join('')
  const pajaro = (n: number) =>
    `<g class="a" style="animation-name:pj${n}"><path class="aleta" d="M-7 0Q-3 -5 0 -1Q3 -5 7 0Q3 -2 0 1Q-3 -2 -7 0Z" fill="#3a3350"/></g>`

  const haz = `
 <g fill="url(#haz)"><path d="M154 200L10 480H90Z"/><path d="M160 200L120 490H190Z" opacity=".8"/><path d="M168 200L240 490H316Z" opacity=".9"/><path d="M164 200L312 330V430Z" opacity=".6"/></g>
 <circle cx="232" cy="296" r="9" fill="#fff" opacity=".12"/><circle cx="262" cy="338" r="15" fill="#ffd98a" opacity=".1"/><circle cx="294" cy="384" r="7" fill="#fff" opacity=".14"/>
`
  const calido = `<rect x="-40" y="-70" width="400" height="580" fill="url(#calidoG)"/>`
  const particulas = `
<g class="a" style="animation-name:motasOn">${motas}</g>
<g class="a" style="animation-name:luciOff">${luciernagas}</g>
${pajaro(1)}${pajaro(2)}${pajaro(3)}`


  const css = `
${kf('velo', [[0, 'opacity:1'], [8.2, 'opacity:1'], [11.4, 'opacity:0']])}
${kf('velo2', [[0, 'opacity:1'], [8.2, 'opacity:.95'], [11.4, 'opacity:0']])}
${kf('nubesDia', [[0, 'opacity:.28'], [8.2, 'opacity:.3'], [11.4, 'opacity:1']])}
${kf('luz', [[0, 'opacity:0'], [9.4, 'opacity:0'], [11.8, 'opacity:1']])}
${kf('calido', [[0, 'opacity:0'], [9.4, 'opacity:0'], [12, 'opacity:1']])}
${kf('motasOn', [[0, 'opacity:0'], [9.6, 'opacity:0'], [11.6, 'opacity:.9']])}
${kf('luciOff', [[0, 'opacity:0'], [0.6, 'opacity:1'], [7.8, 'opacity:1'], [9.6, 'opacity:0']])}
${kf('cam', [
    [0, 'transform:translate(0px,0px) scale(1)'], [1.2, 'transform:translate(0px,0px) scale(1)', 'ease-in-out'],
    [4.35, 'transform:translate(0px,0px) scale(1.07)'], [4.42, 'transform:translate(3px,-2px) scale(1.09)'], [4.5, 'transform:translate(-3px,2px) scale(1.08)'],
    [4.6, 'transform:translate(2px,-1px) scale(1.07)', 'ease-in-out'], [4.75, 'transform:translate(0px,0px) scale(1.05)'], [6.6, 'transform:translate(0px,0px) scale(1.02)'],
    [9, 'transform:translate(0px,0px) scale(1.01)', 'ease-in-out'], [D, 'transform:translate(0px,0px) scale(1.025)']])}
${kf('pj1', [[0, 'opacity:0;transform:translate(-24px,96px)'], [11.1, 'opacity:0;transform:translate(-24px,96px)'], [11.3, 'opacity:1;transform:translate(-4px,88px)', 'ease-in-out'], [12.6, 'opacity:1;transform:translate(170px,52px)'], [D, 'opacity:1;transform:translate(350px,30px)']])}
${kf('pj2', [[0, 'opacity:0;transform:translate(344px,142px)'], [11.6, 'opacity:0;transform:translate(344px,142px)'], [11.8, 'opacity:1;transform:translate(324px,134px)', 'ease-in-out'], [13, 'opacity:1;transform:translate(170px,84px)'], [D, 'opacity:1;transform:translate(-30px,60px)']])}
${kf('pj3', [[0, 'opacity:0;transform:translate(-24px,168px)'], [12.7, 'opacity:0;transform:translate(-24px,168px)'], [12.9, 'opacity:1;transform:translate(-6px,160px)', 'ease-in-out'], [D, 'opacity:1;transform:translate(120px,118px)']])}
.mota{animation-name:flota;animation-iteration-count:infinite;animation-timing-function:ease-in-out}
@keyframes flota{0%{transform:translate(0,0);opacity:0}15%{opacity:.9}50%{transform:translate(-14px,-26px)}85%{opacity:.8}100%{transform:translate(8px,-54px);opacity:0}}
.luci{animation:luci 3.2s ease-in-out infinite}
@keyframes luci{0%,100%{transform:translate(0,0);opacity:.2}30%{opacity:1}50%{transform:translate(9px,-12px)}75%{opacity:.9;transform:translate(-5px,-6px)}}
.aleta{animation:aleta .3s ease-in-out infinite alternate;transform-origin:0 0}
@keyframes aleta{from{transform:scaleY(1)}to{transform:scaleY(-.5)}}
.sway{animation:sway 4.2s ease-in-out infinite alternate;transform-origin:0 0}
@keyframes sway{from{transform:rotate(-2.2deg)}to{transform:rotate(2.2deg)}}
`
  void S
  return { defs, cielo, paisaje, velos, haz, calido, frente, particulas, css }
}
