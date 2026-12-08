import { randomUUID } from 'node:crypto'
import { proto, prepareWAMessageMedia, downloadMediaMessage } from '../../core/baileys.js'
import type { Plugin } from '../../core/types.js'

// messageText usa el formato normal de WhatsApp (*negrita*, _cursiva_, `código`),
// no Markdown: "#" y "**" no se renderizan.
const TEXTO = [
  '*🧪 Prueba Rich Markdown*',
  '*Negrita*, _cursiva_ y `código`',
  '',
  '- Economía',
  '- Casino',
  '- Descargas'
].join('\n')

// Solo se usa con el flag "uni" (ahí sí es Markdown real)
const TEXTO_MD = [
  '# 🧪 Prueba Rich Markdown',
  '**Negrita**, _cursiva_ y `código`',
  '',
  '- Economía',
  '- Casino',
  '- Descargas'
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

// Miniatura por defecto de la tarjeta de video (enlace https de una imagen; el bot la sube a WhatsApp).
// Déjalo vacío ('') para usar la miniatura del propio video. Si el enlace caduca, cámbialo.
const MINIATURA_DEFECTO = 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT4qEXxeroV_ZHxcZ8nale6cVHQL1NiRHmsfVRkFCHw5AQg3KjP9Ym1RWkO&s=10'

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

// Sube un buffer de video a WhatsApp y devuelve la URL de sus servidores
async function subirBufferVideo(sock: any, buffer: Buffer): Promise<string> {
  if (buffer.length > 20 * 1024 * 1024) throw new Error('El video pesa más de 20 MB')
  const media: any = await prepareWAMessageMedia(
    { video: buffer },
    { upload: sock.waUploadToServer, jid: '@newsletter' }
  )
  const { url, directPath } = media.videoMessage
  const final = url || (directPath ? `https://mmg.whatsapp.net${directPath}` : '')
  if (!final) throw new Error('WhatsApp no devolvió URL del video')
  return final
}

// Video desde un enlace directo (.mp4)
async function subirVideo(sock: any, enlace: string): Promise<string> {
  const res = await fetch(enlace)
  const mime = res.headers.get('content-type') ?? ''
  if (!res.ok || !mime.startsWith('video/')) throw new Error('El enlace no devolvió un video directo (no sirven páginas tipo YouTube)')
  return subirBufferVideo(sock, Buffer.from(await res.arrayBuffer()))
}

// Quita envoltorios típicos (efímero, ver una vez, documento con caption, editado)
function desenvolver(m: any): any {
  let x = m
  for (let i = 0; i < 4 && x; i++) {
    const w =
      x.ephemeralMessage?.message ??
      x.viewOnceMessage?.message ??
      x.viewOnceMessageV2?.message ??
      x.documentWithCaptionMessage?.message ??
      x.editedMessage?.message
    if (!w) break
    x = w
  }
  return x
}

// Busca un video en el mensaje citado (o en el propio mensaje, si lo mandaste con caption).
// Si no lo encuentra, lanza un error que dice qué estructura vio (para ajustar).
async function videoDelChat(ctx: any, from: string): Promise<{ buffer: Buffer; thumb: Buffer | null }> {
  const raw = ctx.msg ?? ctx.m ?? ctx.message ?? ctx.rawMessage ?? null
  const inner = desenvolver(raw?.message)
  if (!inner) throw new Error(`No veo el mensaje crudo. Campos de ctx: ${Object.keys(ctx).join(', ')}`)

  const ctxInfo = Object.values(inner).map((v: any) => v?.contextInfo).find(Boolean)
  const citado = desenvolver(ctxInfo?.quotedMessage)
  const origen = citado?.videoMessage ? citado : inner.videoMessage ? inner : null
  if (!origen) {
    throw new Error(
      `No hay video. Mensaje: [${Object.keys(inner).join(', ')}] | contextInfo: [${Object.keys(ctxInfo ?? {}).join(', ') || 'nada'}] | Citado: [${Object.keys(citado ?? {}).join(', ') || 'nada'}]`
    )
  }

  const fake = {
    key: { remoteJid: from, id: ctxInfo?.stanzaId ?? raw.key?.id, participant: ctxInfo?.participant },
    message: origen
  }
  const buffer = (await downloadMediaMessage(fake as any, 'buffer', {})) as Buffer
  const thumb = origen.videoMessage?.jpegThumbnail ? Buffer.from(origen.videoMessage.jpegThumbnail) : null
  return { buffer, thumb }
}

// Submensaje de imagen: inline (1 imagen) o grid (modo viejo)
function submensajeImagen(img: Imagen, grid: boolean) {
  const imageUrl = { imagePreviewUrl: img.url, imageHighResUrl: img.url, sourceUrl: img.url }
  if (grid) {
    return {
      messageType: 1,
      gridImageMetadata: { gridImageUrl: { imagePreviewUrl: img.url }, imageUrls: [imageUrl] }
    }
  }
  return { messageType: 3, imageMetadata: { imageUrl, imageText: '', alignment: 0 } }
}

export default {
  name: 'richtest',
  aliases: ['rich'],
  description: 'Prueba de rich markdown',
  owner: true,
  usage: '[ai] [enlace de imagen] [video [enlace]] [directo] [ct1] [solo] [uni] [grid] [debug]',
  async run(ctx) {
    const { sock, from, args, reply } = ctx
    // .richtest                  -> formato nativo (se ve en todos los WhatsApp)
    // .richtest ai [enlace]      -> burbuja IA por submessages (texto, tabla, código, imagen)
    //
    // Flags opcionales:
    //   directo -> usa el enlace tal cual, sin subirlo a WhatsApp
    //   uni     -> agrega también el unifiedResponse (experimental)
    //   grid    -> imagen con gridImageMetadata en vez de inline
    //   debug   -> muestra mensajes de diagnóstico
    if (args[0]?.toLowerCase() !== 'ai') return reply(NATIVO)

    const flags = new Set(args.slice(1).map(a => a.toLowerCase()))
    // .richtest ai <imagen> video <enlace-video>
    const iVid = args.findIndex(a => a.toLowerCase() === 'video')
    const enlaceVideo = iVid > 0 && args[iVid + 1]?.startsWith('https://') ? args[iVid + 1] : null
    const usarCitado = iVid > 0 && !enlaceVideo // .richtest ai video  (respondiendo a un video)
    const enlace = args.slice(1).find(a => a.startsWith('https://') && a !== enlaceVideo) ?? null
    const directo = flags.has('directo')
    const conUnified = flags.has('uni')
    const grid = flags.has('grid')
    const debug = flags.has('debug')

    let imagen: Imagen | null = null
    if (enlace) {
      try {
        imagen = directo
          ? { url: enlace, mime: 'image/jpeg', width: 300, height: 300 }
          : await subirImagen(sock, enlace)
        if (debug) await reply(`🔎 ${directo ? '(directo) ' : ''}${imagen.mime} ${imagen.width}x${imagen.height}\n${imagen.url}`)
      } catch (err) {
        // Sigue sin imagen
        await reply(`⚠️ No pude subir la imagen: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    const responseId = randomUUID()

    const subs: any[] = [
      { messageType: 2, messageText: TEXTO },
      { messageType: 4, tableMetadata: { rows: FILAS.map((items, i) => ({ items, isHeading: i === 0 })) } },
      { messageType: 5, codeMetadata: { codeLanguage: 'javascript', codeBlocks: [{ highlightType: 0, codeContent: CODIGO }] } }
    ]
    if (imagen) subs.push(submensajeImagen(imagen, grid))

    // Video (experimental): tarjeta tipo reel
    if (enlaceVideo || usarCitado) {
      try {
        let urlVideo: string
        let miniatura = imagen?.url ?? null
        if (usarCitado) {
          const v = await videoDelChat(ctx, from)
          urlVideo = await subirBufferVideo(sock, v.buffer)
          if (!miniatura && MINIATURA_DEFECTO) {
            try {
              miniatura = (await subirImagen(sock, MINIATURA_DEFECTO)).url
            } catch (err) {
              if (debug) await reply(`⚠️ Miniatura por defecto falló: ${err instanceof Error ? err.message : String(err)}`)
            }
          }
          if (!miniatura && v.thumb) {
            const m: any = await prepareWAMessageMedia({ image: v.thumb }, { upload: sock.waUploadToServer, jid: '@newsletter' })
            miniatura = m.imageMessage?.url || (m.imageMessage?.directPath ? `https://mmg.whatsapp.net${m.imageMessage.directPath}` : null)
          }
        } else {
          urlVideo = directo ? enlaceVideo! : await subirVideo(sock, enlaceVideo!)
        }
        if (!miniatura) throw new Error('Necesito una miniatura: pasa un enlace de imagen')
        if (debug) await reply(`🎬 ${directo ? '(directo) ' : ''}${urlVideo}`)
        subs.push({
          messageType: 9,
          contentItemsMetadata: {
            contentType: flags.has('ct1') ? 1 : 0,
            itemsMetadata: [{
              reelItem: {
                title: 'Video de prueba',
                profileIconUrl: miniatura,
                thumbnailUrl: miniatura,
                videoUrl: urlVideo
              }
            }]
          }
        })
      } catch (err) {
        await reply(`⚠️ No pude preparar el video: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // "solo": manda únicamente la tarjeta de video (sin texto, tabla, código ni imagen)
    if (flags.has('solo')) {
      const soloVideo = subs.filter(s => s.messageType === 9)
      subs.length = 0
      subs.push(...soloVideo)
    }

    if (subs.length === 0) return reply('⚠️ No hay nada que enviar (el video o la imagen fallaron).')

    const rich: any = {
      messageType: 1,
      // Marca el mensaje como reenviado de un bot de IA
      contextInfo: {
        isForwarded: true,
        forwardingScore: 1,
        forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
        forwardOrigin: 4
      },
      submessages: subs
    }

    if (conUnified) {
      const unified = {
        __typename: 'GenAIUnifiedResponse',
        response_id: responseId,
        sections: [
          seccion({ __typename: 'GenAIMarkdownTextUXPrimitive', text: TEXTO_MD, inline_entities: [] }),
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
      rich.unifiedResponse = { data: Buffer.from(JSON.stringify(unified)) }
    }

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

      if (debug) {
        const resumen = (r.submessages ?? []).map((s: any, i: number) => {
          const campos = ['messageText', 'tableMetadata', 'codeMetadata', 'imageMetadata', 'gridImageMetadata', 'contentItemsMetadata']
            .filter(k => s[k] != null && s[k] !== '')
          return `${i}: type=${s.messageType} [${campos.join(', ') || 'VACÍO'}]`
        })
        await reply(`🧬 submessages (${resumen.length})\n${resumen.join('\n')}\nunified: ${r.unifiedResponse?.data?.length ?? 0} bytes`)
      }

      await sock.relayMessage(from, content, {})

    } catch (err) {
      await reply(`❌ Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
} satisfies Plugin
        
