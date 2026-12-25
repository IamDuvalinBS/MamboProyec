// .fondo: quita el fondo de una imagen con la API de ClearBackdrop (gratis: 80 al día, 40 por hora). Solo premium.
// La key se saca en https://clearbackdrop.com/api
import { card, warn } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import { useCooldown } from '../../core/database.js'
import { extraerMediaDeMensaje, ERROR_PREMIUM, MENSAJE_PREMIUM } from '../stickers/s.js'
import type { Plugin } from '../../core/types.js'

const API_KEY = 'cbk_5iEc3krG3Ijd8cXeOKQ8kIbmRbl2hPzgGR8bKHvK'
const ESPERA = 3 * 60_000 // 1 imagen cada 3 min por persona, para repartir la cuota

export default {
  name: 'fondo', aliases: ['nobg'], category: 'Tools', premium: true, description: 'Quita el fondo de una imagen (solo premium)',
  async run({ sock, from, sender, isOwner, account, msg, reply, usedPrefix: p }) {
    if (API_KEY.startsWith('PEGA_')) return reply(warn('El comando todavía no está configurado (falta la key en src/tools/fondo.ts).'))
    try {
      const media = await extraerMediaDeMensaje(msg, sender, sock)
      if (!media || media.segundos > 0) return reply(card({ emoji: '🖨️', title: 'QUITAR FONDO', story: `Responde a una imagen con *${p}fondo*.` }))
      const falta = (account.cooldowns.fondo || 0) + ESPERA - Date.now()
      if (falta > 0 && !isOwner) return reply(warn(`Espera ${Math.ceil(falta / 60_000)} min para quitar otro fondo.`))

      const form = new FormData()
      form.append('image', new Blob([new Uint8Array(media.buffer)]), 'imagen')
      const res = await fetch('https://clearbackdrop.com/api/v1/remove-background', { method: 'POST', headers: { 'X-API-Key': API_KEY }, body: form, signal: AbortSignal.timeout(30_000) })
      if (res.status === 429) return reply(warn('Se acabó la cuota de imágenes por ahora. Intenta más tarde.'))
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
