// Rachita de cuidados: una mascota compartida entre dos personas. Colección propia: rachitas.
import { col } from './database.js'
import { svgMascota, ESPECIES } from './PetsBase.js'

export const CUIDADOS = {
  alimentar: { emoji: '🍓', hecho: 'ya comió' },
  banar: { emoji: '🫧', hecho: 'quedó limpia' },
  jugar: { emoji: '🧶', hecho: 'jugó un montón' },
  mimar: { emoji: '💗', hecho: 'recibió mimos' }
} as const
export type Cuidado = keyof typeof CUIDADOS

export interface Cosmetico { nombre: string; emoji: string; precio: number; racha: number; espacio: 'cabeza' | 'cuello' | 'fondo'; colores?: [string, string] }
export const COSMETICOS: Record<string, Cosmetico> = {
  gorrito: { nombre: 'Gorrito de fiesta', emoji: '🎉', precio: 60, racha: 0, espacio: 'cabeza' },
  collar: { nombre: 'Collar con placa', emoji: '📿', precio: 80, racha: 0, espacio: 'cuello' },
  bufanda: { nombre: 'Bufanda rayada', emoji: '🧣', precio: 150, racha: 7, espacio: 'cuello' },
  corona: { nombre: 'Corona real', emoji: '👑', precio: 500, racha: 30, espacio: 'cabeza' },
  sakura: { nombre: 'Fondo sakura', emoji: '🌸', precio: 120, racha: 3, espacio: 'fondo', colores: ['#ffc4dd', '#fff0f6'] },
  menta: { nombre: 'Fondo menta', emoji: '🍃', precio: 120, racha: 3, espacio: 'fondo', colores: ['#b8f0d8', '#f1fff8'] },
  galaxia: { nombre: 'Fondo galaxia', emoji: '🌌', precio: 300, racha: 14, espacio: 'fondo', colores: ['#2b1f66', '#8a6bd1'] }
}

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
}

const coleccion = () => col('rachitas')
export const crearIndices = () => coleccion().createIndex({ miembros: 1 }, { unique: true })

export const diaDe = (ts = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(ts)
const distancia = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** viva | revivible (se fallaron 1 o 2 días) | muerta */
export function estado(r: Rachita): 'viva' | 'revivible' | 'muerta' {
  if (!r.ultimo) return 'viva'
  const faltados = distancia(r.ultimo, diaDe()) - 1
  return faltados <= 0 ? 'viva' : faltados <= DIAS_PARA_REVIVIR ? 'revivible' : 'muerta'
}

export const etapa = (racha: number) =>
  racha >= 50 ? { id: 'adulto', nombre: 'Adulto' } : racha >= 14 ? { id: 'joven', nombre: 'Joven' } : racha >= 3 ? { id: 'cria', nombre: 'Cría' } : { id: 'huevo', nombre: 'Huevito' }

export async function buscar(jid: string): Promise<Rachita | null> {
  const r = (await coleccion().findOne({ miembros: jid })) as unknown as Rachita | null
  if (r && r.hoy.dia !== diaDe()) r.hoy = { dia: diaDe(), hechos: {} }
  return r
}

export const guardar = (r: Rachita) => coleccion().replaceOne({ _id: r._id as any }, r as any, { upsert: true })
export const borrar = (r: Rachita) => coleccion().deleteOne({ _id: r._id as any })

export function nueva(a: string, b: string, nombres: Record<string, string>): Rachita {
  const especies = Object.keys(ESPECIES)
  return {
    _id: [a, b].sort().join('|'), miembros: [a, b], nombres,
    nombre: 'Mochi', especie: especies[Math.floor(Math.random() * especies.length)],
    racha: 0, record: 0, ultimo: null, hoy: { dia: diaDe(), hechos: {} },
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

export function cuidar(r: Rachita, jid: string, que: Cuidado): { ok: boolean; subio: boolean } {
  const mios = (r.hoy.hechos[jid] ||= [])
  if (mios.includes(que)) return { ok: false, subio: false }
  mios.push(que)
  r.mimitos += PREMIO
  const hoy = diaDe()
  const subio = r.ultimo !== hoy && r.miembros.every(m => r.hoy.hechos[m]?.length)
  if (subio) {
    r.racha++
    r.record = Math.max(r.record, r.racha)
    r.ultimo = hoy
  }
  return { ok: true, subio }
}

export function revivir(r: Rachita) {
  r.mimitos -= PRECIO_REVIVIR
  r.ultimo = diaDe(Date.now() - 86_400_000)
}

const huevo = `<ellipse cx="160" cy="200" rx="50" ry="7" fill="#0002"/><path d="M160 80C195 80 215 135 215 160C215 190 190 202 160 202S105 190 105 160C105 135 125 80 160 80Z" fill="#fff6e8" stroke="#e8c9a0" stroke-width="3"/>
<circle cx="142" cy="155" r="6" fill="#4a3140"/><circle cx="178" cy="155" r="6" fill="#4a3140"/><circle cx="144" cy="153" r="2" fill="#fff"/><circle cx="180" cy="153" r="2" fill="#fff"/>
<ellipse cx="130" cy="170" rx="9" ry="5" fill="#ff9bbd"/><ellipse cx="190" cy="170" rx="9" ry="5" fill="#ff9bbd"/><path d="M152 167Q160 175 168 167" fill="none" stroke="#4a3140" stroke-width="3" stroke-linecap="round"/>`

export function htmlRachita(r: Rachita): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
  const vida = estado(r)
  const e = etapa(r.racha)
  const [c1, c2] = COSMETICOS[r.equipo.fondo]?.colores || ['#cfe9ff', '#fff6fb']
  const listos = r.miembros.filter(m => r.hoy.hechos[m]?.length).length
  const dibujo = e.id === 'huevo' && vida === 'viva' ? huevo : svgMascota({
    especie: r.especie, etapa: e.id === 'huevo' ? 'cria' : e.id, dormido: vida !== 'viva',
    animo: listos === 2 ? 'feliz' : 'normal', equipo: r.equipo, uid: 'rc', x: 160, y: 200, k: 1
  })
  const filas = r.miembros.map(m => {
    const hechos = r.hoy.hechos[m] || []
    const iconos = (Object.keys(CUIDADOS) as Cuidado[]).map(k => `<span style="opacity:${hechos.includes(k) ? 1 : 0.25}">${CUIDADOS[k].emoji}</span>`).join(' ')
    return `<div class="f"><b>${esc(r.nombres[m] || 'Alguien')}</b><span>${iconos}</span></div>`
  }).join('')
  const aviso = vida === 'viva' ? (listos === 2 ? '¡Hoy ya la cuidaron los dos!' : 'Los dos deben cuidarla hoy')
    : vida === 'revivible' ? `Se durmió… revívanla con ${PRECIO_REVIVIR} mimitos (.rrevivir)` : 'La rachita murió. Usen .rsalir para empezar otra'
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:14px;font-family:system-ui,sans-serif;background:#fff6fb;color:#4a3140;text-align:center}
.c{max-width:380px;margin:auto}svg{width:100%;border-radius:24px;background:linear-gradient(${c1},${c2})}
h1{margin:10px 0 2px;font-size:22px}.f{display:flex;justify-content:space-between;background:#fff;border-radius:14px;padding:10px 14px;margin:8px 0}</style>
<div class="c"><svg viewBox="0 0 320 230">${dibujo}</svg>
<h1>${esc(r.nombre)} · ${vida === 'viva' ? '🔥' : '💤'} ${r.racha}</h1>
<div>${e.nombre} · Récord ${r.record} · ✨ ${r.mimitos} mimitos</div>${filas}<p>${aviso}</p></div>`
}
