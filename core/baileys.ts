// ÚNICO lugar donde se importa Baileys (fork de Fer). Si cambias de librería, se cambia solo aquí.
import * as ns from '@fer2809fl/baileys'
import { log } from './logger.js'

const def = ns.default
export const lib = def && typeof def === 'object' ? { ...ns, ...def } : ns

export const makeWASocket = lib.makeWASocket ?? (typeof def === 'function' ? def : null)
export const {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  Browsers,
  BufferJSON,
  initAuthCreds,
  proto,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  downloadMediaMessage
} = lib

export const jidNormalizedUser =
  lib.jidNormalizedUser ??
  ((jid: string) => {
    if (!jid) return jid
    const [user, server] = jid.split('@')
    return `${user.split(':')[0]}@${server === 'c.us' ? 's.whatsapp.net' : server}`
  })

// Versión de WhatsApp Web. Si es vieja, WhatsApp cierra la conexión con 405.

// Última que se sabe aceptada (diciembre 2026). Solo se usa si no se puede leer la actual.
const RESPALDO = [2, 3000, 1056665813]

let cache: { v: number[]; hasta: number } | null = null

async function leerDeWhatsApp(): Promise<number[]> {
  const res = await fetch('https://web.whatsapp.com/sw.js', {
    headers: {
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      'sec-fetch-site': 'none',
      accept: '*/*'
    },
    signal: AbortSignal.timeout(10_000)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const rev = (await res.text()).match(/\\?"client_revision\\?":\s*(\d+)/)?.[1]
  if (!rev) throw new Error('sw.js sin client_revision')
  return [2, 3000, Number(rev)]
}

export async function versionWA(): Promise<number[]> {
  // WA_VERSION=2.3000.xxxxxxxxxx permite forzarla desde Render sin tocar código
  const fija = process.env.WA_VERSION?.split('.').map(Number)
  if (fija?.length === 3 && fija.every(Number.isFinite)) return fija
  if (cache && Date.now() < cache.hasta) return cache.v
  try {
    const v = await leerDeWhatsApp()
    cache = { v, hasta: Date.now() + 30 * 60_000 }
    log.info(`Versión WA Web: ${v.join('.')}`)
    return v
  } catch (err) {
    const v = cache?.v ?? RESPALDO
    log.warn(`No pude leer la versión de WhatsApp (${(err as Error).message}), uso ${v.join('.')}`)
    return v
  }
}
