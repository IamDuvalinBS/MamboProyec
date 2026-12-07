import { randomUUID } from 'node:crypto'
import { proto, prepareWAMessageMedia } from '../../core/baileys.js'
import type { Plugin } from '../../core/types.js'

const TEXTO = [
  '# 🧪 Prueba Rich Markdown',
  '**Negrita**, _cursiva_ y `código`',
  '',
  '- Economía',
  '- Casino',
  '- Descargas',
].join('\n')

const FILAS = [
  ['Comando', 'Función'],
  ['.ping', 'Latencia'],
  ['.mambo', 'Prender/apagar']
]
const CODIGO = "console.log('Hola Mambo')"

const NATIVO = [
  '*🧪 PRUEBA DE FORMATO*',
  '',
  '*Negrita*, _cursiva_, ~tachado~ y `código`',
  '',
  '- Economía',
  '- Casino',
  '- Descargas',
  '',
  '> Esto es una cita',
  '',
  '```',
  '.ping   -> Latencia',
  '.mambo  -> Prender/apagar',
  '```'
].join('\n')

type Imagen = { url: string; mime: string; width: number; height: number }

const seccion = (primitive: object) => ({
  __typename: 'GenAIUnifiedResponseSection',
  view_model: { __typename: 'GenAISingleLayoutViewModel', primitive }
})

// Baja la imagen y la sube a WhatsApp; devuelve la URL de sus servidores
async function subirImagen(sock: any, enlace: string): Promise<Imagen> {
  const res = await fetch(enlace)
  const mime = res.headers.get('content-type') ?? ''
  if (!res.ok || !mime.startsWith('image/')) throw new Error('El enlace no devolvió una imagen')
  const media: any = await prepareWAMessageMedia(
    { image: Buffer.from(await res.arrayBuffer()) },
    { upload: sock.waUploadToServer, jid: '@newsletter' }
  )
  const { url, directPath, width, height } = media.imageMessage
  const final = url || (directPath ? `https://mmg.whatsapp.net${directPath}` : '')
  if (!final) throw new Error('WhatsApp no devolvió URL de la imagen')
  return { url: final, mime, width: width || 300, height: height || 300 }
}

// Submensaje de imagen: inline (1 imagen) o grid (varias, modo viejo)
function submensajeImagen(img: Imagen, grid: boolean) {
  const imageUrl = { imagePreviewUrl: img.url, imageHighResUrl: img.url, sourceUrl: img.url }
  if (grid) {
    return {
      messageType: 1,
      gridImageMetadata: { gridImageUrl: { imagePreviewUrl: img.url }, imageUrls: [imageUrl] }
    }
  }
  return {
    messageType: 3,
    imageMetadata: { imageUrl, imageText: '', alignment: 0 }
  }
}

export default {
  name: 'richtest',
  aliases: ['rich'],
  description: 'Prueba de rich markdown',
  owner: true,
  usage: '[ai] [enlace] [directo] [solo] [sub|uni] [grid]',
  async run({ sock, from, args, reply }) {
    // .richtest                       -> formato nativo (todos los WhatsApp)
    // .richtest ai                    -> burbuja IA completa (texto, tabla, código)
    // .richtest ai <https://img>      -> + imagen subida a WhatsApp
    //
    // Flags opcionales (después del enlace):
    //   directo -> usa el enlace tal cual, sin subirlo a WhatsApp
    //   solo    -> manda únicamente la imagen (sin texto/tabla/código)
    //   sub     -> solo submessages (sin unifiedResponse)
    //   uni     -> solo unifiedResponse (sin submessages)
    //   grid    -> usa gridImageMetadata en vez de inline
    if (args[0]?.toLowerCase() !== 'ai') return reply(NATIVO)

    const flags = new Set(args.slice(1).map(a => a.toLowerCase()))
    const enlace = args.slice(1).find(a => a.startsWith('https://')) ?? null
    const directo = flags.has('directo')
    const solo = flags.has('solo')
    const soloSub = flags.has('sub')
    const soloUni = flags.has('uni')
    const grid = flags.has('grid')

    let imagen: Imagen | null = null
    if (enlace) {
      try {
        imagen = directo
          ? { url: enlace, mime: 'image/jpeg', width: 300, height: 300 }
          : await subirImagen(sock, enlace)
        await reply(`🔎 ${directo ? '(directo) ' : ''}${imagen.mime} ${imagen.width}x${imagen.height}\n${imagen.url}`)
      } catch (err) {
        return reply(`⚠️ No pude preparar la imagen: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    if (solo && !imagen) return reply('⚠️ El flag "solo" necesita un enlace de imagen.')

    const responseId = randomUUID()

    // --- unifiedResponse (JSON) ---
    const secciones: object[] = []
    if (!solo) {
      secciones.push(
        seccion({ __typename: 'GenAIMarkdownTextUXPrimitive', text: TEXTO, inline_entities: [] }),
        seccion({
          __typename: 'GenATableUXPrimitive',
          rows: FILAS.map((cells, i) => ({ is_header: i === 0, cells }))
        }),
        seccion({
          __typename: 'GenAICodeUXPrimitive',
          language: 'javascript',
          code_blocks: [{ content: CODIGO, type: 'DEFAULT' }]
        })
      )
    }
    if (imagen) {
      secciones.push(seccion({
        __typename: 'GenAIImaginePrimitive',
        media: { url: imagen.url, mime_type: imagen.mime, width: imagen.width, height: imagen.height },
        imagine_type: 'IMAGE',
        status: { status: 'READY' }
      }))
    }
    const unified = { __typename: 'GenAIUnifiedResponse', response_id: responseId, sections: secciones }

    // --- submessages (proto) ---
    const subs: any[] = []
    if (!solo) {
      subs.push(
        { messageType: 2, messageText: TEXTO },
        { messageType: 4, tableMetadata: { rows: FILAS.map((items, i) => ({ items, isHeading: i === 0 })) } },
        { messageType: 5, codeMetadata: { codeLanguage: 'javascript', codeBlocks: [{ highlightType: 0, codeContent: CODIGO }] } }
      )
    }
    if (imagen) subs.push(submensajeImagen(imagen, grid))

    const rich: any = {
      messageType: 1,
      // Marca el mensaje como reenviado de un bot de IA
      contextInfo: {
        isForwarded: true,
        forwardingScore: 1,
        forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
        forwardOrigin: 4
      }
    }
    if (!soloUni) rich.submessages = subs
    if (!soloSub) rich.unifiedResponse = { data: Buffer.from(JSON.stringify(unified)) }

    const content = {
      messageContextInfo: {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        botMetadata: { botResponseId: responseId }
      },
      botForwardedMessage: { message: { richResponseMessage: rich } }
    }

    try {
      // Si el fork no conoce estos campos, los borra al codificar y llegaría vacío
      const check: any = proto.Message.decode(proto.Message.encode(proto.Message.fromObject(content)).finish())
      const r = check.botForwardedMessage?.message?.richResponseMessage
      if (!r) return reply('❌ Tu fork no incluye richResponseMessage en su proto.')

      // Diagnóstico: qué campos sobrevivieron al encode/decode
      const resumen = (r.submessages ?? []).map((s: any, i: number) => {
        const campos = ['messageText', 'tableMetadata', 'codeMetadata', 'imageMetadata', 'gridImageMetadata']
          .filter(k => s[k] != null && (typeof s[k] !== 'string' || s[k] !== ''))
        return `${i}: type=${s.messageType} [${campos.join(', ') || 'VACÍO'}]`
      })
      await reply(`🧬 submessages (${resumen.length})\n${resumen.join('\n') || '(ninguno)'}\nunified: ${r.unifiedResponse?.data?.length ?? 0} bytes`)

      await sock.relayMessage(from, content, {})
    } catch (err) {
      await reply(`❌ Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
} satisfies Plugin
                                                                                      
