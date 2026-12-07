import { randomUUID } from 'node:crypto'
import { proto } from '../../core/baileys.js'
import type { Plugin } from '../../core/types.js'

const TEXTO = '# 🧪 Prueba Rich Markdown\n**Negrita**, *cursiva* y `código`\n\n- Economía\n- Casino\n- Descargas'

export default {
  name: 'richtest',
  aliases: ['rich'],
  description: 'Prueba de rich markdown',
  owner: true,
  async run({ sock, from, reply }) {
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
      await reply('✅ Rich enviado. Si no lo ves arriba, WhatsApp no lo mostró.')
    } catch (err) {
      await reply(`❌ Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
} satisfies Plugin
