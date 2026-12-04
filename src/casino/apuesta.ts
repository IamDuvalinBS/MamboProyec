import { getAccount, saveAccount, groupCfg } from '../../core/database.js'
import { addXp } from '../../core/profile.js'
import { money, parseAmount, formatTime, sleep, rand, pick, number, fmt } from '../../core/utils.js'
import type { Ctx, Plugin } from '../../core/types.js'
import { card } from '../../core/style.js'
import { ensureKarma, winChance } from '../economia/daily.js'

// ═════════ Casino ═════════
// apuesta, dado y ruleta con sus utilidades compartidas.
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Utilidades y comando .apuesta ─────────────

// ═════════ Código compartido (a-apuestas) ═════════
// Utilidades compartidas por los comandos de apuestas (.apuesta, .dado, .ruleta, .bombardear).

export { rand, pick, sleep }

export const avisoNivel = (nivel: number) => `🎉 *¡NUEVO NIVEL!* Se alcanzó el nivel *${nivel}*.`
export const montoConSigno = (n: number) => `${n < 0 ? '-' : '+'}${money(Math.abs(n))}`
export const SIN_FONDOS = '⚠️ La apuesta fue cancelada porque ya no cuentas con fondos suficientes.'

/** Valida el monto escrito: acepta 5000, 5k, 1.5m, todo. Devuelve { stake } o { error }. */
export function resolverApuesta(texto: string | undefined, disponible: number, min: number, max: number): { stake: number } | { error: string } {
  const cantidad = parseAmount(texto, disponible)
  if (!cantidad) return { error: '⚠️ Indica un monto válido o utiliza *todo*. Ejemplo: *1000*' }
  const esTodo = ['todo', 'all', 'max'].includes(String(texto).trim().toLowerCase())
  const stake = esTodo ? Math.min(cantidad, max) : cantidad
  if (stake < min) return { error: `⚠️ La apuesta mínima es de *${money(min)}*.` }
  if (stake > max) return { error: `⚠️ La apuesta máxima es de *${money(max)}*.` }
  if (stake > disponible) return { error: `⚠️ Fondos insuficientes. Dinero disponible en mano: *${money(disponible)}*.` }
  return { stake }
}

// Enfriamiento corto en memoria (anti-spam). Devuelve el aviso o null si ya puede jugar.
const enfriamientos = new Map<string, number>()
export function chequearEnfriamiento(clave: string, ms: number): string | null {
  const ahora = Date.now()
  const vence = enfriamientos.get(clave) || 0
  if (vence > ahora) return `⏳ Este comando se encuentra en espera. Tiempo restante: *${formatTime(vence - ahora)}*.`
  enfriamientos.set(clave, ahora + ms)
  if (enfriamientos.size > 2000) for (const [k, v] of enfriamientos) if (v < ahora) enfriamientos.delete(k)
  return null
}

export const xpPorGanancia = (ganancia: number) => Math.min(200, Math.max(5, Math.round(ganancia / 20)))

/** Cobra o paga el resultado (neto) y da XP si ganó. Devuelve null si ya no le alcanza para la apuesta. */
export async function liquidar(jid: string, stake: number, neto: number) {
  const cuenta = await getAccount(jid)
  if (cuenta.wallet < stake) return null
  cuenta.wallet += neto
  saveAccount(jid)
  const xp = neto > 0 ? xpPorGanancia(neto) : 0
  const nivel = xp > 0 ? await addXp(jid, xp) : { leveledUp: false, newLevel: 0 }
  return { xp, subioNivel: nivel.leveledUp, nivel: nivel.newLevel }
}

/** Manda un mensaje de "cargando" y lo edita con el resultado (si no se puede editar, manda uno nuevo). */
export async function enviarYEditar({ sock, from, reply, inicial, final, espera = 1800 }: { sock: Ctx['sock']; from: string; reply: Ctx['reply']; inicial: string; final: string; espera?: number }) {
  const enviado = await reply(inicial)
  await sleep(espera)
  try {
    await sock.sendMessage(from, { text: final, edit: enviado.key })
  } catch {
    await reply(final)
  }
}

const APUESTA_MIN = 100
const APUESTA_MAX = 20_000
const PROBABILIDAD = 0.48
const GANANCIA = [0.25, 0.75]
const PERDIDA = [0.3, 0.7]

const VICTORIAS = [
  'La suerte estuvo de tu lado en la mesa principal.',
  'Tu jugada resultó favorable y el casino liquidó tu premio.',
  'La banca reconoció tu acierto y entregó la ganancia correspondiente.',
  'Una racha positiva te permitió cerrar la ronda con beneficios.'
]
const DERROTAS = [
  'La ronda no resultó favorable y la banca retuvo parte de tu apuesta.',
  'El casino cobró una parte de la apuesta tras un resultado adverso.',
  'La suerte no acompañó esta jugada y parte del monto fue perdido.',
  'La mesa cerró la ronda a favor de la casa, aunque recuperaste una parte.'
]

const apuestaCmd = {
  name: 'apuesta',
  aliases: ['casino', 'bet'],
  description: 'Apuesta en el casino: ganas un extra o pierdes una parte',
  usage: '<cantidad | todo>',
  async run({ sock, from, sender, account, args, reply }) {
    await ensureKarma()
    const apuesta = resolverApuesta(args[0], account.wallet, APUESTA_MIN, APUESTA_MAX)
    if ('error' in apuesta) {
      return reply(`${apuesta.error}\n\n> Uso: *.apuesta <cantidad|todo>*\n> Apuesta mínima: *${money(APUESTA_MIN)}* · máxima: *${money(APUESTA_MAX)}*`)
    }
    const espera = chequearEnfriamiento(`casino:${sender}`, 10_000)
    if (espera) return reply(espera)

    const stake = apuesta.stake
    // El karma sube o baja la probabilidad de ganar
    const gana = Math.random() < winChance(PROBABILIDAD, sender)
    const [min, max] = gana ? GANANCIA : PERDIDA
    const variacion = Math.min(stake, Math.max(1, Math.round(stake * (min + Math.random() * (max - min)))))
    const neto = gana ? variacion : -variacion
    const porcentaje = Math.round((neto / stake) * 100)
    const cierre = await liquidar(sender, stake, neto)

    const texto = cierre
      ? card({
          emoji: gana ? '🎰' : '🎲',
          title: gana ? 'APUESTA GANADA' : 'APUESTA PERDIDA',
          story: pick(gana ? VICTORIAS : DERROTAS),
          lines: [
            `🎟️ *APUESTA::* ${money(stake)}`,
            `${gana ? '🪙' : '💸'} *RESULTADO::* ${montoConSigno(neto)} (${porcentaje > 0 ? '+' : ''}${porcentaje}%)`,
            `💰 *DEVUELTO::* ${money(stake + neto)}`,
            `✨ *EXPERIENCIA::* +${cierre.xp}`
          ],
          tip: 'Usa *.dep* para guardar tu dinero antes de apostar.'
        })
      : SIN_FONDOS

    await enviarYEditar({ sock, from, reply, inicial: '🎰 Realizando la apuesta...', final: texto, espera: 1500 })
    if (cierre?.subioNivel) await reply(avisoNivel(cierre.nivel))
  }
} satisfies Plugin

// ───────────── Comando .dado ─────────────

const CARAS = 8
const DADO_BASE = 100
const DADO_MAX = 5000
const MULTIPLICADOR = 6
const TIEMPO_MS = 30_000

// Apuestas esperando que el usuario escriba su número (clave "chat:usuario")
const pendientes = new Map<string, { stake: number; expira: number }>()

const RELATO_ACIERTO = 'Tu predicción coincidió con el resultado y se acreditó el premio.'
const RELATO_FALLO = 'Tu predicción no coincidió con el resultado y se descontó la apuesta.'

async function tirar({ sock, msg, from, sender, reply }: Pick<Ctx, 'sock' | 'msg' | 'from' | 'sender' | 'reply'>, stake: number, elegido: number) {
  const inicial = await reply('🎲 Tirando el dado...')
  await sleep(1800)

  const resultado = rand(1, CARAS)
  const acierto = resultado === elegido
  const neto = acierto ? stake * MULTIPLICADOR : -stake
  const cierre = await liquidar(sender, stake, neto)

  const texto = cierre
    ? card({
        emoji: '🎲',
        title: acierto ? 'DADO ACERTADO' : 'DADO FALLADO',
        story: acierto ? RELATO_ACIERTO : RELATO_FALLO,
        lines: [
          `🎯 *TU ELECCIÓN::* ${elegido}`,
          `🎲 *RESULTADO::* ${resultado}`,
          `${acierto ? '🪙' : '💸'} *MONEDAS::* ${montoConSigno(neto)}`,
          `✨ *EXPERIENCIA::* +${cierre.xp}`
        ]
      })
    : SIN_FONDOS

  try {
    await sock.sendMessage(from, { text: texto, edit: inicial.key })
  } catch {
    await reply(texto)
  }
  if (cierre?.subioNivel) await reply(avisoNivel(cierre.nivel))
}

const esNumeroValido = (t: string) => /^\d+$/.test(t) && +t >= 1 && +t <= CARAS

const dadoCmd = {
  name: 'dado',
  aliases: ['dice'],
  description: 'Adivina el número del dado y gana lo apostado multiplicado',
  usage: '[monto] [número]',

  // El número se escribe sin prefijo, después de usar el comando
  async before(ctx) {
    const { cmd, from, sender, body } = ctx
    if (cmd || groupCfg(from).apagado) return
    const clave = `${number(from)}:${number(sender)}`
    const pendiente = pendientes.get(clave)
    if (!pendiente) return
    if (Date.now() > pendiente.expira) return void pendientes.delete(clave)
    const texto = body.trim()
    if (!esNumeroValido(texto)) return
    pendientes.delete(clave)
    await tirar(ctx, pendiente.stake, parseInt(texto, 10))
    return true
  },

  async run(ctx) {
    const { from, sender, account, args, reply } = ctx
    const apuesta = resolverApuesta(args[0] ?? String(DADO_BASE), account.wallet, DADO_BASE, DADO_MAX)
    if ('error' in apuesta) return reply(apuesta.error)

    const espera = chequearEnfriamiento(`dado:${sender}`, 8000)
    if (espera) return reply(espera)

    const stake = apuesta.stake
    // Forma rápida: .dado 500 3
    if (args[1] && esNumeroValido(args[1])) return tirar(ctx, stake, parseInt(args[1], 10))

    pendientes.set(`${number(from)}:${number(sender)}`, { stake, expira: Date.now() + TIEMPO_MS })
    await reply(card({
      emoji: '🎲',
      title: 'DADO',
      story: `Elige en qué número crees que caerá el dado, del *1 al ${CARAS}*.`,
      lines: [`🎟️ *APUESTA::* ${money(stake)}`, `🏆 *PREMIO SI ACIERTAS::* ${money(stake * MULTIPLICADOR)}`],
      tip: `Responde con un número del 1 al ${CARAS} en los próximos 30 segundos.`
    }))
  }
} satisfies Plugin

// ───────────── Comando .ruleta ─────────────

// ═════════ Código compartido (b-ruleta) ═════════
// Datos de la ruleta de colores. La probabilidad (prob, en %) suma 100; mult es el multiplicador del premio.

export const RULETA_MIN = 100
export const RULETA_MAX = 5000

export interface Color { emoji: string; nombre: string; alias: string[]; prob: number; mult: number }

export const COLORES: Color[] = [
  { emoji: '⚪', nombre: 'Blanco', alias: ['white'], prob: 26.7, mult: 0.2 },
  { emoji: '🩶', nombre: 'Gris', alias: ['gray', 'grey'], prob: 17.8, mult: 0.3 },
  { emoji: '🟤', nombre: 'Café', alias: ['cafe', 'brown', 'marron'], prob: 13.3, mult: 0.4 },
  { emoji: '🟢', nombre: 'Verde', alias: ['green'], prob: 10.7, mult: 0.5 },
  { emoji: '🔵', nombre: 'Azul', alias: ['blue'], prob: 8.9, mult: 0.6 },
  { emoji: '🟡', nombre: 'Amarillo', alias: ['yellow'], prob: 6.2, mult: 0.7 },
  { emoji: '🟠', nombre: 'Naranja', alias: ['orange'], prob: 4.4, mult: 0.8 },
  { emoji: '🔴', nombre: 'Rojo', alias: ['red'], prob: 3.6, mult: 0.85 },
  { emoji: '🩷', nombre: 'Rosa', alias: ['pink'], prob: 2.7, mult: 0.9 },
  { emoji: '🟣', nombre: 'Morado', alias: ['purple'], prob: 1.8, mult: 0.95 },
  { emoji: '🩵', nombre: 'Cian', alias: ['cyan'], prob: 1.5, mult: 30 },
  { emoji: '🖤', nombre: 'Negro', alias: ['black'], prob: 1.0, mult: 50 },
  { emoji: '💜', nombre: 'Violeta', alias: ['violet'], prob: 0.7, mult: 80 },
  { emoji: '🌈', nombre: 'Arcoíris', alias: ['arcoiris', 'rainbow'], prob: 0.4, mult: 140 },
  { emoji: '✨', nombre: 'Dorado', alias: ['gold', 'golden'], prob: 0.2, mult: 250 },
  { emoji: '💎', nombre: 'Diamante', alias: ['diamond'], prob: 0.1, mult: 500 }
]

const normalizar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export function textoMultiplicador(c: Color) {
  const pct = Math.round((c.mult - 1) * 100)
  return `x${c.mult} (${pct < 0 ? '-' : '+'}${fmt(Math.abs(pct))}%)`
}

/** Busca por número (1-16) o por nombre/alias. */
export function buscarColor(token?: string): Color | null {
  if (!token) return null
  const limpio = normalizar(token)
  if (/^\d+$/.test(limpio)) return COLORES[parseInt(limpio, 10) - 1] ?? null
  return COLORES.find(c => normalizar(c.nombre) === limpio || c.alias.includes(limpio)) ?? null
}

export function girar(): Color {
  let punto = Math.random() * COLORES.reduce((s, c) => s + c.prob, 0)
  for (const c of COLORES) {
    punto -= c.prob
    if (punto < 0) return c
  }
  return COLORES[COLORES.length - 1]
}

export function textoPanel(): string {
  const lista = COLORES.map((c, i) => `${i + 1}. ${c.emoji} ${c.nombre}: ${c.prob}% → ${textoMultiplicador(c)}`)
  return [
    '⧼🎡⧽ *RULETA MÁGICA*',
    '',
    '> Elige un color y apuesta un monto. Si la ruleta cae en el color elegido, recibirás esa bonificación.',
    '',
    ...lista,
    '',
    '> Del *1 al 10* el premio es menor a lo apostado (hay pérdida aunque aciertes). Del *11 al 16* el premio supera lo apostado. Si la ruleta cae en otro color, se pierde el monto apostado.',
    '',
    '📝 *USO::* *.ruleta <número o color> <monto>*',
    '💡 *EJEMPLO::* *.ruleta 16 1000*',
    `🎟️ *APUESTA MÍNIMA::* ${fmt(RULETA_MIN)}`,
    `🎟️ *APUESTA MÁXIMA::* ${fmt(RULETA_MAX)}`
  ].join('\n')
}

const ruletaCmd = {
  name: 'ruleta',
  aliases: ['roulette'],
  description: 'Ruleta de colores con probabilidades reales',
  usage: '<número | color> <monto>',
  async run({ sock, from, sender, account, args, reply }) {
    const [eleccion, cantidad] = args
    if (!eleccion) return reply(textoPanel())

    const elegido = buscarColor(eleccion)
    if (!elegido) return reply(`⚠️ Color no válido. Elige un número del 1 al ${COLORES.length} o el nombre del color. Escribe *.ruleta* para ver la tabla.`)

    const apuesta = resolverApuesta(cantidad, account.wallet, RULETA_MIN, RULETA_MAX)
    if ('error' in apuesta) return reply(`${apuesta.error}\n\n> Uso: *.ruleta <número o color> <monto>*`)

    const espera = chequearEnfriamiento(`ruleta:${sender}`, 10_000)
    if (espera) return reply(espera)

    const stake = apuesta.stake
    const obtenido = girar()
    const acierto = obtenido === elegido
    const neto = acierto ? Math.round(stake * elegido.mult) - stake : -stake
    const cierre = await liquidar(sender, stake, neto)

    let relato = 'Sin coincidencia, se pierde el monto apostado.'
    if (acierto) relato = `Coincidencia con ${textoMultiplicador(elegido)}.`
    if (acierto && obtenido === COLORES[COLORES.length - 1]) relato = `💎 ¡PREMIO MAYOR! Coincidencia con ${textoMultiplicador(elegido)}.`

    const texto = cierre
      ? card({
          emoji: acierto ? '🎡' : '🎲',
          title: acierto ? 'RULETA ACERTADA' : 'RULETA FALLIDA',
          story: relato,
          lines: [
            `🎨 *ELEGIDO::* ${elegido.emoji} ${elegido.nombre}`,
            `🎯 *OBTENIDO::* ${obtenido.emoji} ${obtenido.nombre}`,
            `🎟️ *APUESTA::* ${money(stake)}`,
            `${neto >= 0 ? '🪙' : '💸'} *MONEDAS::* ${montoConSigno(neto)}`,
            `✨ *EXPERIENCIA::* +${cierre.xp}`
          ],
          tip: 'Usa *.ruleta* para ver la tabla de colores y probabilidades.'
        })
      : SIN_FONDOS

    await enviarYEditar({ sock, from, reply, inicial: '🎡 Girando la ruleta...', final: texto, espera: 2500 })
    if (cierre?.subioNivel) await reply(avisoNivel(cierre.nivel))
  }
} satisfies Plugin

export default [apuestaCmd, dadoCmd, ruletaCmd] satisfies Plugin[]
