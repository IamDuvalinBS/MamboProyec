// .packinfo — responde a un paquete de stickers (o sticker) y muestra sus campos reales: premium, origen, etiquetas, etc.
// Sirve para copiar EXACTAMENTE cómo manda WhatsApp un paquete premium de verdad. No muestra llaves de cifrado.
import { desenvolverVistaUnica } from './s.js'
import type { Plugin } from '../../core/types.js'

const OCULTAR = /^(mediaKey|fileSha256|fileEncSha256|jpegThumbnail|thumbnailSha256|thumbnailEncSha256|directPath|thumbnailDirectPath|url|quotedMessage|imageDataHash|pngThumbnail|streamingSidecar|midQualityFileSha256|midQualityFileEncSha256)$/

// Pasa el mensaje a algo legible: sin binarios ni llaves, Long→número, listas largas resumidas
function limpiar(v: any, prof = 0): any {
  if (v == null) return v
  if (typeof v === 'bigint') return v.toString()
  if (v instanceof Uint8Array || Buffer.isBuffer(v)) return `<${v.length} bytes>`
  if (typeof v === 'object' && typeof v.low === 'number' && typeof v.high === 'number') return Number(v.toString())
  if (Array.isArray(v)) {
    const cortos = v.slice(0, 3).map(x => limpiar(x, prof + 1))
    return v.length > 3 ? [...cortos, `… (${v.length} en total)`] : cortos
  }
  if (typeof v === 'object') {
    if (prof > 4) return '{…}'
    const salida: Record<string, any> = {}
    for (const [k, x] of Object.entries(v)) {
      if (OCULTAR.test(k)) continue
      salida[k] = limpiar(x, prof + 1)
    }
    return salida
  }
  return v
}

export default {
  name: 'packinfo',
  aliases: ['msginfo', 'infopack'],
  description: 'Muestra los campos de un paquete de stickers o sticker (para depurar premium)',
  usage: '(respondiendo a un paquete de stickers o a un sticker)',
  async run(ctx) {
    const { msg, reply } = ctx
    const base = desenvolverVistaUnica(msg.message) || {}
    const cx = base.extendedTextMessage?.contextInfo || base.imageMessage?.contextInfo || base.videoMessage?.contextInfo
    const citado = desenvolverVistaUnica(cx?.quotedMessage)
    if (!citado) return reply('Responde con *.packinfo* a un paquete de stickers (o a un sticker) para ver sus campos.')

    const tipos = Object.keys(citado).filter(k => k !== 'messageContextInfo')
    const pack = citado.stickerPackMessage
    let resumen = ''
    if (pack) {
      const lista: any[] = pack.stickers || []
      const premiums = [...new Set(lista.map(s => Number(s?.premium ?? 0)))]
      resumen =
        `📦 Paquete: ${lista.length} stickers\n` +
        `• stickerPackOrigin: ${pack.stickerPackOrigin}\n` +
        `• premium en stickers (valores distintos): ${premiums.join(', ') || 'ninguno'}\n\n`
    }
    const cuerpo = JSON.stringify(limpiar(tipos.length === 1 ? citado[tipos[0]] : citado), null, 1)
    const texto = `${resumen}Tipo(s): ${tipos.join(', ')}\n\n${cuerpo}`
    return reply(texto.length > 3500 ? texto.slice(0, 3500) + '\n…(recortado)' : texto)
  }
} satisfies Plugin
