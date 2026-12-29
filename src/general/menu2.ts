import crypto from 'node:crypto'
import menu from './menu.js'
import { enviarRespuestaRica } from '../owner/codigo.js'
import { prepareWAMessageMedia } from '../../core/baileys.js'
import { errMsg } from '../../core/logger.js'
import type { Ctx, Plugin } from '../../core/types.js'

// PRUEBA: el mismo .menu, con las secciones avanzadas resaltadas en mensaje rico. .menu2 <1-4>
const JID_BOT = '867051314767696@bot'
const BIZ_NODE = {
  tag: 'biz', attrs: {},
  content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
}
const AVANZADAS: [icono: string, nombre: string][] = [['🎣', 'Pesca'], ['🍼', 'Niñero'], ['🧱', 'Superalbañil'], ['🗺️', 'Explorar']]

/** Corre el .menu real sin enviar nada y se queda con su texto, foto y botones. */
async function capturar(ctx: Ctx, text: string): Promise<{ texto: string; interactivo: any }> {
  let interactivo: any = null
  let texto = ''
  const falso: any = {
    user: ctx.sock.user,
    waUploadToServer: ctx.sock.waUploadToServer,
    relayMessage: async (_: string, m: any) => { interactivo = m.viewOnceMessage?.message?.interactiveMessage },
    sendMessage: async (_: string, c: any) => { if (c.text) texto = c.text }
  }
  await menu.run({ ...ctx, sock: falso, text })
  return { texto: interactivo?.body?.text || texto, interactivo }
}

function resaltar(completo: string, pesca: string): string {
  // Pesca viene dentro de ECONOMY: se saca de ahí y se pone como sección propia antes de Niñero
  let texto = completo
  for (const comando of pesca.match(/^✿ .*\n> .*$/gm) || []) texto = texto.replace(`${comando}\n`, '')
  texto = texto.replace(/^╔.*\n> ⧼🍼⧽/m, m => `${pesca}\n\n${m}`)
  for (const [icono, nombre] of AVANZADAS) {
    texto = texto.replace(new RegExp(`^╔.*\\n(?=> ⧼${icono}⧽)`, 'm'), `╔≈≈≈ **==${nombre}==** ≈≈≈⧽⧽\n`)
  }
  return texto
}

const aMarkdown = (texto: string) =>
  texto
    // comandos entre ``
    .replace(/^✿ \*(.+)\*$/gm, (_, linea: string) => `✿ ${linea.replace(/(^| )(\.[^\s`]+)/g, '$1`$2`')}`)
    // negrita de WhatsApp (*x*) a Markdown (**x**)
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '**$1**')
    .split('\n').filter(l => l.trim()).join('\n\n')

export default {
  name: 'menu2',
  description: 'Prueba del menú rico con foto y botones',
  usage: '<1-4>',
  owner: true,
  async run(ctx) {
    const { sock, from, args, reply, usedPrefix } = ctx
    const modo = Number(args[0])
    if (![1, 2, 3, 4].includes(modo)) return reply(`Prueba una por una: \`${usedPrefix}menu2 1\`, \`2\`, \`3\` y \`4\`.`)
    try {
      const completo = await capturar(ctx, '')
      const pesca = await capturar(ctx, 'pesca')
      const botones = completo.interactivo?.nativeFlowMessage
      if (!botones) return reply('❌ No pude tomar los botones del menú.')
      const texto = aMarkdown(resaltar(completo.texto, pesca.texto))
      const header = completo.interactivo.header
      const image = header?.productMessage?.product?.productImage || header?.imageMessage

      const contextInfo = { isForwarded: true, forwardingScore: 1, forwardedAiBotMessageInfo: { botJid: JID_BOT }, forwardOrigin: 4 }
      const interactivo = (body: string) => ({ header, body: { text: body }, nativeFlowMessage: botones, contextInfo })
      const messageContextInfo = {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        messageSecret: crypto.randomBytes(32),
        botMetadata: { botResponseId: crypto.randomUUID() }
      }

      // Para los modos 3 y 4 la foto va como bloque del mensaje rico (igual que en .richtest)
      const submessages: any[] = []
      if (modo >= 3 && image) {
        const { getFotoBot } = await import('../../core/foto.js')
        const fs = await import('node:fs')
        const foto = getFotoBot() || fs.readFileSync(new URL('../../assets/menu.jpg', import.meta.url))
        const m: any = await prepareWAMessageMedia({ image: foto }, { upload: sock.waUploadToServer, jid: '@newsletter' })
        const url = m.imageMessage.url || `https://mmg.whatsapp.net${m.imageMessage.directPath}`
        submessages.push({ messageType: 3, imageMetadata: { imageUrl: { imagePreviewUrl: url, imageHighResUrl: url, sourceUrl: url }, imageText: '', alignment: 0 } })
      }
      submessages.push({ messageType: 2, messageText: texto })

      if (modo === 4) {
        if (!(await enviarRespuestaRica(sock, from, submessages))) return reply('❌ Falló el mensaje rico.')
        await sock.relayMessage(from, { messageContextInfo, interactiveMessage: { body: { text: '⬇️ Opciones' }, nativeFlowMessage: botones } }, { additionalNodes: [BIZ_NODE] })
        return
      }

      const contenido: Record<string, any> =
        modo === 1 ? { messageContextInfo, botForwardedMessage: { message: { interactiveMessage: interactivo(texto) } } }
        : modo === 2 ? { messageContextInfo, interactiveMessage: interactivo(texto) }
        : { messageContextInfo, interactiveMessage: interactivo(' '), botForwardedMessage: { message: { richResponseMessage: { messageType: 1, contextInfo, submessages } } } }
      await sock.relayMessage(from, contenido, { additionalNodes: [BIZ_NODE] })
    } catch (err) {
      await reply(`❌ Prueba ${modo}: ${errMsg(err)}`)
    }
  }
} satisfies Plugin
