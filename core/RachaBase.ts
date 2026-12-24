// Rachita de cuidados: una mascota compartida entre dos personas. Colección propia: rachitas.
import { col } from './database.js'
import { svgMascota, ESPECIES, ETAPAS } from './PetsBase.js'
import { publicarRachita } from './web.js'
import { ACENTOS, AMBIENTES, CSS_AMBIENTE, type Genero } from './RachaArte.js'
export { htmlNacimiento, ACENTOS, type Genero } from './RachaArte.js'

export const CUIDADOS = {
  alimentar: { emoji: '🍓', hecho: 'ya comió' },
  banar: { emoji: '🫧', hecho: 'quedó limpia' },
  jugar: { emoji: '🧶', hecho: 'jugó un montón' },
  mimar: { emoji: '💗', hecho: 'recibió mimos' }
} as const
export type Cuidado = keyof typeof CUIDADOS

/** temporada: solo se compra entre esas fechas (MM-DD, en la zona de la pareja); lo comprado se queda para siempre. */
export interface Cosmetico { nombre: string; emoji: string; precio: number; racha: number; espacio: 'cabeza' | 'cuello' | 'fondo' | 'traje' | 'ambiente'; colores?: [string, string]; temporada?: { desde: string; hasta: string; nombre: string; fin: string } }
export const COSMETICOS: Record<string, Cosmetico> = {
  gorrito: { nombre: 'Gorrito de fiesta', emoji: '🎉', precio: 60, racha: 0, espacio: 'cabeza' },
  collar: { nombre: 'Collar con placa', emoji: '📿', precio: 80, racha: 0, espacio: 'cuello' },
  bufanda: { nombre: 'Bufanda rayada', emoji: '🧣', precio: 150, racha: 7, espacio: 'cuello' },
  corona: { nombre: 'Corona real', emoji: '👑', precio: 500, racha: 30, espacio: 'cabeza' },
  sakura: { nombre: 'Fondo sakura', emoji: '🌸', precio: 120, racha: 3, espacio: 'fondo', colores: ['#ffc4dd', '#fff0f6'] },
  menta: { nombre: 'Fondo menta', emoji: '🍃', precio: 120, racha: 3, espacio: 'fondo', colores: ['#b8f0d8', '#f1fff8'] },
  galaxia: { nombre: 'Fondo galaxia', emoji: '🌌', precio: 300, racha: 14, espacio: 'fondo', colores: ['#2b1f66', '#8a6bd1'] },
  // Ambientes: almohadas que cambian todo el cuarto (baratos, los mimitos cuestan: ~40 al día por persona)
  almohadas: { nombre: 'Rincón de almohadas', emoji: '🛋️', precio: 80, racha: 0, espacio: 'ambiente' },
  fuerte: { nombre: 'Fuerte de almohadas', emoji: '⛺', precio: 140, racha: 7, espacio: 'ambiente' },
  nube: { nombre: 'Cielo de almohadas', emoji: '☁️', precio: 200, racha: 14, espacio: 'ambiente' },
  // Temporada: Navidad (18 al 25 de diciembre)
  santa: { nombre: 'Traje de Santa Claus', emoji: '🎅', precio: 100, racha: 0, espacio: 'traje', temporada: { desde: '12-18', hasta: '12-25', nombre: 'Navidad', fin: '25 dic' } },
  grinch: { nombre: 'Traje del Grinch', emoji: '💚', precio: 100, racha: 0, espacio: 'traje', temporada: { desde: '12-18', hasta: '12-25', nombre: 'Navidad', fin: '25 dic' } },
  renos: { nombre: 'Traje de renito', emoji: '🦌', precio: 100, racha: 0, espacio: 'traje', temporada: { desde: '12-18', hasta: '12-25', nombre: 'Navidad', fin: '25 dic' } }
}

/** Animaciones que se ven al llegar a cierto día de racha (día → id). Las ven los dos integrantes. */
export const ANIMACION_EN: Record<number, string> = { 3: 'nacer' }

export const PREMIO = 10 // mimitos por cada cuidado
export const PRECIO_REVIVIR = 100
const DIAS_PARA_REVIVIR = 2

export interface Rachita {
  _id: string
  miembros: string[]
  nombres: Record<string, string>
  nombre: string
  especie: string
  racha: number
  record: number
  ultimo: string | null // último día en que ambos cuidaron
  hoy: { dia: string; hechos: Record<string, Cuidado[]> }
  mimitos: number
  cosmeticos: string[]
  equipo: Record<string, string>
  nota?: { de: string; texto: string }
  /** Se elige después del nacimiento; sin elegir es neutro (celeste). */
  genero?: Genero
  /** Animaciones que cada integrante todavía no ha visto (se le muestran en su próximo .rachita). */
  pendientes?: Record<string, string[]>
  pregunta?: { dia: string; respuestas: Record<string, string> }
}

// Zona horaria según el prefijo del número de quien pidió la racha (en países con varias, la principal).
const ZONAS_TEL: Record<string, string> = {
  '1809': 'America/Santo_Domingo', '1829': 'America/Santo_Domingo', '1849': 'America/Santo_Domingo',
  '1787': 'America/Puerto_Rico', '1939': 'America/Puerto_Rico', '1': 'America/New_York',
  '34': 'Europe/Madrid', '51': 'America/Lima', '52': 'America/Mexico_City', '53': 'America/Havana',
  '54': 'America/Argentina/Buenos_Aires', '55': 'America/Sao_Paulo', '56': 'America/Santiago', '57': 'America/Bogota',
  '58': 'America/Caracas', '502': 'America/Guatemala', '503': 'America/El_Salvador', '504': 'America/Tegucigalpa',
  '505': 'America/Managua', '506': 'America/Costa_Rica', '507': 'America/Panama', '591': 'America/La_Paz',
  '593': 'America/Guayaquil', '595': 'America/Asuncion', '598': 'America/Montevideo'
}
export function zonaDe(jid: string) {
  const n = jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : ''
  for (const largo of [4, 3, 2, 1]) {
    const z = ZONAS_TEL[n.slice(0, largo)]
    if (z) return z
  }
  return 'America/Bogota'
}

const coleccion = () => col('rachitas')
export const crearIndices = () => coleccion().createIndex({ miembros: 1 }, { unique: true })

/** Día (AAAA-MM-DD) en la zona de quien pidió la racha (miembros[0]). */
export const diaDe = (quien: string, ts = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: zonaDe(quien) }).format(ts)
const distancia = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** viva | revivible (se fallaron 1 o 2 días) | muerta */
export function estado(r: Rachita): 'viva' | 'revivible' | 'muerta' {
  if (!r.ultimo) return 'viva'
  const faltados = distancia(r.ultimo, diaDe(r.miembros[0])) - 1
  return faltados <= 0 ? 'viva' : faltados <= DIAS_PARA_REVIVIR ? 'revivible' : 'muerta'
}

/** ¿Se puede comprar hoy? (fuera de temporada no). */
export function enTemporada(c: Cosmetico, quien: string) {
  if (!c.temporada) return true
  const hoy = diaDe(quien).slice(5)
  return hoy >= c.temporada.desde && hoy <= c.temporada.hasta
}

export const etapa = (racha: number) =>
  racha >= 50 ? { id: 'adulto', nombre: 'Adulto' } : racha >= 14 ? { id: 'joven', nombre: 'Joven' } : racha >= 3 ? { id: 'cria', nombre: 'Cría' } : { id: 'huevo', nombre: 'Huevito' }

export async function buscar(jid: string): Promise<Rachita | null> {
  const r = (await coleccion().findOne({ miembros: jid })) as unknown as Rachita | null
  if (r && r.hoy.dia !== diaDe(r.miembros[0])) r.hoy = { dia: diaDe(r.miembros[0]), hechos: {} }
  return r
}

/** El animalito (con sus accesorios) como SVG suelto, para la burbuja de la app. */
function retrato(r: Rachita): string {
  const vida = estado(r), e = etapa(r.racha), genero: Genero = r.genero || 'neutro'
  const svg = (caja: string, dentro: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${caja}">${dentro}</svg>`
  if (e.id === 'huevo' && vida === 'viva') return svg('76 90 168 196', huevo(ACENTOS[genero]))
  const id = e.id === 'huevo' ? 'cria' : e.id
  const escala = ETAPAS.find(t => t.id === id)?.escala || 1
  return svg('8 14 184 176', svgMascota({
    especie: r.especie, etapa: id, dormido: vida !== 'viva', animo: 'feliz', equipo: r.equipo, genero, uid: 'bb', x: 100, y: 180, k: 1 / escala
  }))
}

export async function guardar(r: Rachita) {
  const res = await coleccion().replaceOne({ _id: r._id as any }, r as any, { upsert: true })
  avisar(r)
  return res
}
/** Avisa a la página (y a la burbuja de la app) de cada integrante; no espera ni rompe nada si falla. */
export function avisar(r: Rachita) {
  const resumen = {
    racha: r.racha, record: r.record, nombre: r.nombre, etapa: etapa(r.racha).nombre, estado: estado(r),
    hoyListo: r.miembros.every(m => (r.hoy.hechos[m] || []).length > 0),
    dibujo: retrato(r),
    usuarios: r.miembros.map(m => r.nombres[m] || 'Alguien').join('  💞  ')
  }
  for (const m of r.miembros) if (m.endsWith('@s.whatsapp.net')) void publicarRachita(m.split('@')[0], resumen)
}
export const borrar = (r: Rachita) => coleccion().deleteOne({ _id: r._id as any })

export function nueva(a: string, b: string, nombres: Record<string, string>): Rachita {
  const especies = Object.keys(ESPECIES)
  return {
    _id: [a, b].sort().join('|'), miembros: [a, b], nombres,
    nombre: 'Mochi', especie: especies[Math.floor(Math.random() * especies.length)],
    racha: 0, record: 0, ultimo: null, hoy: { dia: diaDe(a), hechos: {} },
    mimitos: 0, cosmeticos: [], equipo: {}
  }
}

// Cola por persona: evita que dos cuidados al mismo tiempo se pisen al guardar.
const colas = new Map<string, Promise<unknown>>()
export async function enCola<T>(jid: string, tarea: (r: Rachita | null) => Promise<T>): Promise<T> {
  const clave = (await buscar(jid))?._id || jid
  const turno = (colas.get(clave) || Promise.resolve()).catch(() => {}).then(async () => tarea(await buscar(jid)))
  colas.set(clave, turno)
  return turno
}

export function cuidar(r: Rachita, jid: string, que: Cuidado): { ok: boolean; subio: boolean; animacion?: string } {
  const mios = (r.hoy.hechos[jid] ||= [])
  if (mios.includes(que)) return { ok: false, subio: false }
  mios.push(que)
  r.mimitos += PREMIO
  const hoy = diaDe(r.miembros[0])
  const subio = r.ultimo !== hoy && r.miembros.every(m => r.hoy.hechos[m]?.length)
  if (subio) {
    r.racha++
    r.record = Math.max(r.record, r.racha)
    r.ultimo = hoy
  }
  const animacion = subio ? ANIMACION_EN[r.racha] : undefined
  if (animacion) {
    r.pendientes ||= {}
    for (const m of r.miembros) (r.pendientes[m] ||= []).push(animacion)
  }
  return { ok: true, subio, animacion }
}

/** Marca como vista una animación pendiente de ese integrante. */
export function animacionVista(r: Rachita, jid: string, id: string) {
  const lista = r.pendientes?.[jid]
  if (!lista) return
  const i = lista.indexOf(id)
  if (i >= 0) lista.splice(i, 1)
  if (!lista.length) delete r.pendientes![jid]
}

export function revivir(r: Rachita) {
  r.mimitos -= PRECIO_REVIVIR
  r.ultimo = diaDe(r.miembros[0], Date.now() - 86_400_000)
}

const huevo = (a: (typeof ACENTOS)[Genero]) => `<g class="meneo"><path d="M160 112C205 112 232 180 232 218C232 262 200 280 160 280S88 262 88 218C88 180 115 112 160 112Z" fill="#fffaf0" stroke="#7b4a6b" stroke-width="5"/>
<g fill="${a.tinte}"><circle cx="128" cy="160" r="12"/><circle cx="196" cy="182" r="9"/><circle cx="176" cy="135" r="6"/></g>
<g fill="#4a2b45"><ellipse cx="137" cy="215" rx="10" ry="13"/><ellipse cx="183" cy="215" rx="10" ry="13"/></g>
<g fill="#fff"><circle cx="141" cy="209" r="4.5"/><circle cx="187" cy="209" r="4.5"/><circle cx="134" cy="221" r="2"/><circle cx="180" cy="221" r="2"/></g>
<g fill="#ff8fb8" opacity=".75"><ellipse cx="115" cy="233" rx="13" ry="7"/><ellipse cx="205" cy="233" rx="13" ry="7"/></g>
<path d="M150 232Q155 240 160 232Q165 240 170 232" fill="none" stroke="#4a2b45" stroke-width="3.5" stroke-linecap="round"/>
<path d="M160 113Q135 88 130 106Q132 122 160 113Q188 122 190 106Q185 88 160 113Z" fill="${a.fuerte}" stroke="#7b4a6b" stroke-width="3" stroke-linejoin="round"/><circle cx="160" cy="112" r="7" fill="${a.suave}" stroke="#7b4a6b" stroke-width="3"/></g>`

export function htmlRachita(r: Rachita): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
  const vida = estado(r)
  const e = etapa(r.racha)
  const genero: Genero = r.genero || 'neutro'
  const A = ACENTOS[genero]
  const amb = AMBIENTES[r.equipo.ambiente]
  const [c1, c2] = amb?.fondo || COSMETICOS[r.equipo.fondo]?.colores || A.fondo
  const listos = r.miembros.filter(m => r.hoy.hechos[m]?.length).length
  const esHuevo = e.id === 'huevo' && vida === 'viva'
  const dibujo = esHuevo ? huevo(A) : svgMascota({
    especie: r.especie, etapa: e.id === 'huevo' ? 'cria' : e.id, dormido: vida !== 'viva',
    animo: listos === 2 ? 'feliz' : 'normal', equipo: r.equipo, genero, uid: 'rc', x: 160, y: 274, k: 1.3
  })
  // Meta siguiente: 3 = nace, 14 = joven, 50 = adulto
  const [desde, meta, premio] = r.racha < 3 ? [0, 3, 'para nacer 🐣'] : r.racha < 14 ? [3, 14, 'para ser joven'] : r.racha < 50 ? [14, 50, 'para ser adulto'] : [0, 50, '¡etapa máxima!']
  const barra = Math.min(100, Math.round((r.racha - desde) / (meta - desde) * 100))
  const tarjetas = r.miembros.map(m => {
    const hechos = r.hoy.hechos[m] || []
    const botones = (Object.keys(CUIDADOS) as Cuidado[]).map(k => `<i class="${hechos.includes(k) ? 'si' : ''}">${CUIDADOS[k].emoji}<small>.r${k}</small></i>`).join('')
    return `<div class="p"><div class="n"><b>${esc(r.nombres[m] || 'Alguien')}</b><em class="${hechos.length ? 'ok' : ''}">${hechos.length ? '✔ cumplió' : 'falta hoy'}</em></div><div class="a">${botones}</div></div>`
  }).join('')
  const aviso = vida === 'viva' ? (listos === 2 ? '¡Hoy ya la cuidaron los dos! 💞' : `Faltan ${2 - listos} de 2 por cuidarla hoy`)
    : vida === 'revivible' ? `Se durmió… usen .rrevivir (${PRECIO_REVIVIR} mimitos)` : 'La rachita murió. Usen .rsalir para empezar otra'
  const brillos = [[30, 60], [285, 45], [52, 185], [278, 165], [95, 35], [235, 100]]
    .map(([x, y], i) => `<text class="br" x="${x}" y="${y}" font-size="${14 + (i % 3) * 5}" style="animation-delay:-${i * 0.4}s">${i % 2 ? '💗' : '✨'}</text>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${CSS_AMBIENTE}*{box-sizing:border-box;margin:0}
body{font-family:ui-rounded,"Nunito",system-ui,sans-serif;color:#4a2b45;background:linear-gradient(180deg,${c1},${c2} 55%,#fff1e6)}
.app{max-width:420px;margin:auto;min-height:max(100vh,min(185vw,760px));padding:14px;display:flex;flex-direction:column;gap:10px}
.top{display:flex;justify-content:space-between}.pill{background:#fff;border:3px solid #7b4a6b;border-radius:30px;padding:6px 14px;font-weight:900;box-shadow:0 4px 0 #7b4a6b}
.escena{flex:1;display:flex;align-items:center;min-height:250px}svg{width:100%;overflow:visible}
.meneo{transform-origin:160px 280px;animation:m 2.4s ease-in-out infinite}@keyframes m{0%,70%,100%{transform:rotate(0)}76%{transform:rotate(-7deg)}84%{transform:rotate(7deg)}92%{transform:rotate(-3deg)}}
.br{animation:b 2.4s ease-in-out infinite}@keyframes b{50%{transform:translateY(-9px);opacity:.45}}
.caja{background:#fff;border:3px solid #7b4a6b;border-radius:22px;padding:10px 14px;box-shadow:0 5px 0 #7b4a6b}
h1{text-align:center;font-size:24px}.meta{display:flex;justify-content:space-between;font-size:12px;font-weight:800;margin-top:6px}
.bar{height:14px;background:#f4e3ef;border-radius:9px;overflow:hidden;margin-top:4px}.bar u{display:block;height:100%;width:${barra}%;background:linear-gradient(90deg,${A.barra[0]},${A.barra[1]})}
.n{display:flex;justify-content:space-between;align-items:center;gap:8px}em{font-style:normal;font-size:11px;font-weight:800;background:${A.suave};border-radius:9px;padding:3px 8px;white-space:nowrap}em.ok{background:#d5f5df}
.a{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px}i{font-style:normal;text-align:center;font-size:22px;background:#f7eef8;border-radius:12px;padding:5px 0;filter:grayscale(1);opacity:.6}
i.si{filter:none;opacity:1;background:${A.suave}}small{display:block;font-size:9px;font-weight:800}
.av{text-align:center;font-weight:900;font-size:14px;padding:4px}</style></head><body><div class="app">
<div class="top"><span class="pill">${vida === 'viva' ? '🔥' : '💤'} ${r.racha}</span><span class="pill">✨ ${r.mimitos}</span></div>
<div class="escena"><svg viewBox="0 0 320 320">${brillos}${amb?.atras || ''}
<g fill="#fff"><ellipse cx="160" cy="288" rx="128" ry="24"/><circle cx="62" cy="282" r="26"/><circle cx="108" cy="294" r="28"/><circle cx="214" cy="294" r="28"/><circle cx="260" cy="282" r="26"/></g>
${amb?.suelo || ''}<ellipse cx="160" cy="278" rx="72" ry="10" fill="#d9c4ee"/>${dibujo}${amb?.frente || ''}</svg></div>
<div class="caja"><h1>${esc(r.nombre)}</h1><div class="meta"><span>${e.nombre} · Récord ${r.record}</span><span>${r.racha >= 50 ? premio : `${r.racha}/${meta} ${premio}`}</span></div><div class="bar"><u></u></div></div>
${tarjetas}${r.nota ? `<div class="caja">💌 <b>${esc(r.nombres[r.nota.de] || '')}:</b> ${esc(r.nota.texto)}</div>` : ''}<div class="av">${aviso}</div></div></body></html>`
}

export const PREGUNTAS = [
  '¿Cuál es tu recuerdo favorito con la otra persona?', '¿Qué comida compartirían hoy?', '¿A qué lugar irían juntos?',
  '¿Qué canción te recuerda a la otra persona?', '¿Qué es lo que más te hace reír de la otra persona?',
  '¿Qué plan harían un domingo?', '¿Qué apodo le pondrías?', '¿Qué superpoder crees que tendría?',
  '¿Qué fue lo primero que pensaste al conocerle?', '¿Qué quieres que hagan juntos este año?'
]
export const preguntaDe = (dia: string) => PREGUNTAS[Math.floor(Date.parse(dia) / 86_400_000) % PREGUNTAS.length]

export const LOGROS = [[1, '🌱 Primer día'], [3, '🐣 Nacimiento'], [7, '⭐ Una semana'], [14, '🎀 Ya es joven'], [30, '👑 Un mes'], [50, '🏆 Adulto'], [100, '💎 Cien días']] as const

export const mejores = async () => (await coleccion().find({ record: { $gt: 0 } }).sort({ record: -1 }).limit(10).toArray()) as unknown as Rachita[]
