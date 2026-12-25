// .img2: une dos fotos en una sola imagen, lado a lado, ajustadas a la misma altura. Solo premium.
// Uso: responde a una foto mandando otra foto con ".img2" en el pie.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { card } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { extraerMediaDeMensaje, ERROR_PREMIUM, MENSAJE_PREMIUM } from '../stickers/s.js'
import type { Plugin } from '../../core/types.js'

const ALTO_MAXIMO = 1600

export default {
  name: 'img2', aliases: ['unir'], category: 'Tools', premium: true, description: 'Une dos fotos en una sola imagen (solo premium)',
  async run({ sock, from, sender, msg, reply, usedPrefix: p }) {
    const ayuda = () => reply(card({ emoji: '🖼', title: 'UNIR FOTOS', story: `Responde a una foto enviando otra foto con *${p}img2* en el texto.` }))
    try {
      const propia = msg.message?.imageMessage
      const contexto = propia?.contextInfo
      if (!propia || !contexto?.quotedMessage) return ayuda()
      // Primera: la foto citada. Segunda: la que trae el comando.
      const citado = { key: { remoteJid: from, id: contexto.stanzaId, participant: contexto.participant }, message: contexto.quotedMessage }
      const primera = await extraerMediaDeMensaje(citado, sender, sock)
      const segunda = await extraerMediaDeMensaje({ key: msg.key, message: { imageMessage: { ...propia, contextInfo: undefined } } }, sender, sock)
      if (!primera || !segunda || primera.segundos || segunda.segundos) return ayuda()

      const fotos = [await loadImage(primera.buffer), await loadImage(segunda.buffer)]
      const alto = Math.min(ALTO_MAXIMO, Math.max(...fotos.map(f => f.height)))
      const anchos = fotos.map(f => Math.round(f.width * alto / f.height))
      const lienzo = createCanvas(anchos[0] + anchos[1], alto)
      const g = lienzo.getContext('2d')
      g.drawImage(fotos[0], 0, 0, anchos[0], alto)
      g.drawImage(fotos[1], anchos[0], 0, anchos[1], alto)
      await sock.sendMessage(from, { image: lienzo.toBuffer('image/jpeg'), caption: '🖼 Fotos unidas' }, { quoted: msg })
    } catch (err) {
      if (errMsg(err) === ERROR_PREMIUM) return reply(MENSAJE_PREMIUM)
      log.warn('Error en .img2:', errMsg(err))
      await reply('❌ No pude unir esas fotos.')
    }
  }
} satisfies Plugin
