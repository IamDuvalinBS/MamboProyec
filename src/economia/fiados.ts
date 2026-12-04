import { col, getAccount, saveAccount } from '../../core/database.js'
import { card } from '../../core/style.js'
import { formatTime, money, tag, parseAmount, getTarget } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import type { Sock, Plugin } from '../../core/types.js'
import { changeKarma, ensureKarma, setNickname, nicknameOf, POINTS } from './daily.js'
import { daysText } from './daily.js'

// ═════════ Mambo Fiado: TODO en un solo archivo ═════════
// Aquí vive la lógica y los 5 comandos (fiado, aceptarfiado, pagarfiado, misfiados, deudores)
// más la cobranza automática. Al final se exporta un arreglo y el loader registra cada uno.

// ═════════ Código compartido (b-fiados) ═════════
// Mambo Fiado: una persona presta dinero de su mano a otra; Mambo hace de banco y cobrador.
// La deuda lleva interés (para el bot), plazo de 1 a 7 días y, si vence, Mambo la cobra a la fuerza.
// Colección "fiados" (_id = número del fiado). Todos los comandos usan: `await fiadosListo(reply)`.






export const FIADO_MIN = 100
export const FIADO_MAX = 50_000
export const INTEREST = 0.2 // 500 -> 600
export const DAY_MS = 86_400_000
export const DAYS_MIN = 1
export const DAYS_MAX = 7
export const OFFER_MS = 30 * 60_000
export const DEBTOR_NICK = 'El Deudor'
export const NICK_MS = 3 * DAY_MS
export const KARMA_LATE = -20
export const MAX_OPEN_OFFERS = 3
const CHECK_MS = 60_000

export interface Fiado {
  n: number
  prestamista: string
  prestamistaJid: string
  deudor: string
  deudorJid: string
  monto: number
  interes: number
  deuda: number
  dias: number
  plazoMs: number
  pagado: number
  entregado: number
  chat: string | null
  estado: 'oferta' | 'activo' | 'vencido' | 'pagado' | 'cobrado' | 'cancelada' | 'expirada'
  creadoEn: number
  ofertaExpira: number
  aceptadoEn: number | null
  vence: number | null
  cerradoEn: number | null
  aTiempo: boolean
  cobradoForzoso: number
  penalizado: boolean
  avisoPendiente: boolean
  karmaAntes?: number
  karmaDespues?: number
}

const fiados = new Map<number, Fiado>()
const dirty = new Set<number>()
let loaded = false
let loading: Promise<boolean> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null
let nextId = 1
let currentSock: Sock | null = null
let interval: ReturnType<typeof setInterval> | null = null
let checking = false

export const samePerson = (a: string, b: string) => a === b
export const remaining = (f: Fiado) => Math.max(0, f.deuda - f.pagado)
export const termOf = (f: Fiado) => f.plazoMs || DAY_MS

// ───────────── Carga y guardado ─────────────

export function ensureFiados(): Promise<boolean> {
  if (loaded) return Promise.resolve(true)
  loading ??= (async () => {
    try {
      for (const doc of await col('fiados').find({}).toArray()) fiados.set(Number(doc._id), { ...(doc as unknown as Fiado), n: Number(doc._id) })
      nextId = Math.max(0, ...fiados.keys()) + 1
      loaded = true
    } catch (err) {
      log.error('No se pudieron cargar los fiados:', errMsg(err))
    }
    loading = null
    return loaded
  })()
  return loading
}

/** Espera a karma y fiados; si no están listos avisa al usuario y devuelve false. */
export async function fiadosListo(reply: (text: string) => Promise<unknown>): Promise<boolean> {
  const [k, f] = await Promise.all([ensureKarma(), ensureFiados()])
  if (k && f) return true
  await reply('⏳ Mambo Fiado todavía está iniciando, intenta de nuevo en unos segundos.')
  return false
}

export async function flushFiados(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  if (!loaded || !dirty.size) return
  const ids = [...dirty].filter(n => fiados.has(n))
  dirty.clear()
  try {
    await col('fiados').bulkWrite(ids.map(n => {
      const { n: _n, ...rest } = fiados.get(n)!
      return { replaceOne: { filter: { _id: n as any }, replacement: { _id: n, ...rest } as any, upsert: true } }
    }), { ordered: false })
  } catch (err) {
    log.error('Error guardando fiados:', errMsg(err))
    ids.forEach(n => dirty.add(n))
    saveTimer = setTimeout(flushFiados, 10_000)
    saveTimer.unref()
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void flushFiados())

export function saveFiado(f: Fiado) {
  dirty.add(f.n)
  saveTimer ??= setTimeout(flushFiados, 2000)
  saveTimer.unref()
}

// ───────────── Consultas ─────────────

const isOpen = (f: Fiado) => f.estado === 'activo' || f.estado === 'vencido'
const list = (filter: (f: Fiado) => boolean) => [...fiados.values()].filter(filter).sort((a, b) => a.n - b.n)

function expireOffers() {
  const now = Date.now()
  for (const f of fiados.values()) {
    if (f.estado === 'oferta' && f.ofertaExpira <= now) {
      f.estado = 'expirada'
      saveFiado(f)
    }
  }
}

export const offersFor = (jid: string) => (expireOffers(), list(f => f.estado === 'oferta' && f.deudor === jid))
export const offersBy = (jid: string) => (expireOffers(), list(f => f.estado === 'oferta' && f.prestamista === jid))
/** Fiados abiertos donde esta persona es la que debe. */
export const debtsOf = (jid: string) => list(f => isOpen(f) && f.deudor === jid)
/** Fiados abiertos donde esta persona prestó. */
export const lentBy = (jid: string) => list(f => isOpen(f) && f.prestamista === jid)
export const hasDebt = (jid: string) => debtsOf(jid).length > 0
export const isLate = (jid: string) => debtsOf(jid).some(f => f.estado === 'vencido')
export const debtorsOf = (chat: string) => list(f => isOpen(f) && f.chat === chat).sort((a, b) => remaining(b) - remaining(a))

// ───────────── Dinero ─────────────

const credit = async (jid: string, amount: number) => {
  ;(await getAccount(jid)).wallet += amount
  saveAccount(jid)
}

/** Quita dinero de la mano y luego del banco. Devuelve cuánto pudo quitar. */
async function charge(jid: string, amount: number): Promise<number> {
  const acc = await getAccount(jid)
  const fromWallet = Math.min(Math.max(0, acc.wallet), amount)
  acc.wallet -= fromWallet
  const fromBank = Math.min(Math.max(0, acc.bank || 0), amount - fromWallet)
  acc.bank = (acc.bank || 0) - fromBank
  saveAccount(jid)
  return fromWallet + fromBank
}

async function totalMoney(jid: string) {
  const acc = await getAccount(jid)
  return Math.max(0, acc.wallet) + Math.max(0, acc.bank || 0)
}

/** Lo que se paga va primero a quien prestó (hasta recuperar lo prestado); el resto es el interés de Mambo. */
async function applyPayment(f: Fiado, amount: number) {
  const toLender = Math.min(amount, Math.max(0, f.monto - f.entregado))
  f.entregado += toLender
  f.pagado += amount
  if (toLender > 0) await credit(f.prestamistaJid, toLender)
  return { alPrestamista: toLender, aMambo: amount - toLender }
}

// ───────────── Acciones ─────────────

export function createOffer({ lender, debtor, amount, chat, days = 1 }: { lender: string; debtor: string; amount: number; chat: string; days?: number }): Fiado {
  const interes = Math.max(1, Math.round(amount * INTEREST))
  const now = Date.now()
  const f: Fiado = {
    n: nextId++, prestamista: lender, prestamistaJid: lender, deudor: debtor, deudorJid: debtor,
    monto: amount, interes, deuda: amount + interes, dias: days, plazoMs: days * DAY_MS, pagado: 0, entregado: 0,
    chat: chat || null, estado: 'oferta', creadoEn: now, ofertaExpira: now + OFFER_MS, aceptadoEn: null, vence: null,
    cerradoEn: null, aTiempo: false, cobradoForzoso: 0, penalizado: false, avisoPendiente: false
  }
  fiados.set(f.n, f)
  saveFiado(f)
  return f
}

type AcceptError = 'cerrada' | 'moroso' | 'deuda_activa' | 'sin_fondos_prestamista'

/** El deudor acepta: Mambo pasa el dinero de la mano del prestamista a la del deudor. */
export async function acceptOffer(f: Fiado): Promise<{ ok: true } | { error: AcceptError }> {
  expireOffers()
  if (f.estado !== 'oferta') return { error: 'cerrada' }
  if (isLate(f.deudorJid)) return { error: 'moroso' }
  if (hasDebt(f.deudorJid)) return { error: 'deuda_activa' }
  const lender = await getAccount(f.prestamistaJid)
  if (lender.wallet < f.monto) {
    f.estado = 'cancelada'
    saveFiado(f)
    return { error: 'sin_fondos_prestamista' }
  }
  lender.wallet -= f.monto
  saveAccount(f.prestamistaJid)
  await credit(f.deudorJid, f.monto)
  f.estado = 'activo'
  f.aceptadoEn = Date.now()
  f.vence = f.aceptadoEn + termOf(f)
  saveFiado(f)
  return { ok: true }
}

/** El deudor paga lo que falta (de la mano y, si no alcanza, del banco). */
export async function payDebt(f: Fiado) {
  const falta = remaining(f)
  const total = await totalMoney(f.deudorJid)
  if (total < falta) return { error: 'fondos' as const, falta, total }
  await charge(f.deudorJid, falta)
  const split = await applyPayment(f, falta)
  const aTiempo = f.estado === 'activo' && Date.now() <= (f.vence ?? 0)
  f.estado = 'pagado'
  f.aTiempo = aTiempo
  f.cerradoEn = Date.now()
  saveFiado(f)
  const karma = aTiempo ? changeKarma(f.deudorJid, POINTS.cumplir, 'cumplido') : null
  return { error: null, falta, aTiempo, karma, ...split }
}

// ───────────── Cobrador automático ─────────────

async function collect(f: Fiado) {
  const cobrado = await charge(f.deudorJid, remaining(f))
  await applyPayment(f, cobrado)
  f.cobradoForzoso = cobrado
  f.penalizado = true
  f.estado = remaining(f) <= 0 ? 'cobrado' : 'vencido'
  if (f.estado === 'cobrado') f.cerradoEn = Date.now()
  const karma = changeKarma(f.deudorJid, KARMA_LATE, 'incumplido')
  f.karmaAntes = karma.antes
  f.karmaDespues = karma.despues
  setNickname(f.deudorJid, DEBTOR_NICK, NICK_MS)
  f.avisoPendiente = true
  saveFiado(f)
}

function collectionText(f: Fiado) {
  const falta = remaining(f)
  const lines = [
    `👤 *DEUDOR::* ${tag(f.deudorJid)}`,
    `💰 *FIADO::* ${money(f.monto)} ➜ ${money(f.deuda)} a pagar`,
    `🧾 *COBRADO A LA FUERZA::* ${money(f.cobradoForzoso)}`
  ]
  if (falta > 0) lines.push(`⏳ *SIGUE DEBIENDO::* ${money(falta)}`)
  if (f.entregado > 0) lines.push(`📥 *RECUPERÓ ${tag(f.prestamistaJid)}::* ${money(f.entregado)}`)
  lines.push(`⭐ *KARMA::* ${f.karmaAntes} ➜ *${f.karmaDespues}* (${KARMA_LATE})`, `🏷️ *APODO::* ${DEBTOR_NICK} por 3 días`)
  return card({
    emoji: '🚨',
    title: 'MAMBO COBRÓ',
    subtitle: `Fiado #${f.n} vencido`,
    story: `${tag(f.deudorJid)} no pagó a tiempo y Mambo fue por su dinero.`,
    lines,
    tip: falta > 0 ? `No puede pedir otro fiado hasta pagar con *.pagarfiado ${tag(f.prestamistaJid)}*.` : 'La deuda quedó saldada, pero el castigo se queda.'
  })
}

async function sendNotices() {
  for (const f of fiados.values()) {
    if (!f.avisoPendiente || !currentSock || !f.chat) continue
    try {
      await currentSock.sendMessage(f.chat, { text: collectionText(f), mentions: [f.deudorJid, f.prestamistaJid] })
      f.avisoPendiente = false
      saveFiado(f)
    } catch (err) {
      log.error(`No se pudo avisar el cobro del fiado #${f.n}:`, errMsg(err))
    }
  }
}

async function check() {
  if (checking || !loaded) return
  checking = true
  try {
    if (!(await ensureKarma())) return
    expireOffers()
    const now = Date.now()
    for (const f of [...fiados.values()]) {
      if (f.estado === 'activo' && (f.vence ?? Infinity) <= now) {
        try {
          await collect(f)
        } catch (err) {
          log.error(`Error cobrando el fiado #${f.n}:`, errMsg(err))
        }
      }
    }
    await sendNotices()
  } finally {
    checking = false
  }
}

/** Arranca la cobranza periódica (idempotente: se puede llamar en cada reconexión). */
export function startCollection(sock: Sock) {
  currentSock = sock
  if (interval) clearInterval(interval)
  interval = setInterval(() => check().catch(err => log.error('Error en la cobranza de fiados:', errMsg(err))), CHECK_MS)
  interval.unref()
  check().catch(() => {})
}

// ───────────── Textos compartidos por los comandos ─────────────

export const dateText = (ms: number) =>
  new Date(ms).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

export function dueText(f: Fiado): string {
  if (f.estado === 'vencido') return '🚨 VENCIDO'
  const left = (f.vence ?? 0) - Date.now()
  return left > 0 ? `⏳ vence en ${formatTime(left)}` : '⏳ por vencer'
}

const DAY_WORDS = 'd|dia|dias|día|días'

// Acepta "2dias", "2 dias", "2d", "2días" en cualquier posición; lo que sobra es la cantidad.
function readDaysAndAmount(args: string[]) {
  const tokens = args.filter(a => !a.startsWith('@'))
  const rest: string[] = []
  let days: number | null = null
  for (let i = 0; i < tokens.length; i++) {
    const p = tokens[i].toLowerCase()
    const glued = p.match(new RegExp(`^(\\d+)(?:${DAY_WORDS})$`))
    if (glued) days = parseInt(glued[1], 10)
    else if (/^\d+$/.test(p) && new RegExp(`^(?:${DAY_WORDS})$`).test((tokens[i + 1] || '').toLowerCase())) {
      days = parseInt(p, 10)
      i++
    } else rest.push(tokens[i])
  }
  return { days, amount: parseAmount(rest[0], 0) }
}

// ───────────── Comando: .fiado ─────────────

const fiadoCmd: Plugin = {
  name: 'fiado',
  description: 'Presta dinero con el plazo que elijas; Mambo Bot lo cobra si no pagan',
  usage: '@usuario <días>dias <cantidad>',
  async run({ sender, from, msg, args, reply }) {
    if (!(await fiadosListo(reply))) return
    const debtor = getTarget(msg, args.filter(a => /^@\+?\d{8,15}$/.test(a)))
    const { days: chosen, amount } = readDaysAndAmount(args)
    const days = chosen ?? 1

    if (!debtor || !amount) {
      return reply(card({
        emoji: '🎲',
        title: 'MAMBO FIADO',
        story: 'Mambo Bot es el banco y el cobrador del grupo: presta, cobra y no perdona.',
        lines: [
          '💬 *USO::* *.fiado @usuario <días>dias <cantidad>*',
          `💰 *LÍMITES::* ${money(FIADO_MIN)} a ${money(FIADO_MAX)}`,
          `📈 *INTERÉS::* ${Math.round(INTEREST * 100)}% para Mambo Bot`,
          `⏱️ *PLAZO::* de ${DAYS_MIN} a ${DAYS_MAX} días que eliges tú (si no pones, 1 día)`
        ],
        tip: ['Ejemplo: *.fiado @Juan 2dias 1000*', 'Juan acepta con *.aceptarfiado* y paga con *.pagarfiado @tú*.']
      }))
    }
    if (samePerson(debtor, sender)) return reply('⚠️ No puedes fiarte a ti mismo.')
    if (!Number.isInteger(days) || days < DAYS_MIN || days > DAYS_MAX) {
      return reply(`⚠️ El plazo debe ser de ${DAYS_MIN} a ${DAYS_MAX} días. Ejemplo: *.fiado @Juan 2dias 1000*`)
    }
    if (amount < FIADO_MIN) return reply(`⚠️ El fiado mínimo es de *${money(FIADO_MIN)}*.`)
    if (amount > FIADO_MAX) return reply(`⚠️ El fiado máximo es de *${money(FIADO_MAX)}*.`)

    const { wallet } = await getAccount(sender)
    if (wallet < amount) return reply(`⚠️ No tienes tanto en mano. Tienes *${money(Math.max(0, wallet))}*. Usa *.retirar* si lo tienes en el banco.`)

    const mentions = { mentions: [debtor] }
    if (isLate(debtor)) return reply(`🚫 ${tag(debtor)} tiene un fiado vencido y no puede pedir otro hasta pagarlo.`, mentions)
    if (hasDebt(debtor)) return reply(`🚫 ${tag(debtor)} ya tiene un fiado activo. Solo se puede deber uno a la vez.`, mentions)
    if (offersBy(sender).length >= MAX_OPEN_OFFERS) {
      return reply(`⚠️ Ya tienes *${MAX_OPEN_OFFERS}* ofertas esperando respuesta. Espera a que las acepten o expiren.`)
    }

    const f = createOffer({ lender: sender, debtor, amount, chat: from, days })
    await reply(
      card({
        emoji: '🎲',
        title: `¡MAMBO FIADO! #${f.n}`,
        subtitle: `${tag(sender)} ➜ ${tag(debtor)}`,
        lines: [
          `💸 *PRESTA::* ${tag(sender)}`,
          `👤 *RECIBE::* ${tag(debtor)}`,
          `💰 *MONTO::* ${money(f.monto)}`,
          `📈 *INTERÉS::* +${money(f.interes)} (para Mambo Bot)`,
          `🧾 *A PAGAR::* ${money(f.deuda)}`,
          `⏱️ *PLAZO::* ${daysText(f.dias)} desde que acepta`
        ],
        tip: [
          `${tag(debtor)} escribe *.aceptarfiado* para recibir el dinero (la oferta dura ${Math.round(OFFER_MS / 60000)} min).`,
          `Si no paga a tiempo: Mambo le cobra a la fuerza, ${KARMA_LATE} de karma y apodo "${DEBTOR_NICK}".`
        ]
      }),
      { mentions: [sender, debtor] }
    )
  }
}

// ───────────── Comando: .aceptarfiado ─────────────

const ERRORS: Record<string, (f: Fiado) => string> = {
  cerrada: () => '⚠️ Esa oferta ya no está disponible.',
  moroso: () => '🚫 Tienes un fiado vencido. Págalo con *.pagarfiado* antes de aceptar otro.',
  deuda_activa: () => '🚫 Ya tienes un fiado activo. Págalo con *.pagarfiado* antes de aceptar otro.',
  sin_fondos_prestamista: f => `⚠️ ${tag(f.prestamistaJid)} ya no tiene ese dinero en mano; la oferta se canceló.`
}

const aceptarfiadoCmd: Plugin = {
  name: 'aceptarfiado',
  aliases: ['afiado'],
  description: 'Aceptar el fiado que te ofrecieron',
  usage: '[@usuario | número]',
  async run({ sender, msg, args, reply }) {
    if (!(await fiadosListo(reply))) return
    const lender = getTarget(msg, args.filter(a => /^@\+?\d{8,15}$/.test(a)))
    const n = parseInt((args.filter(a => !a.startsWith('@'))[0] || '').replace(/\D/g, ''), 10) || null

    let offers = offersFor(sender)
    if (n) offers = offers.filter(f => f.n === n)
    if (lender) offers = offers.filter(f => samePerson(f.prestamistaJid, lender))
    if (!offers.length) return reply('⚠️ No tienes ofertas de fiado pendientes. Alguien debe escribirte *.fiado @tú <cantidad>*.')

    const f = offers[offers.length - 1]
    const r = await acceptOffer(f)
    if ('error' in r) return reply(ERRORS[r.error](f), { mentions: [f.prestamistaJid] })

    await reply(
      card({
        emoji: '🤝',
        title: `FIADO #${f.n} ACEPTADO`,
        subtitle: `${tag(f.prestamistaJid)} ➜ ${tag(f.deudorJid)}`,
        story: 'Mambo Bot entregó el dinero y ya anotó la deuda.',
        lines: [
          `💰 *RECIBISTE::* ${money(f.monto)}`,
          `🧾 *DEBES::* ${money(f.deuda)}`,
          `⏱️ *VENCE::* ${dateText(f.vence!)} (${daysText(Math.round(termOf(f) / DAY_MS))})`
        ],
        tip: [`Paga con *.pagarfiado ${tag(f.prestamistaJid)}*`, `Si no pagas, Mambo te cobra a la fuerza, ${KARMA_LATE} de karma y el apodo "${DEBTOR_NICK}".`]
      }),
      { mentions: [f.prestamistaJid, f.deudorJid] }
    )
  }
}

// ───────────── Comando: .pagarfiado ─────────────

const pagarfiadoCmd: Plugin = {
  name: 'pagarfiado',
  aliases: ['pfiado'],
  description: 'Pagar tu deuda de Mambo Fiado',
  usage: '[@usuario]',
  async run({ sender, msg, args, reply }) {
    if (!(await fiadosListo(reply))) return
    const lender = getTarget(msg, args)

    const debts = debtsOf(sender).filter(f => !lender || samePerson(f.prestamistaJid, lender))
    if (!debts.length) {
      return reply(lender ? `✅ No le debes ningún fiado a ${tag(lender)}.` : '✅ No debes ningún fiado. Estás limpio.', { mentions: lender ? [lender] : [] })
    }

    const f = debts[0]
    const r = await payDebt(f)
    if (r.error) return reply(`⚠️ Te faltan *${money(r.falta - r.total)}*. Debes *${money(r.falta)}* y tienes *${money(r.total)}* entre mano y banco.`)

    const lines = [`💸 *PAGASTE::* ${money(r.falta)}`]
    if (r.alPrestamista > 0) lines.push(`📥 *RECIBIÓ ${tag(f.prestamistaJid)}::* ${money(r.alPrestamista)}`)
    if (r.aMambo > 0) lines.push(`🏦 *INTERÉS PARA MAMBO::* ${money(r.aMambo)}`)
    if (r.karma && r.karma.cambio > 0) lines.push(`⭐ *KARMA::* ${r.karma.antes} ➜ *${r.karma.despues}* (+${r.karma.cambio})`)
    if (r.aTiempo) lines.push('🤝 *REPUTACIÓN::* queda como CONFIABLE')

    await reply(
      card({
        emoji: r.aTiempo ? '✅' : '🧾',
        title: r.aTiempo ? `FIADO #${f.n} PAGADO` : `DEUDA #${f.n} SALDADA`,
        subtitle: `${tag(f.deudorJid)} ➜ ${tag(f.prestamistaJid)}`,
        story: r.aTiempo ? 'Pagó a tiempo, así se hace.' : 'Pagó tarde: se acabó la deuda y ya puede pedir fiados otra vez, pero el castigo se queda.',
        lines,
        tip: r.aTiempo ? 'Pagar a tiempo suma karma.' : `El apodo "${DEBTOR_NICK}" dura 3 días desde el cobro.`
      }),
      { mentions: [f.deudorJid, f.prestamistaJid] }
    )
  }
}

// ───────────── Comando: .misfiados ─────────────

const misfiadosCmd: Plugin = {
  name: 'misfiados',
  aliases: ['mifiado'],
  description: 'Ver cuánto debes y cuánto te deben',
  usage: '',
  async run({ sender, reply }) {
    if (!(await fiadosListo(reply))) return
    const owed = debtsOf(sender)
    const lent = lentBy(sender)
    const offers = offersFor(sender)
    const mentions = new Set([sender])
    const lines: string[] = []
    const section = (title: string, rows: string[]) => {
      if (!rows.length) return
      if (lines.length) lines.push('')
      lines.push(title, ...rows)
    }

    section('*📉 LO QUE DEBES*', owed.map(f => (mentions.add(f.prestamistaJid), `*#${f.n}* a ${tag(f.prestamistaJid)}: *${money(remaining(f))}* · ${dueText(f)}`)))
    section('*📈 LO QUE TE DEBEN*', lent.map(f => (mentions.add(f.deudorJid), `*#${f.n}* ${tag(f.deudorJid)}: *${money(remaining(f))}* · ${dueText(f)}`)))
    section('*📨 OFERTAS PARA TI*', offers.map(f => (mentions.add(f.prestamistaJid), `*#${f.n}* ${tag(f.prestamistaJid)} te ofrece *${money(f.monto)}* (pagas ${money(f.deuda)})`)))

    if (!lines.length) {
      return reply(card({ emoji: '🧼', title: 'ESTÁS LIMPIO', story: 'No debes nada ni te deben nada. Mambo no tiene nada contra ti... por ahora.' }))
    }

    const nick = nicknameOf(sender)
    await reply(
      card({
        emoji: '🎲',
        title: 'TUS FIADOS',
        subtitle: nick ? `🏷️ ${nick}` : undefined,
        lines,
        tip: owed.length ? `Paga con *.pagarfiado ${tag(owed[0].prestamistaJid)}*` : offers.length ? 'Acepta con *.aceptarfiado*' : undefined
      }),
      { mentions: [...mentions] }
    )
  }
}

// ───────────── Comando: .deudores ─────────────

const deudoresCmd: Plugin = {
  name: 'deudores',
  aliases: ['morosos'],
  description: 'Lista de los que deben en el grupo',
  usage: '',
  async run({ from, reply }) {
    if (!(await fiadosListo(reply))) return
    const all = debtorsOf(from)
    if (!all.length) return reply(card({ emoji: '🎉', title: 'SIN DEUDORES', story: 'Nadie le debe nada a nadie en este chat. Mambo está aburrido.' }))

    const shown = all.slice(0, 15)
    const mentions = new Set<string>()
    const lines = shown.map((f, i) => {
      mentions.add(f.deudorJid).add(f.prestamistaJid)
      const nick = f.estado === 'vencido' ? ` · 🏷️ ${nicknameOf(f.deudorJid) || DEBTOR_NICK}` : ''
      return `*${i + 1}.* ${tag(f.deudorJid)} debe *${money(remaining(f))}* a ${tag(f.prestamistaJid)}\n> ${dueText(f)}${nick}`
    })

    await reply(
      card({
        emoji: '📜',
        title: 'LISTA DE DEUDORES',
        subtitle: `${all.length} ${all.length === 1 ? 'deuda abierta' : 'deudas abiertas'}${all.length > shown.length ? ` (se muestran ${shown.length})` : ''}`,
        story: 'Mambo Bot no olvida.',
        lines,
        tip: 'Para salir de esta lista: *.pagarfiado*'
      }),
      { mentions: [...mentions] }
    )
  }
}

// ───────────── Cobranza automática (sin comando, se engancha al conectar) ─────────────

const cobranzaCmd: Plugin = { start: startCollection }

export default [fiadoCmd, aceptarfiadoCmd, pagarfiadoCmd, misfiadosCmd, deudoresCmd, cobranzaCmd] satisfies Plugin[]
