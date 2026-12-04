import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../../core/config.js'
import { getAccount, saveAccount, col, groupCfg, useCooldown } from '../../core/database.js'
import { log, errMsg } from '../../core/logger.js'
import type { Account, Plugin, Sock } from '../../core/types.js'
import { card, waitText } from '../../core/style.js'
import { formatTime, pause, tag, money, getTarget } from '../../core/utils.js'

// ═════════ Daily y rachas ═════════
// daily, dailypara y el aviso de racha en riesgo (más el karma, que ya vivía aquí).
// Cada comando sigue siendo independiente: se exporta un arreglo y el loader los registra por separado.

// ───────────── Rachas y aviso de racha en riesgo ─────────────

// ═════════ Código compartido (b-rachas) ═════════
// Rachas (account.rachas[clave] = días seguidos) y su almacén auxiliar data/economia-local.json,
// donde se recuerda en qué grupo reclamó cada quien para avisarle cuando su racha esté por perderse.

export const MAX_STREAK = 365
export const RECOVER_BASE = 50_000
export const RECOVER_PER_DAY = 20_000

export const daysText = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`
export const recoverCost = (n: number) => RECOVER_BASE + Math.max(0, n - 1) * RECOVER_PER_DAY

/** Días de la racha (por compatibilidad también se lee el formato viejo { cantidad }). */
export function streakCount(acc: Pick<Account, 'rachas'>, key: string): number {
  const v: unknown = acc.rachas?.[key]
  return Number(v && typeof v === 'object' ? (v as { cantidad?: number }).cantidad : v) || 0
}

// ───────────── Archivo auxiliar (avisos de racha) ─────────────

export interface Notice { chat: string; avisado: number }
interface LocalEntry { avisos: Record<string, Notice>; legado?: { rachas?: Record<string, unknown>; negocios?: Record<string, any>; afk?: any } }

const DIR = path.join(ROOT, 'data')
const FILE = path.join(DIR, 'economia-local.json')
const local: Record<string, LocalEntry> = {}
let noticeTimer: ReturnType<typeof setTimeout> | null = null

function normalizeEntry(raw: any): LocalEntry {
  if (!raw || typeof raw !== 'object') return { avisos: {} }
  if (!(raw.rachas || raw.negocios || 'afk' in raw)) return { avisos: raw.avisos || {}, legado: raw.legado }
  const avisos: Record<string, Notice> = raw.avisos || {}
  for (const [key, v] of Object.entries<any>(raw.rachas || {})) if (v?.chat) avisos[key] = { chat: v.chat, avisado: v.avisado || 0 }
  return { avisos, legado: { rachas: raw.rachas || {}, negocios: raw.negocios || {}, afk: raw.afk || null } }
}

try {
  if (fs.existsSync(FILE)) for (const [jid, raw] of Object.entries(JSON.parse(fs.readFileSync(FILE, 'utf8')))) local[jid] = normalizeEntry(raw)
} catch (err) {
  log.error('No se pudo leer el archivo auxiliar:', errMsg(err))
}

function writeNow() {
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = null
  try {
    fs.mkdirSync(DIR, { recursive: true })
    const out = Object.fromEntries(Object.entries(local).filter(([, e]) => Object.keys(e.avisos).length || e.legado))
    fs.writeFileSync(`${FILE}.parcial`, JSON.stringify(out))
    fs.renameSync(`${FILE}.parcial`, FILE)
  } catch (err) {
    log.error('No se pudo guardar el archivo auxiliar:', errMsg(err))
  }
}

process.on('exit', () => noticeTimer && writeNow())

function schedule() {
  noticeTimer ??= setTimeout(writeNow, 2000)
  noticeTimer.unref()
}

export function setNotice(jid: string, key: string, chat: string, avisado = 0) {
  ;(local[jid] ??= { avisos: {} }).avisos[key] = { chat, avisado }
  schedule()
}

export const noticeOf = (jid: string, key: string): Notice | null => local[jid]?.avisos[key] ?? null
export const localJids = () => Object.keys(local)

/** Cuenta con los datos del archivo viejo ya pasados a Mongo (una sola vez por usuario). */
export async function accountData(jid: string): Promise<Account> {
  const acc = await getAccount(jid)
  const legacy = local[jid]?.legado
  if (legacy) {
    for (const [key, v] of Object.entries(legacy.rachas || {})) {
      const n = Number(v && typeof v === 'object' ? (v as { cantidad?: number }).cantidad : v) || 0
      if (n && !streakCount(acc, key)) acc.rachas[key] = n
    }
    for (const [key, b] of Object.entries(legacy.negocios || {})) acc.negocios[key] ??= { inicio: b.inicio, vence: b.vence, acumulado: b.acumulado || 0 }
    if (legacy.afk && !acc.afk) acc.afk = legacy.afk
    delete local[jid].legado
    saveAccount(jid)
    schedule()
  }
  for (const [key, v] of Object.entries(acc.rachas)) {
    if (v && typeof v === 'object') {
      if ((v as { chat?: string }).chat) setNotice(jid, key, (v as { chat: string }).chat, (v as { avisado?: number }).avisado || 0)
      acc.rachas[key] = streakCount(acc, key)
    }
  }
  return acc
}

/** Estado de la racha: cuántos días lleva y si ya se perdió (pasó la ventana desde el último reclamo). */
export async function streakState(jid: string, key: string, windowMs: number) {
  const acc = await accountData(jid)
  const count = streakCount(acc, key)
  const last = acc.cooldowns[key] || 0
  return { count, lost: count > 0 && (!last || Date.now() - last > windowMs) }
}

/** Anota el reclamo: sube la racha y, si fue en un grupo, recuerda dónde avisar. */
export async function registerClaim(jid: string, key: string, restart = false, chat: string | null = null) {
  const acc = await accountData(jid)
  const before = restart ? 0 : streakCount(acc, key)
  const count = Math.min(MAX_STREAK, before + 1)
  acc.rachas[key] = count
  saveAccount(jid)
  if (chat?.endsWith('@g.us')) setNotice(jid, key, chat)
  return { count, completedYear: before < MAX_STREAK && count === MAX_STREAK }
}

// Sin comando: avisa en el grupo donde reclamó cuando la racha del .daily está por perderse (2 h antes).

const INTERVAL_MS = 5 * 60_000
const WARN_BEFORE_MS = 2 * 3_600_000
const WINDOW_MS = 48 * 3_600_000

let intervalo: ReturnType<typeof setInterval> | null = null
let current: Sock | null = null
let checking = false

async function checkStreaks() {
  if (!current || checking) return
  checking = true
  try {
    const now = Date.now()
    const docs = await col('accounts').find({ 'cooldowns.daily': { $gt: now - WINDOW_MS } }, { projection: { _id: 1 } }).toArray()
    for (const { _id } of docs) {
      const jid = String(_id)
      const acc = await getAccount(jid)
      const count = streakCount(acc, 'daily')
      const last = acc.cooldowns.daily
      if (!count || !last) continue

      const notice = noticeOf(jid, 'daily')
      if (notice?.avisado === last) continue
      const left = last + WINDOW_MS - now
      if (left <= 0 || left > WARN_BEFORE_MS) continue

      // El aviso va SOLO al grupo donde reclamó el daily (nunca al privado).
      const chat = notice?.chat
      if (!chat || !chat.endsWith('@g.us') || groupCfg(chat).apagado) continue
      const text = [
        card({ emoji: '⏰', title: 'RACHA EN RIESGO!' }),
        '',
        `> ${tag(jid)} tu racha de *${daysText(count)}* en *.daily* se perderá en *${formatTime(left)}*.`,
        '> Usa *.daily* antes de que finalice el tiempo para conservarla.'
      ].join('\n')
      try {
        await current.sendMessage(chat, { text, mentions: [jid] })
        setNotice(jid, 'daily', chat, last)
      } catch (err) {
        log.error(`No se pudo enviar el aviso de racha a ${jid} en ${chat}:`, errMsg(err))
      }
      await pause(1500)
    }
  } finally {
    checking = false
  }
}

const run = () => checkStreaks().catch(err => log.error('Error revisando rachas:', errMsg(err)))

const avisoRachaTask = {
  start(sock) {
    current = sock
    if (intervalo) clearInterval(intervalo)
    intervalo = setInterval(run, INTERVAL_MS)
    intervalo.unref()
    setTimeout(run, 15_000).unref()
  }
} satisfies Plugin

// ───────────── Karma y comando .daily ─────────────

// ═════════ Código compartido (b-karma) ═════════
// Karma: colección "karma" (_id = jid). Vive aparte de las cuentas de economía.
// Los demás comandos lo usan así: `await ensureKarma()` y luego levelOf / winChance / failChance / changeKarma...

export const KARMA_INITIAL = 100
export const KARMA_MAX = 100
export const KARMA_MIN = 0

// Cuánto sube y baja el karma.
export const POINTS = { cumplir: 10, perdon: 15, buenaAccion: 5, incumplir: -25, mentira: -15, estafa: -30 }

// Anti-abuso: máximo de tratos cumplidos con karma por día, y espera de la buena acción.
export const MAX_KEPT_PER_DAY = 3
export const GOOD_DEED_WAIT_MS = 86_400_000

export interface KarmaLevel {
  min: number
  key: string
  emoji: string
  name: string
  /** divide el riesgo de fallo en trabajos (.crimen, .espiar) */
  luck: number
  /** puntos de probabilidad que suma o resta ganar en .apuesta (0.07 = +7 puntos) */
  casino: number
  /** multiplicador del premio de .daily */
  daily: number
  jackpot: number
  /** probabilidad extra de gacha Legendaria o mejor */
  legendary: number
  /** multiplicador de la probabilidad del destacado semanal del gacha */
  banner: number
  /** [probabilidad de aplicar, intentos, rareza máxima aceptada] para "casi siempre común" */
  rerollCommon: [number, number, number] | null
  perk: string
  nickname?: string
}

// Todo lo que cambia según el nivel está aquí. Para ajustar la economía, edita solo esta tabla.
export const LEVELS: KarmaLevel[] = [
  { min: 100, key: 'leyenda', emoji: '👑', name: 'LEYENDA', luck: 2, casino: 0.07, daily: 1.5, jackpot: 0.18, legendary: 0.04, banner: 1.5, rerollCommon: null, perk: 'Suerte x2 · Gacha con más legendarios' },
  { min: 80, key: 'confiable', emoji: '💎', name: 'CONFIABLE', luck: 1.5, casino: 0.04, daily: 1.2, jackpot: 0.14, legendary: 0.02, banner: 1.2, rerollCommon: null, perk: 'Suerte +50%' },
  { min: 50, key: 'normal', emoji: '🙂', name: 'NORMAL', luck: 1, casino: 0, daily: 1, jackpot: 0.1, legendary: 0, banner: 1, rerollCommon: null, perk: 'Suerte normal' },
  { min: 30, key: 'poco', emoji: '😒', name: 'POCO CONFIABLE', luck: 0.7, casino: -0.04, daily: 0.6, jackpot: 0.06, legendary: 0, banner: 0.7, rerollCommon: [0.4, 2, 3], perk: 'Suerte -30% · Robar falla más' },
  { min: 0, key: 'traidor', emoji: '💀', name: 'TRAIDOR', luck: 0.4, casino: -0.1, daily: 0.25, jackpot: 0.03, legendary: 0, banner: 0, rerollCommon: [0.9, 8, 1], perk: 'Suerte -60% · Gacha casi siempre común', nickname: 'El que no cumple' }
]

// Límites de la probabilidad de ganar en .apuesta y de fallar en trabajos.
export const WIN_CAP = 0.6
export const WIN_FLOOR = 0.05
export const FAIL_CAP = 0.95

interface KarmaRecord {
  karma: number
  cumplidos: number
  incumplidos: number
  buenaAccion: number
  cumplidosHoy: { dia: string; n: number }
  pares: Record<string, number>
  apodo: { texto: string; hasta: number } | null
}

const records = new Map<string, KarmaRecord>()
const dirty = new Set<string>()
let loaded = false
let loading: Promise<boolean> | null = null
let timer: ReturnType<typeof setTimeout> | null = null

const normalize = (doc: Partial<KarmaRecord>): KarmaRecord => ({
  karma: Number.isFinite(doc.karma) ? doc.karma! : KARMA_INITIAL,
  cumplidos: doc.cumplidos || 0,
  incumplidos: doc.incumplidos || 0,
  buenaAccion: doc.buenaAccion || 0,
  cumplidosHoy: doc.cumplidosHoy || { dia: '', n: 0 },
  pares: doc.pares || {},
  apodo: doc.apodo || null
})

/** Carga el karma desde Mongo (una sola vez). Devuelve false si todavía no está listo. */
export function ensureKarma(): Promise<boolean> {
  if (loaded) return Promise.resolve(true)
  loading ??= (async () => {
    try {
      for (const doc of await col('karma').find({}).toArray()) records.set(String(doc._id), normalize(doc as unknown as KarmaRecord))
      loaded = true
    } catch (err) {
      log.error('No se pudo cargar el karma:', errMsg(err))
    }
    loading = null
    return loaded
  })()
  return loading
}

export async function flushKarma(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = null
  if (!loaded || !dirty.size) return
  const ids = [...dirty].filter(id => records.has(id))
  dirty.clear()
  try {
    await col('karma').bulkWrite(ids.map(id => ({ replaceOne: { filter: { _id: id as any }, replacement: { _id: id, ...records.get(id)! } as any, upsert: true } })), { ordered: false })
  } catch (err) {
    log.error('Error guardando karma:', errMsg(err))
    ids.forEach(id => dirty.add(id))
    timer = setTimeout(flushKarma, 10_000)
    timer.unref()
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void flushKarma())

function record(jid: string, create = false): { id: string; r: KarmaRecord } {
  let r = records.get(jid)
  if (!r) {
    r = normalize({})
    if (create) records.set(jid, r)
  }
  return { id: jid, r }
}

const touch = (id: string) => {
  dirty.add(id)
  timer ??= setTimeout(flushKarma, 2000)
  timer.unref()
}

export const getKarma = (jid: string) => record(jid).r.karma
export const levelByKarma = (value: number) => LEVELS.find(l => value >= l.min) ?? LEVELS[LEVELS.length - 1]
export const levelOf = (jid: string) => levelByKarma(getKarma(jid))

export function karmaStats(jid: string) {
  const { r } = record(jid)
  return { karma: r.karma, cumplidos: r.cumplidos, incumplidos: r.incumplidos, nivel: levelByKarma(r.karma) }
}

/** Suma o resta karma (entre 0 y 100). Devuelve cómo quedó. */
export function changeKarma(jid: string, delta: number, count?: 'cumplido' | 'incumplido') {
  const { id, r } = record(jid, true)
  const before = r.karma
  r.karma = Math.max(KARMA_MIN, Math.min(KARMA_MAX, before + delta))
  if (count === 'cumplido') r.cumplidos++
  if (count === 'incumplido') r.incumplidos++
  touch(id)
  const levelBefore = levelByKarma(before)
  const levelNow = levelByKarma(r.karma)
  return { antes: before, despues: r.karma, cambio: r.karma - before, nivelAntes: levelBefore, nivelAhora: levelNow, cambioNivel: levelBefore.key !== levelNow.key }
}

/** Apodo temporal (ej. "El Deudor" por 3 días). Sin uno vigente, se usa el del nivel. */
export function setNickname(jid: string, text: string, ms: number) {
  const { id, r } = record(jid, true)
  r.apodo = { texto: text, hasta: Date.now() + ms }
  touch(id)
}

export function nicknameOf(jid: string): string | null {
  const { r } = record(jid)
  return r.apodo && r.apodo.hasta > Date.now() ? r.apodo.texto : levelByKarma(r.karma).nickname ?? null
}

/** +5 de karma, una vez cada 24 horas. */
export function goodDeed(jid: string): { espera: number } | { maximo: true } | { resultado: ReturnType<typeof changeKarma> } {
  const { id, r } = record(jid, true)
  const left = r.buenaAccion + GOOD_DEED_WAIT_MS - Date.now()
  if (left > 0) return { espera: left }
  if (r.karma >= KARMA_MAX) return { maximo: true }
  r.buenaAccion = Date.now()
  touch(id)
  return { resultado: changeKarma(jid, POINTS.buenaAccion) }
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })

/** Anti-farmeo: máximo 3 tratos con karma por día y solo uno cada 24 h con la misma persona. */
export function canEarnForKeeping(jid: string, other: string): boolean {
  const { r } = record(jid)
  if ((r.cumplidosHoy.dia === today() ? r.cumplidosHoy.n : 0) >= MAX_KEPT_PER_DAY) return false
  return Date.now() - (r.pares[other] || 0) > 86_400_000
}

export function noteKept(jid: string, other: string) {
  const { id, r } = record(jid, true)
  r.cumplidosHoy = { dia: today(), n: (r.cumplidosHoy.dia === today() ? r.cumplidosHoy.n : 0) + 1 }
  r.pares[other] = Date.now()
  touch(id)
}

// ───────────── Efectos del nivel (daily, apuesta, trabajos, gacha) ─────────────

/** Probabilidad de GANAR con la suerte aplicada (apuesta). */
export const winChance = (p: number, jid: string) => Math.max(WIN_FLOOR, Math.min(WIN_CAP, p + levelOf(jid).casino))

/** Probabilidad de FALLAR con la suerte aplicada (.crimen, .espiar y demás trabajos con riesgo). */
export function failChance(p: number, jid: string): number {
  if (!(p > 0)) return p
  const { luck } = levelOf(jid)
  return Math.min(FAIL_CAP, luck >= 1 ? p / luck : p * (2 - luck))
}

const KEY = 'daily'
const REWARD = 20_000
const REWARD_MAX = 100_000
const YEAR_BONUS = 2_000_000
const DAY = 86_400_000
const WINDOW = 2 * DAY

const dailyCmd = {
  name: 'daily',
  aliases: ['diario'],
  description: 'Reclamar la recompensa diaria y mantener tu racha',
  usage: '| .daily pagar | .daily reiniciar',
  async run({ sender, from, account, save, reply, args, usedPrefix: p }) {
    await ensureKarma()
    const option = (args[0] || '').toLowerCase()

    const left = (account.cooldowns[KEY] || 0) + DAY - Date.now()
    if (left > 0) return reply(waitText(left))

    const { count, lost } = await streakState(sender, KEY, WINDOW)
    let restart = false
    let paid = 0

    if (lost) {
      const cost = recoverCost(count)
      if (option === 'pagar') {
        if (account.wallet < cost) {
          return reply(`⚠️ Fondos insuficientes. Recuperar la racha cuesta *${money(cost)}* y tienes *${money(account.wallet)}* en mano. Usa *.retirar* para sacar dinero del banco o *.daily reiniciar* para comenzar una nueva racha.`)
        }
        account.wallet -= cost
        paid = cost
      } else if (option === 'reiniciar') {
        restart = true
      } else {
        return reply(
          card({
            emoji: '🌻',
            title: 'RACHA PERDIDA!',
            story: `Pasaron más de 48 horas desde tu último reclamo diario. Tu racha de *${daysText(count)}* se encuentra en riesgo.`,
            lines: [`💸 *COSTO DE RECUPERACIÓN::* ${money(cost)}`],
            tip: [`Usa *${p}daily pagar* para conservar tu racha y reclamar.`, `Usa *${p}daily reiniciar* para comenzar una nueva racha desde 1 día.`]
          })
        )
      }
    }

    useCooldown(sender, account, KEY, DAY)
    // El karma cambia el premio: LEYENDA x1.5, CONFIABLE x1.2, NORMAL x1, POCO CONFIABLE x0.6, TRAIDOR x0.25.
    const level = levelOf(sender)
    const newStreak = Math.min(MAX_STREAK, (restart ? 0 : count) + 1)
    const bonus = Math.round(((REWARD_MAX - REWARD) * (newStreak - 1)) / (MAX_STREAK - 1) / 10) * 10
    const reward = Math.round((REWARD + bonus) * level.daily)
    account.wallet += reward
    const { count: streak, completedYear } = await registerClaim(sender, KEY, restart, from)
    if (completedYear) account.wallet += YEAR_BONUS
    save()

    const lines = [`🪙 *GANADO::* +${money(reward)}`]
    if (bonus) lines.push(`🔥 *BONO DE RACHA (${daysText(newStreak)})::* +${money(bonus)} base`)
    if (level.daily !== 1) lines.push(`⭐ *KARMA ${level.emoji} ${level.name}::* x${level.daily} en tu daily`)
    if (completedYear) lines.push(`🎁 *RACHA DE UN AÑO::* +${money(YEAR_BONUS)}`)
    if (paid) lines.push(`💸 *RACHA RECUPERADA::* -${money(paid)}`)

    await reply(
      card({
        emoji: '🌻',
        title: 'DIARIO RECLAMADO!',
        story: 'Reclamaste tu recompensa diaria. Vuelve en *24 horas* para reclamar nuevamente tu recompensa.',
        lines,
        tip: [`Llevas una racha de ${daysText(streak)}`, 'Usa *.dep* para guardar tu dinero.']
      })
    )
  }
} satisfies Plugin

// ───────────── Comando .dailypara ─────────────

const OPTIONS = ['pagar', 'reiniciar']

// Un mismo número de México llega como 521… o 52…: se usa el que ya tenga cuenta.
async function resolveNumber(number: string): Promise<string> {
  const variants = /^521\d{10}$/.test(number) ? [number, `52${number.slice(3)}`]
    : /^52\d{10}$/.test(number) ? [`521${number.slice(2)}`, number]
    : [number]
  const jids = variants.map(n => `${n}@s.whatsapp.net`)
  const found = await col('accounts').findOne({ _id: { $in: jids } as any }, { projection: { _id: 1 } })
  return found ? String(found._id) : jids[0]
}

const dailyparaCmd = {
  name: 'dailypara',
  aliases: ['dailyde', 'claimdaily'],
  description: 'Reclama el daily de otro usuario (solo dueños): el dinero y la racha son de esa persona',
  usage: '@usuario | .dailypara 5219611234567 | .dailypara @usuario pagar',
  owner: true,
  async run(ctx) {
    const { msg, args, reply } = ctx

    let target = getTarget(msg)
    if (!target) {
      const digits = args.map(a => a.replace(/\D/g, '')).find(d => d.length >= 8 && d.length <= 15)
      if (digits) target = await resolveNumber(digits)
    }
    if (!target) {
      return reply('❌ Indica a quién reclamar el daily: etiqueta al usuario, responde a su mensaje o escribe su número.\nEjemplo: .dailypara @usuario o .dailypara 5219611234567')
    }

    const option = args.map(a => a.toLowerCase()).find(a => OPTIONS.includes(a)) || ''
    const owner = target
    await dailyCmd.run({
      ...ctx,
      sender: owner,
      args: option ? [option] : [],
      account: await getAccount(owner),
      save: () => saveAccount(owner),
      reply: (content, extra = {}) => {
        const body = typeof content === 'string' ? { text: content } : content
        return reply(
          { ...body, text: body.text ? `👤 *DAILY DE ${tag(owner)}* (reclamado por un dueño)\n\n${body.text}` : body.text },
          { ...extra, mentions: [...(body.mentions || []), ...(extra.mentions || []), owner] }
        )
      }
    })
  }
} satisfies Plugin

export default [avisoRachaTask, dailyCmd, dailyparaCmd] satisfies Plugin[]
