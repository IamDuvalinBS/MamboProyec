import { config } from '../../core/config.js'
import { fmt, money, rand, tag, formatTime, getTarget } from '../../core/utils.js'
import { card } from '../../core/style.js'
import { col, getAccount, addCoins, saveAccount, useCooldown, flushAccounts } from '../../core/database.js'
import { getProfile, addXp } from '../../core/profile.js'
import type { Account, Ctx, Plugin } from '../../core/types.js'
import { trabajosRegistrados } from './oficios.js'
import { contadoresCarrera } from './sueldo.js'
import { log, errMsg } from '../../core/logger.js'

// ═════════ Misiones e insignias ═════════
// tareas, hitos y los ganchos que registran el avance.
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Lógica y ganchos ─────────────

// ═════════ Código compartido (d-logros-datos) ═════════
// Tablas de las misiones y metas de economía (.tareas / .hitos). Premios y textos del bot anterior.

export interface Premio { dinero?: number; xp?: number }
export interface Tramo extends Premio { meta: number }

const HORA_MS = 3_600_000
export const VIDA_DIARIAS_MS = 24 * HORA_MS
export const MISIONES_POR_DIA = 3
export const BONO_DIARIO: Premio = { dinero: 15000, xp: 250 }

// ───────────── Insignias por patrimonio (mano + banco) ─────────────
export const HITOS = ([
  ['h1m', 1_000_000, '🥉', 'Primer Millón', 50_000, 5_000],
  ['h2m', 2_000_000, '🥈', 'Dos Millones', 120_000, 10_000],
  ['h5m', 5_000_000, '🥇', 'Cinco Millones', 250_000, 20_000],
  ['h10m', 10_000_000, '💎', 'Diez Millones', 500_000, 30_000],
  ['h25m', 25_000_000, '👑', 'Magnate', 1_250_000, 40_000],
  ['h50m', 50_000_000, '🏦', 'Banquero', 2_500_000, 50_000],
  ['h100m', 100_000_000, '🌟', 'Centimillonario', 5_000_000, 60_000],
  ['h250m', 250_000_000, '🏰', 'Tycoon', 10_000_000, 70_000],
  ['h500m', 500_000_000, '🔱', 'Leyenda Financiera', 15_000_000, 85_000],
  ['h1000m', 1_000_000_000, '🌌', 'Billonario', 20_000_000, 100_000]
] as [string, number, string, string, number, number][]).map(([id, meta, emoji, nombre, dinero, xp]) => ({ id, meta, emoji, nombre, dinero, xp }))

// ───────────── Metas permanentes (se acumulan siempre) ─────────────
export interface Cadena {
  id: string; emoji: string; nombre: string; stat: string; como: string
  texto: (n: number) => string
  tramos: Tramo[]
  /** Para metas que leen un contador ya guardado por el trabajo (cuentan también lo hecho antes). */
  leer?: (trabajos: Record<string, any>) => number
}

const tramos = (...r: [number, number, number][]): Tramo[] => r.map(([meta, dinero, xp]) => ({ meta, dinero, xp }))
const veces = (n: number, uno: string, varios: string) => `${fmt(n)} ${n === 1 ? uno : varios}`

export const CADENAS: Cadena[] = [
  { id: 'trabajos', emoji: '⛏️', nombre: 'Trabajador', stat: 'trabajos', como: '.trabajar, .minar, .uber, .allw…', texto: n => `Realiza ${fmt(n)} trabajos`,
    tramos: tramos([25, 30_000, 500], [100, 100_000, 2_000], [500, 500_000, 10_000], [2000, 2_000_000, 40_000]) },
  { id: 'daily', emoji: '🌻', nombre: 'Constante', stat: 'dailies', como: '.daily', texto: n => `Reclama ${fmt(n)} veces tu .daily`,
    tramos: tramos([7, 50_000, 1_000], [30, 250_000, 5_000], [100, 1_000_000, 20_000], [365, 5_000_000, 25_000]) },
  { id: 'semanal', emoji: '📆', nombre: 'Paciente', stat: 'semanales', como: '.semanal', texto: n => `Reclama ${fmt(n)} veces tu .semanal`,
    tramos: tramos([4, 100_000, 2_000], [26, 1_000_000, 20_000]) },
  { id: 'apuestas', emoji: '🎰', nombre: 'Apostador', stat: 'apuestas', como: '.apuesta, .ruleta, .dado…', texto: n => `Juega ${fmt(n)} apuestas`,
    tramos: tramos([25, 40_000, 800], [150, 300_000, 4_000], [750, 1_500_000, 20_000]) },
  { id: 'ganadas', emoji: '🍀', nombre: 'Afortunado', stat: 'apuestas_ganadas', como: '.apuesta, .ruleta, .dado…', texto: n => `Gana ${fmt(n)} apuestas`,
    tramos: tramos([10, 50_000, 1_000], [75, 400_000, 6_000], [300, 2_000_000, 25_000]) },
  { id: 'depositos', emoji: '🏛️', nombre: 'Ahorrador', stat: 'depositos', como: '.dep <cantidad>', texto: n => `Haz ${fmt(n)} depósitos en el banco`,
    tramos: tramos([10, 20_000, 300], [100, 200_000, 3_000]) },
  { id: 'transferencias', emoji: '🤝', nombre: 'Generoso', stat: 'transferencias', como: '.transferir <cantidad> @usuario', texto: n => `Haz ${fmt(n)} transferencias a otras personas`,
    tramos: tramos([5, 30_000, 500], [50, 300_000, 4_000]) },
  { id: 'negocios', emoji: '🏪', nombre: 'Empresario', stat: 'negocios_cobros', como: '.ngreclamar', texto: n => `Cobra ${fmt(n)} veces las ganancias de tus negocios`,
    tramos: tramos([10, 100_000, 2_000], [100, 1_000_000, 15_000]) },
  { id: 'ganado', emoji: '📈', nombre: 'Fortuna', stat: 'ganado', como: 'trabajos, apuestas, daily, negocios…', texto: n => `Gana ${fmt(n)} ${config.currency} en total con tus actividades`,
    tramos: tramos([1_000_000, 50_000, 2_000], [10_000_000, 500_000, 10_000], [100_000_000, 5_000_000, 20_000]) },
  { id: 'jornadas', emoji: '📅', nombre: 'Puntual', stat: 'dias_trabajados', como: 'cualquier trabajo (hacer varios el mismo día cuenta 1)', texto: n => `Trabaja ${fmt(n)} días distintos`,
    tramos: tramos([7, 40_000, 800], [30, 200_000, 4_000], [100, 1_000_000, 20_000]) },
  { id: 'sueldos', emoji: '💼', nombre: 'Asalariado', stat: 'sueldos', como: '.sueldo', texto: n => `Cobra ${veces(n, 'sueldo', 'sueldos')} semanales con .sueldo`,
    tramos: tramos([1, 30_000, 500], [4, 150_000, 3_000], [12, 600_000, 12_000]) },
  { id: 'misiones', emoji: '📋', nombre: 'Misionero', stat: 'misiones_cobradas', como: '.tareas cobrar', texto: n => `Cobra ${fmt(n)} misiones diarias`,
    tramos: tramos([20, 80_000, 1_500], [100, 500_000, 8_000]) },
  { id: 'trivias', emoji: '🧠', nombre: 'Sabelotodo', stat: 'trivias', como: '.trivia', texto: n => `Juega ${fmt(n)} trivias`,
    tramos: tramos([20, 40_000, 700], [100, 250_000, 4_000]) },
  { id: 'cofres', emoji: '🧰', nombre: 'Cazatesoros', stat: 'cofres', como: '.cofre', texto: n => `Abre ${fmt(n)} cofres`,
    tramos: tramos([10, 60_000, 1_000], [50, 400_000, 6_000]) },
  { id: 'pescador', emoji: '🎣', nombre: 'Pescador', stat: 'pescas', como: '.pesca, .pescaexpress', texto: n => `Pesca ${fmt(n)} veces`,
    tramos: tramos([25, 30_000, 500], [150, 200_000, 3_000], [600, 1_000_000, 15_000]) },
  { id: 'cazararos', emoji: '🐋', nombre: 'Cazador de raros', stat: 'peces_raros', como: '.pesca', texto: n => `Captura ${fmt(n)} peces raros o mejores`,
    tramos: tramos([10, 50_000, 800], [75, 400_000, 6_000], [300, 2_000_000, 25_000]) },
  { id: 'pecestotal', emoji: '🐟', nombre: 'Gran pescador', stat: 'peces_total', como: '.pesca, .pescaexpress', texto: n => `Captura ${fmt(n)} peces en total`,
    leer: t => Object.values<number>(t.pesca?.capturas || {}).reduce((a, n) => a + n, 0),
    tramos: tramos([100, 100_000, 1_000], [500, 500_000, 5_000], [1000, 1_500_000, 15_000]) },
  { id: 'jefes', emoji: '👑', nombre: 'Cazajefes', stat: 'jefes', como: '.pesca jefe', texto: n => `Pesca ${fmt(n)} jefes`,
    leer: t => t.pesca?.jefes || 0,
    tramos: tramos([5, 150_000, 1_500], [25, 800_000, 7_500], [50, 2_000_000, 20_000]) },
  { id: 'bebe', emoji: '🍼', nombre: 'Niñera de oro', stat: 'turnos_ninero', como: '.niñero', texto: n => `Cuida a la bebé ${fmt(n)} veces`,
    leer: t => t['niñero']?.turnos || 0,
    tramos: tramos([100, 150_000, 1_500], [500, 800_000, 7_500], [1000, 2_500_000, 20_000]) },
  { id: 'gastador', emoji: '🛍️', nombre: 'Gran derrochador', stat: 'gastado', como: 'compras en cualquier tienda del bot', texto: n => `Gasta ${fmt(n)} ${config.currency} en compras`,
    tramos: tramos([1_000_000_000, 0, 70_000]) }
]

const progresoDe = (eco: { stats: Record<string, number>; trabajos?: Record<string, any> }, c: Cadena) =>
  c.leer ? c.leer(eco.trabajos || {}) : eco.stats[c.stat] || 0

// ───────────── Misiones diarias (se sortean 3 de estas) ─────────────
export interface MisionDef {
  id: string; como: string; evento: string
  rango: [number, number] // veces que se pide
  unidad?: number // multiplicador de la meta
  dinero: number; xp: number // premio por cada "vez"
  espera?: { clave: string; ms: number } // comando con cooldown: solo sale si se podrá volver a usar hoy
  requiere?: 'negocios'
  texto: (m: number) => string
}

const vez = (m: number, uno: string, varios: string) => `${m} ${m === 1 ? uno : varios}`

export const POOL: MisionDef[] = [
  { id: 'trabajo', como: '.trabajar, .minar, .uber, .allw…', evento: 'trabajos', rango: [3, 6], dinero: 4000, xp: 60, texto: m => `Trabaja ${vez(m, 'vez', 'veces')}` },
  { id: 'ganar', como: 'trabajos, apuestas, .daily…', evento: 'ganado', rango: [3, 10], unidad: 10_000, dinero: 2000, xp: 25, texto: m => `Gana ${fmt(m)} ${config.currency} entre trabajos, apuestas y recompensas` },
  { id: 'apostar', como: '.apuesta, .ruleta, .dado…', evento: 'apuestas', rango: [2, 5], dinero: 2500, xp: 40, texto: m => `Juega ${vez(m, 'apuesta', 'apuestas')}` },
  { id: 'ganarapuesta', como: '.apuesta, .ruleta, .dado…', evento: 'apuestas_ganadas', rango: [1, 3], dinero: 6000, xp: 80, texto: m => `Gana ${vez(m, 'apuesta', 'apuestas')}` },
  { id: 'depositar', como: '.dep <cantidad>', evento: 'depositos', rango: [1, 3], dinero: 1500, xp: 25, texto: m => `Deposita dinero en el banco ${vez(m, 'vez', 'veces')}` },
  { id: 'transferir', como: '.transferir <cantidad> @usuario', evento: 'transferencias', rango: [1, 2], dinero: 3000, xp: 40, texto: m => `Haz ${vez(m, 'transferencia', 'transferencias')} a otra persona` },
  { id: 'daily', como: '.daily', evento: 'dailies', rango: [1, 1], dinero: 5000, xp: 80, espera: { clave: 'daily', ms: 24 * HORA_MS }, texto: () => 'Reclama tu recompensa .daily' },
  { id: 'cofre', como: '.cofre', evento: 'cofres', rango: [1, 1], dinero: 6000, xp: 100, espera: { clave: 'cofre', ms: 24 * HORA_MS }, texto: () => 'Abre tu .cofre' },
  { id: 'negocios', como: '.ngreclamar', evento: 'negocios_cobros', rango: [1, 1], dinero: 8000, xp: 120, requiere: 'negocios', texto: () => 'Cobra las ganancias de tus negocios' },
  { id: 'trivia', como: '.trivia', evento: 'trivias', rango: [1, 2], dinero: 3000, xp: 50, texto: m => `Juega ${vez(m, 'trivia', 'trivias')}` },
  { id: 'pescar', como: '.pesca, .pescaexpress', evento: 'pescas', rango: [2, 4], dinero: 4500, xp: 70, texto: m => `Pesca ${vez(m, 'vez', 'veces')}` },
  { id: 'pezraro', como: '.pesca, .pescaexpress', evento: 'peces_raros', rango: [1, 2], dinero: 9000, xp: 130, texto: m => `Captura ${vez(m, 'pez raro o mejor', 'peces raros o mejores')}` },
  { id: 'venderpeces', como: '.venderpeces', evento: 'peces_vendidos', rango: [2, 6], dinero: 1200, xp: 20, texto: m => `Vende ${vez(m, 'pez', 'peces')} en el mercado` }
]

// ═════════ Código compartido (d-logros) ═════════
// Misiones diarias, metas permanentes e insignias de patrimonio. Todo vive en account.profile.eco (igual que antes).

export const CLAVE_DIARIAS = 'misioneseco'
/** Comandos que no cuentan como actividad (se comparan con el nombre principal). */
export const COMANDOS_LOGROS = new Set(['tareas', 'hitos', 'logros'])
const CATEGORIAS_LOGROS = new Set(['economia', 'trabajos', 'apuestas', 'negocios', 'Pesca', 'Niñero'])
const CATEGORIAS_GANANCIA = new Set(['economia', 'trabajos', 'apuestas', 'Pesca'])
const POOL_POR_ID = new Map(POOL.map(m => [m.id, m]))

interface MisionGuardada { id: string; meta: number; avance: number; cobrada: boolean; avisada: boolean; dinero: number; xp: number }
interface Diarias { lista: MisionGuardada[]; bono: boolean }
interface Eco {
  stats: Record<string, number>
  fijas: Record<string, number>
  fAv: Record<string, number>
  hitos: Record<string, number>
  diarias?: Diarias
  hitosRevisados?: boolean
  [k: string]: any
}
interface Entrega { dinero: number; xp: number; subioNivel: boolean; nivel: number }

export const barra = (avance: number, meta: number) => {
  const llenos = Math.max(0, Math.min(10, Math.floor((avance / meta) * 10)))
  return '▰'.repeat(llenos) + '▱'.repeat(10 - llenos)
}

export const fechaCorta = (ms: number) =>
  new Date(ms).toLocaleDateString('es-MX', { timeZone: process.env.GACHA_ZONA || 'America/Mexico_City', day: '2-digit', month: 'short', year: 'numeric' })

export async function ecoDe(jid: string): Promise<Eco> {
  const p = await getProfile(jid)
  if (!p.eco || typeof p.eco !== 'object') p.eco = {}
  for (const k of ['stats', 'fijas', 'fAv', 'hitos']) p.eco[k] ||= {}
  return p.eco
}

const sumar = (eco: Eco, clave: string, n = 1) => { eco.stats[clave] = (eco.stats[clave] || 0) + n }
const patrimonioDe = (acc: Account) => (acc.wallet || 0) + (acc.bank || 0)
export const patrimonio = async (jid: string) => patrimonioDe(await getAccount(jid))

export function premioEnTexto(p: Premio) {
  return [p.dinero && money(p.dinero), p.xp && `${fmt(p.xp)} XP`].filter(Boolean).join(' + ')
}
export const bonoTexto = () => premioEnTexto(BONO_DIARIO)

// ───────────── Misiones diarias ─────────────
function viable(def: MisionDef, acc: Account, ahora: number) {
  if (def.requiere === 'negocios') return Object.keys(acc.negocios || {}).length > 0
  if (!def.espera) return true
  return (acc.cooldowns[def.espera.clave] || 0) + def.espera.ms <= ahora + VIDA_DIARIAS_MS - 2 * 3_600_000
}

function generarDiarias(acc: Account): Diarias {
  const ahora = Date.now()
  const candidatas = POOL.filter(def => viable(def, acc, ahora)).sort(() => Math.random() - 0.5)
  const lista = candidatas.slice(0, MISIONES_POR_DIA).map(def => {
    const k = rand(...def.rango)
    return { id: def.id, meta: k * (def.unidad || 1), avance: 0, cobrada: false, avisada: false, dinero: k * def.dinero, xp: k * def.xp }
  })
  return { lista, bono: false }
}

async function diariasVigentes(jid: string) {
  const eco = await ecoDe(jid)
  const restante = useCooldown(jid, await getAccount(jid), CLAVE_DIARIAS, VIDA_DIARIAS_MS)
  if (!restante || !eco.diarias) {
    eco.diarias = generarDiarias(await getAccount(jid))
    saveAccount(jid)
  }
  return { diarias: eco.diarias, restante: restante || VIDA_DIARIAS_MS }
}

export async function misionesDiarias(jid: string) {
  const { diarias, restante } = await diariasVigentes(jid)
  const lista = diarias.lista
    .filter(m => POOL_POR_ID.has(m.id))
    .map(m => ({ ...m, texto: POOL_POR_ID.get(m.id)!.texto(m.meta), como: POOL_POR_ID.get(m.id)!.como, completa: m.avance >= m.meta }))
  return { lista, restante, bono: diarias.bono, todasCobradas: lista.length > 0 && lista.every(m => m.cobrada) }
}

export async function cadenasDe(jid: string) {
  const eco = await ecoDe(jid)
  return CADENAS.map(c => {
    const progreso = progresoDe(eco, c)
    const cobrados = eco.fijas[c.id] || 0
    const tramo = c.tramos[cobrados] || null
    return { ...c, progreso, cobrados, total: c.tramos.length, tramo, completa: !tramo, lista: !!tramo && progreso >= tramo.meta }
  })
}

export async function hitosDe(jid: string) {
  const eco = await ecoDe(jid)
  return HITOS.map(h => ({ ...h, logrado: eco.hitos[h.id] || 0 }))
}

// ───────────── Premios ─────────────
const entregaVacia = (): Entrega => ({ dinero: 0, xp: 0, subioNivel: false, nivel: 0 })

async function entregar(jid: string, p: Premio, total: Entrega) {
  if (p.dinero) await addCoins(jid, p.dinero)
  total.dinero += p.dinero || 0
  total.xp += p.xp || 0
  if (p.xp) {
    const r = await addXp(jid, p.xp)
    total.subioNivel ||= r.leveledUp
    total.nivel = r.newLevel
  }
}

export function lineasDeEntrega(t: Entrega) {
  const lineas: string[] = []
  if (t.dinero) lineas.push(`💴 *Dinero* ›› +${money(t.dinero)}`)
  if (t.xp) lineas.push(`✨ *Experiencia* ›› +${fmt(t.xp)} XP`)
  if (t.subioNivel) lineas.push(`🎉 *Nivel* ›› Subiste al nivel ${t.nivel}`)
  return lineas
}

export async function cobrarTodo(jid: string) {
  const eco = await ecoDe(jid)
  const total = entregaVacia()
  const r = { diarias: [] as string[], fijas: [] as string[], bono: false, total }
  const { diarias } = await diariasVigentes(jid)

  for (const m of diarias.lista) {
    const def = POOL_POR_ID.get(m.id)
    if (!def || m.cobrada || m.avance < m.meta) continue
    m.cobrada = true
    await entregar(jid, m, total)
    sumar(eco, 'misiones_cobradas')
    r.diarias.push(def.texto(m.meta))
  }

  if (diarias.lista.length > 0 && diarias.lista.every(m => m.cobrada) && !diarias.bono) {
    diarias.bono = r.bono = true
    sumar(eco, 'dias_completos')
    await entregar(jid, BONO_DIARIO, total)
  }

  for (const c of CADENAS) {
    let cobrados = eco.fijas[c.id] || 0
    const progreso = progresoDe(eco, c)
    for (; cobrados < c.tramos.length && progreso >= c.tramos[cobrados].meta; cobrados++) {
      await entregar(jid, c.tramos[cobrados], total)
      r.fijas.push(`${c.emoji} ${c.nombre} ${cobrados + 1}/${c.tramos.length}`)
    }
    eco.fijas[c.id] = cobrados
  }

  if (r.diarias.length || r.fijas.length || r.bono) saveAccount(jid)
  return r
}

export async function revisarHitos(jid: string) {
  const actual = patrimonioDe(await getAccount(jid))
  const eco = await ecoDe(jid)
  const nuevos: typeof HITOS = []
  const total = entregaVacia()
  for (const h of HITOS) {
    if (eco.hitos[h.id]) continue
    if (actual < h.meta) break
    await entregar(jid, h, total)
    eco.hitos[h.id] = Date.now()
    nuevos.push(h)
  }
  if (nuevos.length || !eco.hitosRevisados) {
    eco.hitosRevisados = true
    saveAccount(jid)
  }
  return { nuevos, total }
}

// ───────────── Enganche con los comandos (antes / después) ─────────────
export interface Antes { wallet: number; bank: number; cooldowns: Record<string, number>; carrera?: { jornadas: number; sueldos: number } }

/** Foto de la cuenta antes del comando (solo si el comando cuenta para las misiones). */
export function antesDeComando({ cmd, account }: Ctx): Antes | null {
  if (!cmd || !CATEGORIAS_LOGROS.has(cmd.category!) || COMANDOS_LOGROS.has(cmd.name!)) return null
  const c = account.profile?.eco?.carrera
  return { wallet: account.wallet || 0, bank: account.bank || 0, cooldowns: { ...account.cooldowns }, carrera: { jornadas: c?.jornadas || 0, sueldos: c?.sueldos || 0 } }
}

// Eventos que un comando avisa por su cuenta (la pesca sabe qué pez salió; no se deduce de un antes/después).
const eventosPropios = new Map<string, { tipo: string; cantidad?: number }[]>()
export function anotarEvento(jid: string, tipo: string, cantidad = 1) {
  const lista = eventosPropios.get(jid) || []
  if (lista.length > 50) lista.length = 0 // por si un comando fuera del enganche los dejó sin contar
  lista.push({ tipo, cantidad })
  eventosPropios.set(jid, lista)
}

async function eventosDe({ cmd, account, sender }: Ctx, antes: Antes) {
  const eventos: { tipo: string; cantidad?: number }[] = eventosPropios.get(sender) || []
  eventosPropios.delete(sender)
  const cambio = (clave: string) => (account.cooldowns[clave] || 0) !== (antes.cooldowns[clave] || 0)
  const dMano = (account.wallet || 0) - antes.wallet
  const dBanco = (account.bank || 0) - antes.bank
  const dTotal = dMano + dBanco

  for (const clave of trabajosRegistrados.keys()) if (cambio(clave)) eventos.push({ tipo: 'trabajos' })
  for (const [clave, tipo] of [['daily', 'dailies'], ['semanal', 'semanales'], ['cofre', 'cofres'], ['trivia', 'trivias']]) if (cambio(clave)) eventos.push({ tipo })

  const carrera = await contadoresCarrera(sender)
  const antesCarrera = antes.carrera!
  if (carrera.jornadas > antesCarrera.jornadas) eventos.push({ tipo: 'dias_trabajados', cantidad: carrera.jornadas - antesCarrera.jornadas })
  if (carrera.sueldos > antesCarrera.sueldos) eventos.push({ tipo: 'sueldos', cantidad: carrera.sueldos - antesCarrera.sueldos })

  if (cmd!.category === 'apuestas' && dMano !== 0) {
    eventos.push({ tipo: 'apuestas' })
    if (dMano > 0) eventos.push({ tipo: 'apuestas_ganadas' })
  }
  if (cmd!.name === 'depositar' && dBanco > 0) eventos.push({ tipo: 'depositos' })
  if (cmd!.name === 'transferir' && dMano < 0) eventos.push({ tipo: 'transferencias' })
  if (cmd!.name === 'ngreclamar' && dTotal > 0) eventos.push({ tipo: 'negocios_cobros' })
  if (dTotal > 0 && CATEGORIAS_GANANCIA.has(cmd!.category!) && cmd!.name !== 'prestamo') eventos.push({ tipo: 'ganado', cantidad: dTotal })
  return eventos
}

async function registrarEventos(jid: string, eventos: { tipo: string; cantidad?: number }[]) {
  const eco = await ecoDe(jid)
  const { diarias } = await diariasVigentes(jid)
  for (const e of eventos) {
    const cantidad = e.cantidad ?? 1
    sumar(eco, e.tipo, cantidad)
    for (const m of diarias.lista) {
      if (POOL_POR_ID.get(m.id)?.evento === e.tipo && !m.cobrada) m.avance = Math.min(m.meta, m.avance + cantidad)
    }
  }
  saveAccount(jid)
}

async function nuevasCompletadas(jid: string) {
  const eco = await ecoDe(jid)
  const { diarias } = await diariasVigentes(jid)
  const completadas: string[] = []
  for (const m of diarias.lista) {
    const def = POOL_POR_ID.get(m.id)
    if (def && !m.avisada && m.avance >= m.meta) {
      m.avisada = true
      completadas.push(def.texto(m.meta))
    }
  }
  for (const c of CADENAS) {
    const progreso = progresoDe(eco, c)
    const logrados = c.tramos.filter(t => progreso >= t.meta).length
    const avisados = eco.fAv[c.id] || 0
    for (let i = avisados; i < logrados; i++) completadas.push(`${c.nombre}: ${c.texto(c.tramos[i].meta)}`)
    if (logrados > avisados) eco.fAv[c.id] = logrados
  }
  if (completadas.length) saveAccount(jid)
  return completadas
}

function textoAvisos(jid: string, completadas: string[], hitos: Awaited<ReturnType<typeof revisarHitos>>) {
  const partes: string[] = []
  if (completadas.length) {
    partes.push(card({
      emoji: '📋',
      title: 'MISIÓN COMPLETADA',
      story: `${tag(jid)} completó ${completadas.length === 1 ? 'una misión' : `${completadas.length} misiones`} de economía.`,
      lines: completadas.map(t => `> ✅ *${t}*`),
      tip: 'Cobra tu recompensa con *.tareas cobrar*.'
    }))
  }
  if (hitos.nuevos.length) {
    const lineas = hitos.nuevos.map(h => `${h.emoji} *${h.nombre}* ›› ${money(h.meta)}`)
    const entrega = lineasDeEntrega(hitos.total)
    partes.push(card({
      emoji: '🏅',
      title: 'NUEVA INSIGNIA DE MONEDAS',
      story: `${tag(jid)} alcanzó ${hitos.nuevos.length === 1 ? 'una nueva meta' : `${hitos.nuevos.length} metas`} de patrimonio.`,
      lines: entrega.length ? [...lineas, '', ...entrega] : lineas,
      tip: 'Usa *.hitos* para ver tus insignias de monedas.'
    }))
  }
  return partes.join('\n\n')
}

export async function despuesDeComando(ctx: Ctx, antes: Antes) {
  const { sender, reply } = ctx
  const eventos = await eventosDe(ctx, antes)
  let completadas: string[] = []
  if (eventos.length) {
    await registrarEventos(sender, eventos)
    completadas = await nuevasCompletadas(sender)
  }
  const hitos = await revisarHitos(sender)
  if (completadas.length || hitos.nuevos.length) await reply({ text: textoAvisos(sender, completadas, hitos), mentions: [sender] })
}

// ───────────── Recuperar misiones (owner) ─────────────
const ESPERAS_POR_EVENTO: Record<string, string[]> = { cofres: ['cofre'], dailies: ['daily'], semanales: ['semanal'], trivias: ['trivia'] }

export async function recuperarMisionesDiarias() {
  await flushAccounts()
  const ahora = Date.now()
  const resumen = { cuentas: 0, misiones: 0, revisadas: 0 }
  const docs = await col('accounts').find({ 'profile.eco.diarias': { $exists: true } }).toArray()
  for (const { _id } of docs) {
    const jid = String(_id)
    const acc = await getAccount(jid)
    const diarias: Diarias | undefined = acc.profile?.eco?.diarias
    const inicio = acc.cooldowns[CLAVE_DIARIAS]
    if (!diarias || !Array.isArray(diarias.lista) || !inicio || ahora - inicio >= VIDA_DIARIAS_MS) continue
    resumen.revisadas++
    let cambios = 0
    for (const m of diarias.lista) {
      const def = POOL_POR_ID.get(m.id)
      if (!def || m.cobrada || m.avance >= 1) continue
      const claves = def.evento === 'trabajos' ? [...trabajosRegistrados.keys()] : ESPERAS_POR_EVENTO[def.evento] || []
      if (!claves.some(clave => (acc.cooldowns[clave] || 0) > inicio)) continue
      m.avance = Math.min(m.meta, 1)
      cambios++
    }
    if (cambios) {
      saveAccount(jid)
      resumen.cuentas++
      resumen.misiones += cambios
    }
  }
  return resumen
}

// Sin comando: engancha las misiones (.tareas) y las insignias (.hitos) alrededor de cada comando de economía.

const logrosHooks = {
  hooks: {
    beforeCommand: ctx => antesDeComando(ctx),
    async afterCommand(ctx, antes) {
      if (!antes) return
      try {
        await despuesDeComando(ctx, antes as NonNullable<ReturnType<typeof antesDeComando>>)
      } catch (err) {
        log.error('logros:', errMsg(err))
      }
    }
  }
} satisfies Plugin

// ───────────── Comando .tareas ─────────────

async function vistaDiarias(sender: string) {
  const { lista, restante, bono, todasCobradas } = await misionesDiarias(sender)
  const lineas: string[] = []
  lista.forEach((m, i) => {
    const estado = m.cobrada ? '✅ Cobrada' : m.completa ? '🎁 Lista, cóbrala' : `${barra(m.avance, m.meta)} ${fmt(m.avance)}/${fmt(m.meta)}`
    lineas.push(`${i + 1}. *${m.texto}*`, `> ${estado}`)
    if (!m.cobrada && !m.completa && m.como) lineas.push(`> 👉 Hazlo con: ${m.como}`)
    lineas.push(`> 🎁 ${premioEnTexto(m)}`, '')
  })
  const listas = lista.filter(m => m.completa && !m.cobrada).length
  const estadoBono = bono ? '✅ Cobrado' : todasCobradas ? '🎁 Disponible al cobrar' : '🔒 Completa las 3 misiones'
  lineas.push(`🎟️ *Bono por completar las 3* ›› ${estadoBono}`, `> 🎁 ${bonoTexto()}`)
  return card({
    emoji: '📋',
    title: 'MISIONES DE HOY',
    story: `Tienes 3 misiones y se renuevan en *${formatTime(restante)}*. Se cumplen solas al usar los comandos indicados.`,
    lines: lineas,
    tip: [
      listas ? `Tienes ${listas} ${listas === 1 ? 'misión lista' : 'misiones listas'}: reclámalas con *.tareas cobrar*.` : 'Cuando termines una, reclama el premio con *.tareas cobrar*.',
      'Metas permanentes con premios grandes: *.tareas fijas*.'
    ]
  })
}

async function vistaFijas(sender: string) {
  const lineas: string[] = []
  for (const c of await cadenasDe(sender)) {
    if (!c.tramo) {
      lineas.push(`${c.emoji} *${c.nombre}* ›› ✅ Completada`, '')
      continue
    }
    const estado = c.lista ? '🎁 Lista, cóbrala' : `${barra(c.progreso, c.tramo.meta)} ${fmt(Math.min(c.progreso, c.tramo.meta))}/${fmt(c.tramo.meta)}`
    lineas.push(`${c.emoji} *${c.nombre}* ›› Nivel ${c.cobrados + 1}/${c.total}`, `> ${c.texto(c.tramo.meta)}`, `> ${estado}`)
    if (!c.lista) lineas.push(`> 👉 Hazlo con: ${c.como}`)
    lineas.push(`> 🎁 ${premioEnTexto(c.tramo)}`, '')
  }
  return card({
    emoji: '🧭',
    title: 'METAS PERMANENTES',
    story: 'Son metas a largo plazo: tu avance se acumula siempre y cada nivel da un premio más grande.',
    lines: lineas.slice(0, -1),
    tip: 'Reclama lo completado con *.tareas cobrar*.'
  })
}

async function vistaCobro(sender: string) {
  const r = await cobrarTodo(sender)
  if (!r.diarias.length && !r.fijas.length && !r.bono) return { text: '❌ No tienes misiones completadas por cobrar. Revisa tu avance con *.tareas*.' }
  const lineas: string[] = []
  if (r.diarias.length) lineas.push(`📋 *Misiones diarias* ›› ${r.diarias.length}`)
  if (r.fijas.length) lineas.push(`🧭 *Misiones fijas* ›› ${r.fijas.join(', ')}`)
  if (r.bono) lineas.push('🎟️ *Bono por completar las tres misiones* ›› incluido')
  lineas.push('', ...lineasDeEntrega(r.total))
  return {
    text: card({ emoji: '🎁', title: 'RECOMPENSA COBRADA', story: `${tag(sender)} cobró sus misiones de economía.`, lines: lineas, tip: 'Tus insignias de monedas están en *.hitos*.' }),
    mentions: [sender]
  }
}

const tareasCmd = {
  name: 'tareas',
  description: 'Misiones del día con recompensa: .tareas | .tareas fijas | .tareas cobrar',
  usage: '[fijas|cobrar]',
  async run({ sender, args, reply }) {
    const opcion = (args[0] || '').toLowerCase()
    if (/^(cobrar|cobra|reclamar|claim)$/.test(opcion)) return reply(await vistaCobro(sender))
    if (/^(fijas|fijo|permanentes|eternas)$/.test(opcion)) return reply(await vistaFijas(sender))
    return reply(await vistaDiarias(sender))
  }
} satisfies Plugin

// ───────────── Comando .hitos ─────────────

const hitosCmd = {
  name: 'hitos',
  aliases: ['elogros', 'metas'],
  description: 'Insignias por llegar a ciertas cantidades de dinero: .hitos [@usuario]',
  usage: '[@usuario]',
  async run({ sender, msg, args, reply }) {
    const objetivo = getTarget(msg, args) || sender
    if (objetivo === sender) await revisarHitos(sender)

    const actual = await patrimonio(objetivo)
    const lista = await hitosDe(objetivo)
    const logrados = lista.filter(h => h.logrado).length
    const siguiente = lista.find(h => !h.logrado)

    const lineas = lista.map(h => (h.logrado ? `✅ ${h.emoji} *${h.nombre}* ›› ${fmt(h.meta)} · ${fechaCorta(h.logrado)}` : `🔒 ${h.emoji} ${h.nombre} ›› ${fmt(h.meta)}`))
    if (siguiente) {
      lineas.push('', `🎯 *Próxima meta* ›› ${siguiente.emoji} ${siguiente.nombre}`, `> ${barra(actual, siguiente.meta)} ${fmt(actual)}/${fmt(siguiente.meta)}`, `> 🎁 Recompensa: ${premioEnTexto(siguiente)}`)
    } else {
      lineas.push('', '🌌 *Completaste todas las insignias de monedas.*')
    }

    return reply({
      text: card({
        emoji: '🏅',
        title: 'INSIGNIAS DE MONEDAS',
        story: `Patrimonio de ${tag(objetivo)} (mano + banco): *${money(actual)}*. Insignias: *${logrados}/${lista.length}*. Cada meta entrega una recompensa una sola vez.`,
        lines: lineas,
        tip: 'Usa *.tareas* para ver tus misiones de economía.'
      }),
      mentions: [objetivo]
    })
  }
} satisfies Plugin

export default [logrosHooks, tareasCmd, hitosCmd] satisfies Plugin[]
