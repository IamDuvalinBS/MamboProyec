// .take: cambia el pack y el autor de un sticker (o de una imagen/video corto).
import { log, errMsg } from '../../core/logger.js'
import {
  contextoMeta, crearSticker, crearStickerConMeta, extraerMediaDeMensaje, metaPredeterminada, esStickerAnimado,
  MAX_SEGUNDOS_STICKER, ERROR_PREMIUM, MENSAJE_PREMIUM
} from './s.js'
import type { Plugin } from '../../core/types.js'

export default {
  name: 'take', aliases: ['robar', 'wm'], description: 'Cambiar el pack y el autor de un sticker', usage: '<pack> • <autor>',
  async run({ sock, from, sender, msg, text, reply, account, usedPrefix: p }) {
    try {
      const media = await extraerMediaDeMensaje(msg, sender, sock)
      if (!media) return reply(`🖼️ Responde a un sticker con *${p}take <pack> • <autor>* para quedártelo con tu nombre.\n\n> Sin texto usa tu meta de *${p}setmeta*.`)
      if (media.segundos > MAX_SEGUNDOS_STICKER) return reply(`❌ El video dura ${media.segundos} segundos. Máximo ${MAX_SEGUNDOS_STICKER} segundos.`)

      const contexto = await contextoMeta({ sock, from, sender, msg, account })
      let sticker: Buffer
      if (text) {
        const [pack, autor] = text.split('•').map(x => x.trim())
        const base = metaPredeterminada(contexto)
        sticker = await crearStickerConMeta(media.buffer, pack || base.pack, autor || base.autor)
      } else {
        sticker = await crearSticker(media.buffer, sender, contexto)
      }
      await sock.sendMessage(from, { sticker, isAnimated: esStickerAnimado(sticker) } as any, { quoted: msg })
    } catch (err) {
      if (errMsg(err) === ERROR_PREMIUM) return reply(MENSAJE_PREMIUM)
      log.warn('Error en .take:', errMsg(err))
      await reply('❌ No se pudo cambiar el meta de ese sticker.')
    }
  }
} satisfies Plugin
