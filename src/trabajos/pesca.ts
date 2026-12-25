import { card, waitText } from '../../core/style.js'
import { fmt, formatTime, money, pick, rand, tag } from '../../core/utils.js'
import { col, saveAccount, useCooldown } from '../../core/database.js'
import { log, errMsg } from '../../core/logger.js'
import { addXp } from '../../core/profile.js'
import type { Plugin } from '../../core/types.js'
import { failChance } from '../economia/daily.js'
import { avisoNivel, crearTrabajo, trabajosRegistrados } from '../economia/oficios.js'
import { anotarEvento } from '../economia/logros.js'
import { crearTienda, estadoTrabajo, fila, gastar, medalla, menuTrabajo, plural, sec, tiene, topTrabajo, type Articulo, type EstadoBase } from './tiendas.js'

// ═════════ .pesca — cañas, carnada, zonas, bote, pez jefe, mercado y colecciones ═════════
// Los peces YA NO se venden al instante: se guardan y los vendes con .venderpeces cuando el mercado esté alto (.mercadopeces).
// Zonas: la línea principal (río → fosa, se abre con pescas y bote) y zonas especiales con peces propios
// (estanque, manglar, tropical, hielo con abrigo, noche y madrugada por horario, tormenta por clima, laguna sagrada).
// Con carnada de jefe intentas el pez gigante de la zona. Completar una colección (por rareza o por zona) paga un bono.
// EVENTO (lo activa el owner con .eventopesca): .pesca pasa a 1:30 min de espera, 6 de cada 10 peces se escapan y TODOS salen mutados;
// la mutación especial es la navideña 🎄 (más valor y bonos por cantidad).
// .pesca sigilo = más suerte con peces raros a cambio de 10 min más de espera y sin roturas ni basura. .pescaexpress = 1 vez cada 24 h.

const CLAVE = 'pesca'
const CATEGORIA = 'Pesca'
const DIA_MS = 24 * 3_600_000

type Rareza = 'comun' | 'poco' | 'raro' | 'epico' | 'legendario' | 'jefe'
interface Stock { n: number; valor: number }
interface EstadoPesca extends EstadoBase {
  pescas: number
  capturas: Record<string, number>
  mejor: { id: string; valor: number } | null
  roturas: number
  stock: Record<string, Stock>
  acuario: Record<string, boolean> // colecciones ya cobradas
  jefes: number
  escapados: number
  /** Mutaciones obtenidas en eventos: { navideno: 3, dorado: 1... } */
  mut: Record<string, number>
}
const inicial = () => ({ pescas: 0, capturas: {} as Record<string, number>, mejor: null, roturas: 0, stock: {} as Record<string, Stock>, acuario: {} as Record<string, boolean>, jefes: 0, escapados: 0, mut: {} as Record<string, number> })
export async function cargar(jid: string) {
  const e = await estadoTrabajo<EstadoPesca>(jid, CLAVE, inicial)
  e.stock ||= {}; e.acuario ||= {}; e.jefes ??= 0; e.escapados ??= 0; e.mut ||= {} // cuentas de la versión anterior
  return e
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// ───────────── Hora y clima (para las zonas de horario y la tormenta) ─────────────
const ZONA_HORARIA = process.env.GACHA_ZONA || 'America/Mexico_City'
const formatoHora = new Intl.DateTimeFormat('en-US', { timeZone: ZONA_HORARIA, hour: 'numeric', hourCycle: 'h23' })
const horaMX = () => Number(formatoHora.format(new Date())) % 24
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`
const enHorario = ([a, b]: [number, number]) => { const h = horaMX(); return a < b ? h >= a && h < b : h >= a || h < b }

type Clima = 'despejado' | 'nublado' | 'tormenta'
/** El clima cambia cada hora (igual para todos): ~22% de las horas hay tormenta. */
function clima(): Clima {
  let h = 11
  for (const c of `clima:${Math.floor(Date.now() / 3_600_000)}`) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const x = h % 100
  return x < 22 ? 'tormenta' : x < 55 ? 'nublado' : 'despejado'
}
const CLIMA_TEXTO: Record<Clima, string> = { despejado: '☀️ despejado', nublado: '☁️ nublado', tormenta: '⛈️ tormenta' }

// ───────────── Evento de pesca (lo activa el owner con .eventopesca) ─────────────
// Mientras está activo: espera de 1:30 min, 60% de que cada pez se escape (en todas las rarezas) y todo pez capturado sale mutado.
export const EVENTO_COOLDOWN_MS = 90_000
export const CLAVE_PESCA = 'pesca'
export const ESCAPE_EVENTO = 0.6
const COOLDOWN_NORMAL_MS = 30 * 60_000
const DOC_EVENTO = 'evento_pesca'
const evento = { hasta: 0 }
let eventoCargado = false
/** Lee el evento de Mongo (una vez): así sobrevive a los reinicios. */
export async function cargarEvento() {
  if (eventoCargado) return
  try {
    const d = await col('config').findOne({ _id: DOC_EVENTO as any })
    evento.hasta = Number(d?.hasta) || 0
    eventoCargado = true
  } catch (err) { log.warn('evento de pesca:', errMsg(err)) }
}
export const eventoActivo = () => evento.hasta > Date.now()
export const eventoRestante = () => Math.max(0, evento.hasta - Date.now())
export const eventoHasta = () => evento.hasta
/** hasta = momento en que termina (0 = apagar). */
export async function fijarEvento(hasta: number) {
  evento.hasta = hasta
  eventoCargado = true
  await col('config').updateOne({ _id: DOC_EVENTO as any }, { $set: { hasta } }, { upsert: true })
}

interface Mutacion { id: string; nombre: string; emoji: string; mult: number; peso: number }
/** Mutaciones normales: solo salen en el evento. */
const MUTACIONES: Mutacion[] = [
  { id: 'brillante', nombre: 'Brillante', emoji: '✨', mult: 1.2, peso: 30 },
  { id: 'gigante', nombre: 'Gigante', emoji: '🐘', mult: 1.4, peso: 25 },
  { id: 'albino', nombre: 'Albino', emoji: '🤍', mult: 1.6, peso: 18 },
  { id: 'neon', nombre: 'Neón', emoji: '🌈', mult: 1.8, peso: 14 },
  { id: 'cristal', nombre: 'Cristal', emoji: '💎', mult: 2, peso: 8 },
  { id: 'dorado', nombre: 'Dorado', emoji: '🥇', mult: 2.5, peso: 5 }
]
/** La especial del evento: sale en 15% de los peces, vale más y da bonos por cantidad. */
const NAVIDENO: Mutacion = { id: 'navideno', nombre: 'Navideño', emoji: '🎄', mult: 2.5, peso: 0 }
const P_NAVIDENO = 0.15
const BONOS_NAVIDAD = [{ n: 1, bono: 10_000 }, { n: 3, bono: 30_000 }, { n: 8, bono: 90_000 }, { n: 15, bono: 250_000 }]

/** Sortea la mutación de un pez (solo durante el evento). */
function mutacion(): Mutacion | null {
  if (!eventoActivo()) return null
  if (Math.random() < P_NAVIDENO) return NAVIDENO
  let t = Math.random() * MUTACIONES.reduce((s, m) => s + m.peso, 0)
  return MUTACIONES.find(m => (t -= m.peso) < 0) || MUTACIONES[0]
}
/** Suma la mutación al historial y cobra los bonos navideños que toquen. */
function registrarMutacion(e: EstadoPesca, mut: Mutacion, cuenta: { wallet: number }, lineas: string[]) {
  e.mut[mut.id] = (e.mut[mut.id] || 0) + 1
  lineas.push(`${mut.emoji} *Mutación* ›› ${mut.nombre} (valor x${mut.mult})`)
  if (mut.id !== NAVIDENO.id) return
  for (const b of BONOS_NAVIDAD) {
    const k = `navidad_${b.n}`
    if (e.mut[NAVIDENO.id] < b.n || e.acuario[k]) continue
    e.acuario[k] = true
    cuenta.wallet += b.bono
    lineas.push(`🎄 *Bono navideño* ›› ${b.n === 1 ? 'tu primer pez navideño' : `${b.n} peces navideños`}: +${money(b.bono)}`)
  }
}
const conMutacion = (p: Pez, m: Mutacion | null) => (m ? `${p.emoji} *${p.nombre}* (${m.emoji} ${m.nombre})` : `${p.emoji} *${p.nombre}*`)

// ───────────── Zonas ─────────────
interface Zona {
  id: string; nombre: string; emoji: string; desde: number; mult: number
  /** 0-4: sube la suerte de rareza (en la línea principal es su posición) */
  nivel: number
  dif: 'fácil' | 'media' | 'difícil'
  alias?: string[]
  bote?: boolean
  abrigo?: boolean
  /** Zona con peces propios (fuera de la línea río → fosa) */
  especial?: boolean
  /** Solo se pesca en este horario (hora de México): [desde, hasta) */
  horas?: [number, number]
  /** Solo se pesca cuando hay tormenta */
  tormenta?: boolean
  /** Probabilidad extra de que se rompa la línea */
  rotura?: number
}
const ZONAS: Zona[] = [
  { id: 'rio', nombre: 'Río', emoji: '🏞️', desde: 0, mult: 1, nivel: 0, dif: 'fácil' },
  { id: 'lago', nombre: 'Lago', emoji: '🛶', desde: 10, mult: 1.4, nivel: 1, dif: 'fácil' },
  { id: 'mar', nombre: 'Mar abierto', emoji: '🌊', desde: 30, mult: 2, nivel: 2, dif: 'media' },
  { id: 'abismo', nombre: 'Mar profundo', emoji: '🌌', desde: 70, mult: 3, nivel: 3, dif: 'difícil', bote: true, alias: ['fondo', 'profundo'] },
  { id: 'fosa', nombre: 'Fosa abisal', emoji: '🕳️', desde: 120, mult: 4.5, nivel: 4, dif: 'difícil', bote: true },
  // Zonas especiales
  { id: 'estanque', nombre: 'Estanque koi', emoji: '🎏', desde: 5, mult: 1.2, nivel: 0, dif: 'fácil', especial: true, alias: ['koi'] },
  { id: 'manglar', nombre: 'Manglar', emoji: '🌿', desde: 15, mult: 1.5, nivel: 1, dif: 'fácil', especial: true },
  { id: 'noche', nombre: 'Muelle nocturno', emoji: '🌙', desde: 25, mult: 2, nivel: 2, dif: 'media', especial: true, horas: [20, 3], alias: ['nocturno'] },
  { id: 'tropical', nombre: 'Isla tropical', emoji: '🏝️', desde: 40, mult: 2.2, nivel: 2, dif: 'media', especial: true, alias: ['isla', 'paraiso'] },
  { id: 'hielo', nombre: 'Lago helado', emoji: '🧊', desde: 50, mult: 2.6, nivel: 2, dif: 'media', especial: true, abrigo: true, alias: ['nieve', 'helado'] },
  { id: 'tormenta', nombre: 'Mar en tormenta', emoji: '⛈️', desde: 60, mult: 3.2, nivel: 3, dif: 'difícil', especial: true, tormenta: true, rotura: 0.12 },
  { id: 'madrugada', nombre: 'Madrugada fantasma', emoji: '👻', desde: 90, mult: 3.8, nivel: 3, dif: 'difícil', especial: true, horas: [3, 6], rotura: 0.04, alias: ['fantasma'] },
  { id: 'laguna', nombre: 'Laguna sagrada', emoji: '⛩️', desde: 150, mult: 5.5, nivel: 4, dif: 'difícil', especial: true, bote: true, alias: ['sagrada', 'templo'] }
]
const PRINCIPALES = ZONAS.filter(z => !z.especial)

/** Por qué no puedes pescar ahora en esa zona (null = puedes). */
function bloqueo(e: EstadoPesca, z: Zona): string | null {
  if (e.pescas < z.desde) return `🔒 *${z.nombre}* se desbloquea a las ${z.desde} pescas (llevas ${e.pescas}).`
  if (z.bote && !tiene(e, 'bote')) return `🚤 Para ir a *${z.nombre}* necesitas un *bote* (mira *.tiendapesca*).`
  if (z.abrigo && !tiene(e, 'abrigo')) return `🧥 Para pescar en *${z.nombre}* necesitas un *abrigo térmico* (mira *.tiendapesca*).`
  if (z.horas && !enHorario(z.horas)) return `🕒 *${z.nombre}* solo se pesca de ${hh(z.horas[0])} a ${hh(z.horas[1])} (hora de México). Ahora son las ${hh(horaMX())}.`
  if (z.tormenta && clima() !== 'tormenta') return `⛈️ *${z.nombre}* solo se pesca cuando hay tormenta. Ahora el clima está ${CLIMA_TEXTO[clima()]}; cambia cada hora (mira *.zonaspesca*).`
  return null
}
function estadoCorto(e: EstadoPesca, z: Zona): string {
  if (e.pescas < z.desde) return `🔒 ${z.desde} pescas`
  if (z.bote && !tiene(e, 'bote')) return '🔒 necesita bote 🚤'
  if (z.abrigo && !tiene(e, 'abrigo')) return '🔒 necesita abrigo 🧥'
  if (z.horas && !enHorario(z.horas)) return `🕒 ${hh(z.horas[0])}-${hh(z.horas[1])}`
  if (z.tormenta && clima() !== 'tormenta') return '⛈️ solo con tormenta'
  return '✅ abierta'
}
const disponible = (e: EstadoPesca, z: Zona) => bloqueo(e, z) === null
const mejorZona = (e: EstadoPesca) => PRINCIPALES.filter(z => disponible(e, z)).pop()!
function buscarZona(t: string): Zona | undefined {
  const q = sinTildes(t)
  if (!q) return undefined
  return ZONAS.find(z => z.id === q || z.alias?.includes(q)) || ZONAS.find(z => sinTildes(z.nombre).includes(q))
}

// ───────────── Peces ─────────────
const RAREZAS: Record<Rareza, { nombre: string; uno: string; emoji: string; peso: number; bono: number }> = {
  comun: { nombre: 'Comunes', uno: 'Común', emoji: '⚪', peso: 60, bono: 500 },
  poco: { nombre: 'Poco comunes', uno: 'Poco común', emoji: '🟢', peso: 25, bono: 1200 },
  raro: { nombre: 'Raros', uno: 'Raro', emoji: '🔵', peso: 10, bono: 4000 },
  epico: { nombre: 'Épicos', uno: 'Épico', emoji: '🟣', peso: 4, bono: 10000 },
  legendario: { nombre: 'Legendarios', uno: 'Legendario', emoji: '🟡', peso: 1, bono: 25000 },
  jefe: { nombre: 'Jefes', uno: 'Jefe', emoji: '👑', peso: 0, bono: 80000 }
}
/** z = zona de la línea principal donde sale (aparece también en las de más abajo). zona = zona especial donde sale (exclusivo). */
interface Pez { id: string; nombre: string; emoji: string; rareza: Rareza; min: number; max: number; z: number; zona?: string }
const esp = (zona: string, id: string, nombre: string, emoji: string, rareza: Rareza, min: number, max: number): Pez => ({ id, nombre, emoji, rareza, min, max, z: 0, zona })
const PECES: Pez[] = [
  { id: 'sardina', nombre: 'Sardina', emoji: '🐟', rareza: 'comun', min: 60, max: 120, z: 0 },
  { id: 'mojarra', nombre: 'Mojarra', emoji: '🐟', rareza: 'comun', min: 80, max: 160, z: 0 },
  { id: 'carpa', nombre: 'Carpa', emoji: '🐠', rareza: 'comun', min: 100, max: 200, z: 0 },
  { id: 'trucha', nombre: 'Trucha', emoji: '🐟', rareza: 'poco', min: 200, max: 400, z: 0 },
  { id: 'bagre', nombre: 'Bagre', emoji: '🐡', rareza: 'poco', min: 240, max: 480, z: 1 },
  { id: 'pargo', nombre: 'Pargo', emoji: '🐠', rareza: 'raro', min: 500, max: 900, z: 2 },
  { id: 'robalo', nombre: 'Robalo', emoji: '🐟', rareza: 'raro', min: 600, max: 1000, z: 2 },
  { id: 'pezlinterna', nombre: 'Pez linterna', emoji: '🔦', rareza: 'raro', min: 700, max: 1100, z: 4 },
  { id: 'pezespada', nombre: 'Pez espada', emoji: '🗡️', rareza: 'epico', min: 1200, max: 2000, z: 2 },
  { id: 'tiburon', nombre: 'Tiburón martillo', emoji: '🦈', rareza: 'epico', min: 1600, max: 2600, z: 3 },
  { id: 'celacanto', nombre: 'Celacanto', emoji: '🦕', rareza: 'epico', min: 1600, max: 2400, z: 4 },
  { id: 'pezvibora', nombre: 'Pez víbora', emoji: '🐍', rareza: 'epico', min: 1800, max: 2800, z: 4 },
  { id: 'pezdorado', nombre: 'Pez dorado de Duva', emoji: '🐉', rareza: 'legendario', min: 3000, max: 6000, z: 1 },
  { id: 'kraken', nombre: 'Cría de kraken', emoji: '🦑', rareza: 'legendario', min: 5000, max: 9000, z: 3 },
  { id: 'pezremo', nombre: 'Pez remo gigante', emoji: '🎏', rareza: 'legendario', min: 6000, max: 10000, z: 4 },
  // Jefes de la línea principal: solo con carnada de jefe (uno por zona)
  { id: 'siluro', nombre: 'Siluro gigante', emoji: '🐋', rareza: 'jefe', min: 6000, max: 9000, z: 0 },
  { id: 'lucio', nombre: 'Lucio monstruo', emoji: '🐊', rareza: 'jefe', min: 9000, max: 14000, z: 1 },
  { id: 'atun', nombre: 'Atún rey', emoji: '🐳', rareza: 'jefe', min: 15000, max: 22000, z: 2 },
  { id: 'leviatan', nombre: 'Leviatán', emoji: '🐙', rareza: 'jefe', min: 25000, max: 40000, z: 3 },
  { id: 'megalodon', nombre: 'Megalodón', emoji: '🦈', rareza: 'jefe', min: 50000, max: 80000, z: 4 },

  // ── Estanque koi (fácil) ──
  esp('estanque', 'koiblanco', 'Koi blanco', '🐟', 'comun', 70, 130),
  esp('estanque', 'koikohaku', 'Koi kohaku', '🎏', 'poco', 220, 420),
  esp('estanque', 'koisanke', 'Koi sanke', '🎏', 'raro', 520, 850),
  esp('estanque', 'koidorado', 'Koi dorado', '🐠', 'epico', 1300, 2100),
  esp('estanque', 'koiancestral', 'Koi ancestral', '🐲', 'jefe', 5500, 8500),
  // ── Manglar (fácil) ──
  esp('manglar', 'arquero', 'Pez arquero', '🎯', 'comun', 90, 170),
  esp('manglar', 'saltalodo', 'Pez saltalodo', '🐸', 'poco', 230, 450),
  esp('manglar', 'tarpon', 'Tarpón', '🐟', 'raro', 600, 1000),
  esp('manglar', 'pezsierra', 'Pez sierra', '🪚', 'epico', 1400, 2400),
  esp('manglar', 'caiman', 'Caimán albino', '🐊', 'jefe', 9500, 14000),
  // ── Muelle nocturno (de 20:00 a 03:00) ──
  esp('noche', 'pezluna', 'Pez luna', '🌙', 'comun', 100, 180),
  esp('noche', 'anguila', 'Anguila eléctrica', '⚡', 'poco', 260, 480),
  esp('noche', 'ojogato', 'Pez ojo de gato', '🐱', 'raro', 650, 1000),
  esp('noche', 'rapeluz', 'Rape luminoso', '🔦', 'epico', 1500, 2500),
  esp('noche', 'dragonlunar', 'Dragón lunar', '🐉', 'legendario', 4500, 8500),
  esp('noche', 'calamarluna', 'Calamar de luna llena', '🦑', 'jefe', 18000, 26000),
  // ── Isla tropical ──
  esp('tropical', 'payaso', 'Pez payaso', '🐠', 'comun', 80, 160),
  esp('tropical', 'cirujano', 'Pez cirujano azul', '🐟', 'poco', 250, 470),
  esp('tropical', 'loro', 'Pez loro', '🦜', 'raro', 560, 950),
  esp('tropical', 'mariposa', 'Pez mariposa', '🦋', 'raro', 620, 1020),
  esp('tropical', 'manta', 'Manta gigante', '🐟', 'epico', 1500, 2500),
  esp('tropical', 'arcoiris', 'Pez arcoíris', '🌈', 'legendario', 4000, 8000),
  esp('tropical', 'tiburonballena', 'Tiburón ballena', '🐋', 'jefe', 16000, 24000),
  // ── Lago helado (necesita abrigo) ──
  esp('hielo', 'perca', 'Perca de hielo', '🐟', 'comun', 90, 170),
  esp('hielo', 'salvelino', 'Salvelino', '🐟', 'poco', 260, 480),
  esp('hielo', 'pezlobo', 'Pez lobo', '🐺', 'raro', 650, 1050),
  esp('hielo', 'narval', 'Narval bebé', '🦄', 'epico', 1500, 2600),
  esp('hielo', 'pezcristal', 'Pez cristal', '💎', 'legendario', 4500, 8500),
  esp('hielo', 'morsa', 'Morsa ancestral', '🦭', 'jefe', 17000, 25000),
  // ── Mar en tormenta (solo con tormenta, la línea se rompe más) ──
  esp('tormenta', 'pezrayo', 'Pez rayo', '⚡', 'poco', 280, 500),
  esp('tormenta', 'anguilatormenta', 'Anguila de tormenta', '🌩️', 'raro', 700, 1100),
  esp('tormenta', 'atunrelampago', 'Atún relámpago', '🐟', 'epico', 1600, 2600),
  esp('tormenta', 'peztempestad', 'Pez tempestad', '🌪️', 'legendario', 5500, 9500),
  esp('tormenta', 'serpiente', 'Serpiente de tormenta', '🐉', 'jefe', 28000, 42000),
  // ── Madrugada fantasma (de 03:00 a 06:00) ──
  esp('madrugada', 'espectro', 'Pez espectro', '👻', 'raro', 700, 1100),
  esp('madrugada', 'anguilafantasma', 'Anguila fantasma', '🐍', 'epico', 1700, 2700),
  esp('madrugada', 'medusa', 'Medusa espectral', '🎐', 'epico', 1800, 2800),
  esp('madrugada', 'pezfantasma', 'Pez fantasma', '💀', 'legendario', 6000, 10000),
  esp('madrugada', 'leviatanfantasma', 'Leviatán fantasma', '☠️', 'jefe', 30000, 45000),
  // ── Laguna sagrada (la más difícil, con bote) ──
  esp('laguna', 'carpatemplo', 'Carpa del templo', '⛩️', 'raro', 700, 1100),
  esp('laguna', 'koicelestial', 'Koi celestial', '🏮', 'epico', 1700, 2700),
  esp('laguna', 'dragonjade', 'Dragón de jade', '🐲', 'legendario', 5500, 9000),
  esp('laguna', 'pezfenix', 'Pez fénix', '🔥', 'legendario', 6500, 10500),
  esp('laguna', 'dragonlaguna', 'Dragón de la laguna', '🐉', 'jefe', 45000, 70000)
]
const PEZ = Object.fromEntries(PECES.map(p => [p.id, p]))
const buscarPez = (t: string) => {
  const q = sinTildes(t)
  return q ? PECES.find(p => p.id === q || sinTildes(p.nombre) === q) || PECES.find(p => sinTildes(p.nombre).includes(q) || p.id.includes(q)) || null : null
}

/** Peces que pueden salir en una zona (sin jefes). */
const pecesDeZona = (z: Zona) =>
  PECES.filter(p => p.rareza !== 'jefe' && (z.especial ? p.zona === z.id : !p.zona && (z.nivel === 4 ? p.z === 4 : p.z <= z.nivel)))
/** El pez jefe de la zona. */
const jefeDe = (z: Zona) => PECES.find(p => p.rareza === 'jefe' && (z.especial ? p.zona === z.id : !p.zona && p.z === z.nivel))!
/** La carnada mágica solo ayuda donde hay peces raros/épicos Y también comunes (en la fosa, madrugada o laguna ya todo es raro). */
const magicaAplica = (z: Zona) => {
  const peces = pecesDeZona(z)
  return peces.some(p => p.rareza === 'raro' || p.rareza === 'epico') && peces.some(p => p.rareza === 'comun' || p.rareza === 'poco')
}

// ───────────── Colecciones: por rareza y por zona ─────────────
interface Coleccion { id: string; nombre: string; emoji: string; bono: number; peces: Pez[] }
const COLECCIONES: Coleccion[] = [
  ...(Object.keys(RAREZAS) as Rareza[]).map(r => ({ id: r, nombre: RAREZAS[r].nombre, emoji: RAREZAS[r].emoji, bono: RAREZAS[r].bono, peces: PECES.filter(p => p.rareza === r) })),
  ...ZONAS.map(z => ({
    id: `zona_${z.id}`, nombre: z.nombre, emoji: z.emoji,
    bono: Math.round((z.mult * 4000) / 500) * 500,
    peces: PECES.filter(p => p.rareza !== 'jefe' && (z.especial ? p.zona === z.id : !p.zona && p.z === z.nivel))
  }))
]
const POR_RAREZA = COLECCIONES.slice(0, Object.keys(RAREZAS).length)
const POR_ZONA = COLECCIONES.slice(Object.keys(RAREZAS).length)
function buscarColeccion(t: string): Coleccion | null {
  const q = sinTildes(t)
  return COLECCIONES.find(c => c.id === q || c.id === `zona_${q}`) || COLECCIONES.find(c => sinTildes(c.nombre).includes(q)) || null
}

// ───────────── Mercado: el precio de cada pez cambia cada hora (x0.70 a x1.30) ─────────────
function mercado(id: string): number {
  let h = 7
  for (const c of `${id}:${Math.floor(Date.now() / 3_600_000)}`) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return 0.7 + (h % 61) / 100
}
const flecha = (m: number) => (m >= 1.15 ? '📈' : m <= 0.85 ? '📉' : '➖')

// ───────────── Tienda ─────────────
const ARTICULOS: Articulo[] = [
  { id: 'cana1', nombre: 'Caña de madera', emoji: '🎣', precio: 400, tipo: 'durable', usos: 25, seccion: 'Cañas', alias: ['caña', 'cana', 'caña de madera'], desc: 'La básica. Dura 25 pescas.' },
  { id: 'cana2', nombre: 'Caña de fibra', emoji: '🎣', precio: 2500, tipo: 'durable', usos: 40, seccion: 'Cañas', alias: ['fibra'], desc: 'Más peces raros, menos roturas y mejor contra jefes. Dura 40 pescas.' },
  { id: 'cana3', nombre: 'Caña profesional', emoji: '🎣', precio: 9000, tipo: 'durable', usos: 60, seccion: 'Cañas', alias: ['pro', 'profesional'], desc: 'La mejor caña. Dura 60 pescas.' },
  { id: 'gusanos', nombre: 'Gusanos', emoji: '🪱', precio: 30, tipo: 'consumible', seccion: 'Carnada', alias: ['gusano'], desc: 'Carnada básica (1 por pesca).' },
  { id: 'carnadapro', nombre: 'Carnada premium', emoji: '🦐', precio: 150, tipo: 'consumible', seccion: 'Carnada', alias: ['premium', 'camaron', 'camarón'], desc: 'Mucha más suerte con peces raros (reemplaza a los gusanos).' },
  { id: 'carnadamagica', nombre: 'Carnada mágica', emoji: '✨', precio: 1200, tipo: 'consumible', seccion: 'Carnada', alias: ['magica', 'mágica', 'carnada magica', 'cebo magico'], requisito: e => (e.pescas >= 20 ? null : 'se desbloquea a las 20 pescas'), desc: 'Garantiza un pez *raro o épico*. Se usa sola donde ayuda (mar abierto en adelante, no en zonas que ya dan solo peces raros) y no se gasta si no.' },
  { id: 'carnadajefe', nombre: 'Carne para jefes', emoji: '🥩', precio: 1500, tipo: 'consumible', seccion: 'Carnada', alias: ['carne', 'carnada de jefe', 'carnada jefe'], requisito: e => (e.pescas >= 25 ? null : 'se desbloquea a las 25 pescas'), desc: 'Atrae al pez jefe de la zona (*.pesca jefe*). Casi siempre escapa: solo ~10-25% de capturarlo.' },
  { id: 'sonar', nombre: 'Sonar portátil', emoji: '📡', precio: 6000, tipo: 'permanente', seccion: 'Equipo', desc: '+10% de valor y más suerte de rareza.' },
  { id: 'hielera', nombre: 'Hielera', emoji: '🧊', precio: 3000, tipo: 'permanente', seccion: 'Equipo', desc: 'El pescado llega fresco: +15% de valor.' },
  { id: 'chaleco', nombre: 'Chaleco de pescador', emoji: '🦺', precio: 2500, tipo: 'permanente', seccion: 'Equipo', desc: '-40% de probabilidad de que se rompa la línea (útil en tormenta).' },
  { id: 'abrigo', nombre: 'Abrigo térmico', emoji: '🧥', precio: 3500, tipo: 'permanente', seccion: 'Equipo', alias: ['abrigo termico', 'abrigo térmico'], desc: 'Necesario para pescar en el *Lago helado*.' },
  { id: 'bote', nombre: 'Bote de pesca', emoji: '🚤', precio: 12000, tipo: 'permanente', seccion: 'Equipo', alias: ['barco', 'lancha'], requisito: e => (e.pescas >= 30 ? null : 'se desbloquea a las 30 pescas'), desc: 'Navega al *Mar profundo*, la *Fosa abisal* y la *Laguna sagrada*: peces raros, difíciles e imposibles de encontrar arriba.' }
]

const mejorCana = (e: EstadoPesca) => (['cana3', 'cana2', 'cana1'] as const).find(id => tiene(e, id)) || null
const CALIDAD_CANA: Record<string, number> = { cana1: 0, cana2: 0.5, cana3: 1 }
const esJefe = (a: string) => sinTildes(a) === 'jefe'
const esSigilo = (a: string) => ['sigilo', 'silenciosa', 'silencio', 'sigilosa'].includes(sinTildes(a))
const ESPERA_SIGILO = 10 * 60_000

/** Qué carnada se usaría en esa zona: la mágica solo si la zona tiene peces raros o épicos. */
const carnadaPara = (e: EstadoPesca, z: Zona) =>
  tiene(e, 'carnadamagica') && magicaAplica(z) ? 'carnadamagica' : tiene(e, 'carnadapro') ? 'carnadapro' : tiene(e, 'gusanos') ? 'gusanos' : null

/** Elige qué pez sale: primero la rareza (según suerte) y luego un pez de esa rareza en la zona. */
function elegirPez(e: EstadoPesca, z: Zona, cana: string, { premium = false, magica = false, extra = 0 } = {}): Pez {
  const suerte = 1 + z.nivel * 0.5 + (premium ? 1 : 0) + CALIDAD_CANA[cana] * 0.8 + (tiene(e, 'sonar') ? 0.4 : 0) + extra
  const delZona = pecesDeZona(z)
  let rarezas = (Object.keys(RAREZAS) as Rareza[]).filter(r => r !== 'jefe')
  if (z.especial) rarezas = rarezas.filter(r => delZona.some(p => p.rareza === r))
  if (magica) rarezas = rarezas.filter(r => r === 'raro' || r === 'epico')
  const pesos = rarezas.map(r => ({ r, w: RAREZAS[r].peso * (r === 'comun' ? 1 : suerte) }))
  let tiro = Math.random() * pesos.reduce((s, x) => s + x.w, 0)
  const rareza = (pesos.find(x => (tiro -= x.w) < 0) || pesos[0]).r
  const candidatos = delZona.filter(p => p.rareza === rareza)
  return pick(candidatos.length ? candidatos : delZona.length ? delZona : PECES.filter(p => p.rareza === 'comun' && !p.zona))
}
/** Valor de un pez: rango × zona × equipo. */
function valorDe(e: EstadoPesca, pez: Pez, z: Zona) {
  let bono = 0
  if (tiene(e, 'hielera')) bono += 15
  if (tiene(e, 'sonar')) bono += 10
  return { bono, valor: Math.round(rand(pez.min, pez.max) * z.mult * (1 + bono / 100)) }
}

/** Si completaste una colección por primera vez, cobras su bono. */
function revisarAcuario(e: EstadoPesca, cuenta: { wallet: number }, lineas: string[]) {
  for (const c of COLECCIONES) {
    if (e.acuario[c.id] || !c.peces.length || !c.peces.every(p => e.capturas[p.id])) continue
    e.acuario[c.id] = true
    cuenta.wallet += c.bono
    lineas.push(`🏅 *Colección completa* ›› ${c.emoji} ${c.nombre}: +${money(c.bono)}`)
  }
}

function guardar(e: EstadoPesca, pez: Pez, valor: number) {
  const s = (e.stock[pez.id] ||= { n: 0, valor: 0 })
  s.n++; s.valor += valor
  e.capturas[pez.id] = (e.capturas[pez.id] || 0) + 1
  if (!e.mejor || valor > e.mejor.valor) e.mejor = { id: pez.id, valor }
}
const esRaro = (p: Pez) => p.rareza !== 'comun' && p.rareza !== 'poco'

// ───────────── Pez de la canasta navideña ─────────────
const PEZ_CANASTA: [Rareza, number][] = [['comun', 40], ['poco', 27], ['raro', 17], ['epico', 10], ['legendario', 4.5], ['jefe', 1.5]]
// Mutaciones de tiempo limitado: solo salen en la canasta
const MUTANTE: Mutacion = { id: 'mutante', nombre: 'Mutante', emoji: '🧬', mult: 3, peso: 0 }
const FIESTERO: Mutacion = { id: 'fiestero', nombre: 'Fiestero', emoji: '🎉', mult: 3.5, peso: 0 }

/** 75% sin mutación · 16% Navideño · 6% Navideño + otra · 3% las tres. */
function mutacionesCanasta(): Mutacion[] {
  const t = Math.random()
  if (t < 0.03) return [NAVIDENO, MUTANTE, FIESTERO]
  if (t < 0.09) return [NAVIDENO, pick([MUTANTE, FIESTERO])]
  if (t < 0.25) return [NAVIDENO]
  return []
}

/** Entrega un pez según la suerte (de común a jefe) y lo guarda para vender. */
export async function regalarPezCanasta(jid: string, cuenta: { wallet: number }): Promise<string[]> {
  const e = await cargar(jid)
  let t = Math.random() * PEZ_CANASTA.reduce((a, x) => a + x[1], 0)
  const rareza = (PEZ_CANASTA.find(x => (t -= x[1]) < 0) || PEZ_CANASTA[0])[0]
  const pez: Pez = pick(PECES.filter(p => p.rareza === rareza))
  const muts = mutacionesCanasta()
  const valor = Math.round(muts.reduce((v, m) => v * m.mult, rand(pez.min, pez.max)))
  guardar(e, pez, valor)
  if (pez.rareza === 'jefe') e.jefes++
  const lineas = [`✦ ${pez.emoji} *${pez.nombre}* (${RAREZAS[pez.rareza].uno}) ≈ ${money(valor)}`]
  for (const m of muts) registrarMutacion(e, m, cuenta, lineas)
  revisarAcuario(e, cuenta, lineas)
  saveAccount(jid)
  return lineas
}

const pesca = crearTrabajo({
  clave: CLAVE,
  name: 'pesca',
  aliases: ['pescar', 'fish'],
  usage: '[zona] [jefe] [sigilo]',
  description: 'Pesca y guarda peces para venderlos en el mercado (cada 30 minutos; 1:30 en el evento)',
  categoria: CATEGORIA,
  emoji: '🎣',
  tituloExito: 'BUENA PESCA',
  tituloFallo: 'SE ROMPIÓ LA LÍNEA',
  emojiFallo: '💥',
  // 1:30 durante el evento (se lee en cada uso, no queda fijo)
  get cooldownMs() { return eventoActivo() ? EVENTO_COOLDOWN_MS : COOLDOWN_NORMAL_MS },
  exitos: [{ texto: 'Pescaste algo.', min: 1, max: 1 }],
  async validar({ sender, args }) {
    await cargarEvento()
    const e = await cargar(sender)
    const jefe = args.some(esJefe)
    if (!mejorCana(e)) return '🎣 No tienes caña. Compra una en *.tiendapesca* (la de madera cuesta poco).'
    const zArg = args.find(a => !esJefe(a) && !esSigilo(a))
    let z = mejorZona(e)
    if (zArg) {
      const pedida = buscarZona(zArg)
      if (!pedida) return '⚠️ No conozco esa zona. Usa *.zonaspesca*.'
      const b = bloqueo(e, pedida)
      if (b) return b
      z = pedida
    }
    if (jefe) {
      if (!tiene(e, 'carnadajefe')) return '🥩 Para el pez jefe necesitas *carne para jefes* (se desbloquea a las 25 pescas en *.tiendapesca*).'
    } else if (!carnadaPara(e, z)) return '🪱 Te quedaste sin carnada. Compra en *.tiendapesca*.'
    return null
  },
  async motor({ sender, cuenta, args }) {
    const e = await cargar(sender)
    const jefe = args.some(esJefe)
    const sigilo = !jefe && args.some(esSigilo)
    const zArg = args.find(a => !esJefe(a) && !esSigilo(a))
    const z = (zArg && buscarZona(zArg)) || mejorZona(e)
    const cana = mejorCana(e)!
    gastar(e, cana)
    e.pescas++
    anotarEvento(sender, 'pescas')
    const lineas = [`${z.emoji} *Zona* ›› ${z.nombre}${tiene(e, 'bote') && z.bote ? ' (en bote 🚤)' : ''}`]
    const esperaExtra = sigilo ? ESPERA_SIGILO : undefined
    if (eventoActivo()) lineas.push(`🎄 *Evento de pesca* ›› activo, termina en ${formatTime(eventoRestante())}`)
    if (sigilo) lineas.push('🤫 *Sigilo* ›› más suerte con peces raros y sin roturas (+10 min de espera)')

    // ───── Pez jefe: casi siempre escapa ─────
    if (jefe) {
      gastar(e, 'carnadajefe')
      e.inv[cana] = Math.max(0, (e.inv[cana] || 0) - 2) // pelear con un gigante desgasta la caña
      if (!e.inv[cana]) delete e.inv[cana]
      const boss = jefeDe(z)
      const p = Math.min(0.25, 0.1 + CALIDAD_CANA[cana] * 0.08 + (tiene(e, 'sonar') ? 0.03 : 0) + (tiene(e, 'bote') ? 0.03 : 0))
      lineas.push(`🥩 *Carne para jefes* ›› quedan ${e.inv.carnadajefe || 0}`, `🎣 *Caña* ›› ${e.inv[cana] || 0} usos restantes`, `🎯 *Probabilidad de captura* ›› ${Math.round(p * 100)}%`)
      if (Math.random() >= p) {
        e.escapados++
        saveAccount(sender)
        return { exito: false, monto: 0, pago: '🥩 *Perdida* ›› la carne y el anzuelo (sin pérdida de dinero)', relato: `${boss.emoji} *${boss.nombre}* mordió la carne, tiró con furia… y se llevó el anzuelo. Se escapó.`, lineas, titulo: 'EL JEFE ESCAPÓ', emoji: boss.emoji, tip: 'Mejor caña, sonar y bote suben la probabilidad.' }
      }
      e.jefes++
      anotarEvento(sender, 'peces_raros')
      const mutJ = mutacion()
      const valor = Math.round(valorDe(e, boss, z).valor * (mutJ?.mult || 1))
      guardar(e, boss, valor)
      if (mutJ) registrarMutacion(e, mutJ, cuenta, lineas)
      revisarAcuario(e, cuenta, lineas)
      saveAccount(sender)
      return { exito: true, monto: 0, xp: Math.max(1, Math.round(valor / 10)), victoria: true, pago: `${conMutacion(boss, mutJ)} guardado (≈ ${money(valor)})`, relato: `¡Lo lograste! Después de una pelea épica sacaste a ${conMutacion(boss, mutJ)}. Nadie en el muelle lo podía creer.`, lineas, titulo: '¡PEZ JEFE CAPTURADO!', emoji: boss.emoji, tip: 'Véndelo con *.venderpeces* cuando el mercado esté alto.' }
    }

    const carnada = carnadaPara(e, z)!
    gastar(e, carnada)
    const premium = carnada === 'carnadapro'
    const magica = carnada === 'carnadamagica'
    if (magica) lineas.push(`✨ *Carnada mágica* ›› quedan ${e.inv.carnadamagica || 0}`)
    lineas.push(`🎣 *Caña* ›› ${e.inv[cana] || 0} usos restantes`)

    // Se rompe la línea (en tormenta y madrugada hay más riesgo)
    let pRotura = 0.08 - CALIDAD_CANA[cana] * 0.04 + (z.rotura || 0)
    if (tiene(e, 'chaleco')) pRotura *= 0.6
    if (!sigilo && Math.random() < failChance(Math.max(0.01, pRotura), sender)) {
      e.roturas++
      gastar(e, cana) // se lleva un uso extra
      saveAccount(sender)
      return { exito: false, monto: Math.round(rand(30, 120) * z.mult), esperaExtra, relato: z.tormenta ? 'Un rayo cayó cerca y la tormenta reventó la línea. Se llevó la carnada… y parte de tu dignidad.' : 'Algo enorme mordió el anzuelo y la línea reventó. Se llevó la carnada… y parte de tu dignidad.', lineas, titulo: 'SE ROMPIÓ LA LÍNEA', emoji: '💥', tip: 'Con mejor caña y chaleco se rompe menos.' }
    }

    // Basura (con sigilo no sale: no haces ruido)
    if (!sigilo && Math.random() < 0.08) {
      saveAccount(sender)
      return { exito: true, victoria: false, monto: 0, xp: 1, pago: '🗑️ Basura (sin valor)', relato: pick(['Pescaste una bota vieja. Alguien la extrañará.', 'Sacaste una lata oxidada del fondo. El planeta te lo agradece.', 'Una bolsa de plástico se enredó en el anzuelo. Al menos la reciclaste.']), lineas, titulo: 'SOLO BASURA', emoji: '🥾' }
    }

    const pez = elegirPez(e, z, cana, { premium, magica, extra: (sigilo ? 2.5 : 0) + (((cuenta as any).profile?.suerteNavidad || 0) > Date.now() ? 1.5 : 0) })
    // En el evento 6 de cada 10 peces se sueltan del anzuelo, sea cual sea su rareza
    if (eventoActivo() && Math.random() < ESCAPE_EVENTO) {
      saveAccount(sender)
      return { exito: false, monto: 0, esperaExtra, pago: '💨 *Perdido* ›› se soltó del anzuelo (sin pérdida de dinero)', relato: `${pez.emoji} *${pez.nombre}* mordió, se sacudió y se soltó del anzuelo. Con el agua revuelta del evento, a 6 de cada 10 les pasa.`, lineas, titulo: 'SE ESCAPÓ', emoji: '💨', tip: 'En el evento pescas cada 1:30 min: insiste, 4 de cada 10 se quedan.' }
    }
    const { bono, valor: base } = valorDe(e, pez, z)
    const mut = mutacion()
    const valor = Math.round(base * (mut?.mult || 1))
    guardar(e, pez, valor)
    const r = RAREZAS[pez.rareza]
    if (esRaro(pez)) anotarEvento(sender, 'peces_raros')
    lineas.push(`${r.emoji} *Rareza* ›› ${r.uno}`)
    if (mut) registrarMutacion(e, mut, cuenta, lineas)
    if (bono) lineas.push(`🧊 *Equipo* ›› +${bono}% de valor`)
    revisarAcuario(e, cuenta, lineas)
    const prox = PRINCIPALES.find(x => x.desde > e.pescas)
    if (prox) lineas.push(`🌊 *Progreso* ›› ${fmt(e.pescas)} pescas (${prox.nombre} a las ${prox.desde}${prox.bote ? ' + bote' : ''})`)
    saveAccount(sender)
    const raro = mut?.id === NAVIDENO.id ? '¡PEZ NAVIDEÑO!' : pez.rareza === 'legendario' ? '¡PEZ LEGENDARIO!' : pez.rareza === 'epico' ? '¡CAPTURA ÉPICA!' : 'BUENA PESCA'
    return {
      exito: true, monto: 0, xp: Math.max(1, Math.round(valor / 10)), victoria: pez.rareza !== 'comun', esperaExtra,
      pago: `${conMutacion(pez, mut)} guardado (≈ ${money(valor)})`,
      relato: `Sacaste ${conMutacion(pez, mut)}. Quedó en tu hielera esperando buen precio.`,
      lineas, titulo: raro, emoji: mut ? mut.emoji : pez.emoji, tip: 'Mira los precios con *.mercadopeces* y véndelos con *.venderpeces*.'
    }
  }
})

// crearTrabajo copia la definición con "...def" y eso congela el getter en un número fijo.
// Se vuelve a poner el getter en el trabajo registrado para que el evento cambie el cooldown al instante.
const trabajoPesca = trabajosRegistrados.get(CLAVE)
if (trabajoPesca) Object.defineProperty(trabajoPesca, 'cooldownMs', { get: () => (eventoActivo() ? EVENTO_COOLDOWN_MS : COOLDOWN_NORMAL_MS), enumerable: true, configurable: true })

const [tienda, comprar, mochila] = crearTienda({
  clave: CLAVE,
  categoria: CATEGORIA,
  emoji: '🎣',
  tituloTienda: 'TIENDA DE PESCA',
  relatoTienda: 'Cañas que se desgastan, carnada que se acaba, un bote para ir al fondo, un abrigo para el hielo y carne para tentar a los jefes.',
  tituloMochila: 'TU EQUIPO DE PESCA',
  articulos: ARTICULOS,
  nombres: {
    tienda: ['tiendapesca', 'tiendapescador'],
    comprar: ['comprarpesca'],
    mochila: ['mochilapesca', 'equipopesca']
  },
  inicial,
  detalles: (e: EstadoPesca) => {
    const z = mejorZona(e)
    const guardados = Object.values(e.stock || {}).reduce((s, x) => s + x.n, 0)
    const valor = Object.entries(e.stock || {}).reduce((s, [id, x]) => s + x.valor * mercado(id), 0)
    const cols = COLECCIONES.filter(c => e.acuario?.[c.id]).length
    return [
      fila(z.emoji, 'Zona actual', z.nombre),
      fila('🎣', 'Pescas', fmt(e.pescas), `💥 ${plural(e.roturas, 'rotura', 'roturas')} · 👑 ${plural(e.jefes || 0, 'jefe', 'jefes')} (escaparon ${e.escapados || 0})`),
      fila('🧊', 'Peces guardados', guardados, `≈ ${money(Math.round(valor))} al precio de ahora`),
      fila('🏅', 'Colecciones', `${cols}/${COLECCIONES.length}`, 'completas'),
      ...(e.mejor ? [fila('🏆', 'Mejor captura', PEZ[e.mejor.id]?.nombre || '', money(e.mejor.valor))] : [])
    ]
  }
})

// ───────────── Mercado y ventas ─────────────
const mercadoCmd = {
  name: 'mercadopeces',
  aliases: ['mercadopesca', 'preciospeces'],
  category: CATEGORIA,
  description: 'Precios del mercado de peces ahora (cambian cada hora) y lo que tienes guardado',
  async run({ sender, reply }) {
    const e = await cargar(sender)
    const filas = Object.entries(e.stock).filter(([, s]) => s.n > 0)
    const lineas = (filas.length ? filas : PECES.filter(p => p.rareza !== 'jefe' && !p.zona).slice(0, 6).map(p => [p.id, { n: 0, valor: 0 }] as [string, Stock])).map(([id, s]) => {
      const p = PEZ[id], m = mercado(id)
      return s.n ? fila(p.emoji, `${p.nombre} x${s.n}`, `${flecha(m)} x${m.toFixed(2)}`, `ahora ${money(Math.round(s.valor * m))}`) : fila(p.emoji, p.nombre, `${flecha(m)} x${m.toFixed(2)}`)
    })
    const total = filas.reduce((t, [id, s]) => t + s.valor * mercado(id), 0)
    await reply(card({
      emoji: '📊', title: 'MERCADO DE PECES',
      story: 'Los compradores pagan entre un 70% y un 130% del valor de tu pez, y el precio cambia cada hora.',
      lines: [sec('🧊', 'TU PESCA'), '', ...lineas, ...(filas.length ? ['', fila('💰', 'Total ahora', money(Math.round(total)))] : [])],
      tip: filas.length ? ['Véndelo con *.venderpeces todo*', 'o *.venderpeces <pez> [cantidad]*', '📈 = buen momento'] : 'Aún no tienes peces guardados: pesca con *.pesca*'
    }))
  }
} satisfies Plugin

const vender = {
  name: 'venderpeces',
  aliases: ['venderpez', 'venderpesca', 'vendertodo'],
  usage: 'todo | <pez> [cantidad]',
  category: CATEGORIA,
  description: 'Vende tus peces guardados al precio del mercado de ahora',
  async run({ sender, args, account, reply }) {
    const e = await cargar(sender)
    const guardados = Object.entries(e.stock).filter(([, s]) => s.n > 0)
    if (!guardados.length) return reply('🧊 No tienes peces guardados. Pesca con *.pesca*.')
    if (!args.length) return reply('⚠️ Usa *.venderpeces todo* o *.venderpeces <pez> [cantidad]*. Mira precios con *.mercadopeces*.')
    const partes = [...args]
    let cantidad = Infinity
    if (partes.length > 1 && /^\d+$/.test(partes[partes.length - 1])) cantidad = Math.max(1, Number(partes.pop()))
    let objetivo: [string, Stock][]
    if (['todo', 'todos', 'all'].includes(sinTildes(partes[0]))) { objetivo = guardados; cantidad = Infinity }
    else {
      const pez = buscarPez(partes.join(' '))
      if (!pez || !e.stock[pez.id]?.n) return reply('⚠️ No tienes ese pez guardado. Mira lo que tienes con *.mercadopeces*.')
      objetivo = [[pez.id, e.stock[pez.id]]]
    }
    let total = 0
    let vendidos = 0
    const lineas: string[] = []
    for (const [id, s] of objetivo) {
      const k = Math.min(s.n, cantidad)
      const unidad = s.valor / s.n
      const m = mercado(id)
      const cobro = Math.round(unidad * k * m)
      s.n -= k; s.valor -= unidad * k
      if (s.n <= 0) delete e.stock[id]
      total += cobro
      vendidos += k
      lineas.push(fila(PEZ[id].emoji, `${PEZ[id].nombre} x${k}`, `+${money(cobro)}`, `${flecha(m)} mercado x${m.toFixed(2)}`))
    }
    account.wallet += total
    anotarEvento(sender, 'peces_vendidos', vendidos)
    saveAccount(sender)
    await reply(card({
      emoji: '💰', title: 'PECES VENDIDOS', story: 'Los compradores del muelle se pelearon por tu pescado.',
      lines: [...lineas, '', fila('🪙', 'Total', `+${money(total)}`), fila('⛁', 'Cartera', money(account.wallet))],
      tip: ['Los precios cambian cada hora', 'Guarda los peces y vende cuando 📈']
    }))
  }
} satisfies Plugin

// ───────────── Pesca express: 1 vez cada 24 horas, premio al azar, los peces buenos se escapan más ─────────────
const ESCAPE_EXPRESS: Record<Rareza, number> = { comun: 0.05, poco: 0.15, raro: 0.4, epico: 0.65, legendario: 0.85, jefe: 1 }
const express = {
  name: 'pescaexpress',
  aliases: ['pescaturbo', 'express'],
  usage: '[zona]',
  category: CATEGORIA,
  description: 'Pesca instantánea sin carnada con premio al azar (1 vez cada 24 horas; los peces buenos se escapan más)',
  async run({ sender, args, account, reply }) {
    await cargarEvento()
    const e = await cargar(sender)
    const cana = mejorCana(e)
    if (!cana) return reply('🎣 No tienes caña. Compra una en *.tiendapesca* (la de madera cuesta poco).')
    let z = mejorZona(e)
    if (args[0]) {
      const pedida = buscarZona(args[0])
      if (!pedida) return reply('⚠️ No conozco esa zona. Usa *.zonaspesca*.')
      const b = bloqueo(e, pedida)
      if (b) return reply(b)
      z = pedida
    }
    const espera = useCooldown(sender, account, 'pescaexpress', DIA_MS)
    if (espera > 0) return reply(waitText(espera))

    gastar(e, cana)
    e.pescas++
    anotarEvento(sender, 'pescas')
    const pez = elegirPez(e, z, cana, { extra: 0.6 + ((account.profile?.suerteNavidad || 0) > Date.now() ? 1.5 : 0) })
    const r = RAREZAS[pez.rareza]
    const { bono, valor: base } = valorDe(e, pez, z)
    const mut = mutacion() // en el evento también salen mutados
    const valor = Math.round(base * (0.8 + Math.random() * 0.7) * (mut?.mult || 1)) // premio al azar: de x0.8 a x1.5
    const lineas = [`${z.emoji} *Zona* ›› ${z.nombre}`, `🎣 *Caña* ›› ${e.inv[cana] || 0} usos restantes`, `${r.emoji} *Rareza* ›› ${r.uno}`, `🎯 *Prob. de que escape* ›› ${Math.round(ESCAPE_EXPRESS[pez.rareza] * 100)}%`]

    if (Math.random() < ESCAPE_EXPRESS[pez.rareza]) {
      const escamas = Math.round(valor * 0.08)
      account.wallet += escamas
      saveAccount(sender)
      return reply(card({
        emoji: '💨', title: 'SE ESCAPÓ',
        story: `${conMutacion(pez, mut)} se soltó del anzuelo justo cuando lo sacabas. Solo te quedaron unas escamas.`,
        lines: [...lineas, fila('🪙', 'Escamas vendidas', `+${money(escamas)}`)],
        tip: 'Mientras más raro el pez, más se escapa. Vuelves a intentar en 24 horas.'
      }))
    }

    guardar(e, pez, valor)
    if (esRaro(pez)) anotarEvento(sender, 'peces_raros')
    if (mut) registrarMutacion(e, mut, account, lineas)
    if (bono) lineas.push(`🧊 *Equipo* ›› +${bono}% de valor`)
    revisarAcuario(e, account, lineas)
    const xp = Math.max(1, Math.round(valor / 10))
    const { leveledUp, newLevel } = await addXp(sender, xp)
    saveAccount(sender)
    await reply(card({
      emoji: '⚡', title: 'PESCA EXPRESS',
      story: `Lanzaste y recogiste al instante: ${conMutacion(pez, mut)}. Quedó en tu hielera.`,
      lines: [fila(mut ? mut.emoji : pez.emoji, pez.nombre, `≈ ${money(valor)}`, 'guardado para vender'), ...lineas, fila('✨', 'Experiencia', `+${xp}`)],
      tip: ['Véndelo con *.venderpeces*', 'La próxima express es en 24 horas']
    }))
    if (leveledUp) await reply(avisoNivel(newLevel))
  }
} satisfies Plugin

// ───────────── Top de pescadores ─────────────
const top = {
  name: 'toppesca',
  aliases: ['toppescadores', 'toppescador', 'toppescadoras'],
  category: CATEGORIA,
  description: 'Ranking de los mejores pescadores por pescas y especies',
  async run({ reply }) {
    const filas = await topTrabajo(CLAVE, 'pescas', 'jefes')
    if (!filas.length) return reply('Todavía nadie ha pescado. Sé el primero con *.pesca*.')
    await reply(card({
      emoji: '🏆', title: 'TOP PESCADORES',
      story: 'Las personas que más veces han lanzado la caña.',
      lines: filas.map((f, i) => {
        const especies = Object.keys(f.e.capturas || {}).length
        const mejor = f.e.mejor && PEZ[f.e.mejor.id] ? `\n> 🏆 ${PEZ[f.e.mejor.id].emoji} ${PEZ[f.e.mejor.id].nombre} (${money(f.e.mejor.valor)})` : ''
        return `${medalla(i)} ${tag(f.jid)} ›› 🎣 ${plural(f.e.pescas, 'pesca', 'pescas')} · 🐠 ${especies}/${PECES.length} especies · 👑 ${f.e.jefes || 0}${mejor}`
      }),
      tip: 'Sube con *.pesca* y *.pescaexpress*'
    }), { mentions: filas.map(f => f.jid) })
  }
} satisfies Plugin

// ───────────── Colecciones y zonas ─────────────
const resumenColeccion = (e: EstadoPesca, c: Coleccion) => {
  const tengo = c.peces.filter(p => e.capturas[p.id]).length
  return fila(c.emoji, c.nombre, `${tengo}/${c.peces.length}`, e.acuario[c.id] ? `✅ bono cobrado (${money(c.bono)})` : `bono ${money(c.bono)}`)
}
const lineasMutaciones = (e: EstadoPesca) => {
  const n = e.mut[NAVIDENO.id] || 0
  const sig = BONOS_NAVIDAD.find(b => n < b.n)
  const otras = MUTACIONES.reduce((s, m) => s + (e.mut[m.id] || 0), 0)
  return [
    fila('🎄', 'Peces navideños', n, sig ? `próximo bono a los ${sig.n}: ${money(sig.bono)}` : '✅ todos los bonos cobrados'),
    fila('🧬', 'Otras mutaciones', otras, MUTACIONES.map(m => `${m.emoji}${e.mut[m.id] || 0}`).join(' '))
  ]
}
const acuario = {
  name: 'acuario',
  aliases: ['registropesca', 'pecesacuario', 'colecciones', 'albumpeces', 'libropesca'],
  usage: '[rareza o zona]',
  category: CATEGORIA,
  description: 'Tus colecciones de peces: completa una y cobra un bono',
  async run({ sender, args, reply }) {
    const e = await cargar(sender)
    if (args.length) {
      const c = buscarColeccion(args.join(' '))
      if (!c) return reply('⚠️ No encontré esa colección. Mira la lista con *.acuario*.')
      return reply(card({
        emoji: c.emoji, title: `COLECCIÓN: ${c.nombre.toUpperCase()}`,
        story: `Captura al menos un pez de cada especie y cobras ${money(c.bono)} (una sola vez).`,
        lines: [resumenColeccion(e, c), '', ...c.peces.map(p => (e.capturas[p.id] ? `${p.emoji} *${p.nombre}* ›› x${e.capturas[p.id]}` : `❔ *???* ›› ${RAREZAS[p.rareza].emoji} ${RAREZAS[p.rareza].uno}`))],
        tip: 'Los jefes salen con *.pesca <zona> jefe*'
      }))
    }
    await reply(card({
      emoji: '🐠', title: 'TUS COLECCIONES',
      story: 'Captura al menos un pez de cada especie de una colección y cobras su bono (una sola vez). Los jefes cuentan aparte.',
      lines: [sec('🏅', 'POR RAREZA'), '', ...POR_RAREZA.map(c => resumenColeccion(e, c)), '', sec('🌊', 'POR ZONA'), '', ...POR_ZONA.map(c => resumenColeccion(e, c)), '', sec('🎄', 'MUTACIONES DEL EVENTO'), '', ...lineasMutaciones(e)],
      tip: ['Mira una con *.acuario <zona o rareza>*', 'Ej: *.acuario hielo* o *.acuario raros*']
    }))
  }
} satisfies Plugin

const zonas = {
  name: 'zonaspesca',
  aliases: ['zonapesca', 'climapesca'],
  category: CATEGORIA,
  description: 'Zonas de pesca, su dificultad y qué necesitas para entrar',
  async run({ sender, reply }) {
    await cargarEvento()
    const e = await cargar(sender)
    const fil = (z: Zona) => fila(z.emoji, z.nombre, estadoCorto(e, z), `valor x${z.mult} · ${z.dif} · id: *${z.id}*${z.rotura ? ' · ⚠️ la línea se rompe más' : ''}`)
    await reply(card({
      emoji: '🌊', title: 'ZONAS DE PESCA',
      story: `Cada zona multiplica el precio de tus peces. Las especiales tienen peces propios y reglas: horario, clima o equipo. Son las ${hh(horaMX())} en México y hace ${CLIMA_TEXTO[clima()]} (cambia cada hora).${eventoActivo() ? `\n🎄 *Evento de pesca activo*: termina en ${formatTime(eventoRestante())}.` : ''}`,
      lines: [sec('🌊', 'LÍNEA PRINCIPAL'), '', ...PRINCIPALES.map(fil), '', sec('✨', 'ZONAS ESPECIALES'), '', ...ZONAS.filter(z => z.especial).map(fil)],
      tip: ['Elige con *.pesca <zona>*', 'Jefe de la zona: *.pesca <zona> jefe*', 'Peces raros: *.pesca <zona> sigilo*']
    }))
  }
} satisfies Plugin

const menu = {
  name: 'menupesca',
  aliases: ['menupescador'],
  category: CATEGORIA,
  description: 'Menú de pesca: todos sus comandos',
  run: ({ reply }) => reply(menuTrabajo({
    emoji: '🎣', titulo: 'MENÚ DE PESCA',
    historia: 'Pesca en río, lago, mar, hielo, de noche o en plena tormenta. Guarda tus peces, véndelos cuando el mercado esté alto y completa colecciones. Entra en *.allw*, *.oficios*, tu *.sueldo* y las misiones de economía.',
    comandos: [
      ['.pesca [zona] [jefe] [sigilo]', 'Lanza la caña (cada 30 minutos). "jefe" tienta al pez gigante; "sigilo" busca peces raros, sin roturas, pero espera 10 min más'],
      ['.pescaexpress [zona]', 'Pesca instantánea sin carnada, 1 vez cada 24 horas. Los peces buenos se escapan más'],
      ['.mercadopeces', 'Precios de hoy y lo que tienes guardado'],
      ['.venderpeces todo | <pez> [cantidad]', 'Vende tus peces al precio del mercado'],
      ['.acuario [zona o rareza]', 'Tus colecciones y sus bonos'],
      ['.zonaspesca', 'Zonas, dificultad, horario y clima de ahora'],
      ['.toppesca', 'Ranking de los mejores pescadores'],
      ['.tiendapesca', 'Cañas, carnadas (incluida la mágica), bote, abrigo y equipo'],
      ['.comprarpesca <artículo> [cantidad]', 'Compra en la tienda'],
      ['.mochilapesca', 'Tu equipo, zona y mejor captura']
    ],
    tips: ['🎄 En el evento de pesca: espera de 1:30 min, 6 de cada 10 peces se escapan y todos salen mutados (la mutación navideña da bonos).', 'Sin caña o sin carnada no puedes pescar.', 'El pez jefe casi siempre escapa: la carne se pierde, pero el premio es enorme.', 'La carnada mágica se usa sola y garantiza un pez raro o épico.']
  }))
} satisfies Plugin

export default [pesca, menu, mercadoCmd, vender, express, top, acuario, zonas, tienda, comprar, mochila] satisfies Plugin[]
