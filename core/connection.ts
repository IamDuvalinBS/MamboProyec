// Conexión con WhatsApp: socket, vinculación por código, reconexión y eventos.
import pino from 'pino'
import readline from 'node:readline/promises'
import {
  lib, makeWASocket, DisconnectReason, makeCacheableSignalKeyStore, Browsers, versionWA
} from './baileys.js'
import { config } from './config.js'
import { log, errMsg } from './logger.js'
import type { Sock } from './types.js'
import { useAuth, clearSignalSessions, wipeSession, estaVinculado } from './auth.js'
import { handleMessage } from './handler.js'
import { loadAliases, learnParticipants } from './identity.js'
import { getGroup, dropGroup, cachedGroup } from './groups.js'
import { status } from './server.js'
import { registry } from './loader.js'

const DEBUG = process.env.DEBUG_MSG === '1' // préndelo con: DEBUG_MSG=1 npm start

const silent = pino({ level: 'silent' })

// Caché en RAM de los dispositivos de cada usuario (Baileys la usa al cifrar mensajes a grupos).
// Sin ella, cada envío a un grupo vuelve a preguntarle a WhatsApp qué dispositivos tiene cada miembro.
const DEVICES_TTL = 30 * 60_000
const DEVICES_MAX = 5000
const devicesCache = new Map<string, { v: any; at: number }>()
const userDevicesCache = {
  get: (k: string) => {
    const h = devicesCache.get(k)
    if (!h) return undefined
    if (Date.now() - h.at > DEVICES_TTL) { devicesCache.delete(k); return undefined }
    return h.v
  },
  set: (k: string, v: any) => {
    devicesCache.delete(k)
    devicesCache.set(k, { v, at: Date.now() })
    if (devicesCache.size > DEVICES_MAX) devicesCache.delete(devicesCache.keys().next().value as string)
  },
  del: (k: string) => { devicesCache.delete(k) },
  flushAll: () => devicesCache.clear()
}
// Caché acotada de claves de cifrado (la de Baileys por defecto no tiene tope de tamaño). Lo que sale se vuelve a leer del disco.
const CLAVES_MAX = Number(process.env.CACHE_CLAVES_MAX) || 1000
const CLAVES_TTL = 5 * 60_000
function cacheClaves() {
  const mapa = new Map<string, { v: unknown; vence: number }>()
  return {
    get: (k: string) => {
      const e = mapa.get(k)
      if (!e) return undefined
      if (Date.now() > e.vence) { mapa.delete(k); return undefined }
      mapa.delete(k); mapa.set(k, e)
      return e.v
    },
    set: (k: string, v: unknown) => {
      mapa.delete(k)
      mapa.set(k, { v, vence: Date.now() + CLAVES_TTL })
      if (mapa.size > CLAVES_MAX) mapa.delete(mapa.keys().next().value as string)
    },
    del: (k: string) => { mapa.delete(k) },
    flushAll: () => mapa.clear()
  }
}
let aliasesLoaded = false
let connecting = false
let lastWipe = 0
let lastGroupSync = 0

async function askNumber() {
  if (config.pairingNumber) return config.pairingNumber
  if (!process.stdin.isTTY) return ''
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const n = (await rl.question('Número del bot con código de país (sin +): ')).replace(/\D/g, '')
  rl.close()
  return n
}

export async function connect(): Promise<Sock | undefined> {
  if (connecting) return
  connecting = true

  const { state, saveCreds, flushMirror } = await useAuth()

  // El número se pide ANTES de abrir el socket (si no, WhatsApp cierra la conexión mientras escribes)
  let number = ''
  if (!estaVinculado(state.creds)) {
    number = await askNumber()
    if (!number) {
      log.error('Define NUMERO_BOT en tu .env (código de país, sin +)')
      process.exit(1)
    }
  }

  const version = await versionWA()

  const holder: { sock?: Sock } = {} // el socket aún no existe cuando se arma la configuración
  const sock = makeWASocket({
    version,
    logger: silent,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore ? makeCacheableSignalKeyStore(state.keys, silent, cacheClaves() as any) : state.keys
    },
    browser: Browsers?.ubuntu ? Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '20.0.04'],
    printQRInTerminal: false,
    shouldIgnoreJid: (jid: string) => jid.endsWith('@broadcast'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    keepAliveIntervalMs: 30_000,
    // Con la lista de participantes en memoria, responder en un grupo ya no espera una consulta a WhatsApp
    cachedGroupMetadata: (jid: string) => cachedGroup(holder.sock, jid),
    userDevicesCache: userDevicesCache as any
  })
  holder.sock = sock

  // ───── Vinculación por código (sin QR) ─────
  let closed = false
  if (!estaVinculado(sock.authState.creds)) {
    let requested = false
    const requestCode = async () => {
      if (requested || closed) return
      requested = true
      try {
        const code = await sock.requestPairingCode(number)
        status.code = code
        status.codeAt = Date.now()
        log.ok(`CÓDIGO DE VINCULACIÓN: ${code}`)
      } catch (err) {
        requested = false
        log.warn(`No pude pedir el código: ${errMsg(err)}`)
      }
    }
    sock.ev.on('connection.update', ({ qr }: { qr?: string }) => { if (qr) requestCode() })
    setTimeout(requestCode, 3000)
  }

  sock.ev.on('creds.update', () => saveCreds().catch((err: unknown) => log.warn('No pude guardar creds:', errMsg(err))))

  sock.ev.on('connection.update', async ({ connection, lastDisconnect }: any) => {
    if (connection === 'open') {
      connecting = false
      status.code = 'CONECTADO'
      log.ok('Bot conectado a WhatsApp')
      for (const p of registry.starters) {
        try { p.start?.(sock) } catch (err) { log.error(`start de ${p.name || p.category}:`, errMsg(err)) }
      }
      if (!aliasesLoaded) {
        aliasesLoaded = true
        loadAliases().catch((err: unknown) => log.warn('Identidades:', errMsg(err)))
      }
      // Bajar todos los grupos es pesado: en reconexiones seguidas solo se hace cada 30 min
      if (Date.now() - lastGroupSync > 30 * 60_000) lastGroupSync = Date.now()
      else return
      setTimeout(() => sock.groupFetchAllParticipating().then((g: Record<string, any>) => Object.values(g).forEach(x => learnParticipants(x.participants))).catch(() => {}), 15_000)
    }

    if (connection !== 'close' || closed) return
    closed = true
    connecting = false
    const code = lastDisconnect?.error?.output?.statusCode
    const why = lastDisconnect?.error?.message || lastDisconnect?.error?.output?.payload?.message || ''
    const reason = lastDisconnect?.error?.data?.reason || lastDisconnect?.error?.output?.payload?.error || ''
    log.warn(`Conexión cerrada (${code ?? 'sin código'})${why ? ` · ${why}` : ''}${reason ? ` · razón: ${reason}` : ''}`)

    await flushMirror().catch(() => {})
    try { sock.ev.removeAllListeners() } catch {}
    try { sock.end(undefined) } catch {}

    let wait = 3000
    if (code === DisconnectReason.loggedOut) {
      log.error('Sesión cerrada desde WhatsApp: se borra la sesión y se pedirá vincular de nuevo.')
      await wipeSession()
      if (Date.now() - lastWipe < 60_000) {
        log.error('Se cerró otra vez enseguida: reinicia el bot manualmente.')
        process.exit(1)
      }
      lastWipe = Date.now()
    } else if (code === DisconnectReason.connectionReplaced) {
      wait = 30_000
      log.warn('Otra copia del bot está usando esta sesión (otro Termux, teléfono u hosting). Cierra la otra.')
    } else if (code === 405) {
      wait = 10_000
    }
    setTimeout(() => connect().catch((err: unknown) => log.error('Error al reconectar:', errMsg(err))), wait)
  })

  // ───── Sesión de cifrado dañada: muchos mensajes sin descifrar en un mismo chat ─────
  const failures = new Map<string, number[]>()
  let lastRepair = 0
  sock.ev.on('messages.upsert', async ({ messages, type }: { messages: any[]; type: string }) => {
    if (DEBUG) log.info(`[DEBUG] upsert tipo=${type} mensajes=${messages.length}`)
    // 'append' = mensajes recientes que llegan sin avisar (p. ej. los que mandas tú desde el cel vinculado)
    if (type !== 'notify' && type !== 'append') return
    for (const msg of messages) {
      if (type === 'append' && !msg.key?.fromMe) continue
      const chat = msg.key?.remoteJid
      if (chat && !msg.message && msg.messageStubType === 2) {
        const list = (failures.get(chat) || []).filter((t: number) => Date.now() - t < 600_000)
        list.push(Date.now())
        failures.set(chat, list)
        if (list.length >= 3 && Date.now() - lastRepair > 20 * 60_000) {
          lastRepair = Date.now()
          failures.clear()
          log.warn('Muchos mensajes sin descifrar: limpio las sesiones de cifrado (sin desvincular)')
          const n = await clearSignalSessions()
          log.warn(`${n} sesiones borradas, reconectando...`)
          sock.end(new Error('Reparación de sesión'))
          return
        }
      } else if (chat && msg.message) failures.delete(chat)

      handleMessage(sock, msg).catch((err: unknown) => log.error('Error en handler:', errMsg(err)))
    }
  })

  sock.ev.on('groups.update', (changes: any[]) => changes.forEach(c => c.id && dropGroup(c.id)))
  sock.ev.on('group-participants.update', ({ id }: { id: string }) => {
    dropGroup(id)
    getGroup(sock, id).then(m => learnParticipants(m.participants.map(p => ({ id: p.id, lid: p.ids.find(i => i.endsWith('@lid')), phoneNumber: p.ids.find(i => i.endsWith('@s.whatsapp.net')) })))).catch(() => {})
  })

  return sock
}
