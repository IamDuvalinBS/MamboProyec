// .spackprem — igual que .spack (misma búsqueda, mismo historial sin repetidos), pero manda los stickers como premium.
// WhatsApp no permite paquetes premium, así que van sueltos, uno por uno.
import { log, errMsg } from '../../core/logger.js'
import { card } from '../../core/style.js'
import { contextoMeta, crearSticker, descargarBuffer, textoDelMensaje } from './s.js'
import { CANTIDAD_BASE, CANTIDAD_MAXIMA, MINIMO_PAQUETE, SIMULTANEOS, delayAleatorio, elegirStickers, type Seleccion } from './spack.js'
import { enviarStickerPremium, stickerPremiumDesdeBuffer } from './sprem.js'
import type { Plugin } from '../../core/types.js'

export default {
  name: 'spackprem',
  aliases: ['stickersprem', 'spremium'],
  description: 'Manda stickers premium según tu búsqueda',
  usage: '<búsqueda> [• cantidad]',
  async run(ctx) {
    const { from, sender, msg, sock, reply, account } = ctx
    const [bruto, extra] = textoDelMensaje(msg).split(/\s+/).slice(1).join(' ').split('•').map(p => p.trim())
    const query = bruto || ''
    if (!query) {
      return reply(card({
        emoji: '💎',
        title: 'SPACK PREMIUM',
        story: 'Manda stickers premium de tu búsqueda.',
        lines: [`• *${ctx.usedPrefix}spackprem <búsqueda>*  (ejemplo: ${ctx.usedPrefix}spackprem Goku)`],
        tip: `Cantidad: *${ctx.usedPrefix}spackprem Goku • 15* (máx. ${CANTIDAD_MAXIMA}).`
      }))
    }

    const pedida = parseInt(extra, 10)
    const cantidad = Number.isFinite(pedida) ? Math.min(CANTIDAD_MAXIMA, Math.max(MINIMO_PAQUETE, pedida)) : CANTIDAD_BASE

    let seleccion: Seleccion
    try {
      seleccion = await elegirStickers(query, { cantidad, clave: from })
    } catch (e) {
      return reply('❌ No se pudo buscar stickers: ' + errMsg(e))
    }
    if (!seleccion.urls.length) return reply(`🔎 No encontré resultados para "${query}".`)

    const contexto = await contextoMeta({ sock, from, sender, msg, account })
    const stickers: Buffer[] = []
    const usadas: string[] = []
    for (let i = 0; i < seleccion.urls.length && stickers.length < cantidad; i += SIMULTANEOS) {
      const lote = await Promise.all(
        seleccion.urls.slice(i, i + SIMULTANEOS).map(async url => {
          try {
            return { url, sticker: await crearSticker(await descargarBuffer(url), sender, contexto) }
          } catch (e) {
            log.warn(`❌ Error preparando un sticker de .spackprem (${query}): ` + errMsg(e))
            return null
          }
        })
      )
      for (const item of lote) {
        if (!item || stickers.length >= cantidad) continue
        stickers.push(item.sticker)
        usadas.push(item.url)
      }
    }
    if (!stickers.length) return reply(`❌ No se pudo preparar ningún sticker de "${query}".`)

    let enviados = 0
    for (const sticker of stickers) {
      try {
        const contenido = await stickerPremiumDesdeBuffer(sock, sticker)
        await enviarStickerPremium(sock, from, contenido, enviados === 0 ? msg : undefined)
        enviados++
        await delayAleatorio(500, 1200)
      } catch (e) {
        log.warn(`❌ Error mandando un sticker premium de .spackprem (${query}): ` + errMsg(e))
      }
    }
    if (!enviados) return reply('❌ No se pudo enviar ningún sticker premium.')
    await seleccion.marcarEnviados(usadas.slice(0, stickers.length))
  }
} satisfies Plugin
