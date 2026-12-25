// .ytsearch: resultados de YouTube en carrusel (tarjetas que se deslizan).
import crypto from 'node:crypto'
import type { Innertube } from 'youtubei.js'
import { log, errMsg } from '../../core/logger.js'
import { cargarBaileys } from '../stickers/s.js'
import type { Plugin } from '../../core/types.js'

let youtube: Innertube | null = null

const BIZ_NODE = {
  tag: 'biz', attrs: {},
  content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' },
    content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
}

const boton = (name: string, datos: object) => ({ name, buttonParamsJson: JSON.stringify(datos) })

export default {
  name: 'ytsearch', aliases: ['yts'], category: 'Descargas',
  description: 'Buscar en YouTube con carrusel', usage: '<búsqueda>',
  async run({ sock, from, msg, text, reply, usedPrefix: p }) {
    const query = String(text || '').trim()
    if (!query) return reply(`🔎 Usa: *${p}ytsearch <búsqueda>*`)
    try {
      youtube ??= await (await import('youtubei.js')).Innertube.create({ retrieve_player: false })
      const busqueda: any = await youtube.search(query, { type: 'video' })
      const videos = [...(busqueda.videos || [])]
        .map((v: any) => ({
          id: String(v.video_id || v.id || v.content_id || ''),
          titulo: String(v.title?.text || v.metadata?.title?.text || 'Sin título'),
          canal: String(v.author?.name || ''),
          duracion: String(v.duration?.text || '')
        }))
        .filter(v => /^[\w-]{11}$/.test(v.id))
        .slice(0, 8)
      if (!videos.length) return reply('❌ Sin resultados.')

      const lib = await cargarBaileys()
      const cards = await Promise.all(videos.map(async v => {
        const url = `https://www.youtube.com/watch?v=${v.id}`
        const media = await lib.prepareWAMessageMedia(
          { image: { url: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` } },
          { upload: sock.waUploadToServer })
        return {
          header: { hasMediaAttachment: true, ...media },
          body: { text: [`*${v.titulo}*`, v.canal && `📺 ${v.canal}`, v.duracion && `⏱️ ${v.duracion}`].filter(Boolean).join('\n') },
          nativeFlowMessage: { buttons: [
            boton('quick_reply', { display_text: '🎧 Audio', id: `${p}mp3 ${url}` }),
            boton('quick_reply', { display_text: '🎬 Video', id: `${p}mp4 ${url}` }),
            boton('cta_copy', { display_text: '🔗 Copiar link', copy_code: url })
          ] }
        }
      }))

      const armado = await lib.generateWAMessageFromContent(from, {
        viewOnceMessage: { message: {
          messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
          interactiveMessage: {
            body: { text: `🔎 Resultados de: *${query}*` },
            carouselMessage: { cards, messageVersion: 1 }
          }
        } }
      }, { userJid: sock.user?.id, quoted: msg })
      await sock.relayMessage(from, armado.message, { messageId: armado.key.id, additionalNodes: [BIZ_NODE] })
    } catch (err) {
      log.warn('Error en .ytsearch:', errMsg(err))
      await reply('❌ No se pudo hacer la búsqueda.')
    }
  }
} satisfies Plugin
