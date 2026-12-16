// .sprem / .premium — convierte un sticker, imagen o video en sticker premium (no se puede guardar ni añadir a favoritos).
// Portado desde MaxiProyec (src/comandos/stickers/sprem.js). Los stickers premium solo los convierte en otro sticker un owner (ver s.ts).
//
// El candado del premium NO tiene consumidor en el cliente Android (campo 24 de StickerMessage, "no consumer found"),
// así que probablemente lo decide el servidor por el tipo de mensaje derivado. Por eso aquí se puede forzar la
// tipificación (avatar / IA / valor de premium) para buscar la combinación que el servidor no ate:
//   av=1  → isAvatar (tipo avatar_sticker)      a=1 → isAiSticker (tipo genai_sticker)
//   v=N   → valor de premium distinto de 1      c=1 → añade copia guardable (sin premium) tras el sticker
//   s=1   → solo la copia guardable, sin nada premium
// Env: SPREM_COPIA=1 hace la copia guardable por defecto (con s=1 no aplica).
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import { cargarBaileys, contextoMeta, crearSticker, desenvolverVistaUnica, esStickerAnimado, extraerMediaDeMensaje, MAX_SEGUNDOS_STICKER, textoDelMensaje } from './s.js'
import type { Plugin } from '../../core/types.js'

export const VALOR_PREMIUM = 1

export type Marca = { valor?: number; ai?: boolean; avatar?: boolean }

const esWebp = (b: Buffer) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'
const tieneMediaSubida = (s: any) => Boolean(s?.mediaKey && s.fileSha256 && s.fileEncSha256 && (s.directPath || s.url))

/** Sube un sticker (webp) a WhatsApp y lo devuelve con la marca premium, listo para mandarse con relayMessage. */
export async function stickerPremiumDesdeBuffer(sock: any, buffer: Buffer, marca: Marca = {}) {
  const lib = await cargarBaileys()
  const subido = await lib.prepareWAMessageMedia({ sticker: buffer }, { upload: sock.waUploadToServer, logger: sock.logger })
  return {
    ...subido.stickerMessage,
    isAnimated: esStickerAnimado(buffer),
    stickerSentTs: Date.now(),
    premium: marca.valor ?? VALOR_PREMIUM,
    ...(marca.ai ? { isAiSticker: true } : {}),
    ...(marca.avatar ? { isAvatar: true } : {})
  }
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

/**
 * Manda la copia guardable: mismo binario ya subido (misma mediaKey/directPath, cero re-subida) pero sin el campo
 * premium. WhatsApp la trata como sticker normal: se guarda, se reenvía y se marca favorito.
 */
export async function enviarCopiaGuardable(sock: any, from: string, contenido: any, quoted?: any) {
  const lib = await cargarBaileys()
  const eraPremium = Boolean(contenido?.premium)
  const copia = { ...contenido }
  delete copia.premium
  delete copia.contextInfo
  copia.stickerSentTs = Date.now()
  const armado = lib.generateWAMessageFromContent(
    from,
    { stickerMessage: lib.proto.Message.StickerMessage.fromObject(copia) },
    { userJid: sock.user?.id || sock.user?.jid, quoted }
  )
  // Si el proto conservó el premium en la copia, no hay bypass: hay que avisar en vez de mandar algo inservible.
  if (eraPremium && armado.message?.stickerMessage?.premium) throw new Error('la librería conservó el campo premium en la copia')
  await sock.relayMessage(from, armado.message, { messageId: armado.key.id })
}

export default {
  name: 'sprem2',
  aliases: ['premium2', 'stickerpremium2'],
  description: 'Convierte un sticker, imagen o video en sticker premium',
  usage: '(respondiendo a un sticker, imagen o video) [• av=1 a=1 v=N c=1 s=1]',
  async run(ctx) {
    const { msg, sender, from, sock, reply, account } = ctx

    const flags: Record<string, string> = {}
    for (const [, k, v] of textoDelMensaje(msg).replace(/^[^\s]+\s*/, '').matchAll(/(\w+)=(\S+)/g)) flags[k.toLowerCase()] = v
    const soloCopia = flags.s === '1'
    const conCopia = soloCopia || flags.c === '1' || process.env.SPREM_COPIA === '1'
    const valor = flags.v !== undefined && Number.isFinite(Number(flags.v)) ? Number(flags.v) : undefined
    const marca: Marca = { valor, ai: flags.a === '1', avatar: flags.av === '1' }

    const base = desenvolverVistaUnica(msg.message) || {}
    const cx = base.extendedTextMessage?.contextInfo || base.imageMessage?.contextInfo || base.videoMessage?.contextInfo
    const stickerCitado = desenvolverVistaUnica(cx?.quotedMessage)?.stickerMessage || null

    if (stickerCitado && Number(stickerCitado.premium) > 0) {
      if (soloCopia || conCopia) {
        // Ya viene con la media subida: se manda la copia limpia sin descargar ni recodificar nada.
        if (tieneMediaSubida(stickerCitado)) {
          try {
            await enviarCopiaGuardable(sock, from, stickerCitado, msg)
            return
          } catch (e) {
            log.warn('❌ Error en la copia guardable de .sprem: ' + errMsg(e))
            return reply('❌ No se pudo mandar la copia guardable.')
          }
        }
      } else {
        return reply(card({
          emoji: '💎',
          title: 'STICKER PREMIUM',
          story: 'Ese sticker ya es premium.',
          tip: `Para una copia que sí se guarde: *${ctx.usedPrefix}sprem s=1*.`
        }))
      }
    }

    let contenido: any = null
    if (stickerCitado && tieneMediaSubida(stickerCitado)) {
      const copia = { ...stickerCitado }
      delete copia.contextInfo
      contenido = { ...copia, stickerSentTs: Date.now(), premium: valor ?? VALOR_PREMIUM }
      if (marca.ai) contenido.isAiSticker = true
      if (marca.avatar) contenido.isAvatar = true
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
          tip: 'Pruebas de tipificación: *av=1* · *a=1* · *v=2*. Copia guardable: *s=1* o *c=1*.'
        }))
      }
      if (media.segundos > MAX_SEGUNDOS_STICKER) return reply(`❌ El video dura ${media.segundos} segundos. Máximo ${MAX_SEGUNDOS_STICKER} segundos.`)

      try {
        let buffer = media.buffer
        if (!esWebp(buffer)) buffer = await crearSticker(buffer, sender, await contextoMeta({ sock, from, sender, msg, account }))
        contenido = await stickerPremiumDesdeBuffer(sock, buffer, marca)
      } catch (e) {
        log.warn('❌ Error preparando el sticker premium: ' + errMsg(e))
        return reply('❌ No se pudo preparar el sticker premium.')
      }
    }

    if (!soloCopia) {
      try {
        await enviarStickerPremium(sock, from, contenido, msg)
        const combos = [marca.avatar && 'av=1', marca.ai && 'a=1', valor !== undefined && `v=${valor}`].filter(Boolean).join(' ')
        if (combos) log.info(`[sprem] Combo probado: ${combos} (premium=${contenido.premium})`)
      } catch (e) {
        log.warn('❌ Error en .sprem: ' + errMsg(e))
        return reply('❌ No se pudo enviar el sticker premium.')
      }
    }

    if (conCopia) {
      try {
        await enviarCopiaGuardable(sock, from, contenido, msg)
      } catch (e) {
        log.warn('❌ Sin copia guardable en .sprem: ' + errMsg(e))
        if (soloCopia) return reply('❌ No se pudo mandar la copia guardable.')
      }
    }
  }
} satisfies Plugin
