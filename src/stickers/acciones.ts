// STICKERS DE ACCIÓN — un admin registra un sticker con ".s cerrar", ".s kick", etc. y desde ese momento,
// cuando un admin lo envía en el grupo, el bot hace la acción sin que escriba ningún comando.
// Portado desde MaxiProyec (src/nucleo/sticker-acciones.js). Se guarda la huella SHA-256 del sticker (la misma que
// WhatsApp entrega en stickerMessage.fileSha256), por grupo, en Mongo (colección "stickers_acciones", la misma de Maxi).
//
// Piezas de este archivo:
//   • subcomandoS()  → lo llama .s (s.ts): ".s cerrar", ".s abrir", ".s tag", ".s lista", ".s eliminar"...
//   • before()       → reconoce el sticker registrado en cada mensaje y ejecuta la acción
//   • .slist / .shelp → lista de registrados y ayuda
import crypto from 'node:crypto'
import { col, addWarn, removeWarns } from '../../core/database.js'
import { downloadMediaMessage } from '../../core/baileys.js'
import { getGroup, findParticipant, findBot, dropGroup, numberOf } from '../../core/groups.js'
import { card } from '../../core/style.js'
import { number, tag } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { inviteLink, notice, LIMIT } from '../grupos/grupos.js'
import { crearStickerConMetaFijo, desenvolverVistaUnica } from './s.js'
import type { Ctx, Plugin } from '../../core/types.js'

const COLECCION = 'stickers_acciones'
const MAX_POR_GRUPO = 50
const MAX_IMAGEN_BYTES = 15 * 1024 * 1024
const ESPERA_ACCION_MS = 3000
const VENTANA_REGISTRO_MS = 8000

type Tipo = 'ajuste' | 'grupo' | 'objetivo'
interface Accion {
  emoji: string
  tipo: Tipo
  botAdmin: boolean
  verbo: string
  hecho: string
  ajuste?: 'announcement' | 'not_announcement'
  mensaje?: boolean
}

// ajuste: cambia un ajuste del grupo · grupo: actúa sobre el grupo · objetivo: actúa sobre la persona a la que se responde
export const ACCIONES: Record<string, Accion> = {
  cerrar: { emoji: '🔒', tipo: 'ajuste', ajuste: 'announcement', botAdmin: true, verbo: 'cierra el grupo', hecho: 'Cerró el grupo (solo admins pueden escribir).' },
  abrir: { emoji: '🔓', tipo: 'ajuste', ajuste: 'not_announcement', botAdmin: true, verbo: 'abre el grupo', hecho: 'Abrió el grupo (todos escriben).' },
  tag: { emoji: '📣', tipo: 'grupo', botAdmin: false, verbo: 'menciona a todos', hecho: 'Mencionó a todos los miembros.' },
  link: { emoji: '🔗', tipo: 'grupo', botAdmin: true, verbo: 'manda el link del grupo', hecho: 'Envió el link del grupo.' },
  delmsg: { emoji: '🗑️', tipo: 'objetivo', mensaje: true, botAdmin: true, verbo: 'borra el mensaje citado', hecho: 'Eliminó un mensaje.' },
  warn: { emoji: '⚠️', tipo: 'objetivo', botAdmin: false, verbo: 'advierte al usuario citado', hecho: 'Advirtió a un usuario.' },
  unwarn: { emoji: '🧹', tipo: 'objetivo', botAdmin: false, verbo: 'quita las advertencias del usuario citado', hecho: 'Retiró las advertencias de un usuario.' },
  kick: { emoji: '😿', tipo: 'objetivo', botAdmin: true, verbo: 'expulsa al usuario citado', hecho: 'Expulsó a un usuario.' },
  promote: { emoji: '🚂', tipo: 'objetivo', botAdmin: true, verbo: 'da admin al usuario citado', hecho: 'Dio admin a un usuario.' },
  demote: { emoji: '🍂', tipo: 'objetivo', botAdmin: true, verbo: 'quita el admin al usuario citado', hecho: 'Quitó el admin a un usuario.' }
}

const SUBCOMANDOS: Record<string, string> = {
  cerrar: 'cerrar', close: 'cerrar',
  abrir: 'abrir', open: 'abrir',
  tag: 'tag', todos: 'tag', hidetag: 'tag', tagall: 'tag',
  link: 'link', enlace: 'link',
  delmsg: 'delmsg', borrarmsg: 'delmsg', delmensaje: 'delmsg',
  warn: 'warn', advertir: 'warn',
  unwarn: 'unwarn', quitarwarn: 'unwarn',
  kick: 'kick', expulsar: 'kick', echar: 'kick',
  promote: 'promote', promover: 'promote', admin: 'promote',
  demote: 'demote', degradar: 'demote',
  lista: 'lista', list: 'lista',
  eliminar: 'eliminar', borrar: 'eliminar', del: 'eliminar',
  ayuda: 'ayuda', help: 'ayuda'
}

// ───────────── Almacenamiento (Mongo, con copia en memoria) ─────────────
interface Registro { accion: string; por: string; nombre: string; fecha: number; origen?: string }
// registro[grupo][huellaHex] = Registro
const registro: Record<string, Record<string, Registro>> = {}
let cargado: Promise<void> | null = null
let ultimoIntento = 0

function cargar(): Promise<void> {
  if (cargado) return cargado
  if (Date.now() - ultimoIntento < 30_000) return Promise.resolve()
  ultimoIntento = Date.now()
  cargado = Promise.resolve(col(COLECCION).find({}).toArray())
    .then(docs => { for (const d of docs) registro[String(d._id)] = { ...(d.stickers || {}), ...(registro[String(d._id)] || {}) } })
    .catch(err => { cargado = null; log.warn('No pude leer los stickers de acción:', errMsg(err)) })
  return cargado
}

async function guardar(grupo: string) {
  const entrada = registro[grupo]
  if (entrada && !Object.keys(entrada).length) delete registro[grupo]
  try {
    if (registro[grupo]) await col(COLECCION).replaceOne({ _id: grupo as any }, { _id: grupo, stickers: registro[grupo] } as any, { upsert: true })
    else await col(COLECCION).deleteOne({ _id: grupo as any })
  } catch (e) {
    log.warn(`No pude guardar los stickers de acción de ${grupo}:`, errMsg(e))
  }
}

// ───────────── Huellas ─────────────
// fileSha256 puede llegar como Buffer/Uint8Array, base64, {type:"Buffer",data:[...]} u objeto con índices. Todo a hex (64 caracteres).
export function normalizarHuella(valor: any): string | null {
  if (!valor) return null
  let buf: Buffer | null = null
  if (typeof valor === 'string') {
    if (/^[0-9a-f]{64}$/i.test(valor)) return valor.toLowerCase()
    buf = Buffer.from(valor, 'base64')
  } else if (Buffer.isBuffer(valor) || valor instanceof Uint8Array) {
    buf = Buffer.from(valor)
  } else if (Array.isArray(valor)) {
    buf = Buffer.from(valor)
  } else if (typeof valor === 'object') {
    if (valor.type === 'Buffer' && Array.isArray(valor.data)) buf = Buffer.from(valor.data)
    else {
      const numeros = Object.values(valor)
      if (numeros.length && numeros.every(n => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 255)) buf = Buffer.from(numeros as number[])
    }
  }
  return buf && buf.length === 32 ? buf.toString('hex') : null
}

const huellaDeSticker = (sticker: any) => normalizarHuella(sticker?.fileSha256)
const sha256 = (buffer: Buffer) => crypto.createHash('sha256').update(buffer).digest('hex')

// ───────────── Consultas ─────────────
const buscarRegistro = (grupo: string, huella: string | null) => (huella && registro[grupo]?.[huella]) || null

function listarRegistros(grupo: string) {
  return Object.entries(registro[grupo] || {})
    .map(([huella, datos]) => ({ huella, ...datos }))
    .sort((a, b) => (a.fecha || 0) - (b.fecha || 0) || a.huella.localeCompare(b.huella))
}

const buscarPorOrigen = (grupo: string, origen: string) => listarRegistros(grupo).find(r => r.origen === origen) || null

type Estado = { estado: 'nuevo' | 'igual' | 'distinto' | 'lleno'; existente?: Registro }

function registrarSticker(grupo: string, huella: string, accion: string, quien: { por: string; nombre: string }, origen: string | null = null): Estado {
  const existente = registro[grupo]?.[huella]
  if (existente) return { estado: existente.accion === accion ? 'igual' : 'distinto', existente }
  if (Object.keys(registro[grupo] || {}).length >= MAX_POR_GRUPO) return { estado: 'lleno' }
  ;(registro[grupo] ||= {})[huella] = { accion, por: quien.por, nombre: quien.nombre, fecha: Date.now(), ...(origen ? { origen } : {}) }
  guardar(grupo)
  return { estado: 'nuevo' }
}

function eliminarSticker(grupo: string, huella: string) {
  if (!registro[grupo]?.[huella]) return false
  delete registro[grupo][huella]
  guardar(grupo)
  return true
}

// ───────────── Lectura del mensaje ─────────────
const esDocumentoImagen = (m: any) => Boolean(m?.documentMessage && /^image\//i.test(m.documentMessage.mimetype || ''))

type Fuente =
  | { tipo: 'imagen'; objetivo: any }
  | { tipo: 'sticker'; sticker: any }
  | { tipo: 'video' }
  | { tipo: 'nada' }

// Qué trae el mensaje: imagen propia, imagen/sticker/video citado o nada.
function fuenteDeMensaje(msg: any): Fuente {
  const m = desenvolverVistaUnica(msg?.message) || {}
  if (m.imageMessage || esDocumentoImagen(m)) return { tipo: 'imagen', objetivo: { key: msg.key, message: m } }
  if (m.videoMessage) return { tipo: 'video' }

  const ctx = [m.extendedTextMessage, m.imageMessage, m.videoMessage, m.documentMessage, m.stickerMessage]
    .map(x => x?.contextInfo)
    .find(c => c?.quotedMessage)
  if (!ctx) return { tipo: 'nada' }

  const q = desenvolverVistaUnica(ctx.quotedMessage) || {}
  if (q.stickerMessage) return { tipo: 'sticker', sticker: q.stickerMessage }
  if (q.imageMessage || esDocumentoImagen(q)) {
    return { tipo: 'imagen', objetivo: { key: { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant }, message: q } }
  }
  if (q.videoMessage) return { tipo: 'video' }
  return { tipo: 'nada' }
}

// ───────────── Permisos ─────────────
async function permisosDeGrupo(ctx: Ctx, fresco = false) {
  try {
    const meta = await getGroup(ctx.sock, ctx.from, fresco)
    return {
      meta,
      esAdmin: Boolean(ctx.msg?.key?.fromMe || ctx.isOwner || findParticipant(meta, ctx.sender)?.admin),
      botEsAdmin: Boolean(findBot(ctx.sock, meta)?.admin)
    }
  } catch {
    return null
  }
}

const idsEnviados = new Set<string>()
const ventanaRegistro = new Map<string, number>()
const ultimaAccion = new Map<string, number>()

function recordarEnvio(enviado: any, grupo: string) {
  const id = enviado?.key?.id
  if (!id) return
  idsEnviados.add(id)
  setTimeout(() => idsEnviados.delete(id), 60_000).unref?.()
  ventanaRegistro.set(grupo, Date.now() + VENTANA_REGISTRO_MS)
}

const contenidoCitado = (sticker: any) => desenvolverVistaUnica(sticker?.contextInfo?.quotedMessage) || {}

// ───────────── Reconocimiento automático ─────────────
// Devuelve true si el sticker estaba registrado en este grupo (el mensaje ya quedó atendido).
async function ejecutarStickerAccion(ctx: Ctx, sticker: any): Promise<boolean> {
  const { from, msg } = ctx
  if (!ctx.isGroup || !sticker) return false

  // El sticker que el bot mismo acaba de mandar al registrar uno no debe ejecutar la acción.
  if (msg?.key?.fromMe && ((msg.key.id && idsEnviados.has(msg.key.id)) || Date.now() < (ventanaRegistro.get(from) || 0))) return true

  await cargar()
  const datos = buscarRegistro(from, huellaDeSticker(sticker))
  if (!datos) return false

  const accion = ACCIONES[datos.accion]
  if (!accion) return true

  // 1) Filtro rápido con la información en caché: un miembro normal no provoca consultas nuevas.
  let permisos = await permisosDeGrupo(ctx)
  if (!permisos || !permisos.esAdmin) return true
  // 2) Antes de actuar se confirma con datos frescos (por si le quitaron el admin hace poco).
  permisos = await permisosDeGrupo(ctx, true)
  if (!permisos || !permisos.esAdmin) return true

  const clave = `${from}|${datos.accion}`
  if (Date.now() - (ultimaAccion.get(clave) || 0) < ESPERA_ACCION_MS) return true
  ultimaAccion.set(clave, Date.now())

  const responder = (contenido: string | Record<string, any>) =>
    ctx.reply(contenido).catch((e: unknown) => log.warn('No pude responder al sticker de acción:', errMsg(e)))

  if (accion.botAdmin && !permisos.botEsAdmin) {
    await responder(notice('⚠️', 'STICKER', 'Necesito ser administrador del grupo para ejecutar esa acción.'))
    return true
  }

  try {
    if (accion.tipo === 'ajuste') await accionAjuste(ctx, accion, responder)
    else if (accion.tipo === 'grupo') await accionGrupo(ctx, sticker, permisos.meta, datos, accion, responder)
    else await accionObjetivo(ctx, sticker, permisos.meta, datos, accion, responder)
  } catch (e) {
    log.warn(`Sticker de acción (${datos.accion}) falló en ${from}:`, errMsg(e))
    await responder(notice('❌', 'STICKER', `No fue posible ejecutar *${datos.accion}*.`))
  }
  return true
}

// ───────────── Acciones ─────────────
type Responder = (contenido: string | Record<string, any>) => Promise<unknown>

const avisoHecho = (sender: string, accion: Accion) => ({ text: `» ${tag(sender)} *realizó cambios:*\n> ${accion.hecho}`, mentions: [sender] })

async function accionAjuste(ctx: Ctx, accion: Accion, responder: Responder) {
  await ctx.sock.groupSettingUpdate(ctx.from, accion.ajuste)
  await responder(avisoHecho(ctx.sender, accion))
}

async function accionGrupo(ctx: Ctx, sticker: any, meta: any, datos: Registro, accion: Accion, responder: Responder) {
  const { sock, from, sender } = ctx
  if (datos.accion === 'tag') {
    const citado = contenidoCitado(sticker)
    const textoCitado = citado.conversation || citado.extendedTextMessage?.text || citado.imageMessage?.caption || citado.videoMessage?.caption || ''
    await sock.sendMessage(from, { text: textoCitado || '📣 Atención a todos los miembros del grupo.', mentions: meta.participants.map((p: any) => p.id) })
    return
  }
  if (datos.accion === 'link') {
    const enlace = await inviteLink(sock, from, true)
    if (!enlace) return responder(notice('❌', 'STICKER', 'No pude obtener el link del grupo.'))
    return responder(`🔗 *${meta.subject || 'Grupo'}*\n${enlace}`)
  }
  await responder(avisoHecho(sender, accion))
}

// Persona objetivo: a quien responde el sticker, o la primera mención.
const objetivoDeSticker = (sticker: any): string | null => sticker?.contextInfo?.mentionedJid?.[0] || sticker?.contextInfo?.participant || null

async function accionObjetivo(ctx: Ctx, sticker: any, meta: any, datos: Registro, accion: Accion, responder: Responder) {
  const { sock, from, sender } = ctx
  const sc = sticker?.contextInfo
  const dicho = (texto: string) => responder(notice(accion.emoji, datos.accion.toUpperCase(), texto))
  const bot = findBot(sock, meta)

  // Borrar un mensaje no necesita persona, solo el mensaje citado.
  if (accion.mensaje) {
    if (!sc?.stanzaId) return dicho('Envía el sticker *respondiendo* al mensaje que quieres borrar.')
    const autor = sc.participant
    const autorEnGrupo = autor ? findParticipant(meta, autor) : null
    const esDelBot = Boolean(bot && autorEnGrupo && autorEnGrupo.id === bot.id)
    await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: esDelBot, id: sc.stanzaId, participant: autor } })
    return
  }

  const usuario = objetivoDeSticker(sticker)
  if (!usuario) return dicho(`Envía el sticker *respondiendo* al mensaje de la persona (o mencionándola) para *${datos.accion}*.`)

  const objetivo = findParticipant(meta, usuario)
  if (!objetivo) return dicho('Ese usuario no está en el grupo.')
  const quien = findParticipant(meta, sender)

  const tarjeta = (emoji: string, title: string, story: string, lines: string[]) =>
    responder({ text: card({ emoji, title, story, lines }), mentions: [objetivo.id, sender] })

  if (datos.accion === 'kick') {
    if (bot && objetivo.id === bot.id) return dicho('No es posible eliminar al propio bot.')
    if (quien && objetivo.id === quien.id) return dicho('No puedes eliminarte a ti mismo.')
    await sock.groupParticipantsUpdate(from, [objetivo.id], 'remove')
    dropGroup(from)
    return tarjeta('😿', 'USUARIO ELIMINADO', 'Un integrante menos en el grupo...', [
      '⧼🦉⧽ *Usuario eliminado*::', `> ${tag(objetivo.id)}`,
      '⧼🦖⧽ *Responsable*::', `> ${tag(sender)} eliminó al usuario.`
    ])
  }

  if (datos.accion === 'promote') {
    if (objetivo.admin) return dicho('Ese usuario ya es administrador.')
    await sock.groupParticipantsUpdate(from, [objetivo.id], 'promote')
    dropGroup(from)
    return tarjeta('🚂', 'NUEVO ADMIN', 'Un nuevo administrador ha llegado a este grupo.', [
      '⧼🎲⧽ *Nuevo admin*::', `> ${tag(objetivo.id)}`,
      '⧼🎯⧽ *Responsable*::', `> ${tag(sender)} le otorgó admin.`
    ])
  }

  if (datos.accion === 'demote') {
    if (!objetivo.admin) return dicho('Ese usuario no es administrador.')
    if (bot && objetivo.id === bot.id) return dicho('No es posible retirar el rol al propio bot.')
    await sock.groupParticipantsUpdate(from, [objetivo.id], 'demote')
    dropGroup(from)
    return tarjeta('🍂', 'ADMIN REMOVIDO', 'Un administrador ha dejado de serlo en este grupo.', [
      '⧼🥀⧽ *Admin removido*::', `> ${tag(objetivo.id)}`,
      '⧼🎯⧽ *Responsable*::', `> ${tag(sender)} le retiró el admin.`
    ])
  }

  if (datos.accion === 'unwarn') {
    let previas = 0
    try { previas = (await removeWarns(from, numberOf(objetivo))).removed ?? 0 } catch { return dicho('La base de datos no está disponible en este momento.') }
    if (!previas) return dicho('Ese usuario no tiene advertencias registradas.')
    return tarjeta('🧹', 'ADVERTENCIAS RETIRADAS', 'Se han eliminado todas las advertencias del usuario.', [
      '⧼🌿⧽ *Usuario*::', `> ${tag(objetivo.id)}`,
      '⧼🫯⧽ *Responsable*::', `> ${tag(sender)} retiró las advertencias.`
    ])
  }

  if (datos.accion === 'warn') {
    if (objetivo.admin) return dicho('No es posible advertir a un administrador.')
    let total: number
    try { total = await addWarn(from, numberOf(objetivo)) } catch { return dicho('La base de datos no está disponible en este momento.') }

    const alLimite = total >= LIMIT
    let expulsado = false
    if (alLimite && bot?.admin) {
      try {
        await sock.groupParticipantsUpdate(from, [objetivo.id], 'remove')
        await removeWarns(from, numberOf(objetivo))
        dropGroup(from)
        expulsado = true
      } catch { /* queda advertido */ }
    }
    const relato = expulsado
      ? 'El usuario alcanzó el límite de advertencias y fue expulsado del grupo.'
      : alLimite
        ? 'El usuario alcanzó el límite de advertencias, pero no fue posible expulsarlo.'
        : 'Un integrante ha recibido una advertencia formal.'
    return tarjeta('🦑', 'USUARIO ADVERTIDO', relato, [
      '⧼🌻⧽ *Usuario advertido*::', `> ${tag(objetivo.id)}`,
      '⧼🫯⧽ *Responsable*::', `> ${tag(sender)} advirtió al usuario.`,
      '⧼📊⧽ *Advertencias*::', `> ${Math.min(total, LIMIT)}/${LIMIT}${expulsado ? ' (usuario expulsado)' : ''}`
    ])
  }
}

// ───────────── Subcomandos de ".s" ─────────────
const AYUDA = card({
  emoji: '🧷',
  title: 'STICKERS DE ACCIÓN',
  story: 'Convierte una imagen en sticker y úsalo como botón: cuando un admin lo envía, el bot hace la acción sin escribir nada. Solo funciona en grupos.',
  lines: [
    '*Registrar (solo admins)*',
    'Envía una imagen con el texto *.s <acción>*, o responde a una imagen (o sticker) con *.s <acción>*',
    '',
    '*Acciones del grupo*',
    '• *.s cerrar* / *.s abrir* → cierra o abre el grupo',
    '• *.s tag* → menciona a todos (si respondes a un mensaje, usa su texto)',
    '• *.s link* → manda el link del grupo',
    '',
    '*Acciones sobre alguien* (envía el sticker respondiendo a su mensaje)',
    '• *.s warn* → le da una advertencia (3 lo expulsan)',
    '• *.s unwarn* → le quita las advertencias',
    '• *.s kick* → lo expulsa',
    '• *.s promote* / *.s demote* → le da o quita el admin',
    '• *.s delmsg* → borra el mensaje al que respondes',
    '',
    '*Administrar*',
    '• *.slist* → ver los stickers registrados',
    '• *.s eliminar* respondiendo al sticker, o *.s eliminar 2* (número de la lista)'
  ],
  tip: ['Solo los admins pueden activarlos.', 'Mantén presionado el sticker y elige *Agregar a favoritos*.']
})

const fechaCorta = (ms: number) => {
  try { return new Date(ms).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit' }) } catch { return '' }
}

async function descargar(objetivo: any): Promise<Buffer> {
  const buffer = (await downloadMediaMessage(objetivo, 'buffer', {})) as Buffer
  if (!buffer || !buffer.length) throw new Error('archivo vacío')
  return buffer
}

function confirmarRegistro(ctx: Ctx, accion: string, config: Accion, resultado: Estado) {
  if (resultado.estado === 'nuevo') {
    return ctx.reply(
      notice(config.emoji, 'STICKER REGISTRADO', `Quedó guardado como *${accion}*. Cuando un admin lo envíe, el bot ${config.verbo} solo.${config.tipo === 'objetivo' && !config.mensaje ? ' (envíalo respondiendo al mensaje de la persona)' : ''}`) +
        '\n\n> Mantenlo presionado → *Agregar a favoritos* para tenerlo a la mano.'
    )
  }
  if (resultado.estado === 'igual') return ctx.reply(notice('ℹ️', 'STICKER', `Ese sticker ya estaba registrado para *${accion}*.`))
  if (resultado.estado === 'distinto') {
    return ctx.reply(notice('⚠️', 'STICKER', `Ese sticker ya está registrado como *${resultado.existente?.accion}*. Elimínalo con *.s eliminar* antes de usarlo para *${accion}*.`))
  }
  return ctx.reply(notice('⚠️', 'STICKER', `Este grupo ya tiene ${MAX_POR_GRUPO} stickers registrados. Elimina alguno con *.s eliminar*.`))
}

async function registrarDesdeMensaje(ctx: Ctx, accion: string) {
  const { sock, from, sender, msg } = ctx
  const quien = { por: sender, nombre: String(msg?.pushName || '').slice(0, 30) }
  const config = ACCIONES[accion]
  const fuente = fuenteDeMensaje(msg)

  if (fuente.tipo === 'video') return ctx.reply(notice('❌', 'STICKER', 'Solo imágenes. Envía o responde a una *imagen* (no video ni GIF).'))
  if (fuente.tipo === 'nada') return ctx.reply(notice('🖼️', 'STICKER', `Envía una imagen con *.s ${accion}* o responde a una imagen o sticker con ese comando.`))

  await cargar()

  // Responder a un sticker ya existente: se registra tal cual lo tiene WhatsApp, sin reconvertirlo.
  if (fuente.tipo === 'sticker') {
    const huella = huellaDeSticker(fuente.sticker)
    if (!huella) return ctx.reply(notice('❌', 'STICKER', 'No pude leer la huella de ese sticker. Envíalo de nuevo e intenta otra vez.'))
    return confirmarRegistro(ctx, accion, config, registrarSticker(from, huella, accion, quien))
  }

  let original: Buffer
  try {
    original = await descargar(fuente.objetivo)
  } catch (e) {
    log.warn('Error descargando la imagen para sticker de acción:', errMsg(e))
    return ctx.reply(notice('❌', 'STICKER', 'No se pudo descargar la imagen. Envíala de nuevo.'))
  }
  if (original.length > MAX_IMAGEN_BYTES) return ctx.reply(notice('❌', 'STICKER', 'La imagen es demasiado pesada (máximo 15 MB).'))

  // Misma imagen ya registrada en este grupo: no se crea otro sticker.
  const origen = sha256(original)
  const repetida = buscarPorOrigen(from, origen)
  if (repetida) return confirmarRegistro(ctx, accion, config, { estado: repetida.accion === accion ? 'igual' : 'distinto', existente: repetida })
  if (Object.keys(registro[from] || {}).length >= MAX_POR_GRUPO) return confirmarRegistro(ctx, accion, config, { estado: 'lleno' })

  let webp: Buffer
  try {
    webp = await crearStickerConMetaFijo(original)
  } catch (e) {
    log.warn('Error creando el sticker de acción:', errMsg(e))
    return ctx.reply(notice('❌', 'STICKER', 'La imagen no es válida o no se pudo convertir en sticker. Prueba con otra (JPG, PNG o WebP).'))
  }

  // Desde antes de enviar se ignora lo que el propio bot mande en este grupo, para que no se auto-ejecute.
  ventanaRegistro.set(from, Date.now() + VENTANA_REGISTRO_MS)
  let enviado: any
  try {
    enviado = await sock.sendMessage(from, { sticker: webp }, { quoted: msg })
  } catch (e) {
    log.warn('Error enviando el sticker de acción:', errMsg(e))
    return ctx.reply(notice('❌', 'STICKER', 'No pude enviar el sticker al grupo. Intenta de nuevo.'))
  }
  recordarEnvio(enviado, from)

  // La huella que cuenta es la del sticker tal como lo recibe WhatsApp; si no viene en el mensaje enviado, la del archivo.
  const local = sha256(webp)
  const huella = huellaDeSticker(enviado?.message?.stickerMessage) || local
  if (huella !== local) log.info(`Huella del sticker enviado (${huella}) distinta a la del archivo (${local}); se usa la de WhatsApp.`)

  return confirmarRegistro(ctx, accion, config, registrarSticker(from, huella, accion, quien, origen))
}

function mostrarLista(grupo: string): string {
  const lista = listarRegistros(grupo)
  if (!lista.length) {
    return card({ emoji: '🧷', title: 'STICKERS REGISTRADOS', story: 'Este grupo todavía no tiene stickers registrados.', tip: 'Usa *.shelp* para ver cómo registrarlos.' })
  }
  const lineas = lista.map((r, i) => {
    const quien = r.nombre || (r.por ? '+' + number(r.por) : '')
    return `${i + 1}. ${ACCIONES[r.accion]?.emoji || '▫️'} *${r.accion}*${quien ? ` — ${quien}` : ''}${r.fecha ? ` · ${fechaCorta(r.fecha)}` : ''}`
  })
  return card({ emoji: '🧷', title: 'STICKERS REGISTRADOS', story: `Registrados: ${lista.length}/${MAX_POR_GRUPO}`, lines: lineas, tip: 'Para borrar uno: *.s eliminar N* o responde al sticker con *.s eliminar*.' })
}

async function eliminarDesdeMensaje(ctx: Ctx) {
  const { from, msg } = ctx
  await cargar()
  const fuente = fuenteDeMensaje(msg)
  let huella: string | null = null

  if (fuente.tipo === 'sticker') {
    huella = huellaDeSticker(fuente.sticker)
    if (!huella) return ctx.reply(notice('❌', 'STICKER', 'No pude leer la huella de ese sticker.'))
    if (!buscarRegistro(from, huella)) return ctx.reply(notice('ℹ️', 'STICKER', 'Ese sticker no está registrado en este grupo.'))
  } else {
    const numero = parseInt((ctx.args[1] || '').replace(/\D/g, ''), 10)
    if (!numero) return ctx.reply(notice('🗑️', 'STICKER', 'Responde al sticker con *.s eliminar* o usa *.s eliminar N* (el número sale en *.slist*).'))
    const elegido = listarRegistros(from)[numero - 1]
    if (!elegido) return ctx.reply(notice('❌', 'STICKER', `No existe el sticker número ${numero}. Mira *.slist*.`))
    huella = elegido.huella
  }

  const datos = buscarRegistro(from, huella)
  eliminarSticker(from, huella as string)
  return ctx.reply(notice('🗑️', 'STICKER ELIMINADO', `Se eliminó el sticker de *${datos?.accion}*.`))
}

// Lo llama .s (s.ts). Devuelve true si el mensaje era un subcomando de acción; si devuelve false, el ".s" normal sigue igual.
export async function subcomandoS(ctx: Ctx): Promise<boolean> {
  const sub = SUBCOMANDOS[(ctx.args[0] || '').toLowerCase()]
  if (!sub) return false

  if (sub === 'ayuda') {
    await ctx.reply(AYUDA)
    return true
  }
  if (!ctx.isGroup) {
    await ctx.reply(notice('🧷', 'STICKER', 'Los stickers de acción solo funcionan en grupos.'))
    return true
  }

  const permisos = await permisosDeGrupo(ctx, true)
  if (!permisos) {
    await ctx.reply(notice('❌', 'STICKER', 'No fue posible obtener la información del grupo. Intenta nuevamente.'))
    return true
  }
  if (!permisos.esAdmin) {
    await ctx.reply(notice('🚫', 'STICKER', 'Solo los administradores pueden registrar, ver o eliminar stickers de acción.'))
    return true
  }

  try {
    if (sub === 'lista') { await cargar(); await ctx.reply(mostrarLista(ctx.from)) }
    else if (sub === 'eliminar') await eliminarDesdeMensaje(ctx)
    else await registrarDesdeMensaje(ctx, sub)
  } catch (e) {
    log.warn(`Error en ".s ${sub}":`, errMsg(e))
    await ctx.reply(notice('❌', 'STICKER', 'Ocurrió un error inesperado. Intenta de nuevo.'))
  }
  return true
}

// ───────────── Plugins ─────────────
const reconocer = {
  // Sin comando: en cada mensaje revisa si es un sticker registrado en este grupo.
  async before(ctx) {
    const sticker = ctx.msg?.message?.stickerMessage
    if (!sticker || !ctx.isGroup) return
    return ejecutarStickerAccion(ctx, sticker)
  }
} satisfies Plugin

const slist = {
  name: 'slist',
  description: 'Lista los stickers de acción registrados en el grupo',
  group: true,
  admin: true,
  async run(ctx) {
    await cargar()
    await ctx.reply(mostrarLista(ctx.from))
  }
} satisfies Plugin

const shelp = {
  name: 'shelp',
  description: 'Ayuda de los stickers de acción',
  async run(ctx) {
    await ctx.reply(AYUDA)
  }
} satisfies Plugin

export default [reconocer, slist, shelp] satisfies Plugin[]
