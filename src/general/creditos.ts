import type { Plugin } from '../../core/types.js'
export default {
  name: 'ping',
  aliases: ['p'],
  description: 'Ver la latencia del bot',
  async run({ sock, from, msg }) {
    const start = Date.now()
    const sent = await sock.sendMessage(from, { text: '📡 *Detectando latencia del bot...*' }, { quoted: msg })
    const ms = Date.now() - start
    await sock.sendMessage(from, { text: `✿ \`\`\`##\`\`\` *¡PONG!*\n> Latencia *${ms} ms*`, edit: sent.key })join('\n\n')
  }
  await reply(
      `✿ *CRÉDITOS — ${config.botNameLong}*\n` +
      `_Versión ${config.version}_\n\n` +
      `${lineas}\n\n` +
      `${links}\n\n` +
      `Hecho con ❤️ en TypeScript + Baileys`
    )
} satisfies Plugin
