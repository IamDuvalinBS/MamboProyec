// Arte de la rachita: ambientes (almohadas), colores por género y la animación de nacimiento.
import { svgMascota } from './PetsBase.js'

export type Genero = 'hombre' | 'mujer' | 'neutro'

/** Colores por género. Sin elegir = neutro (celestito), hombre = rojito, mujer = rosita. */
export const ACENTOS: Record<Genero, { nombre: string; emoji: string; fondo: [string, string]; fuerte: string; suave: string; barra: [string, string]; tinte: string }> = {
  neutro: { nombre: 'Neutro', emoji: '🩵', fondo: ['#bfe6fb', '#f1faff'], fuerte: '#5ec2f2', suave: '#dff3fd', barra: ['#7dd3fc', '#a5f3fc'], tinte: '#cdeaf9' },
  hombre: { nombre: 'Hombre', emoji: '❤️', fondo: ['#ffc4c4', '#fff1f0'], fuerte: '#e5484d', suave: '#ffe1e0', barra: ['#ff7b7b', '#ffb36b'], tinte: '#ffd2cf' },
  mujer: { nombre: 'Mujer', emoji: '🌸', fondo: ['#ffc2da', '#fff0f6'], fuerte: '#ff6fa5', suave: '#fde4ee', barra: ['#ff8fb8', '#ffb35c'], tinte: '#ffd1e3' }
}

// ───────────────────────── Ambientes (almohadas que cambian todo el cuarto) ─────────────────────────
export interface Ambiente { fondo: [string, string]; atras: string; suelo: string; frente: string }

const luces = (y0: number, caida: number, n: number, colores: string[]) => {
  const pts: string[] = []
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n
    const x = 8 + t * 304
    const y = y0 + caida * 4 * t * (1 - t)
    pts.push(`<circle class="tw" cx="${x.toFixed(1)}" cy="${(y + 5).toFixed(1)}" r="4" fill="${colores[i % colores.length]}" style="animation-delay:-${(i * 0.37).toFixed(2)}s"/>`)
  }
  return `<path d="M0 ${y0}Q160 ${y0 + caida * 2} 320 ${y0}" fill="none" stroke="#7a5c48" stroke-width="1.4" opacity=".7"/>` + pts.join('')
}

const almohada = (x: number, y: number, w: number, h: number, giro: number, color: string, borde: string, boton = true) =>
  `<g transform="translate(${x} ${y}) rotate(${giro})"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${Math.min(w, h) * 0.32}" fill="${color}" stroke="${borde}" stroke-width="2.4"/>`
  + `<path d="M${-w / 2 + 8} ${-h / 2 + 8}Q0 ${-h / 2 + 2} ${w / 2 - 8} ${-h / 2 + 8}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".55"/>`
  + (boton ? `<circle r="3.4" fill="${borde}"/><path d="M-9 0H-4M4 0H9M0 -9V-4M0 4V9" stroke="${borde}" stroke-width="1.6" stroke-linecap="round" opacity=".75"/>` : '')
  + `<g fill="${borde}"><circle cx="${-w / 2}" cy="${-h / 2}" r="3"/><circle cx="${w / 2}" cy="${-h / 2}" r="3"/><circle cx="${-w / 2}" cy="${h / 2}" r="3"/><circle cx="${w / 2}" cy="${h / 2}" r="3"/></g></g>`

const nubeAlmohada = (x: number, y: number, k: number, tinte = '#d6ecff') =>
  `<g transform="translate(${x} ${y}) scale(${k})"><g fill="#fff" stroke="${tinte}" stroke-width="3" stroke-linejoin="round"><ellipse cy="6" rx="46" ry="19"/><circle cx="-24" cy="-2" r="19"/><circle cx="2" cy="-10" r="24"/><circle cx="26" cy="-1" r="18"/></g>`
  + `<g fill="${tinte}" opacity=".55"><ellipse cx="-10" cy="14" rx="26" ry="5"/></g><path d="M-30 -6Q-22 -14 -12 -12" stroke="${tinte}" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>`

export const AMBIENTES: Record<string, Ambiente> = {
  almohadas: {
    fondo: ['#ffd9bf', '#fff4e6'],
    atras: luces(36, 34, 9, ['#ffd23f', '#ff8fb8', '#8fd3ff', '#b9f0c8'])
      + `<g opacity=".55"><rect x="22" y="70" width="64" height="84" rx="8" fill="#bfe3ff" stroke="#8cc4f0" stroke-width="3"/><path d="M54 70V154M22 112H86" stroke="#8cc4f0" stroke-width="3"/><circle cx="70" cy="96" r="9" fill="#fff6c2"/></g>`,
    suelo: `<ellipse cx="160" cy="296" rx="150" ry="24" fill="#ff9fba"/><ellipse cx="160" cy="296" rx="124" ry="18" fill="#ffd0de"/><ellipse cx="160" cy="296" rx="96" ry="13" fill="#ff9fba" opacity=".55"/>`
      + almohada(46, 258, 70, 58, -12, '#ffe27a', '#d9a920') + almohada(84, 282, 62, 50, 9, '#ff8fb8', '#d94c8a')
      + almohada(276, 256, 70, 58, 13, '#8fd3ff', '#3b9bd1') + almohada(240, 284, 60, 48, -8, '#c9b6ff', '#8b6ed1'),
    frente: almohada(34, 312, 58, 40, 14, '#b9f0c8', '#4caf78', false) + almohada(292, 314, 54, 38, -12, '#ffd0de', '#e56a9a', false)
  },
  fuerte: {
    fondo: ['#cdb8ff', '#fdeaff'],
    atras: `<path d="M-6 306L160 38L326 306Z" fill="#ff9fd0" stroke="#d9609f" stroke-width="3" stroke-linejoin="round"/>`
      + `<path d="M160 38L98 306M160 38L222 306M160 38L40 306M160 38L280 306" stroke="#ffc2e2" stroke-width="10" opacity=".55"/>`
      + `<path d="M64 306L160 100L256 306Z" fill="#fff2d6"/><path d="M64 306L160 100L256 306" fill="none" stroke="#d9609f" stroke-width="3" stroke-linejoin="round"/>`
      + `<g fill="#fff" opacity=".8"><circle cx="86" cy="226" r="5"/><circle cx="52" cy="276" r="5"/><circle cx="126" cy="170" r="4"/><circle cx="234" cy="226" r="5"/><circle cx="268" cy="276" r="5"/><circle cx="194" cy="170" r="4"/></g>`
      + `<path d="M160 38V10" stroke="#8a6d5a" stroke-width="2.4"/><path d="M160 10L188 19L160 28Z" fill="#ffd23f" stroke="#d9a920" stroke-width="1.6" stroke-linejoin="round"/>`
      + luces(64, 8, 0, []) + `<g>${[0, 1, 2, 3, 4, 5, 6].map(i => `<circle class="tw" cx="${(160 - 60 + i * 20).toFixed(0)}" cy="${(112 + Math.abs(i - 3) * 6 + 18).toFixed(0)}" r="3.6" fill="${['#ffd23f', '#ff8fb8', '#8fd3ff'][i % 3]}" style="animation-delay:-${(i * 0.4).toFixed(1)}s"/>`).join('')}</g>`,
    suelo: `<ellipse cx="160" cy="298" rx="104" ry="17" fill="#ffe3a8" stroke="#e0b24a" stroke-width="2.4"/><path d="M80 298H240M160 283V313" stroke="#e0b24a" stroke-width="1.6" opacity=".5"/>`
      + almohada(40, 270, 66, 54, -10, '#8fd3ff', '#3b9bd1') + almohada(284, 270, 66, 54, 10, '#ffe27a', '#d9a920'),
    frente: almohada(34, 314, 58, 40, 12, '#ffd0de', '#e56a9a', false) + almohada(290, 314, 56, 38, -10, '#b9f0c8', '#4caf78', false)
  },
  nube: {
    fondo: ['#8fd3ff', '#eaf8ff'],
    atras: `<g fill="#fff" opacity=".9"><path class="tw" d="M44 40l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/><path class="tw" d="M270 70l2.4 6 6 2.4-6 2.4-2.4 6-2.4-6-6-2.4 6-2.4z" style="animation-delay:-.7s"/><path class="tw" d="M150 28l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" style="animation-delay:-1.3s"/></g>`
      + `<g transform="translate(262 48)"><circle r="17" fill="#fff6cf"/><circle cx="7" cy="-4" r="15" fill="#8fd3ff"/></g>`
      + `<g class="fl">${nubeAlmohada(58, 118, 0.9)}</g><g class="fl" style="animation-delay:-1.6s">${nubeAlmohada(262, 156, 0.8)}</g><g class="fl" style="animation-delay:-3s">${nubeAlmohada(150, 70, 0.6)}</g>`,
    suelo: `<g>${nubeAlmohada(70, 292, 1.25)}${nubeAlmohada(250, 292, 1.25)}${nubeAlmohada(160, 304, 1.5)}</g>`,
    frente: `<g class="fl" style="animation-delay:-2s">${nubeAlmohada(36, 322, 0.75)}</g><g class="fl" style="animation-delay:-.8s">${nubeAlmohada(290, 324, 0.7)}</g>`
  }
}

export const CSS_AMBIENTE = `.tw{animation:tw 2.4s ease-in-out infinite}@keyframes tw{50%{opacity:.25}}
.fl{animation:fl 5s ease-in-out infinite}@keyframes fl{50%{transform:translateY(-6px)}}`

// ───────────────────────── Animación de nacimiento ─────────────────────────
const D = 14.5 // línea de tiempo base (los tiempos de abajo están escritos en esta escala)
const S = 1.7 // cuánto se alarga: la animación real dura D * S segundos
const DUR = D * S
type Paso = [number, string, string?]
const kf = (nombre: string, pasos: Paso[]) =>
  `@keyframes ${nombre}{${(pasos[pasos.length - 1][0] < D ? [...pasos, [D, pasos[pasos.length - 1][1]] as Paso] : pasos).map(([t, css, ease]) => `${(t / D * 100).toFixed(3)}%{${css};${ease ? `animation-timing-function:${ease};` : ''}}`).join('')}}`

const ZIG = [[84, -84], [66, -70], [50, -92], [34, -70], [18, -92], [2, -72], [-14, -92], [-30, -70], [-46, -92], [-62, -70], [-84, -86]]
const poli = (pts: number[][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('')
const HUEVO = 'M0 -170C46 -170 76 -96 76 -52C76 -8 44 0 0 0S-76 -8 -76 -52C-76 -96 -46 -170 0 -170Z'
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/** Página con la animación del huevito: se abre, sale con miedo, brinca y conoce el mundo. */
export function htmlNacimiento({ especie, nombre }: { especie: string; nombre: string }): string {
  const K = 1.2
  const cria = (animo: string, uid: string) => svgMascota({ especie, etapa: 'cria', animo, genero: 'neutro', equipo: {}, uid, x: 0, y: 0, k: K })
  const A = ACENTOS.neutro

  const chips = [
    { x: 36, y: -118, dx: 62, dy: -70, giro: 220, t: 2.9 }, { x: -50, y: -104, dx: -64, dy: -56, giro: -200, t: 3.15 },
    { x: 8, y: -156, dx: 24, dy: -92, giro: 160, t: 3.7 }, { x: -30, y: -90, dx: -46, dy: -80, giro: -240, t: 3.95 },
    { x: 58, y: -92, dx: 70, dy: -50, giro: 180, t: 4.15 }, { x: -6, y: -84, dx: 10, dy: -78, giro: -150, t: 4.25 }
  ]
  const chipCss = chips.map((c, i) => kf(`chip${i}`, [
    [0, 'opacity:0;transform:translate(0,0) rotate(0)'], [c.t, 'opacity:0;transform:translate(0,0) rotate(0)'],
    [c.t + 0.05, 'opacity:1;transform:translate(0,0) rotate(0)', 'cubic-bezier(.2,.8,.4,1)'],
    [c.t + 0.5, `opacity:1;transform:translate(${c.dx}px,${c.dy}px) rotate(${c.giro}deg)`, 'ease-in'],
    [c.t + 1.1, `opacity:0;transform:translate(${c.dx * 1.2}px,${c.dy + 90}px) rotate(${c.giro * 1.5}deg)`], [D, 'opacity:0']
  ])).join('')
  const chipSvg = chips.map((c, i) => `<g transform="translate(${c.x} ${c.y})"><path class="a" style="animation-name:chip${i}" d="M-6 4L0 -7L7 3L1 6Z" fill="#fffaf0" stroke="#7b4a6b" stroke-width="2" stroke-linejoin="round"/></g>`).join('')

  const crest = (id: string, desde: number, pts: number[][]) =>
    `<path class="a" pathLength="100" style="animation-name:${id}" d="${poli(pts)}" fill="none" stroke="#fff3a0" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="100" stroke-dashoffset="100"/>`
    + `<path class="a" pathLength="100" style="animation-name:${id}" d="${poli(pts)}" fill="none" stroke="#7b4a6b" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="100" stroke-dashoffset="100"/>`
  const crackCss = [['k1', 2.8], ['k2', 3.6], ['k3', 4.05]].map(([id, t]) => kf(id as string, [[0, 'stroke-dashoffset:100'], [t as number, 'stroke-dashoffset:100'], [(t as number) + 0.35, 'stroke-dashoffset:0'], [D, 'stroke-dashoffset:0']])).join('')

  // estrellitas / chispas que flotan alrededor
  const chispa = (x: number, y: number, s: number, t: number, color = '#fff') =>
    `<g transform="translate(${x} ${y})"><g class="chispa" style="animation-delay:${t}s"><path d="M0 ${-8 * s}L${2 * s} ${-2 * s}L${8 * s} 0L${2 * s} ${2 * s}L0 ${8 * s}L${-2 * s} ${2 * s}L${-8 * s} 0L${-2 * s} ${-2 * s}Z" fill="${color}"/></g></g>`
  const chispas = [[40, 120, 1, 0.2], [282, 150, 1.2, 0.7], [62, 220, 0.8, 1.1], [262, 250, 1, 1.6], [100, 80, 0.9, 1.9], [226, 96, 0.8, 0.4]]
    .map(([x, y, s, t]) => chispa(x, y, s, t, '#fff7c2')).join('')

  const confeti = Array.from({ length: 22 }, (_, i) => {
    const cols = ['#ff8fb8', '#ffd23f', '#7dd3fc', '#b9a7ff', '#8be3a8', '#ff7b7b']
    const x = 8 + ((i * 53) % 304), d = 10.6 + ((i * 0.23) % 1.8), dur = 3.4 + (i % 5) * 0.5
    return `<rect class="cf" x="${x}" y="-12" width="${6 + (i % 3) * 2}" height="${9 + (i % 2) * 3}" rx="1.5" fill="${cols[i % cols.length]}" style="animation-delay:${(d * S).toFixed(2)}s;animation-duration:${dur}s;--g:${(i % 2 ? 1 : -1) * (40 + (i * 7) % 80)}deg;--m:${(i % 3 - 1) * 24}px"/>`
  }).join('')

  const flor = (x: number, y: number, c: string, t: number, k = 1) =>
    `<g transform="translate(${x} ${y}) scale(${k})"><g class="brota" style="animation-delay:${(t * S).toFixed(2)}s"><path d="M0 0V-18" stroke="#3f9a45" stroke-width="3" stroke-linecap="round"/><path d="M0 -8Q-9 -10 -10 -16Q-2 -16 0 -8Z" fill="#59b95f"/>`
    + `<g transform="translate(0 -22)">${[0, 72, 144, 216, 288].map(a => `<ellipse cy="-6.5" rx="4.4" ry="6.2" fill="${c}" transform="rotate(${a})"/>`).join('')}<circle r="4" fill="#ffd23f"/></g></g></g>`
  const flores = flor(30, 352, '#ff8fb8', 10.1) + flor(64, 368, '#fff', 10.4, 0.85) + flor(262, 356, '#b9a7ff', 10.25) + flor(296, 372, '#ffb35c', 10.6, 0.9) + flor(44, 330, '#7dd3fc', 10.8, 0.7) + flor(284, 332, '#ff8fb8', 10.95, 0.7)

  const mariposa = (id: string, color: string, t: number, y: number, dir: number) =>
    `<g class="a mar" style="animation-name:${id}"><g class="ala"><ellipse cx="-5" cy="-2" rx="6" ry="8" fill="${color}" transform="rotate(-20 -5 -2)"/><ellipse cx="5" cy="-2" rx="6" ry="8" fill="${color}" transform="rotate(20 5 -2)"/><ellipse cx="-3.6" cy="5" rx="4" ry="5" fill="#fff" opacity=".8"/><ellipse cx="3.6" cy="5" rx="4" ry="5" fill="#fff" opacity=".8"/></g><rect x="-1" y="-6" width="2" height="14" rx="1" fill="#4a2b45"/></g>`
  const marCss = kf('mar1', [[0, 'opacity:0;transform:translate(-30px,250px)'], [10.8, 'opacity:0;transform:translate(-30px,250px)'], [11.1, 'opacity:1;transform:translate(-10px,236px)'], [12.5, 'opacity:1;transform:translate(150px,170px)'], [14.5, 'opacity:1;transform:translate(300px,120px)']])
    + kf('mar2', [[0, 'opacity:0;transform:translate(350px,300px)'], [11.3, 'opacity:0;transform:translate(350px,300px)'], [11.6, 'opacity:1;transform:translate(330px,286px)'], [13, 'opacity:1;transform:translate(190px,210px)'], [14.5, 'opacity:1;transform:translate(10px,170px)']])

  // Línea de tiempo (segundos): 0–1 aparece, 2.4–4.4 se agrieta, 4.4 revienta, 5–7 se asoma con miedo,
  // 7.3 junta valor, 8.1 brinca, 9.1 aterriza, 9.5+ ve el mundo.
  const css = `
*{box-sizing:border-box;margin:0}
body{font-family:ui-rounded,"Nunito",system-ui,sans-serif;color:#4a2b45;background:#2b2250;overflow-x:hidden}
.app{position:relative;max-width:520px;margin:auto;height:max(100vh,min(185vw,980px));overflow:hidden;background:#2b2250}
svg{position:absolute;inset:0;display:block;width:100%;height:100%}
.a{animation-duration:${DUR}s;animation-fill-mode:both;animation-iteration-count:1;animation-timing-function:ease}
${kf('cieloNoche', [[0, 'opacity:1'], [8.2, 'opacity:1'], [11, 'opacity:0']])}
${kf('estrellas', [[0, 'opacity:1'], [8.4, 'opacity:1'], [10, 'opacity:0']])}
${kf('sol', [[0, 'transform:translateY(150px)'], [8.2, 'transform:translateY(150px)'], [11.6, 'transform:translateY(-92px)', 'cubic-bezier(.2,.7,.3,1)']])}
${kf('rayos', [[0, 'opacity:0'], [9.4, 'opacity:0'], [11.6, 'opacity:.9']])}
${kf('colinas', [[0, 'filter:brightness(.55) saturate(.8)'], [8.2, 'filter:brightness(.62) saturate(.85)'], [11.4, 'filter:none']])}
${kf('brillo', [[0, 'opacity:0;transform:scale(.4)'], [0.4, 'opacity:.7;transform:scale(1)'], [2.4, 'opacity:.55;transform:scale(1.05)'], [4.3, 'opacity:1;transform:scale(1.5)'], [4.6, 'opacity:.9;transform:scale(2.1)'], [6.2, 'opacity:.35;transform:scale(1.3)'], [9.1, 'opacity:.3;transform:scale(1.2)'], [11, 'opacity:0;transform:scale(1.4)']])}
${kf('entra', [[0, 'opacity:0;transform:translateY(40px) scale(.3,.3)'], [0.5, 'opacity:1;transform:translateY(-14px) scale(1.08,.94)', 'ease-out'], [0.85, 'transform:translateY(0) scale(.96,1.05)'], [1.15, 'transform:translateY(0) scale(1,1)'], [D, 'transform:translateY(0) scale(1,1);opacity:1']])}
${kf('mece', [
    [0, 'transform:rotate(0)'], [1.2, 'transform:rotate(0)'], [1.7, 'transform:rotate(-2.2deg)'], [2.2, 'transform:rotate(2.2deg)'], [2.5, 'transform:rotate(0)'],
    [2.6, 'transform:rotate(-7deg)'], [2.8, 'transform:rotate(7deg)'], [3.0, 'transform:rotate(-8deg)'], [3.2, 'transform:rotate(6deg)'], [3.4, 'transform:rotate(0)'],
    [3.55, 'transform:rotate(-10deg)'], [3.75, 'transform:rotate(10deg)'], [3.95, 'transform:rotate(-12deg)'], [4.15, 'transform:rotate(12deg)'], [4.35, 'transform:rotate(-4deg) scale(1.06,.96)'], [4.45, 'transform:rotate(0) scale(.97,1.05)'], [4.7, 'transform:rotate(0) scale(1,1)'], [D, 'transform:rotate(0) scale(1,1)']])}
${kf('respira', [[0, 'transform:scale(1,1)'], [1, 'transform:scale(1,1)'], [1.6, 'transform:scale(1.025,.985)'], [2.2, 'transform:scale(1,1)'], [D, 'transform:scale(1,1)']])}
${kf('ojosA', [[0, 'opacity:1'], [2.45, 'opacity:1'], [2.5, 'opacity:0'], [D, 'opacity:0']])}
${kf('ojosB', [[0, 'opacity:0'], [2.45, 'opacity:0'], [2.5, 'opacity:1'], [4.38, 'opacity:1'], [4.42, 'opacity:0'], [D, 'opacity:0']])}
${kf('cara', [[0, 'opacity:1'], [4.4, 'opacity:1'], [4.5, 'opacity:0'], [D, 'opacity:0']])}
${kf('zig', [[0, 'opacity:0'], [4.38, 'opacity:0'], [4.4, 'opacity:1'], [D, 'opacity:1']])}
${kf('cracksOff', [[0, 'opacity:1'], [4.4, 'opacity:1'], [4.6, 'opacity:0'], [D, 'opacity:0']])}
${kf('flash', [[0, 'opacity:0'], [4.32, 'opacity:0'], [4.42, 'opacity:.95'], [4.9, 'opacity:0'], [D, 'opacity:0']])}
${kf('estalla', [[0, 'opacity:0;transform:scale(.2) rotate(0)'], [4.35, 'opacity:0;transform:scale(.2) rotate(0)'], [4.5, 'opacity:1;transform:scale(1.2) rotate(15deg)'], [5.6, 'opacity:0;transform:scale(2.2) rotate(40deg)'], [D, 'opacity:0']])}
${kf('tapa', [[0, 'transform:translate(0,0) rotate(0);opacity:1'], [4.4, 'transform:translate(0,0) rotate(0);opacity:1', 'cubic-bezier(.15,.8,.3,1)'], [4.95, 'transform:translate(36px,-120px) rotate(22deg);opacity:1', 'ease-in'], [5.75, 'transform:translate(78px,-8px) rotate(80deg);opacity:1', 'ease-out'], [6.05, 'transform:translate(88px,-22px) rotate(92deg);opacity:1', 'ease-in'], [6.45, 'transform:translate(94px,-4px) rotate(104deg);opacity:1'], [7.4, 'transform:translate(94px,-4px) rotate(104deg);opacity:1'], [8.2, 'transform:translate(94px,-4px) rotate(104deg);opacity:0'], [D, 'opacity:0']])}
${kf('cuenco', [[0, 'opacity:0;transform:translate(0,0) scale(1)'], [4.4, 'opacity:0;transform:translate(0,0) scale(1)'], [4.45, 'opacity:1;transform:translate(0,0) scale(1)'], [9.0, 'opacity:1;transform:translate(0,0) scale(1)'], [9.6, 'opacity:1;transform:translate(0,0) scale(1)'], [10.5, 'opacity:0;transform:translate(0,0) scale(.2)']])}
${kf('c1', [
    [0, 'opacity:0;transform:translate(0,78px)'], [4.7, 'opacity:0;transform:translate(0,78px)'], [4.72, 'opacity:1;transform:translate(0,78px)', 'ease-out'],
    [5.3, 'opacity:1;transform:translate(0,32px)'], [5.5, 'transform:translate(-2px,30px)'], [5.6, 'transform:translate(2px,32px)'], [5.7, 'transform:translate(-2px,31px)', 'ease-in-out'],
    [6.0, 'transform:translate(0,-14px)'], [6.3, 'transform:translate(-9px,-14px) rotate(-5deg)'], [6.6, 'transform:translate(9px,-14px) rotate(5deg)'], [6.8, 'transform:translate(0,-14px) rotate(0)', 'ease-in'],
    [7.0, 'opacity:1;transform:translate(0,58px)'], [7.2, 'opacity:0;transform:translate(0,58px)'], [D, 'opacity:0']])}
${kf('tiembla', [[0, 'transform:translateX(0)'], [10, 'transform:translateX(-1.6px)'], [20, 'transform:translateX(1.6px)'], [30, 'transform:translateX(-1.2px)'], [40, 'transform:translateX(1.2px)'], [50, 'transform:translateX(0)'], [100, 'transform:translateX(0)']].map(([t, c]) => [(t as number) / 100 * D, c as string]) as Paso[])}
${kf('c2', [
    [0, 'opacity:0;transform:translate(0,58px) scale(1,1)'], [7.1, 'opacity:0;transform:translate(0,58px) scale(1,1)'], [7.2, 'opacity:1;transform:translate(0,58px) scale(1,1)', 'ease-out'],
    [7.65, 'transform:translate(0,-24px) scale(.96,1.06)', 'ease-in-out'], [7.9, 'transform:translate(0,-18px) scale(1,1)'], [8.05, 'transform:translate(0,-6px) scale(1.1,.86)', 'ease-in'],
    [8.12, 'opacity:1;transform:translate(0,-6px) scale(1.1,.86)'], [8.14, 'opacity:0'], [D, 'opacity:0']])}
${kf('c2b', [
    [0, 'opacity:0;transform:translate(0,-6px) scale(1.1,.86)'], [8.1, 'opacity:0;transform:translate(0,-6px) scale(1.1,.86)'], [8.14, 'opacity:1;transform:translate(0,-6px) scale(1.1,.86)', 'cubic-bezier(.2,.9,.3,1)'],
    [8.6, 'transform:translate(0,-150px) scale(.92,1.1) rotate(-6deg)', 'cubic-bezier(.5,0,.9,.5)'], [9.12, 'transform:translate(6px,30px) scale(.96,1.04) rotate(0)'], [9.16, 'opacity:1;transform:translate(6px,30px) scale(1.14,.86)'], [9.2, 'opacity:0'], [D, 'opacity:0']])}
${kf('c3', [
    [0, 'opacity:0;transform:translate(6px,30px) scale(1.14,.86)'], [9.15, 'opacity:0;transform:translate(6px,30px) scale(1.14,.86)'], [9.18, 'opacity:1;transform:translate(6px,30px) scale(1.14,.86)', 'ease-out'],
    [9.45, 'transform:translate(0,28px) scale(.97,1.04)'], [9.7, 'transform:translate(0,30px) scale(1,1)'], [D, 'transform:translate(0,30px) scale(1,1)']])}
${kf('mira', [
    [0, 'transform:translate(0,0) rotate(0)'], [9.9, 'transform:translate(0,0) rotate(0)', 'ease-in-out'], [10.3, 'transform:translate(-12px,-2px) rotate(-7deg)'], [10.9, 'transform:translate(-12px,-2px) rotate(-7deg)', 'ease-in-out'],
    [11.4, 'transform:translate(12px,-2px) rotate(7deg)'], [11.9, 'transform:translate(12px,-2px) rotate(7deg)', 'ease-in-out'], [12.3, 'transform:translate(0,0) rotate(0)'], [D, 'transform:translate(0,0) rotate(0)']])}
${kf('saltito', [[0, 'transform:translateY(0)'], [12.4, 'transform:translateY(0)'], [12.65, 'transform:translateY(-18px)', 'ease-out'], [12.95, 'transform:translateY(0)', 'ease-in'], [13.1, 'transform:translateY(0) scale(1.05,.95)'], [13.3, 'transform:translateY(0) scale(1,1)'], [13.55, 'transform:translateY(-14px)', 'ease-out'], [13.85, 'transform:translateY(0)'], [D, 'transform:translateY(0)']])}
${kf('frente', [[0, 'transform:translate(0,0) rotate(0);opacity:1'], [9.0, 'transform:translate(0,0) rotate(0);opacity:1'], [9.2, 'transform:translate(-3px,0) rotate(-4deg)'], [9.4, 'transform:translate(3px,0) rotate(3deg)'], [9.6, 'transform:translate(0,0) rotate(0) scale(1,1);opacity:1'], [10.5, 'transform:translate(0,0) scale(.2);opacity:0'], [D, 'transform:translate(0,0) scale(.2);opacity:0']])}
${kf('polvo', [[0, 'opacity:0;transform:scale(.3)'], [9.12, 'opacity:0;transform:scale(.3)'], [9.2, 'opacity:.85;transform:scale(.6)'], [9.9, 'opacity:0;transform:scale(1.7)'], [D, 'opacity:0']])}
${kf('signo', [[0, 'opacity:0;transform:scale(0)'], [7.45, 'opacity:0;transform:scale(0)'], [7.65, 'opacity:1;transform:scale(1.25)', 'ease-out'], [7.85, 'opacity:1;transform:scale(1)'], [8.2, 'opacity:0;transform:scale(1)'], [D, 'opacity:0']])}
${kf('sombra', [[0, 'opacity:.18'], [8.1, 'opacity:.18'], [8.6, 'opacity:.07'], [9.1, 'opacity:.2'], [D, 'opacity:.2']])}
${kf('titulo', [[0, 'opacity:0;transform:translateY(24px) scale(.6)'], [10.5, 'opacity:0;transform:translateY(24px) scale(.6)'], [10.95, 'opacity:1;transform:translateY(-6px) scale(1.06)', 'ease-out'], [11.25, 'opacity:1;transform:translateY(0) scale(1)'], [D, 'opacity:1;transform:translateY(0) scale(1)']])}
${kf('boton', [[0, 'opacity:0;pointer-events:none'], [13, 'opacity:0;pointer-events:none'], [13.6, 'opacity:1;pointer-events:auto'], [D, 'opacity:1;pointer-events:auto']])}
${kf('rec', [[0, 'opacity:1'], [0.01, 'opacity:1'], [D, 'opacity:1']])}
${chipCss}${crackCss}${marCss}
.rock{animation-name:mece}.resp{animation-name:respira;animation-iteration-count:1}
.chispa{animation:chisp 2.6s ease-in-out infinite;transform:scale(.2);opacity:0}
@keyframes chisp{0%,100%{transform:scale(.2);opacity:0}50%{transform:scale(1);opacity:1}}
.brota{animation:brota .7s cubic-bezier(.2,1.6,.4,1) both;transform:scale(0)}
@keyframes brota{from{transform:scale(0)}to{transform:scale(1)}}
.cf{animation:cae linear infinite;animation-fill-mode:both;opacity:0}
@keyframes cae{0%{opacity:0;transform:translate(0,0) rotate(0)}6%{opacity:1}100%{opacity:1;transform:translate(var(--m),420px) rotate(var(--g))}}
.mar .ala{animation:aletea .22s ease-in-out infinite alternate;transform-origin:0 0}
@keyframes aletea{from{transform:scaleX(1)}to{transform:scaleX(.35)}}
.nubes{animation:nubes 40s linear infinite}@keyframes nubes{from{transform:translateX(-30px)}to{transform:translateX(40px)}}
.titulo{position:absolute;left:0;right:0;bottom:3.5%;text-align:center;pointer-events:none}
.titulo .caja{display:inline-block;background:#fff;border:3px solid #7b4a6b;border-radius:22px;padding:8px 18px 10px;box-shadow:0 5px 0 #7b4a6b;animation:titulo ${DUR}s both}
.titulo h1{font-size:23px;line-height:1.15}.titulo p{font-size:12.5px;font-weight:800;margin-top:3px;color:#7a5a76}
.rep{position:absolute;right:12px;top:12px;border:3px solid #7b4a6b;background:#fff;color:#4a2b45;border-radius:20px;padding:5px 13px;font:800 13px ui-rounded,system-ui,sans-serif;box-shadow:0 3px 0 #7b4a6b;animation:boton ${DUR}s both;cursor:pointer}
.sudor{animation:gota 1.1s ease-in infinite}@keyframes gota{0%{transform:translateY(-3px);opacity:0}25%{opacity:1}100%{transform:translateY(9px);opacity:0}}
`

  const huevoFull = `<path d="${HUEVO}" fill="url(#hg)" stroke="#7b4a6b" stroke-width="4.5" stroke-linejoin="round"/>`
    + `<g fill="${A.tinte}"><circle cx="-34" cy="-112" r="12"/><circle cx="30" cy="-96" r="8.5"/><circle cx="12" cy="-142" r="6"/><circle cx="-44" cy="-52" r="7"/><circle cx="46" cy="-42" r="9.5"/></g>`
    + `<path d="M52 -140C70 -112 76 -80 70 -50C62 -78 52 -104 38 -126Z" fill="#f2dcc2" opacity=".55"/>`

  const sol = `<g class="a" style="animation-name:sol"><g transform="translate(160 292)"><g class="a" style="animation-name:rayos"><g class="girar">${Array.from({ length: 12 }, (_, i) => `<path d="M-9 -52L0 -130L9 -52Z" fill="#fff3a8" opacity=".55" transform="rotate(${i * 30})"/>`).join('')}</g></g><circle r="46" fill="#ffe27a"/><circle r="60" fill="#ffe27a" opacity=".28"/></g></g>`

  const svg = `<svg viewBox="0 -60 320 560" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Nacimiento de la rachita">
<defs>
 <linearGradient id="dia" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd3ff"/><stop offset=".7" stop-color="#d9f3ff"/><stop offset="1" stop-color="#fff3dc"/></linearGradient>
 <linearGradient id="noche" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2250"/><stop offset=".55" stop-color="#7a5aa6"/><stop offset="1" stop-color="#ffb3c6"/></linearGradient>
 <radialGradient id="hg" cx=".42" cy=".35" r=".8"><stop offset="0" stop-color="#fffefa"/><stop offset="1" stop-color="#fff0d9"/></radialGradient>
 <radialGradient id="aura"><stop offset="0" stop-color="#fff8c4" stop-opacity="1"/><stop offset=".6" stop-color="#ffe9a0" stop-opacity=".45"/><stop offset="1" stop-color="#ffe9a0" stop-opacity="0"/></radialGradient>
 <clipPath id="cEgg"><path d="${HUEVO}"/></clipPath>
 <clipPath id="cTop"><path d="M-130 -260H130V-82${ZIG.map(([x, y]) => `L${x} ${y + 2.5}`).join('')}L-130 -82Z"/></clipPath>
 <clipPath id="cBot"><path d="M-130 40H130V-86${ZIG.map(([x, y]) => `L${x} ${y}`).join('')}L-130 -86Z"/></clipPath>
</defs>
<rect y="-60" width="320" height="560" fill="url(#dia)"/>
<g class="a" style="animation-name:cieloNoche"><rect y="-60" width="320" height="560" fill="url(#noche)"/>
 <g class="a" style="animation-name:estrellas" fill="#fff"><circle class="tw" cx="30" cy="40" r="1.8"/><circle class="tw" cx="70" cy="-24" r="1.6" style="animation-delay:-.6s"/><circle class="tw" cx="130" cy="-40" r="1.9"/><circle class="tw" cx="196" cy="-14" r="1.4" style="animation-delay:-1.2s"/><circle class="tw" cx="270" cy="-36" r="1.7" style="animation-delay:-.4s"/><circle class="tw" cx="20" cy="-8" r="1.3"/><circle class="tw" cx="236" cy="12" r="1.5" style="animation-delay:-1.5s"/><circle class="tw" cx="80" cy="90" r="1.3" style="animation-delay:-.5s"/><circle class="tw" cx="140" cy="30" r="1.6" style="animation-delay:-1.1s"/><circle class="tw" cx="210" cy="70" r="1.4" style="animation-delay:-.2s"/><circle class="tw" cx="290" cy="34" r="1.8" style="animation-delay:-1.7s"/><circle class="tw" cx="260" cy="118" r="1.3" style="animation-delay:-.9s"/><circle class="tw" cx="46" cy="150" r="1.3" style="animation-delay:-1.4s"/><circle class="tw" cx="188" cy="126" r="1.2" style="animation-delay:-.3s"/>
  <g transform="translate(250 56)"><circle r="14" fill="#fff6cf"/><circle cx="6" cy="-3" r="12.5" fill="#6b4f9b"/></g></g></g>
${sol}
<g class="nubes" fill="#fff" opacity=".85"><ellipse cx="70" cy="86" rx="34" ry="12"/><ellipse cx="92" cy="78" rx="22" ry="11"/><ellipse cx="236" cy="124" rx="30" ry="10"/><ellipse cx="254" cy="116" rx="19" ry="9"/></g>
<g class="a" style="animation-name:colinas">
 <path d="M0 300Q70 250 150 282T320 268V500H0Z" fill="#a8e6a1"/>
 <path d="M0 330Q80 304 160 318T320 310V500H0Z" fill="#7ed67a"/>
 <path d="M0 330Q80 304 160 318T320 310" fill="none" stroke="#9ff09a" stroke-width="3" opacity=".7"/>
</g>
${flores}
${chispas}
<g transform="translate(160 322)">
 <ellipse class="a" style="animation-name:sombra" cx="0" cy="3" rx="86" ry="10" fill="#1d3b22"/>
 <g transform="translate(0 -92)"><g class="a" style="animation-name:brillo"><circle r="140" fill="url(#aura)"/></g></g>
 <g transform="translate(0 -92)"><g class="a" style="animation-name:estalla">${Array.from({ length: 14 }, (_, i) => `<path d="M-7 -30L0 -150L7 -30Z" fill="#fff6b0" opacity="${i % 2 ? '.55' : '.85'}" transform="rotate(${i * (360 / 14)})"/>`).join('')}</g></g>
 <g class="a" style="animation-name:entra"><g class="a rock" ><g class="a resp" style="animation-name:respira">
  <g class="a" style="animation-name:cuenco"><path d="M-72 -84Q0 -108 72 -84L72 -70Q0 -60 -72 -70Z" fill="#e9cdb8" stroke="#7b4a6b" stroke-width="3" stroke-linejoin="round"/></g>
  <g clip-path="url(#cEgg)"><g class="a" style="animation-name:c1"><g style="animation:tiembla .5s linear infinite ${(5 * S).toFixed(1)}s">${cria('asustado', 'p1')}</g></g>
  <g class="a" style="animation-name:c2">${cria('normal', 'p2')}</g></g>
  <g class="frente-g a" style="animation-name:frente"><g clip-path="url(#cBot)">${huevoFull}</g>
    <g class="a" style="animation-name:zig"><path d="${poli(ZIG)}" fill="none" stroke="#7b4a6b" stroke-width="4" stroke-linejoin="round"/></g></g>
  <g class="a" style="animation-name:tapa"><g clip-path="url(#cTop)">${huevoFull}</g>
    <g class="a" style="animation-name:zig"><path d="${poli(ZIG)}" fill="none" stroke="#7b4a6b" stroke-width="4" stroke-linejoin="round"/></g>
    <g transform="translate(0 -168)"><path d="M0 2C-26 -22 -36 -2 -30 12C-24 22 -6 12 0 2Z" fill="${A.fuerte}" stroke="#7b4a6b" stroke-width="3" stroke-linejoin="round"/><path d="M0 2C26 -22 36 -2 30 12C24 22 6 12 0 2Z" fill="${A.fuerte}" stroke="#7b4a6b" stroke-width="3" stroke-linejoin="round"/><circle cy="2" r="7" fill="#a5e3ff" stroke="#7b4a6b" stroke-width="3"/></g></g>
  <g class="a" style="animation-name:cara"><g class="a" style="animation-name:ojosA"><g fill="#4a2b45"><ellipse cx="-24" cy="-62" rx="8.5" ry="11"/><ellipse cx="24" cy="-62" rx="8.5" ry="11"/></g><g fill="#fff"><circle cx="-21" cy="-67" r="4"/><circle cx="27" cy="-67" r="4"/><circle cx="-27" cy="-57" r="1.8"/><circle cx="21" cy="-57" r="1.8"/></g></g>
   <g class="a" style="animation-name:ojosB" stroke="#4a2b45" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M-33 -70L-18 -62L-33 -54"/><path d="M33 -70L18 -62L33 -54"/></g>
   <g fill="#ff8fb8" opacity=".7"><ellipse cx="-42" cy="-46" rx="11" ry="6"/><ellipse cx="42" cy="-46" rx="11" ry="6"/></g><path d="M-7 -42Q0 -34 7 -42" fill="none" stroke="#4a2b45" stroke-width="3.5" stroke-linecap="round"/></g>
  <g class="a" style="animation-name:cracksOff"><g clip-path="url(#cEgg)">${crest('k1', 2.8, ZIG.slice(0, 4))}${crest('k2', 3.6, ZIG.slice(6))}${crest('k3', 4.05, ZIG.slice(3, 7))}</g></g>
 </g></g></g>
 ${chipSvg}
 <g class="a" style="animation-name:polvo"><circle cx="-44" cy="6" r="13" fill="#fff"/><circle cx="-18" cy="12" r="16" fill="#fff"/><circle cx="22" cy="12" r="16" fill="#fff"/><circle cx="48" cy="6" r="13" fill="#fff"/></g>
 <g class="a" style="animation-name:c2b">${cria('normal', 'p3')}</g>
 <g class="a" style="animation-name:c3"><g class="a" style="animation-name:saltito"><g class="a" style="animation-name:mira">${cria('feliz', 'p4')}</g></g></g>
 <g transform="translate(0 -168)"><g class="a" style="animation-name:signo"><circle r="15" fill="#fff" stroke="#7b4a6b" stroke-width="3"/><path d="M0 -8V2M0 6V7.5" stroke="#e0394f" stroke-width="3.6" stroke-linecap="round"/></g></g>
 <g class="a" style="animation-name:flash"><rect x="-200" y="-500" width="400" height="700" fill="#fff"/></g>
</g>
${mariposa('mar1', '#ff8fb8', 0, 0, 1)}${mariposa('mar2', '#7dd3fc', 0, 0, -1)}
<g>${confeti}</g>
</svg>`

  const tituloHtml = `<div class="titulo"><div class="caja"><h1>¡Nació ${esc(nombre)}! 🐣</h1><p>Ya conoció el mundo 🌈</p></div></div>`
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}${CSS_AMBIENTE}
.girar{animation:gira 30s linear infinite}@keyframes gira{to{transform:rotate(360deg)}}</style></head><body>
<div class="app" id="app">${svg}${tituloHtml}<button class="rep" onclick="var a=document.getElementById('app');a.parentNode.replaceChild(a.cloneNode(true),a)">↻ Otra vez</button></div></body></html>`
}
