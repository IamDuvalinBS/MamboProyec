// .fondo: quita el fondo de una imagen con la API de remove.bg. Solo premium.
// Variable del .env: REMOVEBG_KEY=...  (se saca gratis en remove.bg, con pocas imágenes al mes)
import { card, warn } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { useCooldown } from '../../core/database.js'
import { extraerMediaDeMensaje, ERROR_PREMIUM, MENSAJE_PREMIUM } from '../stickers/s.js'
import type { Plugin } from '../../core/types.js'

const ESPERA = 10 * 60_000 // 1 imagen cada 10 min por persona: la cuota gratis se acaba rápido

export default {
  name: 'fondo', aliases: ['nobg'], category: 'Tools', premium: true, description: 'Quita el fondo de una imagen (solo premium)',
  async run({ sock, from, sender, isOwner, account, msg, reply, usedPrefix: p }) {
    const key = process.env.REMOVEBG_KEY
    if (!key) return reply(warn('El comando todavía no está configurado (falta REMOVEBG_KEY).'))
    try {
      const media = await extraerMediaDeMensaje(msg, sender, sock)
      if (!media || media.segundos > 0) return reply(card({ emoji: '🖨️', title: 'QUITAR FONDO', story: `Responde a una imagen con *${p}fondo*.` }))
      const falta = (account.cooldowns.fondo || 0) + ESPERA - Date.now()
      if (falta > 0 && !isOwner) return reply(warn(`Espera ${Math.ceil(falta / 60_000)} min para quitar otro fondo.`))

      const form = new FormData()
      form.append('image_file', new Blob([new Uint8Array(media.buffer)]), 'imagen')
      form.append('size', 'auto')
      const res = await fetch('https://api.remove.bg/v1.0/removebg', { method: 'POST', headers: { 'X-Api-Key': key }, body: form, signal: AbortSignal.timeout(30_000) })
      if (res.status === 402) return reply(warn('Se acabaron las imágenes de este mes.'))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      useCooldown(sender, account, 'fondo', ESPERA)
      // como documento: si se manda como foto, WhatsApp le quita la transparencia
      await sock.sendMessage(from, { document: Buffer.from(await res.arrayBuffer()), mimetype: 'image/png', fileName: 'sin-fondo.png', caption: '🖨️ Fondo eliminado' }, { quoted: msg })
    } catch (err) {
      if (errMsg(err) === ERROR_PREMIUM) return reply(MENSAJE_PREMIUM)
      log.warn('Error en .fondo:', errMsg(err))
      await reply('❌ No pude quitar el fondo de esa imagen.')
    }
  }
} satisfies Plugin
