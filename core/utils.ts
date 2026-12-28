import { jidNormalizedUser } from './baileys.js'
import { spawn } from 'node:child_process'
import { config, ROOT } from './config.js'
import { flushAll } from './database.js'
import { log } from './logger.js'
import type { Msg } from './types.js'

export const startTime = Date.now()

export function formatUptime(): string {
  const s = Math.floor((Date.now() - startTime) / 1000)
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s`
}

export const rand = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min
export const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
export const money = (n: number) => `${fmt(n)} ${config.currency}`
export const moneySigned = (n: number) => `${n < 0 ? '-' : '+'}${money(Math.abs(n))}`
export const pause = sleep

// Broma del Día de los Inocentes: solo cambia lo que se muestra. Se apaga sola al terminar el 28 (hora de CDMX).
export const esBroma = () => Date.now() < Date.parse('2026-12-29T00:00:00-06:00')

export const number = (jid?: string | null) => String(jid || '').split('@')[0].split(':')[0]
export const tag = (jid: string) => `@${number(jid)}`

// Un mismo número de México llega como 521… o 52…: se compara siempre sin el "1"
export const normNumber = (text: unknown) => {
  const n = String(text || '').replace(/\D/g, '')
  return /^521\d{10}$/.test(n) ? `52${n.slice(3)}` : n
}

const inList = (list: string[], jid: string) => {
  const n = normNumber(number(jid))
  return list.some(o => o === jid || normNumber(number(o)) === n)
}

/** Dueño: el rango más alto (puede usar todo). */
export const isDueno = (jid: string): boolean => inList(config.duenos, jid)

/** Owner: tiene rango de owner O de dueño (un dueño siempre puede lo que puede un owner). */
export const isOwner = (jid: string): boolean => isDueno(jid) || inList(config.owners, jid)

// 1h 5m / 3m 20s / 7s (igual que el bot anterior)
export function formatTime(ms: number): string {
  const s = Math.ceil(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s % 60}s`
  return `${s % 60}s`
}

// Acepta: 5000, 5,000, 5k, 1.5m, todo, all
export function parseAmount(input: unknown, max = 0): number | null {
  const s = String(input ?? '').toLowerCase().replace(/,/g, '').trim()
  if (['all', 'todo', 'max'].includes(s)) return max > 0 ? max : null
  const m = s.match(/^(\d+(?:\.\d+)?)([km])?$/)
  if (!m) return null
  const value = Math.floor(Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]] || 1))
  return value > 0 ? value : null
}

// ───── Mensajes ─────
const WRAPPERS = [
  'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
  'documentWithCaptionMessage', 'deviceSentMessage', 'editedMessage'
]

export function unwrapMessage(message: any): any {
  let cur = message
  for (let i = 0; i < 5 && cur; i++) {
    const inner = WRAPPERS.map(w => cur[w]?.message).find(Boolean)
    if (!inner) break
    cur = inner
  }
  return cur || message
}

export function getText(msg: Msg): string {
  const m = msg.message
  return String(
    m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption ||
    m?.videoMessage?.caption || m?.documentMessage?.caption || ''
  )
}

// Id del botón pulsado (los botones del bot mandan comandos tipo ".menu")
export function getButtonId(msg: Msg): string | null {
  const m = msg.message
  if (!m) return null
  const direct = m.buttonsResponseMessage?.selectedButtonId || m.templateButtonReplyMessage?.selectedId
  if (direct) return direct
  try {
    return JSON.parse(m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson || '{}').id || null
  } catch {
    return null
  }
}

export function getContext(msg: Msg): any {
  const m = msg.message || {}
  if (m.extendedTextMessage?.contextInfo) return m.extendedTextMessage.contextInfo
  for (const v of Object.values(m) as any[]) if (v && typeof v === 'object' && v.contextInfo) return v.contextInfo
  return {}
}

// Objetivo de un comando: @mención, mensaje respondido o número escrito
export function getTarget(msg: Msg, args: string[] = []): string | null {
  const ctx = getContext(msg)
  const raw = ctx.mentionedJid?.[0] || (ctx.quotedMessage && ctx.participant)
  if (raw) return jidNormalizedUser(raw)
  const digits = args.map(a => String(a).replace(/\D/g, '')).find(d => d.length >= 8 && d.length <= 15)
  return digits ? `${digits}@s.whatsapp.net` : null
}

/** Texto largo de tiempo: 2d 3h 5m */
export function longTime(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 60000))
  const d = Math.floor(total / 1440)
  const h = Math.floor((total % 1440) / 60)
  const m = total % 60
  const parts: string[] = []
  if (d) parts.push(`${d}d`)
  if (h) parts.push(`${h}h`)
  if (m || !parts.length) parts.push(`${m}m`)
  return parts.join(' ')
}

// Pide reiniciar el bot. Con `npm start` el supervisor (supervisor.ts) lo vuelve a encender solo con el código 42.
// Si el bot se abrió directo (tsx index.ts), lanza una copia nueva por su cuenta (espera 3 s a que esta libere el puerto).
// Úsalo desde un comando, ej. después de actualizar el código: await restartBot()
export const RESTART_CODE = 42
export async function restartBot(): Promise<never> {
  await flushAll().catch(() => {}) // guarda lo pendiente antes de cerrar
  if (process.env.MAMBO_SUPERVISADO === '1') {
    process.exit(RESTART_CODE)
    // process.exit puede tardar (el gacha guarda antes de salir): no seguir, o se lanzaría una segunda copia
    return new Promise<never>(() => {})
  }
  try {
    const wait = "setTimeout(()=>{require('child_process').spawn(process.execPath,['--import','tsx','index.ts'],{cwd:process.cwd(),stdio:'inherit'})},3000)"
    spawn(process.execPath, ['-e', wait], { cwd: ROOT, detached: true, stdio: 'inherit', env: process.env }).unref()
  } catch (err) {
    log.error('No pude lanzar la copia nueva del bot:', err instanceof Error ? err.message : String(err))
  }
  setTimeout(() => process.exit(0), 1000)
  return new Promise<never>(() => {})
}
