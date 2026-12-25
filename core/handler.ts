// Qué pasa con cada mensaje que llega: identificar quién escribe, buscar el comando y ejecutarlo.
import { jidNormalizedUser } from './baileys.js'
import { config } from './config.js'
import { registry, categoryTitle } from './loader.js'
import { getAccount, saveAccount, groupCfg, isBanned } from './database.js'
import { resolveMessage } from './identity.js'
import { isFunado } from './funados.js'
import { getGroup, findParticipant, findBot } from './groups.js'
import { denied, avisoPremium } from './style.js'
import { rememberName } from './profile.js'
import { unwrapMessage, getText, getButtonId, isOwner as ownerCheck, isDueno as duenoCheck, number, sleep } from './utils.js'
import { log, errMsg } from './logger.js'
import { estadoPremium } from './web.js'
import { gastarDescarga } from './descargasSub.js'
import type { Ctx, Msg, Sock } from './types.js'
import { contarComando } from './estadisticas.js'

const DEBUG = process.env.DEBUG_MSG === '1' // préndelo con: DEBUG_MSG=1 npm start

// Un gancho que falla nunca debe tumbar el comando
const safe = <T>(fn: () => T): T | undefined => {
  try {
    return fn()
  } catch (err) {
    log.error('gancho:', errMsg(err))
  }
}

// Baileys a veces entrega el mismo mensaje dos veces (reconexiones): se ignora el repetido
const seen = new Set<string>()
const isRepeated = (key: string) => {
  if (seen.has(key)) return true
  seen.add(key)
  // 2000 porque el historial lo comparten el principal y los subbots
  if (seen.size > 2000) seen.delete(seen.values().next().value as string)
  return false
}

// Prefijos ordenados del más largo al más corto (se calcula una vez por lista, no por mensaje)
const sortedPrefixes = new WeakMap<string[], string[]>()
const prefixesOf = (list: string[]) => {
  let sorted = sortedPrefixes.get(list)
  if (!sorted) sortedPrefixes.set(list, (sorted = [...list].sort((a, b) => b.length - a.length)))
  return sorted
}

const msgAgeSec = (msg: Msg) => (msg.messageTimestamp ? Date.now() / 1000 - Number(msg.messageTimestamp) : 0)

// Aviso (máx. 1 por minuto) cuando se descarta un mensaje por antiguo: si pasa con mensajes nuevos, la hora del cel está mal
let lastOldWarn = 0
const warnOld = (msg: Msg) => {
  if (Date.now() - lastOldWarn < 60_000) return
  lastOldWarn = Date.now()
  log.warn(`Mensaje ignorado por antiguo (${Math.round(msgAgeSec(msg))}s). Si pasa con mensajes nuevos, revisa la hora del cel`)
}

// Aviso (máx. 1 por minuto por grupo) cuando se ignora un comando porque el bot está apagado en ese grupo
const offWarned = new Map<string, number>()
const warnOff = (group: string, name: string) => {
  if (Date.now() - (offWarned.get(group) || 0) < 60_000) return
  offWarned.set(group, Date.now())
  log.warn(`.${name} ignorado: el bot está APAGADO en ${group}. Usa .mambo on en ese grupo`)
}

// ───── Canales (@newsletter) ─────
// Solo los admins publican en un canal, y el bot necesita ser admin para poder contestar.
// Estas categorías usan la cuenta o los datos de una persona/grupo, y en un canal no se sabe quién escribió.
const SIN_CANAL = new Set(['economia', 'trabajos', 'gacha', 'casino', 'apuestas', 'negocios', 'pets', 'perfil', 'grupos', 'subbots', 'owner', 'anime'])
const rolCanal = new Map<string, { admin: boolean; at: number }>()

async function botEsAdminCanal(sock: Sock, jid: string): Promise<boolean> {
  const hit = rolCanal.get(jid)
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.admin
  try {
    const meta: any = await sock.newsletterMetadata('jid', jid)
    const rol = String(meta?.viewer_metadata?.role ?? meta?.viewerMetadata?.role ?? '').toUpperCase()
    const admin = rol === 'OWNER' || rol === 'ADMIN'
    rolCanal.set(jid, { admin, at: Date.now() })
    if (!admin) log.warn(`Canal ${jid}: comando ignorado, el bot no es admin (rol: ${rol || 'desconocido'})`)
    return admin
  } catch (err) {
    log.warn(`Canal ${jid}: no pude ver mi rol (${errMsg(err)})`)
    return false
  }
}

// En canales no se puede citar mensajes: se quita "quoted" y se recuerda lo enviado para no procesarlo de vuelta
const sockCanal = (sock: Sock, canal: string): Sock =>
  Object.create(sock, {
    sendMessage: {
      value: async (jid: string, content: any, options: any = {}) => {
        if (jid !== canal) return sock.sendMessage(jid, content, options)
        const { quoted, ...rest } = options
        const sent = await sock.sendMessage(jid, content, rest)
        if (sent?.key?.id) isRepeated(`${jid}:${sent.key.id}`)
        return sent
      }
    }
  })

// Descargas (carpeta src/descargas): máx. 3 a la vez en todo el bot y 1 por persona.
// Las demás esperan en cola, así no se llena la RAM si varios piden video/audio al mismo tiempo.
const MAX_DESCARGAS = 3
let descargasActivas = 0
const descargando = new Set<string>()
const colaDescargas: Array<() => void> = []

async function entrarDescargas(sender: string, avisar: () => Promise<unknown>): Promise<(() => void) | null> {
  if (descargando.has(sender)) return null
  descargando.add(sender)
  if (descargasActivas >= MAX_DESCARGAS) {
    avisar().catch(() => {})
    await new Promise<void>(resolve => colaDescargas.push(resolve)) // el que termina nos pasa su lugar
  } else {
    descargasActivas++
  }
  return () => {
    descargando.delete(sender)
    const siguiente = colaDescargas.shift()
    if (siguiente) siguiente() // el lugar pasa directo al siguiente en la cola
    else descargasActivas--
  }
}

// .setprimary: en ese grupo solo responde el bot elegido (cualquiera atiende .setprimary para poder cambiarlo)
function silenciadoPorPrincipal(sock: Sock, msg: Msg, group: string): boolean {
  const settings = groupCfg(group)
  if (!settings.principal || number(sock.user?.id) === settings.principal) return false
  const body = getText(msg).trim()
  const prefixes: string[] = settings.prefijos?.length ? settings.prefijos : config.prefixes
  const prefix = prefixesOf(prefixes).find(p => body.startsWith(p))
  const command = prefix ? body.slice(prefix.length).trim().split(/\s+/)[0]?.toLowerCase() : ''
  return command !== 'setprimary' && command !== 'botprincipal'
}

export async function handleMessage(sock: Sock, msg: Msg): Promise<void> {
  if (!msg.message) { if (DEBUG) log.info(`[DEBUG] sin contenido (stub ${msg.messageStubType ?? '-'})`); return }
  msg.message = unwrapMessage(msg.message)

  const from = msg.key.remoteJid
  if (!from || from === 'status@broadcast') return
  const isChannel = from.endsWith('@newsletter')
  if (from.endsWith('@g.us') && silenciadoPorPrincipal(sock, msg, from)) return
  if (msg.key.id && isRepeated(`${from}:${msg.key.id}`)) return
  // WhatsApp reenvía mensajes viejos al reconectar: no se ejecutan comandos de hace rato
  if (msgAgeSec(msg) > config.maxMessageAgeSec) { warnOld(msg); return }

  const fromMe = !!msg.key.fromMe
  const isGroup = from.endsWith('@g.us')
  const raw = fromMe ? jidNormalizedUser(sock.user.id) : msg.key.participant || from
  const sender = await resolveMessage(sock, msg, raw)
  // Funados (.funar): el bot ignora todo lo que escriben, sin responderles nada
  if (!fromMe && isFunado(sender)) return

  // Si pulsó un botón, el id del botón es el comando (ej. ".menu")
  const body = (getButtonId(msg) || getText(msg)).trim()
  const settings = isGroup ? groupCfg(from) : {}
  const prefixes = settings.prefijos?.length ? settings.prefijos : config.prefixes
  const prefix = prefixesOf(prefixes).find(p => body.startsWith(p))
  const [rawName, ...args] = prefix ? body.slice(prefix.length).trim().split(/\s+/) : []
  const command = rawName?.toLowerCase()
  const t0 = Date.now()
  if (DEBUG && body) log.info(`[DEBUG] ${fromMe ? 'propio' : 'ajeno'} en ${from}: "${body.slice(0, 40)}" prefijo=${prefix ?? 'no'} comando=${command ?? '-'}`)
  const cmd = command ? registry.commands.get(command) : undefined

  if (fromMe && !cmd && !msg.message.stickerMessage) return // los stickers propios pasan a los before (stickers de acción)

  if (isChannel) {
    if (!cmd || !(await botEsAdminCanal(sock, from))) return
    sock = sockCanal(sock, from)
  }

  const reply: Ctx['reply'] = (content, extra = {}) => {
    const ts = Date.now()
    if (DEBUG) log.info('[PASO] enviando mensaje...')
    const timer = setTimeout(() => log.warn('[PASO] sendMessage lleva 15s sin responder (envío trabado)'), 15_000)
    return sock.sendMessage(
      from,
      typeof content === 'string' ? { text: content, ...extra } : { ...content, ...extra },
      isChannel ? {} : { quoted: msg }
    ).then((r: any) => { if (DEBUG) log.info(`[PASO] mensaje enviado en ${Date.now() - ts} ms`); return r })
      .finally(() => clearTimeout(timer))
  }

  // lo que escribe el dueño de un subbot desde su cel NO lo hace owner del bot; lo que escribe el cel del bot principal sí es de dueño
  const isDueno = duenoCheck(sender) || (fromMe && !sock.esSubbot)
  const ctx = {
    sock, msg, from, sender, number: number(sender), body, isGroup, reply, config,
    isDueno,
    isOwner: isDueno || ownerCheck(sender), // un dueño también cuenta como owner
    isAdmin: false,
    isBotAdmin: false,
    cmd, command: command ?? '', usedPrefix: prefix ?? config.prefix, args, text: args.join(' ')
  } as Ctx

  // Hooks sin comando (antilink, afk...). Si devuelven true, se corta.
  for (const p of isChannel ? [] : registry.befores) { // los filtros son para chats y grupos
    try {
      if (await p.before?.(ctx)) return
    } catch (err) {
      log.error(`before de ${p.name || p.category}:`, errMsg(err))
    }
  }

  const step = (n: string) => { if (DEBUG) log.info(`[PASO] ${n} (+${Date.now() - t0} ms)`) }
  step('befores terminados')
  if (!cmd) { if (DEBUG && command) log.info(`[DEBUG] "${command}" no es un comando registrado`); return }

  // Se cuenta YA, de forma síncrona, apenas se reconoce el comando: antes se contaba al final (después de cargar la cuenta, permisos,
  // colas de descarga...) y si algo de eso fallaba o se atoraba con muchos comandos seguidos, el comando nunca se sumaba.
  if (!isChannel) contarComando(cmd.name!, isGroup ? from : null, sender)

  // Bot apagado en este grupo (.mambo off): solo responde a .mambo
  if (settings.apagado && cmd.name !== 'mambo') { warnOff(from, cmd.name!); return }

  // Comandos desactivados por el owner (colección baneos)
  if (!ctx.isOwner && isBanned(cmd.name!, categoryTitle(cmd.category!))) {
    return reply(denied('Este comando fue desactivado por mi Owner, intenta más tarde.'))
  }

  if (isChannel && (SIN_CANAL.has(cmd.category!) || cmd.owner || cmd.dueno || cmd.group || cmd.private || cmd.premium)) {
    return reply('❌ Ese comando no funciona en canales, úsalo en un grupo o en privado.')
  }

  // ───── Banderas del comando ─────
  if (cmd.dueno && !ctx.isDueno) return reply(denied('Este comando solo puede ser utilizado por los dueños.'))
  if (cmd.owner && !ctx.isOwner) return reply(denied('Este comando solo puede ser utilizado por owners.'))
  if (cmd.group && !isGroup) return reply(denied('Este comando solo funciona en grupos.'))
  if (cmd.private && isGroup) return reply(denied('Este comando solo funciona en privado.'))
  // Comandos premium (+18, etc.): los owners siempre pueden; los demás necesitan premium activo en la página
  if (cmd.premium && !ctx.isOwner) {
    const estado = await estadoPremium(ctx.number)
    if (!estado.premium) return reply(denied(avisoPremium(estado, ctx.usedPrefix, config.webLink)))
  }

  // La cuenta se pide ya, en paralelo con los datos del grupo: así no se esperan una detrás de la otra
  // En un canal no hay usuario: se usa una cuenta vacía que no se guarda
  const accountReady = isChannel
    ? Promise.resolve({ wallet: 0, bank: 0, cooldowns: {}, rachas: {}, negocios: {}, afk: null } as Ctx['account'])
    : getAccount(sender)
  accountReady.catch(() => {})

  if (isGroup && (cmd.admin || cmd.botAdmin || settings.soloAdmins)) {
    const meta = await getGroup(sock, from)
    ctx.meta = meta
    ctx.isAdmin = !!findParticipant(meta, sender)?.admin
    ctx.isBotAdmin = !!findBot(sock, meta)?.admin
    if (settings.soloAdmins && !ctx.isAdmin && !ctx.isOwner) return
    if (cmd.admin && !ctx.isAdmin && !ctx.isOwner) return reply(denied('Solo los admins pueden usar esto.'))
    if (cmd.botAdmin && !ctx.isBotAdmin) return reply(denied('Necesito ser admin para hacer esto.'))
  }

  step('banderas ok, cargando cuenta')
  ctx.account = await accountReady
  step('cuenta cargada')
  if (!fromMe && !isChannel) rememberName(sender, msg.pushName).catch(() => {})
  ctx.save = () => { if (!isChannel) saveAccount(sender) }

  if (!fromMe && !isChannel) {
    sock.sendPresenceUpdate('composing', from).then(() => sleep(800)).then(() => sock.sendPresenceUpdate('paused', from)).catch(() => {})
  }

  let liberar: (() => void) | undefined
  if (cmd.category === 'descargas' && !ctx.isOwner) {
    const turno = await entrarDescargas(sender, () => reply('⏳ Hay varias descargas en curso, tu pedido quedó en cola.'))
    if (!turno) return reply('⏳ Ya tienes una descarga en curso, espera a que termine.')
    liberar = turno
  }

  // Límite en subbots normales. spotify y play2 lo cuentan ellos al descargar (buscar es gratis)
  const citaAlgo = !!msg.message.extendedTextMessage?.contextInfo?.quotedMessage
  if (['mp3', 'mp3doc', 'mp4', 'mp4doc'].includes(cmd.name!) && (args.length || citaAlgo)) {
    const aviso = await gastarDescarga(sock, ctx.isOwner)
    if (aviso) { liberar?.(); return reply(aviso) }
  }

  step('ejecutando comando')
  log.info(`▶ .${cmd.name} de ${ctx.number}${isGroup ? ' (grupo)' : ''}`)
  const hooks = isChannel ? [] : registry.hooks // logros y estadísticas son por persona
  const states = hooks.map(p => safe(() => p.hooks?.beforeCommand?.(ctx)))
  try {
    await cmd.run?.(ctx)
    if (DEBUG) log.info(`[DEBUG] ${cmd.name} ejecutado en ${Date.now() - t0} ms`)
    await Promise.all(hooks.map((p, i) => safe(() => p.hooks?.afterCommand?.(ctx, states[i]))))
  } catch (err) {
    log.error(`Comando "${cmd.name}":`, err instanceof Error ? err.stack || err.message : err)
    await reply('❌ Ocurrió un error interno ejecutando ese comando.').catch(() => {})
  } finally {
    liberar?.()
  }
}
