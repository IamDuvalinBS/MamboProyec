import { randomUUID } from 'node:crypto'
import { proto } from '../../core/baileys.js'
import type { Plugin } from '../../core/types.js'

const TEXTO = [
  '# 🧪 Prueba Rich Markdown',
  '**Negrita**, _cursiva_ y `código`',
  '',
  '- Economía',
  '- Casino',
  '- Descargas',
  '',
  '## Tabla',
  '| Comando | Función |',
  '| --- | --- |',
  '| .ping | Latencia |',
  '| .mambo | Prender/apagar |',
  '',
  '## Código',
  '```javascript',
  "console.log('Hola Mambo')",
  '```'
].join('\n')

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

export default {
  name: 'richtest',
  aliases: ['rich'],
  description: 'Prueba de rich markdown',
  owner: true,
  usage: '[ai]',
  async run({ sock, from, args, reply }) {
    // .richtest    -> formato nativo (se ve en todos los WhatsApp)
    // .richtest ai -> burbuja estilo IA (experimental)
    if (args[0]?.toLowerCase() !== 'ai') return reply(NATIVO)

    const unified = {
      __typename: 'GenAIUnifiedResponse',
      response_id: randomUUID(),
      sections: [{
        __typename: 'GenAIUnifiedResponseSection',
        view_model: {
          __typename: 'GenAISingleLayoutViewModel',
          primitive: { __typename: 'GenAIMarkdownTextUXPrimitive', text: TEXTO, inline_entities: [] }
        }
      }]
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
            submessages: [{ messageType: 2, messageText: TEXTO }],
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
