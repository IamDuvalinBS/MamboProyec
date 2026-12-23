// .pack2: arma un paquete de stickers con tus propias fotos.
//   .pack2 <cantidad> [nombre]  -> abre la sesión; manda las fotos y al completar el bot entrega el paquete
//   .pack2 listo                -> entrega el paquete con lo que ya mandaste (mínimo 3)
//   .pack2 cancelar             -> descarta la sesión
import { log, errMsg } from '../../core/logger.js'
import { contextoMeta, crearSticker, extraerMediaDeMensaje, ERROR_PREMIUM, type ContextoMeta } from './s.js'
import { enviarPaqueteStickers, aTitulo, FIRMA, MINIMO_PAQUETE } from './spack.js'
import type { Ctx, Msg, Plugin, Sock } from '../../core/types.js'

const MAXIMO = 30
const VIDA_MS = 10 * 60 * 1000

interface Sesion {
  total: number
  nombre: string
  contexto: Partial<ContextoMeta>
  stickers: Buffer[]
  cola: Promise<void>
  timer: NodeJS.Timeout
  cerrada: boolean
  sock: Sock
  from: string
  msg: Msg
}

const sesiones = new Map<string, Sesion>()
const claveDe = (from: string, sender: string) => `${from}:${sender}`

function renovar(clave: string, s: Sesion) {
  clearTimeout(s.timer)
  s.timer = setTimeout(() => { void expirar(clave) }, VIDA_MS)
}

async function entregar(clave: string, s: Sesion) {
  if (s.cerrada) return
  s.cerrada = true
  clearTimeout(s.timer)
  sesiones.delete(clave)
  try {
    await enviarPaqueteStickers({
      sock: s.sock, from: s.from, msg: s.msg, nombre: s.nombre,
      publisher: s.contexto.nombre || FIRMA, descripcion: `Paquete de ${s.stickers.length} stickers`, stickers: s.stickers
    })
  } catch (err) {
    log.warn('[pack2] No se pudo entregar el paquete: ' + errMsg(err))
    await s.sock.sendMessage(s.from, { text: '❌ No se pudo armar el paquete de stickers.' }, { quoted: s.msg }).catch(() => {})
  }
}

async function expirar(clave: string) {
  const s = sesiones.get(clave)
  if (!s || s.cerrada) return
  if (s.stickers.length >= MINIMO_PAQUETE) {
    await s.sock.sendMessage(s.from, { text: `⌛ Se acabó el tiempo. Te mando el paquete con los *${s.stickers.length}* stickers que alcanzaste a enviar.` }, { quoted: s.msg }).catch(() => {})
    return entregar(clave, s)
  }
  s.cerrada = true
  sesiones.delete(clave)
  await s.sock.sendMessage(s.from, { text: '⌛ Se acabó el tiempo y no alcanzaste el mínimo de fotos, así que se canceló el paquete.' }, { quoted: s.msg }).catch(() => {})
}

// Las fotos se procesan una por una aunque lleguen todas juntas.
function agregar(clave: string, s: Sesion, msg: Msg, sender: string) {
  renovar(clave, s)
  s.cola = s.cola.then(async () => {
    if (s.cerrada || s.stickers.length >= s.total) return
    try {
      const media = await extraerMediaDeMensaje(msg, sender, s.sock)
      if (!media) return
      s.stickers.push(await crearSticker(media.buffer, sender, s.contexto))
      await s.sock.sendMessage(s.from, { react: { text: '✅', key: msg.key } }).catch(() => {})
    } catch (err) {
      const premium = errMsg(err) === ERROR_PREMIUM
      if (!premium) log.warn('[pack2] No se pudo convertir una foto: ' + errMsg(err))
      await s.sock.sendMessage(s.from, { react: { text: '❌', key: msg.key } }).catch(() => {})
      return
    }
    if (s.stickers.length >= s.total) await entregar(clave, s)
  })
}

const tieneImagen = (msg: Msg) => {
  const m: any = msg.message
  const x = m?.ephemeralMessage?.message || m?.viewOnceMessage?.message || m?.viewOnceMessageV2?.message || m
  return Boolean(x?.imageMessage)
}

export default {
  name: 'pack2', aliases: ['mipack'], description: 'Crear un paquete de stickers con tus fotos', usage: '<cantidad> [nombre] | listo | cancelar',
  // Con la sesión abierta, cada foto que mandes (sin comando) cuenta para el paquete.
  before({ from, sender, msg, command }: Ctx) {
    const clave = claveDe(from, sender)
    const s = sesiones.get(clave)
    if (!s || s.cerrada || command || msg.key.fromMe || !tieneImagen(msg)) return
    agregar(clave, s, msg, sender)
  },
  async run({ sock, from, sender, msg, args, reply, account, usedPrefix: p }) {
    const clave = claveDe(from, sender)
    const sesion = sesiones.get(clave)
    const opcion = (args[0] || '').toLowerCase()

    // Una foto con el comando como pie de foto también cuenta.
    if (sesion && !sesion.cerrada && tieneImagen(msg) && !args.length) return agregar(clave, sesion, msg, sender)

    if (['cancelar', 'cancel', 'salir'].includes(opcion)) {
      if (!sesion) return reply('❌ No tienes ningún paquete en curso.')
      sesion.cerrada = true
      clearTimeout(sesion.timer)
      sesiones.delete(clave)
      return reply('🗑️ Paquete cancelado.')
    }

    if (['listo', 'fin', 'terminar', 'enviar'].includes(opcion)) {
      if (!sesion) return reply('❌ No tienes ningún paquete en curso.')
      await sesion.cola
      if (sesion.cerrada) return
      if (sesion.stickers.length < MINIMO_PAQUETE) return reply(`⚠️ Necesito mínimo ${MINIMO_PAQUETE} fotos y llevas ${sesion.stickers.length}.`)
      return entregar(clave, sesion)
    }

    const total = parseInt(opcion, 10)
    if (!Number.isFinite(total)) {
      if (sesion) return reply(`📦 Llevas *${sesion.stickers.length}/${sesion.total}* stickers de *${sesion.nombre}*.\n> Sigue mandando fotos, o usa *${p}pack2 listo* para recibirlo ya.`)
      return reply(`📦 Usa: *${p}pack2 <cantidad> [nombre]*\nEjemplo: *${p}pack2 25 Mis memes*\n\n> Después manda esa cantidad de fotos y el bot las convierte en stickers y te entrega el paquete. Máximo ${MAXIMO}.`)
    }
    if (total < MINIMO_PAQUETE || total > MAXIMO) return reply(`⚠️ La cantidad debe estar entre ${MINIMO_PAQUETE} y ${MAXIMO}.`)
    if (sesion && !sesion.cerrada) {
      return reply(`⚠️ Ya tienes un paquete en curso (*${sesion.stickers.length}/${sesion.total}*). Usa *${p}pack2 cancelar* para empezar otro.`)
    }

    const nombre = aTitulo(args.slice(1).join(' ')) || 'Mi Pack'
    const nueva: Sesion = {
      total, nombre, stickers: [], cola: Promise.resolve(), cerrada: false, sock, from, msg,
      contexto: await contextoMeta({ sock, from, sender, msg, account }),
      timer: setTimeout(() => { void expirar(clave) }, VIDA_MS)
    }
    sesiones.set(clave, nueva)
    return reply(`📦 *PAQUETE "${nombre}"*\n\n> Manda *${total}* fotos. Cada una se convierte en sticker y al completar te entrego el paquete.\n> Tienes 10 minutos. Para recibirlo antes usa *${p}pack2 listo* (mínimo ${MINIMO_PAQUETE}) o *${p}pack2 cancelar*.`)
  }
} satisfies Plugin
