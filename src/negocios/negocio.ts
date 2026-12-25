import { anotarGasto } from '../../core/profile.js'
import { card } from '../../core/style.js'
import { money, moneySigned } from '../../core/utils.js'
import { saveAccount } from '../../core/database.js'
import type { Account, Plugin } from '../../core/types.js'

// ═════════ Negocios (motor compartido + comando .negocio) ═════════
// Un negocio NO paga lo mismo todos los días, como en la vida real: hay días bajísimos (con pérdidas), bajos, normales,
// buenos y rebuenos. El resultado del día se define al cerrar (medianoche, hora de México) y se suma a la "caja" del negocio.
// Con el tiempo y la reputación puedes ascender el negocio (.ngmejorar) hasta convertirlo en una empresa famosa…
// pero subir es MUY difícil, y hasta una empresa famosa tiene días malos.
//
// Cada negocio se guarda en account.negocios[clave] = { nivel, rep, caja, dia, cobrado, inicio, vence, hist, fallo }
// (los negocios viejos de Maxi { inicio, vence, acumulado } se convierten solos al nivel 1).

export const DIA_MS = 24 * 60 * 60 * 1000
export const SEMANA_MS = 7 * DIA_MS
export const VENTANA_PAGO_MS = 3 * DIA_MS // el mantenimiento se puede pagar 3 días antes del vencimiento
export const NIVEL_MAX = 6
const MAX_DIAS_LIQUIDAR = 60 // si pasa más tiempo sin tocar el negocio, solo cuentan los últimos 60 días

// ── Dinero ──
export const TASA_DIA = 0.08 // fracción del precio que produce en un día "de multiplicador 1" (nivel 1)
export const PORCENTAJE_SEMANAL = 0.2 // mantenimiento semanal (fracción del precio, nivel 1)
const MULT_NIVEL = [1, 1.4, 2, 2.8, 3.8, 5.5] // cuánto crece la producción por nivel
const MANT_NIVEL = [1, 1.3, 1.7, 2.2, 3, 4] // cuánto crece el mantenimiento por nivel (una empresa grande gasta más)
const DIAS_CAJA_TOPE = 5 // la caja aguanta hasta 5 "días base" sin cobrar (lo demás se pierde)
const DIAS_CAJA_DEFICIT = 2 // y puede quedar en rojo hasta -2 "días base"

// ── Ascensos (todo esto hace que subir sea muy difícil) ──
export const REP_REQ = [10, 25, 50, 90, 150] // reputación mínima para pasar del nivel n (índice n-1) al siguiente
export const COSTO_MEJORA = [1, 2.5, 6, 13, 30] // × precio del negocio
export const PROB_MEJORA = [0.8, 0.65, 0.5, 0.35, 0.25] // probabilidad de que la expansión salga bien

export const RANGOS = ['Emprendimiento', 'Negocio local', 'Negocio establecido', 'Cadena', 'Franquicia', 'Empresa famosa ⭐']

// ── Días ──
// [bajísimo, bajo, normal, bueno, rebueno]: probabilidad según el nivel (siempre hay días malos, incluso en el nivel 6)
const PROB_DIA = [
  [0.15, 0.3, 0.35, 0.15, 0.05],
  [0.13, 0.28, 0.36, 0.17, 0.06],
  [0.11, 0.25, 0.37, 0.19, 0.08],
  [0.09, 0.22, 0.38, 0.21, 0.1],
  [0.08, 0.21, 0.37, 0.22, 0.12],
  [0.08, 0.2, 0.36, 0.24, 0.12]
]
// multiplicador (mínimo, máximo) de la producción base del día
const RANGO_DIA: [number, number][] = [[-0.9, -0.3], [-0.1, 0.5], [0.7, 1.2], [1.3, 2], [2.2, 3.6]]
const REP_DIA = [-2, 0, 1, 2, 3]
export const DIAS = [
  { emoji: '💀', nombre: 'Día bajísimo' },
  { emoji: '📉', nombre: 'Día bajo' },
  { emoji: '😐', nombre: 'Día normal' },
  { emoji: '📈', nombre: 'Día bueno' },
  { emoji: '🔥', nombre: 'Día rebueno' }
]
const NOTICIAS = [
  ['Una inspección sorpresa y una falla de equipo dejaron pérdidas.', 'Hubo un robo y casi nadie compró.', 'Se descompuso todo y tuviste que cerrar medio día.', 'Una tormenta vació la calle y se echó a perder mercancía.'],
  ['Pocos clientes, apenas cubriste los gastos del día.', 'Un día lento, casi sin ventas.', 'La competencia se llevó a tus clientes de siempre.', 'Poca gente pasó por tu negocio.'],
  ['Un día normal de trabajo.', 'Las ventas estuvieron como siempre.', 'Clientela constante, sin sorpresas.', 'Todo marchó dentro de lo esperado.'],
  ['Llegó más gente de lo normal y vendiste bien.', 'Un cliente te recomendó y se llenó el local.', 'Buen día de ventas, la caja sonó toda la tarde.', 'Un pedido grande mejoró el día.'],
  ['¡Te hiciste viral y no dabas abasto!', 'Un evento cercano llenó tu negocio todo el día.', 'Un influencer te recomendó y vendiste como nunca.', '¡Un pedido enorme de una empresa: día récord!']
]
export const noticiaDe = (o: number, dia: number) => NOTICIAS[o][Math.abs(dia) % NOTICIAS[o].length]

// ── Catálogo (los precios y las claves son los de Maxi) ──
export interface Def { clave: string; precio: number; emoji: string; nombres: string[] }

export const CATALOGO: Def[] = [
  { clave: 'chimichangas', precio: 500_000, emoji: '🌯', nombres: ['Puesto de Chimichangas', 'Local de Chimichangas', 'Chimichangas El Buen Sabor', 'Cadena Chimichangas Express', 'Franquicia Nacional de Chimichangas', 'Imperio Chimichanga'] },
  { clave: 'abarrotes', precio: 1_500_000, emoji: '🛒', nombres: ['Tiendita de Abarrotes', 'Abarrotes La Esquina', 'Supermercado de Barrio', 'Cadena de Superettes', 'Autoservicios Nacionales', 'Gran Corporativo Comercial'] },
  { clave: 'cafeteria', precio: 3_000_000, emoji: '☕', nombres: ['Carrito de Café', 'Cafetería Local', 'Café & Tostadores', 'Cadena de Cafeterías', 'Franquicia Internacional de Café', 'Casa del Café Famosa'] },
  { clave: 'taqueria', precio: 6_000_000, emoji: '🌮', nombres: ['Puesto de Tacos', 'Taquería', 'Taquería Gourmet', 'Cadena de Taquerías', 'Franquicia Taquera Nacional', 'Tacos de Fama Mundial'] }
]

export interface DiaNegocio { d: number; o: number; m: number }
export interface Negocio {
  nivel: number
  rep: number
  caja: number // ganancias acumuladas (puede quedar en negativo si vienen días malos)
  dia: number // último día ya contado
  cobrado: number // último día que se cobró
  inicio: number
  vence: number
  hist: DiaNegocio[] // últimos 7 días contados
  fallo?: number // cuándo falló la última expansión
}

// ── Cálculos ──
export const definicionPorNumero = (n: number) => CATALOGO[n - 1] || null
export const nombreDe = (def: Def, nivel: number) => def.nombres[Math.min(NIVEL_MAX, Math.max(1, nivel)) - 1]
export const baseDiaria = (def: Def, nivel: number) => Math.round(def.precio * TASA_DIA * MULT_NIVEL[nivel - 1])
export const pagoSemanalDe = (def: Def, nivel = 1) => Math.round(def.precio * PORCENTAJE_SEMANAL * MANT_NIVEL[nivel - 1])
export const techoCaja = (def: Def, nivel: number) => baseDiaria(def, nivel) * DIAS_CAJA_TOPE
export const sueloCaja = (def: Def, nivel: number) => -baseDiaria(def, nivel) * DIAS_CAJA_DEFICIT
export const peorDia = (def: Def, nivel: number) => Math.round(baseDiaria(def, nivel) * RANGO_DIA[0][0])
export const mejorDia = (def: Def, nivel: number) => Math.round(baseDiaria(def, nivel) * RANGO_DIA[4][1])
export const costoMejora = (def: Def, nivel: number) => Math.round(def.precio * COSTO_MEJORA[nivel - 1])

// Día calendario en hora de México (UTC-6, sin horario de verano)
export const diaDe = (t: number) => Math.floor((t - 6 * 3_600_000) / DIA_MS)
export const estaVencido = (n: Negocio, ahora = Date.now()) => ahora >= n.vence

function sortearDia(nivel: number): { o: number; mult: number } {
  const probs = PROB_DIA[nivel - 1]
  let r = Math.random()
  let o = 0
  for (; o < probs.length - 1; o++) { if (r < probs[o]) break; r -= probs[o] }
  const [min, max] = RANGO_DIA[o]
  return { o, mult: min + Math.random() * (max - min) }
}

export function nuevoNegocio(ahora = Date.now()): Negocio {
  const ayer = diaDe(ahora) - 1 // el día de la compra también cuenta (se cierra a medianoche)
  return { nivel: 1, rep: 0, caja: 0, dia: ayer, cobrado: ayer, inicio: ahora, vence: ahora + SEMANA_MS, hist: [] }
}

/** Lee el negocio de una cuenta (y convierte los negocios viejos de Maxi). null si no lo tiene. */
export function leer(acc: Account, clave: string, ahora = Date.now()): Negocio | null {
  const n = acc.negocios?.[clave]
  if (!n) return null
  if (n.nivel === undefined) {
    const ayer = diaDe(ahora) - 1
    Object.assign(n, { nivel: 1, rep: 0, caja: Math.round(n.acumulado || 0), dia: ayer, cobrado: ayer, hist: [] })
    delete n.acumulado
  }
  n.hist ||= []
  return n as Negocio
}

/** Cuenta los días que ya cerraron desde la última vez (cada día se sortea una sola vez). Devuelve true si cambió algo. */
export function liquidar(n: Negocio, def: Def, ahora = Date.now()): boolean {
  const tope = Math.min(diaDe(ahora) - 1, diaDe(n.vence) - 1) // sin mantenimiento vigente no produce
  if (tope <= n.dia) return false
  const desde = Math.max(n.dia + 1, tope - MAX_DIAS_LIQUIDAR + 1)
  for (let d = desde; d <= tope; d++) {
    const { o, mult } = sortearDia(n.nivel)
    const monto = Math.round(baseDiaria(def, n.nivel) * mult)
    n.caja = Math.min(techoCaja(def, n.nivel), Math.max(sueloCaja(def, n.nivel), n.caja + monto))
    n.rep = Math.max(0, n.rep + REP_DIA[o])
    n.hist.push({ d, o, m: monto })
  }
  if (n.hist.length > 7) n.hist = n.hist.slice(-7)
  n.dia = tope
  return true
}

/** Negocios de la cuenta ya al día (se guardan los cambios). */
export function misNegocios(jid: string, acc: Account, ahora = Date.now()) {
  const lista: { def: Def; n: Negocio }[] = []
  let cambio = false
  for (const def of CATALOGO) {
    const n = leer(acc, def.clave, ahora)
    if (!n) continue
    if (liquidar(n, def, ahora)) cambio = true
    lista.push({ def, n })
  }
  if (cambio) saveAccount(jid)
  return lista
}

export const barra = (valor: number, total: number, largo = 10) => {
  const llenos = Math.max(0, Math.min(largo, Math.round((valor / total) * largo)))
  return '▓'.repeat(llenos) + '░'.repeat(largo - llenos)
}

export const diasDe = (n: number) => `${n} día${n === 1 ? '' : 's'}`

// ───────────── Comando .negocio (comprar) ─────────────
export default {
  name: 'negocio',
  aliases: ['ngcomprar', 'comprarnegocio'],
  description: 'Comprar un negocio de la tienda',
  usage: '<número>',
  async run({ sender, args, account, reply, usedPrefix: p }) {
    const def = definicionPorNumero(parseInt(args[0], 10))
    if (!def) return reply(`🏪 Indica el número del negocio que deseas comprar. Ejemplo: *${p}negocio 1*. Usa *${p}negocios* para ver la lista.`)

    if (leer(account, def.clave)) return reply(`🏪 Ya posees *${def.nombres[0]}*. Usa *${p}minegocios* para consultar su estado.`)
    if (account.wallet < def.precio) {
      return reply(`⚠️ Fondos insuficientes. *${def.nombres[0]}* cuesta *${money(def.precio)}* y te faltan *${money(def.precio - account.wallet)}* en mano. Usa *${p}retirar* para sacar dinero del banco.`)
    }

    account.wallet -= def.precio
    void anotarGasto(sender, def.precio)
    account.negocios[def.clave] = nuevoNegocio()
    saveAccount(sender)

    await reply(card({
      emoji: def.emoji,
      title: 'NEGOCIO ADQUIRIDO!',
      story: `Adquiriste *${def.nombres[0]}* por *${money(def.precio)}*. No todos los días serán buenos: habrá días bajísimos con pérdidas y días rebuenos, y el resultado de cada día se define al cerrar (medianoche, hora de México).`,
      lines: [
        `⧼🎲⧽ *UN DÍA PUEDE IR DE::* ${moneySigned(peorDia(def, 1))} a ${moneySigned(mejorDia(def, 1))}`,
        `⛁ *CARTERA::* ${money(account.wallet)}`
      ],
      tip: [`Cobra tus ganancias con *${p}ngreclamar*.`, `El mantenimiento semanal es de *${money(pagoSemanalDe(def))}* y se paga con *${p}ngpagar*.`, `Con reputación puedes ascenderlo hasta empresa famosa: *${p}ngmejorar ${CATALOGO.indexOf(def) + 1}*.`]
    }))
  }
} satisfies Plugin
