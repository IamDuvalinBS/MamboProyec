import crypto from 'node:crypto'
import type { Plugin } from '../../core/types.js'

const prueba3 = {
  name: 'prueba3',
  aliases: ['pruebas3'],
  description: 'Pruebas sin reenviado',
  owner: true,
  async run({ sock, from, text }) {
    const bot = { forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' } }
    const variantes: Record<string, object> = {
      '1': { ...bot, forwardOrigin: 4 },
      '2': { ...bot, isForwarded: false, forwardingScore: 0, forwardOrigin: 4 },
      '3': bot
    }
    const rich = {
      messageType: 1,
      contextInfo: variantes[String(text).trim()] ?? variantes['1'],
      submessages: [{ messageType: 2, messageText: 'Biografía: ==hola mundo==' }]
    }

    await sock.relayMessage(from, {
      messageContextInfo: {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        botMetadata: { botResponseId: crypto.randomUUID() }
      },
      botForwardedMessage: { message: { richResponseMessage: rich } }
    }, {})
  }
} satisfies Plugin

export default prueba3
