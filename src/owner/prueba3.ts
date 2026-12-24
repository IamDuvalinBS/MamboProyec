import crypto from 'node:crypto'
import type { Plugin } from '../../core/types.js'

const prueba3 = {
  name: 'prueba3',
  aliases: ['pruebas3'],
  description: 'Título amarillo',
  owner: true,
  async run({ sock, from, text }) {
    const texto = `Biografía: ==${String(text || 'hola mundo').trim()}==`

    await sock.relayMessage(from, {
      messageContextInfo: {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        botMetadata: { botResponseId: crypto.randomUUID() }
      },
      botForwardedMessage: {
        message: {
          richResponseMessage: {
            messageType: 1,
            contextInfo: {
              isForwarded: true,
              forwardingScore: 999,
              forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
              forwardOrigin: 4
            },
            submessages: [{ messageType: 2, messageText: texto }]
          }
        }
      }
    }, {})
  }
} satisfies Plugin

export default prueba3
