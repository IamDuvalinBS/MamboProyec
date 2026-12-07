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

const seccion = (primitive: object) => ({
  __typename: 'GenAIUnifiedResponseSection',
  view_model: { __typename: 'GenAISingleLayoutViewModel', primitive }
})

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

// Baja la imagen y la sube a WhatsApp; devuelve la URL de sus servidores
async function subirImagen(sock: any, enlace: string): Promise<{ url: string; mime: string; width: number; height: number }> {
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

export default {
  name: 'richtest',
  aliases: ['rich'],
  description: 'Prueba de rich markdown',
  owner: true,
  usage: '[ai] [enlace de imagen]',
  async run({ sock, from, args, reply }) {
    // .richtest    -> formato nativo (se ve en todos los WhatsApp)
    // .richtest ai -> burbuja estilo IA (experimental)
    if (args[0]?.toLowerCase() !== 'ai') return reply(NATIVO)

    // .richtest ai https://.../foto.jpg  -> imagen dentro de la burbuja
    const enlace = args[1]?.startsWith('https://') ? args[1] : null
    let imagen: { url: string; mime: string; width: number; height: number } | null = null
    if (enlace) {
      try {
        imagen = await subirImagen(sock, enlace)
        // Diagnóstico temporal: ver qué dirección devuelve WhatsApp
        await reply(`🔎 ${imagen.mime} ${imagen.width}x${imagen.height}\n${imagen.url}`)
      } catch (err) {
        await reply(`⚠️ No pude subir la imagen: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    const unified = {
      __typename: 'GenAIUnifiedResponse',
      response_id: randomUUID(),
      sections: [
        seccion({ __typename: 'GenAIMarkdownTextUXPrimitive', text: TEXTO, inline_entities: [] }),
        seccion({
          __typename: 'GenATableUXPrimitive',
          rows: FILAS.map((cells, i) => ({ is_header: i === 0, cells }))
        }),
        seccion({
          __typename: 'GenAICodeUXPrimitive',
          language: 'javascript',
          code_blocks: [{ content: CODIGO, type: 'DEFAULT' }]
        }),
        ...(imagen ? [seccion({
          __typename: 'GenAIImaginePrimitive',
          media: { url: imagen.url, mime_type: imagen.mime, width: imagen.width, height: imagen.height },
          imagine_type: 'IMAGE',
          status: { status: 'READY' }
        })] : [])
      ]
    }

    const content = {
      messageContextInfo: {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        botMetadata: { botResponseId: unified.response_id }
      },
      botForwardedMessage: {
        message: {
          richResponseMessage: {
            messageType: 1,
            // Marca el mensaje como reenviado de un bot de IA
            contextInfo: {
              isForwarded: true,
              forwardingScore: 1,
              forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
              forwardOrigin: 4
            },
            submessages: [
              { messageType: 2, messageText: TEXTO },
              { messageType: 4, tableMetadata: { rows: FILAS.map((items, i) => ({ items, isHeading: i === 0 })) } },
              { messageType: 5, codeMetadata: { codeLanguage: 'javascript', codeBlocks: [{ highlightType: 0, codeContent: CODIGO }] } },
              ...(imagen ? [{
                messageType: 1,
                gridImageMetadata: {
                  gridImageUrl: { imagePreviewUrl: imagen.url },
                  imageUrls: [{ imagePreviewUrl: imagen.url, imageHighResUrl: imagen.url, sourceUrl: imagen.url }]
                }
              }] : [])
            ],
            unifiedResponse: { data: Buffer.from(JSON.stringify(unified)) }
          }
        }
      }
    }

    try {
      // Si el fork no conoce estos campos, los borra al codificar y llegaría vacío
      const check: any = proto.Message.decode(proto.Message.encode(proto.Message.fromObject(content)).finish())
      if (!check.botForwardedMessage?.message?.richResponseMessage) {
        return reply('❌ Tu fork no incluye richResponseMessage en su proto.')
      }
      await sock.relayMessage(from, content, {})
    } catch (err) {
      await reply(`❌ Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
} satisfies Plugin
