// .pack2: convierte tus fotos en stickers y te las entrega en un paquete.
//   Responde a un álbum (o a una foto de un álbum) con .pack2 [nombre]
//   Sin responder a nada: usa las fotos que mandaste en ese chat en los últimos 10 minutos
//   Un álbum con .pack2 como pie de foto también funciona
import { sleep, getContext } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { contextoMeta, crearSticker, extraerMediaDeMensaje } from './s.js'
import { enviarPaqueteStickers, aTitulo, FIRMA, MINIMO_PAQUETE } from './spack.js'
import type { Ctx, Msg, Plugin } from '../../core/types.js'

const MAXIMO = 30
const SIMULTANEOS = 3
const VIDA_MS = 30 * 60 * 1000
const VENTANA_SUELTAS_MS = 10 * 60 * 1000
const ESPERA_ALBUM_MS = 4000
const MAX_POR_CHAT = 80
const MAX_CHATS = 300

interface Foto { id: string; album: string | null; sender: string; hora: number; msg: Msg }

// Solo se guarda la referencia al mensaje; la imagen se descarga cuando se pide el paquete.
const fotos = new Map<string, Foto[]>()

function desenvolver(m: any): any {
  let x = m
  for (let i = 0; i < 4 && x; i++) {
    const w = x.ephemeralMessage?.message ?? x.viewOnceMessage?.message ?? x.viewOnceMessageV2?.message ?? x.documentWithCaptionMessage?.message ?? x.editedMessage?.message
    if (!w) break
    x = w
  }
  return x
}

const tieneImagen = (msg: Msg) => Boolean(desenvolver(msg.message)?.imageMessage)

// Las fotos de un álbum llevan el id del mensaje "álbum" al que pertenecen.
function albumDe(msg: Msg): string | null {
  const raw: any = msg.message
  return raw?.messageContextInfo?.messageAssociation?.parentMessageKey?.id
    ?? desenvolver(raw)?.messageContextInfo?.messageAssociation?.parentMessageKey?.id
    ?? null
}

function guardar(from: string, sender: string, msg: Msg) {
  if (!msg.key.id) return
  const ahora = Date.now()
  const lista = (fotos.get(from) || []).filter(f => ahora - f.hora <= VIDA_MS && f.id !== msg.key.id)
  lista.push({ id: msg.key.id, album: albumDe(msg), sender, hora: ahora, msg })
  fotos.delete(from)
  fotos.set(from, lista.slice(-MAX_POR_CHAT))
  if (fotos.size > MAX_CHATS) fotos.delete(fotos.keys().next().value as string)
}

const mismaPersona = (a: string, b: string) => String(a).split('@')[0].split(':')[0] === String(b).split('@')[0].split(':')[0]

export default {
  name: 'pack2', aliases: ['mipack'], description: 'Convertir tus fotos en un paquete de stickers', usage: '[nombre] (respondiendo a un álbum de fotos)',
  before({ from, sender, msg }: Ctx) {
    if (msg.key.fromMe || !tieneImagen(msg)) return
    guardar(from, sender, msg)
  },
  async run({ sock, from, sender, msg, text, reply, account, usedPrefix: p }) {
    const cx: any = getContext(msg)
    let elegidas: Foto[] = []

    if (tieneImagen(msg)) {
      // Álbum con el comando de pie de foto: se espera a que lleguen las demás fotos.
      const album = albumDe(msg)
      if (album) await sleep(ESPERA_ALBUM_MS)
      elegidas = (fotos.get(from) || []).filter(f => (album ? f.album === album : f.id === msg.key.id))
    } else if (cx?.stanzaId) {
      const chat = fotos.get(from) || []
      const ref = chat.find(f => f.id === cx.stanzaId)
      const album = ref?.album ?? cx.stanzaId
      elegidas = chat.filter(f => f.album === album)
      if (!elegidas.length && ref) elegidas = [ref]
      if (!elegidas.length) {
        // Respuesta a un álbum del que no se guardó el detalle: se toman las últimas fotos de esa persona.
        const cantidad = Number(cx.quotedMessage?.albumMessage?.expectedImageCount) || 0
        const autor = cx.participant || sender
        const suyas = chat.filter(f => mismaPersona(f.sender, autor))
        elegidas = cantidad ? suyas.slice(-cantidad) : []
      }
    } else {
      elegidas = (fotos.get(from) || []).filter(f => mismaPersona(f.sender, sender) && Date.now() - f.hora <= VENTANA_SUELTAS_MS)
    }

    const unicas = [...new Map(elegidas.map(f => [f.id, f])).values()]
    if (!unicas.length) {
      return reply(`📦 Manda tus fotos (por ejemplo un álbum) y respóndelas con *${p}pack2 [nombre]*.\n\n> El bot las convierte en stickers y te entrega el paquete. Máximo ${MAXIMO} fotos.`)
    }
    if (unicas.length < MINIMO_PAQUETE) return reply(`⚠️ Necesito mínimo ${MINIMO_PAQUETE} fotos para armar el paquete y encontré ${unicas.length}.`)

    const lista = unicas.slice(0, MAXIMO)
    const nombre = aTitulo(text) || 'Mi Pack'
    await reply(`📦 Convirtiendo *${lista.length}* fotos en stickers${unicas.length > MAXIMO ? ` (el máximo es ${MAXIMO}, las demás no entran)` : ''}...`)

    try {
      const contexto = await contextoMeta({ sock, from, sender, msg, account })
      const stickers: Buffer[] = []
      for (let i = 0; i < lista.length; i += SIMULTANEOS) {
        const lote = await Promise.all(lista.slice(i, i + SIMULTANEOS).map(async f => {
          try {
            const media = await extraerMediaDeMensaje(f.msg, f.sender, sock)
            return media ? await crearSticker(media.buffer, sender, contexto) : null
          } catch (err) {
            log.warn('[pack2] No se pudo convertir una foto: ' + errMsg(err))
            return null
          }
        }))
        stickers.push(...lote.filter((s): s is Buffer => Boolean(s)))
      }
      if (stickers.length < MINIMO_PAQUETE) return reply('❌ No pude convertir suficientes fotos. Vuelve a mandarlas e inténtalo otra vez.')

      await enviarPaqueteStickers({
        sock, from, msg, nombre, publisher: contexto.nombre || FIRMA,
        descripcion: `Paquete de ${stickers.length} stickers`, stickers
      })
      if (stickers.length < lista.length) await reply(`⚠️ ${lista.length - stickers.length} foto(s) no se pudieron convertir y quedaron fuera.`)
    } catch (err) {
      log.warn('[pack2] No se pudo armar el paquete: ' + errMsg(err))
      await reply('❌ No se pudo armar el paquete de stickers.')
    }
  }
} satisfies Plugin
