import v8 from 'node:v8'
import pino from 'pino'
import type { Collection } from 'mongodb'
import { config } from '../../core/config.js'
import { col, useCooldown } from '../../core/database.js'
import { log, errMsg } from '../../core/logger.js'
import { card, denied, warn } from '../../core/style.js'
import { sleep, getTarget } from '../../core/utils.js'
import {
  lib, makeWASocket, DisconnectReason, BufferJSON, initAuthCreds, proto, makeCacheableSignalKeyStore, fetchLatestBaileysVersion
} from '../../core/baileys.js'
import { handleMessage } from '../../core/handler.js'
import { cachedGroup, dropGroup } from '../../core/groups.js'
import { flushHooks } from '../../core/GachaBase.js'
import type { Ctx, Plugin, Sock, Msg } from '../../core/types.js'

// ═════════ Subbots (.code) ═════════
// Cualquier número puede convertirse en un bot más: .code genera un código de vinculación (sin QR) y ese número queda
// conectado como subbot, con los mismos comandos y los mismos datos que el bot principal.
// Este archivo tiene el motor (sesiones en Mongo, conexión, reconexión, reparación y prioridad frente al principal)
// y los comandos: code, stopsub, subs, permitircode, quitarcode y listacode. tagsubs.ts usa este mismo motor.
//
// Datos (las mismas colecciones de Maxi, los subbots que ya existían siguen funcionando):
//   subbots       -> { _id: numero, creds, dueno, creado, actualizado }
//   subbots_keys  -> { _id: "numero|tipo-id", v }
//   config.bot    -> { codePermitidos: [jid, ...] }   (quién puede usar .code si CODE_SOLO_PERMITIDOS=1)
// Variables: MAX_SUBBOTS (30) · PAUSA_ENTRE_SUBS_MS (2500) · CODIGO_VINCULACION (MAMBOBOT) · CODIGO_PAIS_DEFECTO (52)
//            ESPERA_SUB_GRUPO_MS (1500) · SUBBOT_RAM_TOPE (0.88) · CODE_SOLO_PERMITIDOS=1 · SALTAR_ATRASO=0 · SALTAR_ATRASO_TODO=0

const COL_SUBS = 'subbots'
const COL_KEYS = 'subbots_keys'
const MAX_SUBS = Math.max(1, Number(process.env.MAX_SUBBOTS) || 30)
const PAUSA_ENTRE_SUBS_MS = Number(process.env.PAUSA_ENTRE_SUBS_MS) || 2500
const TIEMPO_VINCULACION_MS = 120_000
const ESPERA_CODE_MS = 30_000
const REINTENTO_BASE_MS = 5000
const REINTENTO_MAX_MS = 60_000
const ESPERA_PRINCIPAL_MS = Number(process.env.ESPERA_SUB_GRUPO_MS) || 1500
const RAM_TOPE = Math.min(0.98, Math.max(0.3, Number(process.env.SUBBOT_RAM_TOPE) || 0.88))
const CODIGO_VINCULACION = String(process.env.CODIGO_VINCULACION || 'MAMBOBOT').toUpperCase() // 8 letras/números
const PAIS_DEFECTO = String(process.env.CODIGO_PAIS_DEFECTO || '52').replace(/\D/g, '')
const SOLO_PERMITIDOS = process.env.CODE_SOLO_PERMITIDOS === '1'
const CACHE_CLAVES_MAX = Number(process.env.CACHE_CLAVES_MAX) || 600
const VENTANA_VOLCADO_MS = Number(process.env.VENTANA_VOLCADO_MS) || 800
const GUARDADO_DIFERIDO = process.env.GUARDADO_DIFERIDO !== '0'

// ───────────── Tipos ─────────────
interface Vinculacion {
  resolverCodigo: (codigo: string) => void
  rechazarCodigo: (err: unknown) => void
  resolverConectado: (ok: boolean | null) => void
  limite?: ReturnType<typeof setTimeout>
  reemplazado?: boolean
  prorrogado?: boolean
}

interface Entrada {
  numero: string
  numeroParaCodigo?: string
  codigoPersonalizado?: string
  sock: Sock | null
  detenido: boolean
  reintentos: number
  enLinea: boolean
  temporizador: ReturnType<typeof setTimeout> | null
  guardando: Promise<unknown> | null
  credsPendiente: boolean
  vinculando: Vinculacion | null
  codigoPedido: boolean
  conectando: boolean
  vaciar?: () => Promise<void>
}

interface SubGuardado { numero: string; vinculado: boolean; dueno: string | null; creado: number | null }

// Todo el estado vive en globalThis: con HOT_RELOAD este archivo se importa de nuevo y no debe perder los subbots conectados.
interface Estado {
  subs: Map<string, Entrada>
  fallos: Map<string, number>
  dispositivos: Map<string, { v: unknown; vence: number }>
  reclamados: Map<string, number>
  vaciadores: Map<string, () => Promise<void>>
  principal: { sock: Sock | null; ids: Set<string>; grupos: Set<string> | null }
  cacheGuardados: { lista: SubGuardado[]; vence: number } | null
  permitidos: string[] | null
  version: { v: number[]; hasta: number } | null
  iniciado: boolean
  vaciadorRegistrado: boolean
}

const G: Estado = ((globalThis as any).__mamboSubbots ??= {
  subs: new Map(), fallos: new Map(), dispositivos: new Map(), reclamados: new Map(), vaciadores: new Map(),
  principal: { sock: null, ids: new Set(), grupos: null },
  cacheGuardados: null, permitidos: null, version: null, iniciado: false, vaciadorRegistrado: false
})

const silencio = pino({ level: 'silent' })
const sinAwait = (p: Promise<unknown>) => void p.catch(() => {})

// ───────────── Números de teléfono ─────────────
// Acepta "+52 1 (55) 1234-5678", "0052…", "123:4@s.whatsapp.net"… y devuelve solo dígitos.
export function soloDigitos(texto: unknown): string {
  const base = String(texto || '').split('@')[0].split(':')[0]
  return base.replace(/\D/g, '').replace(/^00/, '')
}

// Forma que WhatsApp usa hoy para vincular (México = 52 + 10 dígitos, Argentina = 54 + 10 dígitos).
export function canonico(texto: unknown): string {
  let n = soloDigitos(texto)
  if (n.length === 10 && PAIS_DEFECTO) n = PAIS_DEFECTO + n // número local sin código de país
  if (/^521\d{10}$/.test(n)) n = `52${n.slice(3)}`
  if (/^549\d{10,11}$/.test(n)) n = `54${n.slice(3)}`
  return n
}

// Todas las formas con las que podría aparecer el mismo número (para encontrar sesiones guardadas).
export function variantes(texto: unknown): string[] {
  const c = canonico(texto)
  const lista = new Set([c, soloDigitos(texto)])
  if (/^52\d{10}$/.test(c)) lista.add(`521${c.slice(2)}`)
  if (/^54\d{10}$/.test(c)) lista.add(`549${c.slice(2)}`)
  return [...lista].filter(Boolean)
}

export const mismoNumero = (a: unknown, b: unknown) => !!canonico(a) && canonico(a) === canonico(b)
export const esNumeroValido = (texto: unknown) => canonico(texto).length >= 8 && canonico(texto).length <= 15

const dominioDe = (jid: string) => (jid.split('@')[1] || '')
const mismoId = (a: string, b: string) => a === b || (dominioDe(a) === dominioDe(b) && !!canonico(a) && canonico(a) === canonico(b))

// ───────────── Sesiones en Mongo ─────────────
const serializar = (valor: unknown) => JSON.parse(JSON.stringify(valor, BufferJSON.replacer))
const restaurar = (valor: unknown) => JSON.parse(JSON.stringify(valor), BufferJSON.reviver)

function colecciones(): { subs: Collection<any>; claves: Collection<any> } {
  try {
    return { subs: col(COL_SUBS) as Collection<any>, claves: col(COL_KEYS) as Collection<any> }
  } catch {
    throw new Error('MongoDB no está disponible')
  }
}

export function sesionesDisponibles(): boolean {
  try { colecciones(); return true } catch { return false }
}

// Caché chica de claves de cifrado (el almacén de Baileys por defecto crece sin tope)
function cacheChica() {
  const mapa = new Map<string, { valor: unknown; vence: number }>()
  return {
    get: (k: string) => {
      const e = mapa.get(k)
      if (!e) return undefined
      if (Date.now() > e.vence) { mapa.delete(k); return undefined }
      return e.valor
    },
    set: (k: string, valor: unknown) => {
      if (mapa.size >= CACHE_CLAVES_MAX && !mapa.has(k)) mapa.delete(mapa.keys().next().value as string)
      mapa.set(k, { valor, vence: Date.now() + 10 * 60_000 })
    },
    del: (k: string) => void mapa.delete(k),
    flushAll: () => mapa.clear()
  }
}

async function cargarEstadoSub(numero: string) {
  const { subs, claves } = colecciones()
  const doc = await subs.findOne({ _id: numero })
  const creds = doc?.creds ? restaurar(doc.creds) : initAuthCreds()
  const prefijo = `${numero}|`

  // Las claves nuevas se leen de memoria y se guardan en lote (cada ~0.8 s) y EN ORDEN: dos guardados seguidos
  // nunca llegan al revés y dejan una clave vieja encima de la nueva.
  const pendientes = new Map<string, any>()
  let volcando: Promise<unknown> = Promise.resolve()
  let temporizador: ReturnType<typeof setTimeout> | null = null

  const volcar = (): Promise<unknown> => {
    if (!pendientes.size) return volcando
    const lote = [...pendientes]
    pendientes.clear()
    const ops = lote.map(([_id, v]) =>
      v === null ? { deleteOne: { filter: { _id } } } : { updateOne: { filter: { _id }, update: { $set: { v: serializar(v) } }, upsert: true } }
    )
    const mio = volcando.catch(() => {}).then(() => claves.bulkWrite(ops as any[], { ordered: false }))
    volcando = mio.catch(() => {})
    return mio.catch((err: unknown) => {
      for (const [_id, v] of lote) if (!pendientes.has(_id)) pendientes.set(_id, v) // se reintenta en el siguiente guardado
      throw err
    })
  }

  const almacen = {
    get: async (tipo: string, ids: string[]) => {
      const salida: Record<string, any> = {}
      if (!ids.length) return salida
      const faltan: string[] = []
      for (const id of ids) {
        const clave = `${prefijo}${tipo}-${id}`
        if (pendientes.has(clave)) {
          const v = pendientes.get(clave)
          if (v !== null) salida[id] = v
        } else faltan.push(id)
      }
      if (!faltan.length) return salida
      const docs = await claves.find({ _id: { $in: faltan.map(id => `${prefijo}${tipo}-${id}`) } }).toArray()
      const porId = new Map(docs.map((d: any) => [d._id, d.v]))
      for (const id of faltan) {
        const guardado = porId.get(`${prefijo}${tipo}-${id}`)
        if (guardado === undefined) continue
        let valor = restaurar(guardado)
        const fromObject = proto?.Message?.AppStateSyncKeyData?.fromObject
        if (tipo === 'app-state-sync-key' && valor && fromObject) valor = fromObject(valor)
        salida[id] = valor
      }
      return salida
    },
    set: async (datos: Record<string, Record<string, any>>) => {
      for (const tipo of Object.keys(datos)) for (const id of Object.keys(datos[tipo])) pendientes.set(`${prefijo}${tipo}-${id}`, datos[tipo][id] || null)
      if (!GUARDADO_DIFERIDO) return void (await volcar())
      temporizador ??= setTimeout(() => {
        temporizador = null
        volcar().catch((err: unknown) => log.warn(`[subbot ${numero}] no se pudieron guardar las claves (se reintenta): ${errMsg(err)}`))
      }, VENTANA_VOLCADO_MS)
      temporizador.unref?.()
    }
  }

  const keys = makeCacheableSignalKeyStore ? makeCacheableSignalKeyStore(almacen, silencio, cacheChica()) : almacen

  const guardarCreds = async () => {
    await subs.updateOne({ _id: numero }, { $set: { creds: serializar(creds), actualizado: Date.now() }, $setOnInsert: { creado: Date.now() } }, { upsert: true })
  }

  const vaciar = async () => {
    if (temporizador) { clearTimeout(temporizador); temporizador = null }
    await volcar().catch(() => {})
    await volcando
  }
  G.vaciadores.set(numero, vaciar)
  return { state: { creds, keys }, guardarCreds, vaciar }
}

async function guardarMetaSub(numero: string, meta: Record<string, unknown>) {
  await colecciones().subs.updateOne({ _id: numero }, { $set: meta, $setOnInsert: { creado: Date.now() } }, { upsert: true })
}

// Una sesión vinculada tiene cuenta (o registrada, o con nombre real); si no, el código nunca se usó.
export function vinculacionCompleta(creds: any): boolean {
  if (!creds?.me) return false
  return Boolean(creds.account || creds.registered || creds.me.name !== '~')
}

const PROYECCION_VINCULO = { 'creds.me': 1, 'creds.account': 1, 'creds.registered': 1 }

async function listarSubsGuardados(): Promise<SubGuardado[]> {
  const docs = await colecciones().subs.find({}, { projection: { ...PROYECCION_VINCULO, dueno: 1, creado: 1 } }).toArray()
  return docs.map((d: any) => ({ numero: String(d._id), vinculado: vinculacionCompleta(d.creds), dueno: d.dueno || null, creado: d.creado || null }))
}

async function existeSub(numero: string): Promise<{ vinculado: boolean } | null> {
  const doc = await colecciones().subs.findOne({ _id: numero }, { projection: PROYECCION_VINCULO })
  return doc ? { vinculado: vinculacionCompleta(doc.creds) } : null
}

async function eliminarSub(numero: string) {
  const { subs, claves } = colecciones()
  await claves.deleteMany({ _id: { $regex: `^${soloDigitos(numero)}\\|` } })
  await subs.deleteOne({ _id: numero })
  G.vaciadores.delete(numero)
}

// Borra solo las sesiones de cifrado (conversaciones). Conserva credenciales, pre-claves y claves de sincronización.
async function limpiarSesionesSignal(numero: string) {
  await colecciones().claves.deleteMany({ _id: { $regex: `^${soloDigitos(numero)}\\|(session|sender-key|sender-key-memory)-` } })
}

// Se llama al apagar / reiniciar el bot (GachaBase.flushHooks): guarda las claves que aún no se escribieron.
export const vaciarSesionesSubs = () => Promise.allSettled([...G.vaciadores.values()].map(v => v()))
if (!G.vaciadorRegistrado) {
  G.vaciadorRegistrado = true
  flushHooks.push(() => vaciarSesionesSubs())
}

// ───────────── Permiso para .code ─────────────
// Por defecto cualquiera puede pedir su código (con espera de 30 s y tope de subbots).
// Con CODE_SOLO_PERMITIDOS=1 solo owners y quienes tengan permiso (.permitircode). El permiso NO da otros poderes de owner.
async function cargarPermitidos(): Promise<string[]> {
  if (G.permitidos) return G.permitidos
  try {
    const doc = await col('config').findOne({ _id: 'bot' as any }, { projection: { codePermitidos: 1 } })
    const lista: string[] = Array.isArray(doc?.codePermitidos) ? doc!.codePermitidos.map(String) : []
    return (G.permitidos = lista)
  } catch {
    return [] // sin Mongo un momento: no se guarda en caché, se vuelve a intentar
  }
}

const guardarPermitidos = (lista: string[]) =>
  col('config').updateOne({ _id: 'bot' as any }, { $set: { codePermitidos: lista } }, { upsert: true })

export const permitidosCode = () => cargarPermitidos()

export async function permitirCode(id: string): Promise<boolean> {
  const lista = await cargarPermitidos()
  if (lista.some(x => mismoId(x, id))) return false
  const nueva = [...lista, id]
  await guardarPermitidos(nueva)
  G.permitidos = nueva
  return true
}

export async function quitarPermisoCode(id: string): Promise<boolean> {
  const lista = await cargarPermitidos()
  const nueva = lista.filter(x => !mismoId(x, id))
  if (nueva.length === lista.length) return false
  await guardarPermitidos(nueva)
  G.permitidos = nueva
  return true
}

export async function puedeUsarCode(sender: string, owner: boolean): Promise<boolean> {
  if (owner || !SOLO_PERMITIDOS) return true
  return (await cargarPermitidos()).some(x => mismoId(x, sender))
}

// ───────────── Prioridad frente al bot principal ─────────────
// Si el principal y un subbot están en el mismo grupo, los dos reciben cada mensaje: responde SOLO uno.
// El principal va primero; el subbot espera un momento y, si el principal ya recibió ese mensaje, lo deja pasar.
// (core/handler.ts ya descarta el segundo en el mismo chat; esto cubre el chat del dueño del subbot con el principal.)
const idDe = (jid: unknown) => String(jid || '').split('@')[0].split(':')[0]

function reclamar(id: string) {
  const { reclamados } = G
  if (reclamados.size >= 800) {
    const limite = Date.now() - 120_000
    for (const [k, t] of reclamados) { if (t > limite) break; reclamados.delete(k) }
    if (reclamados.size >= 800) reclamados.delete(reclamados.keys().next().value as string)
  }
  reclamados.set(id, Date.now())
}

function debeEsperarAlPrincipal(msg: Msg): boolean {
  const chat: string = msg.key?.remoteJid || ''
  if (!G.principal.sock || !msg.key?.id) return false
  if (chat.endsWith('@g.us')) return !G.principal.grupos || G.principal.grupos.has(chat)
  return !!msg.key.fromMe && G.principal.ids.has(idDe(chat)) // el dueño del subbot le escribió al principal
}

function atender(sock: Sock, msg: Msg) {
  const manejar = () => handleMessage(sock, msg).catch((err: unknown) => log.error('Error en handler (subbot):', errMsg(err)))
  if (!debeEsperarAlPrincipal(msg)) return void manejar()
  if (G.reclamados.has(msg.key.id)) return
  sleep(ESPERA_PRINCIPAL_MS).then(() => { if (!G.reclamados.has(msg.key.id)) return manejar() })
}

// Plugin sin comando: se engancha al bot principal cada vez que conecta (ver start más abajo)
function enlazarPrincipal(sock: Sock) {
  if (G.principal.sock === sock) return
  G.principal.sock = sock
  G.principal.ids = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(idDe))
  sock.ev.on('messages.upsert', ({ messages }: { messages: Msg[] }) => {
    for (const m of messages) {
      if (!m.key?.id) continue
      reclamar(m.key.id)
      if (G.principal.grupos && m.key.remoteJid?.endsWith('@g.us')) G.principal.grupos.add(m.key.remoteJid)
    }
  })
  sock.ev.on('groups.upsert', (list: any[]) => list.forEach(g => g.id && G.principal.grupos?.add(g.id)))
  // core/connection.ts ya baja todos los grupos del principal al conectar: se aprovecha esa misma consulta (sin pedirla dos veces)
  const original = sock.groupFetchAllParticipating?.bind(sock)
  if (original) {
    sock.groupFetchAllParticipating = async (...args: unknown[]) => {
      const r = await original(...args)
      G.principal.grupos = new Set(Object.keys(r || {}))
      return r
    }
  }
}

// ───────────── Versión de WhatsApp Web ─────────────
// Baileys la saca de un archivo de GitHub que a veces queda viejo y WhatsApp lo rechaza (error 405).
async function obtenerVersion(): Promise<number[] | undefined> {
  if (G.version && Date.now() < G.version.hasta) return G.version.v
  try {
    let version: number[] | null = null
    try {
      const r = await lib.fetchLatestWaWebVersion?.()
      if (r && Array.isArray(r.version) && r.isLatest !== false && !r.error) version = r.version
    } catch {}
    version ??= (await fetchLatestBaileysVersion()).version
    G.version = { v: version!, hasta: Date.now() + 30 * 60_000 }
    return version!
  } catch {
    return undefined // sin internet un momento: Baileys usa su versión integrada y no se queda sin reconectar
  }
}

// ───────────── Cachés compartidas entre todos los subbots ─────────────
// La lista de dispositivos de cada contacto es igual para todos: una sola copia ahorra memoria y consultas.
const cacheDispositivos = {
  get: (k: string) => {
    const e = G.dispositivos.get(k)
    if (!e) return undefined
    if (e.vence < Date.now()) { G.dispositivos.delete(k); return undefined }
    return e.v
  },
  set: (k: string, v: unknown) => {
    if (G.dispositivos.size >= 1500) G.dispositivos.delete(G.dispositivos.keys().next().value as string)
    G.dispositivos.set(k, { v, vence: Date.now() + 5 * 60_000 })
  },
  del: (k: string) => void G.dispositivos.delete(k),
  flushAll: () => G.dispositivos.clear()
}

// ───────────── Salta el atraso viejo al reconectar ─────────────
// WhatsApp reenvía todo lo que llegó mientras el subbot estaba desconectado. Esos mensajes se confirman (ack) sin
// descifrarlos, así no se forma fila y lo nuevo se responde enseguida. SALTAR_ATRASO=0 lo apaga.
const SALTAR_ATRASO = process.env.SALTAR_ATRASO !== '0'
const SALTAR_TODO = process.env.SALTAR_ATRASO_TODO !== '0'
const LIMITE_VIEJO_MS = (config.maxMessageAgeSec || 60) * 1000
const saltados = { n: 0, max: 0, timer: null as ReturnType<typeof setTimeout> | null }

function esViejoDelAtraso(nodo: any): boolean {
  const a = nodo?.attrs
  if (!a || nodo.tag !== 'message' || a.offline === undefined) return false
  if (a.category === 'peer') return false // mensajes entre dispositivos propios (claves de sincronización)
  if (SALTAR_TODO) return true
  const t = Number(a.t)
  return !!t && Date.now() - t * 1000 > LIMITE_VIEJO_MS
}

function saltarAtrasoViejo(sock: Sock, etiqueta: string) {
  const ws = sock?.ws
  if (!SALTAR_ATRASO || typeof ws?.eventNames !== 'function') return
  for (const evento of ws.eventNames()) {
    if (typeof evento !== 'string' || !evento.startsWith('CB:message')) continue
    const originales = ws.listeners(evento)
    ws.removeAllListeners(evento)
    for (const original of originales) {
      ws.on(evento, (nodo: any, ...resto: unknown[]) => {
        try {
          if (esViejoDelAtraso(nodo)) {
            if (evento === 'CB:message') {
              const a = nodo.attrs
              const ack: any = { tag: 'ack', attrs: { id: a.id, to: a.from, class: 'message' } }
              if (a.participant) ack.attrs.participant = a.participant
              if (a.recipient) ack.attrs.recipient = a.recipient
              Promise.resolve(sock.sendNode(ack)).catch(() => {})
              saltados.n++
              saltados.max = Math.max(saltados.max, Math.round(Date.now() / 1000 - Number(a.t || 0)))
              saltados.timer ??= setTimeout(() => {
                log.info(`[atraso] ${saltados.n} mensajes viejos de subbots saltados sin descifrar (el más antiguo: ${saltados.max}s) [${etiqueta}]`)
                saltados.n = 0; saltados.max = 0; saltados.timer = null
              }, 5000)
            }
            return
          }
        } catch (err) {
          log.warn(`[atraso] error, se deja pasar el mensaje: ${errMsg(err)}`)
        }
        return original(nodo, ...resto)
      })
    }
  }
}

// Si llegan muchos mensajes que no se pueden descifrar y ninguno se lee bien, la sesión de cifrado está dañada.
const FALLAS_PARA_REPARAR = Number(process.env.FALLAS_PARA_REPARAR) || 3
const ultimaReparacion = new Map<string, number>()

function vigilarDescifrado(sock: Sock, etiqueta: string, reparar: () => unknown) {
  const CIFRADO = proto?.WebMessageInfo?.StubType?.CIPHERTEXT ?? 2
  const fallas = new Map<string, number[]>() // chat -> momentos de las fallas (se cuenta POR CHAT)
  sock.ev.on('messages.upsert', ({ messages, type }: { messages: Msg[]; type: string }) => {
    if (type !== 'notify') return // los atrasados ('append') fallan al descifrar y no deben disparar la limpieza
    const ahora = Date.now()
    let danado = false
    for (const m of messages || []) {
      const chat = m.key?.remoteJid
      if (!chat) continue
      if (m.messageStubType === CIFRADO && !m.message) {
        const lista = (fallas.get(chat) || []).filter(t => ahora - t < 600_000)
        lista.push(ahora)
        fallas.set(chat, lista)
        if (lista.length >= FALLAS_PARA_REPARAR) danado = true
      } else if (m.message) fallas.delete(chat)
    }
    if (!danado || ahora - (ultimaReparacion.get(etiqueta) || 0) < 20 * 60_000) return
    ultimaReparacion.set(etiqueta, ahora)
    fallas.clear()
    Promise.resolve(reparar()).catch((err: unknown) => log.warn(`[${etiqueta}] no se pudo reparar la sesión: ${errMsg(err)}`))
  })
}

// ───────────── Seguir el canal del bot ─────────────
// Cada subbot sigue el canal oficial (config.channelLink) una vez, unos segundos después de conectar.
const canalHecho = new Set<string>()
const canalIntentos = new Map<string, number>()
const canalEnCurso = new Set<string>()
let canalCache: { codigo: string; jid: string } | null = null

function seguirCanalAuto(sock: Sock, numero: string) {
  if (canalHecho.has(numero) || canalEnCurso.has(numero) || (canalIntentos.get(numero) || 0) >= 3) return
  const codigo = String(config.channelLink || '').match(/whatsapp\.com\/channel\/([\w-]+)/i)?.[1]
  if (!codigo || typeof sock.newsletterFollow !== 'function' || typeof sock.newsletterMetadata !== 'function') return
  canalEnCurso.add(numero)
  setTimeout(async () => {
    try {
      if (canalCache?.codigo !== codigo) {
        const meta = await sock.newsletterMetadata('invite', codigo)
        if (!meta?.id) throw new Error('no se encontró el canal')
        canalCache = { codigo, jid: meta.id }
      }
      await sock.newsletterFollow(canalCache.jid)
      canalHecho.add(numero)
      log.ok(`[subbot ${numero}] sigue el canal del bot`)
    } catch (err) {
      if (/already|subscribed|409|ya /i.test(errMsg(err))) canalHecho.add(numero)
      else {
        canalIntentos.set(numero, (canalIntentos.get(numero) || 0) + 1)
        log.warn(`[subbot ${numero}] no pudo seguir el canal: ${errMsg(err)}`)
      }
    } finally {
      canalEnCurso.delete(numero)
    }
  }, 8000 + Math.floor(Math.random() * 4000)).unref?.()
}

// ───────────── Conexión de cada subbot ─────────────
const nuevaEntrada = (numero: string, extra: Partial<Entrada> = {}): Entrada => ({
  numero, sock: null, detenido: false, reintentos: 0, enLinea: false, temporizador: null, guardando: null,
  credsPendiente: false, vinculando: null, codigoPedido: false, conectando: false, ...extra
})

const esperaReintento = (e: Entrada) => Math.min(REINTENTO_MAX_MS, REINTENTO_BASE_MS * 2 ** Math.min(e.reintentos++, 4))

function liberar(entrada: Entrada) {
  if (entrada.temporizador) clearTimeout(entrada.temporizador)
  const sock = entrada.sock
  entrada.sock = null
  if (!sock) return
  try { sock.ev.removeAllListeners(); sock.end(undefined) } catch {}
}

function terminarVinculacion(entrada: Entrada, conectado: boolean, error?: unknown) {
  const v = entrada.vinculando
  if (!v) return
  entrada.vinculando = null
  if (v.limite) clearTimeout(v.limite)
  if (conectado) G.fallos.delete(entrada.numero)
  else if (entrada.codigoPedido) G.fallos.set(entrada.numero, (G.fallos.get(entrada.numero) || 0) + 1)
  if (error) v.rechazarCodigo(error)
  v.resolverConectado(v.reemplazado ? null : conectado)
}

// México (52 / 521) y Argentina (54 / 549) a veces aceptan solo una forma: tras 2 fallos seguidos se prueba la otra.
function alternativo(numero: string) {
  if (/^52\d{10}$/.test(numero)) return `521${numero.slice(2)}`
  if (/^54\d{10}$/.test(numero)) return `549${numero.slice(2)}`
  return numero
}

function estrategiaDeCodigo(numero: string) {
  const fallos = G.fallos.get(numero) || 0
  return {
    numeroParaCodigo: fallos >= 2 && fallos % 2 === 0 ? alternativo(numero) : numero,
    codigoPersonalizado: fallos === 0 ? CODIGO_VINCULACION : undefined
  }
}

// Una sola conexión a la vez por subbot: dos sockets con la misma sesión se pelean y la dañan.
async function conectar(numero: string) {
  const entrada = G.subs.get(numero)
  if (!entrada || entrada.detenido || entrada.conectando) return
  entrada.conectando = true
  try { await abrir(entrada) } finally { entrada.conectando = false }
}

// Reconexión que no se rinde: si falla (Mongo o internet un momento) reintenta con espera creciente.
function programar(numero: string, espera: number) {
  const entrada = G.subs.get(numero)
  if (!entrada || entrada.detenido) return
  if (entrada.temporizador) clearTimeout(entrada.temporizador)
  entrada.temporizador = setTimeout(async () => {
    try {
      await entrada.guardando
      await entrada.vaciar?.() // las claves pendientes deben estar guardadas antes de releer la sesión
      await conectar(numero)
    } catch (err) {
      log.warn(`[subbot ${numero}] no se pudo reconectar: ${errMsg(err)}`)
      programar(numero, esperaReintento(entrada))
    }
  }, espera)
}

// Mensajes que no se descifran: borra SOLO las sesiones de cifrado y reconecta (las credenciales se conservan).
async function reparar(entrada: Entrada) {
  log.warn(`Subbot ${entrada.numero}: demasiados mensajes sin descifrar, se limpian las sesiones de cifrado (sin desvincular).`)
  liberar(entrada)
  entrada.enLinea = false
  await entrada.guardando
  await entrada.vaciar?.()
  await limpiarSesionesSignal(entrada.numero)
  entrada.reintentos = 0
  programar(entrada.numero, 1500)
}

async function abrir(entrada: Entrada) {
  const numero = entrada.numero
  liberar(entrada)
  const { state, guardarCreds, vaciar } = await cargarEstadoSub(numero)
  entrada.vaciar = vaciar
  const version = await obtenerVersion()
  if (entrada.detenido) return

  const sock: Sock = makeWASocket({
    auth: state,
    ...(version ? { version } : {}),
    logger: silencio,
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    keepAliveIntervalMs: 30_000,
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: 60_000,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: (h: any) => !(h && (h.syncType === 2 || h.syncType === 'FULL')),
    generateHighQualityLinkPreview: false,
    getMessage: async () => undefined,
    userDevicesCache: cacheDispositivos,
    cachedGroupMetadata: (jid: string) => cachedGroup(entrada.sock ?? undefined, jid), // la misma caché que usa el principal
    fireInitQueries: false,
    shouldIgnoreJid: (jid: string) => typeof jid === 'string' && (jid.endsWith('@broadcast') || jid.endsWith('@newsletter'))
  })
  sock.esSubbot = true // core/handler.ts: el que escribe desde este número NO es owner del bot
  sock.numeroSubbot = numero
  entrada.sock = sock

  sock.ev.on('groups.update', (c: any[]) => c.forEach(x => x.id && dropGroup(x.id)))
  sock.ev.on('group-participants.update', ({ id }: { id: string }) => dropGroup(id))

  sock.ev.on('creds.update', () => {
    if (entrada.credsPendiente) return
    entrada.credsPendiente = true
    entrada.guardando = (entrada.guardando || Promise.resolve())
      .then(async () => {
        if (!entrada.vinculando) await sleep(600) // junta los cambios seguidos en un solo guardado
        entrada.credsPendiente = false
        await guardarCreds()
      })
      .catch((err: unknown) => { entrada.credsPendiente = false; log.warn(`[subbot ${numero}] no se pudo guardar la sesión: ${errMsg(err)}`) })
  })

  saltarAtrasoViejo(sock, `subbot ${numero}`)
  vigilarDescifrado(sock, `subbot ${numero}`, () => reparar(entrada))

  sock.ev.on('messages.upsert', ({ messages, type }: { messages: Msg[]; type: string }) => {
    // 'append' = lo que escribe el dueño desde su celular vinculado
    if (type !== 'notify' && type !== 'append') return
    for (const msg of messages) {
      if (type === 'append' && !msg.key?.fromMe) continue
      atender(sock, msg)
    }
  })

  sock.ev.on('connection.update', async (update: any) => {
    if (entrada.sock !== sock) return // eventos de un socket viejo
    const { connection, lastDisconnect, qr } = update

    if (qr && !state.creds.registered && entrada.vinculando && !entrada.codigoPedido) {
      entrada.codigoPedido = true
      try {
        entrada.vinculando.resolverCodigo(await sock.requestPairingCode(entrada.numeroParaCodigo || numero, entrada.codigoPersonalizado))
      } catch (err) {
        terminarVinculacion(entrada, false, err)
        await quitarSubbot(numero)
      }
      return
    }

    if (connection === 'open') {
      entrada.reintentos = 0
      entrada.enLinea = true
      log.ok(`Subbot ${numero} conectado`)
      terminarVinculacion(entrada, true)
      seguirCanalAuto(sock, numero)
      return
    }

    if (connection !== 'close') return
    entrada.enLinea = false
    if (entrada.detenido) return

    const codigo = lastDisconnect?.error?.output?.statusCode
    if (codigo === DisconnectReason.loggedOut) { // el dueño lo desvinculó desde su celular
      terminarVinculacion(entrada, false)
      await quitarSubbot(numero)
      return
    }
    if (codigo !== DisconnectReason.restartRequired && entrada.vinculando && !vinculacionCompleta(state.creds)) {
      terminarVinculacion(entrada, false) // se cerró antes de terminar de vincular
      await quitarSubbot(numero)
      return
    }
    if (codigo === DisconnectReason.connectionReplaced) {
      log.warn(`Subbot ${numero}: la sesión se abrió en otro lugar, se detiene.`)
      liberar(entrada)
      return
    }
    programar(numero, codigo === DisconnectReason.restartRequired ? 500 : esperaReintento(entrada))
  })
}

// ───────────── API del motor ─────────────
function ramAlta(): boolean {
  return process.memoryUsage().heapUsed / v8.getHeapStatistics().heap_size_limit > RAM_TOPE
}

// Devuelve false si no pudo leer las sesiones (se vuelve a intentar en la siguiente reconexión del principal)
async function iniciarSubbots(): Promise<boolean> {
  // Mongo ya conecta antes que WhatsApp; la espera es por si tarda un momento
  for (let i = 0; i < 20 && !sesionesDisponibles(); i++) await sleep(1000)
  if (!sesionesDisponibles()) return log.warn('Subbots: MongoDB no está disponible, no se iniciaron.'), false
  let guardados: SubGuardado[]
  try {
    guardados = await listarSubsGuardados()
  } catch (err) {
    return log.warn(`Subbots: no se pudieron leer las sesiones: ${errMsg(err)}`), false
  }

  for (const sub of guardados) {
    if (!sub.vinculado) { await eliminarSub(sub.numero).catch(() => {}); continue } // código que nunca se usó
    if (G.subs.size >= MAX_SUBS) { log.warn(`Subbots: límite de ${MAX_SUBS} alcanzado, ${sub.numero} no se inició.`); continue }
    if (ramAlta()) { log.warn(`Subbots: poca memoria, ${sub.numero} no se inició.`); continue }
    if (G.subs.has(sub.numero)) continue
    G.subs.set(sub.numero, nuevaEntrada(sub.numero))
    try {
      await conectar(sub.numero)
    } catch (err) {
      log.warn(`[subbot ${sub.numero}] no se pudo iniciar: ${errMsg(err)}`)
      programar(sub.numero, esperaReintento(G.subs.get(sub.numero)!)) // no se queda sin conectar para siempre
    }
    await sleep(PAUSA_ENTRE_SUBS_MS) // de a uno: así no se llena la RAM ni WhatsApp ve 30 conexiones juntas
  }
  if (G.subs.size) log.ok(`Subbots activos: ${G.subs.size}`)
  return true
}

async function existeAlguna(numero: string): Promise<boolean> {
  for (const v of variantes(numero)) if (G.subs.has(v) || (await existeSub(v).catch(() => null))) return true
  return false
}

// Un intento anterior sin terminar (código sin usar) no debe bloquear pedir otro
async function descartarIntentosIncompletos(numero: string) {
  for (const v of variantes(numero)) {
    const entrada = G.subs.get(v)
    if (entrada?.vinculando) {
      entrada.vinculando.reemplazado = true
      await quitarSubbot(v)
      continue
    }
    if (entrada || !sesionesDisponibles()) continue
    const guardado = await existeSub(v).catch(() => null)
    if (guardado && !guardado.vinculado) await quitarSubbot(v)
  }
}

/** Crea el subbot de `numeroCrudo` y devuelve el código de vinculación (`codigo`) y, más tarde, si quedó conectado (`conectado`). */
export async function solicitarCodigo(numeroCrudo: string, dueno: string) {
  const numero = canonico(numeroCrudo)
  if (!sesionesDisponibles()) throw new Error('sin_mongo')
  await descartarIntentosIncompletos(numero)
  if (await existeAlguna(numero)) throw new Error('ya_existe')
  if (G.subs.size >= MAX_SUBS) throw new Error('limite')
  if (ramAlta()) throw new Error('ram')

  const entrada = nuevaEntrada(numero, estrategiaDeCodigo(numero))
  const vinculando = {} as Vinculacion
  const codigo = new Promise<string>((resolver, rechazar) => { vinculando.resolverCodigo = resolver; vinculando.rechazarCodigo = rechazar })
  const conectado = new Promise<boolean | null>(resolver => { vinculando.resolverConectado = resolver })
  sinAwait(codigo) // si nadie lo espera (se canceló), no es un error sin atender

  const vencer = () => {
    if (entrada.vinculando !== vinculando) return
    // Ya escaneó el código pero WhatsApp aún termina de vincular: se da una prórroga de 30 s
    if (vinculacionCompleta(entrada.sock?.authState?.creds) && !vinculando.prorrogado) {
      vinculando.prorrogado = true
      vinculando.limite = setTimeout(vencer, 30_000)
      return
    }
    terminarVinculacion(entrada, false)
    sinAwait(quitarSubbot(numero))
  }
  vinculando.limite = setTimeout(vencer, TIEMPO_VINCULACION_MS)
  entrada.vinculando = vinculando
  G.subs.set(numero, entrada)

  try {
    await guardarMetaSub(numero, { dueno })
    G.cacheGuardados = null
    await conectar(numero)
  } catch (err) {
    terminarVinculacion(entrada, false)
    await quitarSubbot(numero)
    throw err
  }
  return { codigo, conectado }
}

async function resolverClave(numeroCrudo: string): Promise<string> {
  const lista = variantes(numeroCrudo)
  for (const v of lista) if (G.subs.has(v)) return v
  if (sesionesDisponibles()) for (const v of lista) if (await existeSub(v).catch(() => null)) return v
  return canonico(numeroCrudo)
}

/** Detiene y borra un subbot. Con `cerrarSesion` también lo desvincula de WhatsApp. Devuelve si existía. */
export async function quitarSubbot(numeroCrudo: string, { cerrarSesion = false } = {}): Promise<boolean> {
  const numero = await resolverClave(numeroCrudo)
  const entrada = G.subs.get(numero)
  const existia = entrada ? true : sesionesDisponibles() && Boolean(await existeSub(numero).catch(() => null))
  if (entrada) {
    entrada.detenido = true
    terminarVinculacion(entrada, false)
    if (cerrarSesion && entrada.sock) await entrada.sock.logout().catch(() => {})
    liberar(entrada)
    await entrada.vaciar?.().catch(() => {}) // que no queden claves a medio guardar al borrar la sesión
    G.subs.delete(numero)
  }
  if (sesionesDisponibles()) await eliminarSub(numero).catch((err: unknown) => log.warn(`[subbot ${numero}] no se pudo borrar la sesión: ${errMsg(err)}`))
  G.cacheGuardados = null
  return existia
}

/** Número (clave) del subbot al que pertenece este socket, o null si es el bot principal. */
export function numeroSubbot(sock: Sock): string | null {
  for (const [numero, e] of G.subs) if (e.sock === sock) return numero
  return null
}

export const esSubbot = (sock: Sock) => numeroSubbot(sock) !== null

/** Subbot de un usuario (por ser su mismo número o por ser quien lo vinculó), o null. */
export async function subDeUsuario(sender: string): Promise<string | null> {
  for (const [numero, e] of G.subs) if (e.sock?.authState?.creds?.me && mismoNumero(numero, sender)) return numero
  if (!sesionesDisponibles()) return null
  try {
    if (!G.cacheGuardados || G.cacheGuardados.vence < Date.now()) G.cacheGuardados = { lista: await listarSubsGuardados(), vence: Date.now() + 20_000 }
  } catch {
    return null
  }
  for (const sub of G.cacheGuardados.lista) {
    if (!sub.vinculado) continue
    if (mismoNumero(sub.numero, sender) || (sub.dueno && mismoId(sub.dueno, sender))) return sub.numero
  }
  return null
}

export const socketPrincipal = () => G.principal.sock
export const socketsSubbots = () => [...G.subs.entries()].filter(([, e]) => e.sock).map(([numero, e]) => ({ numero, sock: e.sock as Sock }))
export const estadoSubbots = () => ({
  limite: MAX_SUBS,
  lista: [...G.subs.entries()].map(([numero, e]) => ({ numero, enLinea: e.enLinea, reintentos: e.reintentos, vinculando: !!e.vinculando }))
})

// ═════════ Comandos ═════════
const nombreDe = (id: string) => (id.endsWith('@lid') ? `@${idDe(id)}` : `+${soloDigitos(id)}`)

const ERRORES: Record<string, string> = {
  sin_mongo: 'El sistema de subbots no está disponible en este momento. Intenta nuevamente más tarde.',
  ya_existe: 'Este número ya tiene un subbot vinculado. Usa *.stopsub* si deseas eliminarlo.',
  limite: 'Se alcanzó el límite de subbots activos. Intenta nuevamente más tarde.',
  ram: 'El servidor está al límite de memoria en este momento. Intenta nuevamente en unos minutos.'
}

// ───────────── Comando .code ─────────────
const codeCmd = {
  name: 'code',
  aliases: ['subbot'],
  description: 'Genera un código para convertir tu número en subbot',
  usage: '<tu número>',
  async run({ sock, from, sender, text, msg, reply, account, save, isOwner, usedPrefix: p }: Ctx) {
    if (!(await puedeUsarCode(sender, isOwner))) return reply(denied(`Por ahora *${p}code* solo lo pueden usar los usuarios con permiso. Pídeselo a un owner.`))

    // Acepta "+52 1 55 1234 5678", "(55) 1234-5678", 5215512345678, 525512345678…
    const argumento = canonico(text)
    // Con el sistema nuevo de WhatsApp (LID) el remitente puede no traer número: en ese caso se pide.
    const propio = sender.endsWith('@s.whatsapp.net') ? canonico(sender) : null
    const numero = propio || argumento

    if (!numero || !esNumeroValido(numero)) {
      const sinNumero = sender.endsWith('@lid') ? '\n\nℹ️ Tu cuenta usa el sistema nuevo de WhatsApp y no puedo ver tu número automáticamente, escríbelo tú.' : ''
      return reply(`⚙️ Uso: *${p}code <tu número>*\nEjemplos: *${p}code 5512345678*, *${p}code 525512345678* o *${p}code 5215512345678*${sinNumero}`)
    }
    if (propio && soloDigitos(text) && !mismoNumero(argumento, propio) && !isOwner) return reply(warn('Solo puedes vincular tu propio número.'))

    const espera = useCooldown(sender, account, 'code', ESPERA_CODE_MS)
    if (espera > 0) return reply(`⏳ Espera ${Math.ceil(espera / 1000)} segundos antes de solicitar otro código.`)
    const liberarEspera = () => { account.cooldowns.code = 0; save() } // si falla, no se castiga con la espera

    let pedido: Awaited<ReturnType<typeof solicitarCodigo>>
    let codigo: string
    try {
      pedido = await solicitarCodigo(numero, sender)
      codigo = await pedido.codigo
    } catch (err) {
      liberarEspera()
      return reply(warn(ERRORES[errMsg(err)] || 'No se pudo generar el código. Verifica que el número esté bien escrito e intenta nuevamente.'))
    }

    const texto = card({
      emoji: '✨',
      title: 'CODE - VINCULACIÓN',
      story: 'Sigue estos pasos para conectar tu socket a través de tu número.',
      lines: [
        `// Usa *${p}code* para crear un código y luego *copia el código.*`,
        '',
        '// *Ve a la sección principal de tu WhatsApp* (donde están tus chats o grupos).',
        '',
        '// Presiona *⋮* (arriba a la derecha).',
        '',
        '// Toca *Dispositivos vinculados*.',
        '',
        '// Toca *Vincular dispositivo* y luego *Vincular con el número de teléfono*.',
        '',
        '// Pega el código que copiaste *(primer paso)*.',
        '',
        `⧼🔑⧽ *Código::* \`\`\`${codigo}\`\`\``
      ],
      tip: '⏳ El código vence en 2 minutos.'
    })
    await sock.sendMessage(from, { text: texto }, { quoted: msg }).catch(() => reply(`${texto}\n\n*${codigo}*`))

    // Botón "Copiar código" (si este WhatsApp no lo soporta, el código ya va arriba)
    if (typeof sock.sendMixedButtons === 'function') {
      sock.sendMixedButtons(from, '📋 Si tu WhatsApp lo permite, toca el botón para copiar el código.', [
        { name: 'cta_copy', params: { display_text: 'Copiar código', copy_code: codigo } }
      ], { footer: 'Código de vinculación', quoted: msg }).catch(() => {})
    }

    pedido.conectado.then(ok => {
      if (ok === null) return // se pidió otro código y este se descartó
      const final = ok
        ? `✅ Tu subbot quedó conectado. Ya puedes usar los comandos desde tu número. Para eliminarlo usa *${p}stopsub*.`
        : `⚠️ No se completó la vinculación y el código venció. Usa *${p}code* para intentarlo de nuevo.`
      return sock.sendMessage(from, { text: final }).catch(() => {})
    })
  }
} satisfies Plugin

// ───────────── Comando .stopsub ─────────────
const stopsubCmd = {
  name: 'stopsub',
  aliases: ['delsub'],
  description: 'Elimina tu subbot y cierra su sesión',
  usage: '<tu número>',
  async run({ sender, text, reply, isOwner, usedPrefix: p }: Ctx) {
    const argumento = soloDigitos(text) ? canonico(text) : ''
    const propio = sender.endsWith('@s.whatsapp.net') ? canonico(sender) : null
    const numero = isOwner && argumento ? argumento : propio || argumento

    if (!numero) return reply(`⚙️ Uso: *${p}stopsub <tu número>*`)
    if (propio && argumento && !mismoNumero(argumento, propio) && !isOwner) return reply(warn('Solo puedes eliminar tu propio subbot.'))

    await reply('🗑️ Eliminando el subbot y cerrando su sesión...')
    if (!(await quitarSubbot(numero, { cerrarSesion: true }))) return reply(warn('No hay ningún subbot vinculado a ese número.'))
    await reply('✅ El subbot fue eliminado y su sesión se borró por completo.').catch(() => {})
  }
} satisfies Plugin

// ───────────── Comando .subs ─────────────
const subsCmd = {
  name: 'subs',
  aliases: ['subbots'],
  description: 'Lista los subbots activos y la memoria que usa el bot (solo owner)',
  category: 'owner',
  owner: true,
  async run({ reply }: Ctx) {
    const { limite, lista } = estadoSubbots()
    const mb = (n: number) => `${(n / 1_048_576).toFixed(0)} MB`
    const mem = process.memoryUsage()
    const numPrincipal = G.principal.sock?.user?.id ? idDe(G.principal.sock.user.id) : null
    const filas = lista.map(s => `• ${s.numero} › ${s.vinculando ? 'vinculando' : s.enLinea ? 'en línea' : `reconectando (${s.reintentos})`}`)
    await reply(
      [
        '👑 *BOT PRINCIPAL*',
        '',
        numPrincipal ? `Número:: *+${numPrincipal}*` : 'Número:: *no disponible*',
        '',
        '🤖 *SUBBOTS*',
        '',
        `Activos:: *${lista.length}/${limite}*`,
        ...(filas.length ? filas : ['• Ninguno']),
        '',
        '🧠 *MEMORIA*',
        `RSS:: *${mb(mem.rss)}*`,
        `Heap:: *${mb(mem.heapUsed)}* de *${mb(mem.heapTotal)}*`,
        `Externa:: *${mb(mem.external + mem.arrayBuffers)}*`
      ].join('\n')
    )
  }
} satisfies Plugin

// ───────────── Comandos .permitircode / .quitarcode / .listacode ─────────────
// Dan (o quitan) permiso para usar SOLO .code (cuando CODE_SOLO_PERMITIDOS=1). No convierten a nadie en owner.
async function permisoCode({ msg, args, reply, command, usedPrefix: p }: Ctx) {
  if (command === 'listacode') {
    const lista = await permitidosCode()
    return reply(lista.length ? `🔑 *PERMISO PARA .CODE*\n\n${lista.map(x => `• ${nombreDe(x)}`).join('\n')}` : `🔑 Nadie tiene permiso extra para usar *${p}code*.`)
  }
  const objetivo = getTarget(msg, args)
  if (!objetivo) return reply(`⚙️ Uso: *${p}${command} <@usuario | número>* (también puedes responder a su mensaje).`)
  const id = `${canonico(objetivo)}@s.whatsapp.net`
  if (command === 'quitarcode') {
    return reply((await quitarPermisoCode(id)) ? `✅ A *${nombreDe(id)}* ya no se le permite usar *${p}code*.` : warn(`*${nombreDe(id)}* no tenía ese permiso.`))
  }
  return reply((await permitirCode(id)) ? `✅ *${nombreDe(id)}* ahora puede usar *${p}code*. No tiene otros permisos de owner.` : warn(`*${nombreDe(id)}* ya tenía permiso.`))
}

const permitircodeCmd = { name: 'permitircode', description: 'Da permiso para usar .code (solo owner)', usage: '<@usuario>', category: 'owner', owner: true, run: permisoCode } satisfies Plugin
const quitarcodeCmd = { name: 'quitarcode', description: 'Quita el permiso de .code (solo owner)', usage: '<@usuario>', category: 'owner', owner: true, run: permisoCode } satisfies Plugin
const listacodeCmd = { name: 'listacode', description: 'Lista quién tiene permiso para .code (solo owner)', category: 'owner', owner: true, run: permisoCode } satisfies Plugin

// ───────────── Arranque (sin comando) ─────────────
// Al conectar el principal: se engancha para dar prioridad al principal y se encienden los subbots guardados.
// start() corre en cada reconexión del principal, por eso es idempotente (los subbots se inician una sola vez).
const arranque = {
  start(sock: Sock) {
    enlazarPrincipal(sock)
    if (G.iniciado) return
    G.iniciado = true
    iniciarSubbots()
      .then(ok => { if (!ok) G.iniciado = false })
      .catch(err => { G.iniciado = false; log.error('Subbots:', errMsg(err)) })
    cargarPermitidos().catch(() => {})
  }
} satisfies Plugin

export default [codeCmd, stopsubCmd, subsCmd, permitircodeCmd, quitarcodeCmd, listacodeCmd, arranque] satisfies Plugin[]
