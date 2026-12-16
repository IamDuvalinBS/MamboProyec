// .packinfo — responde a un paquete de stickers, sticker o LINK de paquete (wa.me/stickerpack/<nombre>) y muestra sus campos reales.
// También funciona con el link en el mismo mensaje: .packinfo https://wa.me/stickerpack/Chip
// Con un link, el bot abre la página pública del paquete y muestra lo que WhatsApp publica (título, descripción, imagen, menciones a Plus/premium).
// No muestra llaves de cifrado.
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

const RE_LINK = /https?:\/\/wa\.me\/stickerpack\/([A-Za-z0-9._~%-]{1,80})/i

// Abre la página pública del paquete (host fijo: wa.me) y resume qué publica WhatsApp
async function infoDeLink(nombre: string): Promise<string> {
  const url = `https://wa.me/stickerpack/${nombre}`
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' } })
    const html = (await res.text()).slice(0, 400_000)
    const metas = [...html.matchAll(/<meta\s+[^>]*?(?:property|name)=["']([^"']+)["'][^>]*?content=["']([^"']*)["'][^>]*>/gi)].map(m => `${m[1]}: ${m[2].slice(0, 160)}`)
    const titulo = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim()
    const menciones = [...new Set([...html.matchAll(/.{0,60}(?:plus|premium|suscrip|subscri).{0,60}/gi)].map(m => m[0].replace(/\s+/g, ' ').trim()))].slice(0, 5)
    return `🔗 ${url}\n• HTTP ${res.status}, ${res.url !== url ? 'redirige a ' + res.url : 'sin redirección'}\n• title: ${titulo || '(vacío)'}\n${metas.slice(0, 12).map(m => '• ' + m).join('\n') || '• (sin metadatos)'}\n` +
      (menciones.length ? `• Menciones Plus/premium en la página:\n${menciones.map(m => '   - ' + m).join('\n')}` : '• La página no menciona Plus/premium (el premium no se ve desde el link).')
  } catch (e: any) {
    return `🔗 ${url}\n• No pude abrir la página: ${e?.message || e}`
  }
}

export default {
  name: 'packinfo',
  aliases: ['msginfo', 'infopack'],
  description: 'Muestra los campos de un paquete de stickers o sticker (para depurar premium)',
  usage: '(respondiendo a un paquete de stickers o a un sticker)',
  async run(ctx) {
    try {
      return await ejecutar(ctx)
    } catch (e: any) {
      return ctx.reply('❌ .packinfo falló: ' + (e?.message || e))
    }
  }
} satisfies Plugin

async function ejecutar(ctx: any) {
  {
    const { msg, reply } = ctx
    const base = desenvolverVistaUnica(msg.message) || {}
    const cx = base.extendedTextMessage?.contextInfo || base.imageMessage?.contextInfo || base.videoMessage?.contextInfo
    const citado = desenvolverVistaUnica(cx?.quotedMessage)
    const propio = base.extendedTextMessage?.text || base.conversation || ''
    const textoCitado = citado?.extendedTextMessage?.text || citado?.conversation || ''
    const link = (propio.match(RE_LINK) || textoCitado.match(RE_LINK) || citado?.extendedTextMessage?.canonicalUrl?.match?.(RE_LINK) || citado?.extendedTextMessage?.matchedText?.match?.(RE_LINK))
    if (!citado && !link) return reply('Responde con *.packinfo* a un paquete de stickers, a un sticker o a un link de paquete (o escribe el link después del comando).')

    if (link && !citado?.stickerPackMessage && !citado?.stickerMessage) {
      // Además de la página pública, se muestran los campos del mensaje con el link (previsualización, ids internos que traiga)
      const web = await infoDeLink(link[1])
      const t = citado ? Object.keys(citado).filter(k => k !== 'messageContextInfo') : []
      const campos = citado ? JSON.stringify(limpiar(t.length === 1 ? citado[t[0]] : citado), null, 1) : '(el link venía en tu mensaje, sin citar)'
      const salida = `${web}\n\n📨 Campos del mensaje con el link:\n${campos}`
      return reply(salida.length > 3500 ? salida.slice(0, 3500) + '\n…(recortado)' : salida)
    }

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
}
