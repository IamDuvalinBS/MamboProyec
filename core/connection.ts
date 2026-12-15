// Conexión con WhatsApp: socket, vinculación por código, reconexión y eventos.
import pino from 'pino'
import readline from 'node:readline/promises'
import {
  lib, makeWASocket, initAuthCreds, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, Browsers
} from './baileys.js'
import { config } from './config.js'
import { log, errMsg } from './logger.js'
import type { Sock } from './types.js'
import { useAuth, clearSignalSessions, wipeSession } from './auth.js'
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
let aliasesLoaded = false
let connecting = false
let lastWipe = 0
let lastGroupSync = 0
let fallos405 = 0

// Con qué "dispositivo" se presenta el bot ante WhatsApp. Los de navegador (Chrome/Safari) ya los rechaza WhatsApp al vincular
// (el celular dice "No se pudo vincular el dispositivo"); 'Desktop' se presenta como la app de escritorio (Electron/UWP).
// Si hay 405 seguidos sin vincular, cada reintento prueba el siguiente. Una vez vinculado se sigue usando el mismo.
const NAVEGADORES: [string, string, string][] = [
  ['Mac OS', 'Desktop', '14.4.1'],
  ['Windows', 'Desktop', '10.0.22631'],
  ['Mac OS', 'Safari', '14.4.1'],
  ['Ubuntu', 'Chrome', '22.04.4']
]
let variante = 0

// Versión de WhatsApp Web. fetchLatestBaileysVersion lee un JSON de GitHub que suele estar viejo y NUNCA lanza error
// (devuelve isLatest:false), así que WhatsApp rechazaba la conexión con 405. Se prefiere la versión real de web.whatsapp.com.
async function obtenerVersion(): Promise<number[] | undefined> {
  try {
    const r = await (lib as any).fetchLatestWaWebVersion?.()
    if (r?.version && r.isLatest !== false && !r.error) return r.version
  } catch {}
  try {
    const res = await fetch('https://web.whatsapp.com/sw.js', {
      headers: { 'sec-fetch-site': 'none', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' },
      signal: AbortSignal.timeout(10_000)
    })
    const rev = (await res.text()).match(/\\?"client_revision\\?":\s*(\d+)/)?.[1]
    if (rev) return [2, 3000, Number(rev)]
  } catch {}
  try { return (await fetchLatestBaileysVersion()).version } catch {}
}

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

  // CAUSA DEL BUCLE 405: requestPairingCode deja `creds.me` puesto y se guarda en disco/Mongo aunque nunca se termine de vincular.
  // En la siguiente conexión Baileys ve `me` y trata de INICIAR SESIÓN (en vez de registrar) con un número no vinculado:
  // WhatsApp responde 405 y así para siempre (en Render además se restaura desde Mongo en cada deploy). Se descarta esa sesión a medias.
  if (!state.creds.registered && state.creds.me) {
    log.warn('Sesión a medias de un intento anterior de vincular: empiezo desde cero')
    await wipeSession()
    for (const k of Object.keys(state.creds)) delete (state.creds as any)[k]
    Object.assign(state.creds, initAuthCreds())
  }

  // El número se pide ANTES de abrir el socket (si no, WhatsApp cierra la conexión mientras escribes)
  let number = ''
  if (!state.creds.registered) {
    number = await askNumber()
    if (!number) {
      log.error('Define NUMERO_BOT en tu .env (código de país, sin +)')
      process.exit(1)
    }
  }

  const version = await obtenerVersion()
  if (version) log.info(`Versión de WhatsApp Web: ${version.join('.')}`)
  else log.warn('No pude obtener la versión de WhatsApp Web, uso la de la librería')

  // Vinculando: rota según los 405 seguidos. Ya vinculado: se queda con el último usado.
  if (!state.creds.registered) variante = fallos405 % NAVEGADORES.length
  const navegador = NAVEGADORES[variante]
  if (!state.creds.registered) log.info(`Dispositivo para vincular: ${navegador[1]} (${navegador[0]})`)

  const holder: { sock?: Sock } = {} // el socket aún no existe cuando se arma la configuración
  const sock = makeWASocket({
    ...(version ? { version } : {}),
    logger: silent,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore ? makeCacheableSignalKeyStore(state.keys, silent) : state.keys
    },
    browser: navegador,
    printQRInTerminal: false,
    shouldIgnoreJid: (jid: string) => jid.endsWith('@broadcast') || jid.endsWith('@newsletter'),
    markOnlineOnConnect: false,
    syncFullHistory: navegador[1] === 'Desktop', // Baileys solo usa el modo escritorio con esto en true (el historial completo igual se ignora)
    generateHighQualityLinkPreview: false,
    keepAliveIntervalMs: 30_000,
    // Con la lista de participantes en memoria, responder en un grupo ya no espera una consulta a WhatsApp
    cachedGroupMetadata: (jid: string) => cachedGroup(holder.sock, jid),
    userDevicesCache: userDevicesCache as any
  })
  holder.sock = sock

  // ───── Vinculación por código (sin QR) ─────
  let closed = false
  if (!sock.authState.creds.registered) {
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
      fallos405 = 0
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
    log.warn(`Conexión cerrada (${code ?? 'sin código'})`)
    if (code === 405 || code === 428) {
      try { log.warn(`Detalle del ${code}: ${lastDisconnect?.error?.message} ${JSON.stringify(lastDisconnect?.error?.data ?? {})}`) } catch {}
    }
    if (!sock.authState.creds.registered) status.code = 'Reconectando, espera el nuevo código...' // el código anterior ya no sirve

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
    } else if (code === 405 || code === 428) {
      // WhatsApp rechaza la conexión: reintento fijo cada 5 s, cambiando de navegador en cada intento (el índice sale de fallos405)
      wait = 5000
      fallos405++
      log.warn(`${code} seguido (${fallos405}): reintento en 5 s con otro navegador`)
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
