// .sprem / .premium — convierte un sticker, imagen o video en sticker premium (no se puede guardar ni añadir a favoritos).
// Portado desde MaxiProyec (src/comandos/stickers/sprem.js). Los stickers premium solo los convierte en otro sticker un owner (ver s.ts).
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import { cargarBaileys, contextoMeta, crearSticker, desenvolverVistaUnica, esStickerAnimado, extraerMediaDeMensaje, MAX_SEGUNDOS_STICKER } from './s.js'
import type { Plugin } from '../../core/types.js'

export const VALOR_PREMIUM = 1

const esWebp = (b: Buffer) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'
const tieneMediaSubida = (s: any) => Boolean(s?.mediaKey && s.fileSha256 && s.fileEncSha256 && (s.directPath || s.url))

/** Sube un sticker (webp) a WhatsApp y lo devuelve con la marca premium, listo para mandarse con relayMessage. */
export async function stickerPremiumDesdeBuffer(sock: any, buffer: Buffer) {
  const lib = await cargarBaileys()
  const subido = await lib.prepareWAMessageMedia({ sticker: buffer }, { upload: sock.waUploadToServer, logger: sock.logger })
  return { ...subido.stickerMessage, isAnimated: esStickerAnimado(buffer), stickerSentTs: Date.now(), premium: VALOR_PREMIUM }
}

/** Manda un sticker ya armado (contenido de stickerMessage) respondiendo al mensaje indicado. */
export async function enviarStickerPremium(sock: any, from: string, contenido: any, quoted?: any) {
  const lib = await cargarBaileys()
  const armado = lib.generateWAMessageFromContent(
    from,
    { stickerMessage: lib.proto.Message.StickerMessage.fromObject(contenido) },
    { userJid: sock.user?.id || sock.user?.jid, quoted }
  )
  await sock.relayMessage(from, armado.message, { messageId: armado.key.id })
}

export default {
  name: 'sprem',
  aliases: ['premium', 'stickerpremium'],
  description: 'Convierte un sticker, imagen o video en sticker premium',
  usage: '(respondiendo a un sticker, imagen o video)',
  async run(ctx) {
    const { msg, sender, from, sock, reply, account } = ctx
    const base = desenvolverVistaUnica(msg.message) || {}
    const cx = base.extendedTextMessage?.contextInfo || base.imageMessage?.contextInfo || base.videoMessage?.contextInfo
    const stickerCitado = desenvolverVistaUnica(cx?.quotedMessage)?.stickerMessage || null

    if (stickerCitado && Number(stickerCitado.premium) > 0) {
      return reply(card({ emoji: '💎', title: 'STICKER PREMIUM', story: 'Ese sticker ya es premium.' }))
    }

    let contenido: any = null
    if (tieneMediaSubida(stickerCitado)) {
      const copia = { ...stickerCitado }
      delete copia.contextInfo
      contenido = { ...copia, stickerSentTs: Date.now(), premium: VALOR_PREMIUM }
    } else {
      let media = null
      try {
        media = await extraerMediaDeMensaje(msg, sender, sock)
      } catch (e) {
        log.warn('❌ Error descargando el sticker para .sprem: ' + errMsg(e))
        return reply('❌ No se pudo descargar el sticker. Intenta nuevamente.')
      }
      if (!media) {
        return reply(card({
          emoji: '💎',
          title: 'STICKER PREMIUM',
          story: 'Responde a un sticker, imagen o video con *.sprem* para convertirlo en un sticker premium.',
          tip: 'Un sticker premium no se puede guardar ni añadir a favoritos sin Meta One.'
        }))
      }
      if (media.segundos > MAX_SEGUNDOS_STICKER) return reply(`❌ El video dura ${media.segundos} segundos. Máximo ${MAX_SEGUNDOS_STICKER} segundos.`)

      try {
        let buffer = media.buffer
        if (!esWebp(buffer)) buffer = await crearSticker(buffer, sender, await contextoMeta({ sock, from, sender, msg, account }))
        contenido = await stickerPremiumDesdeBuffer(sock, buffer)
      } catch (e) {
        log.warn('❌ Error preparando el sticker premium: ' + errMsg(e))
        return reply('❌ No se pudo preparar el sticker premium.')
      }
    }

    try {
      await enviarStickerPremium(sock, from, contenido, msg)
    } catch (e) {
      log.warn('❌ Error en .sprem: ' + errMsg(e))
      await reply('❌ No se pudo enviar el sticker premium.')
    }
  }
} satisfies Plugin
