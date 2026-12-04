import type { Plugin } from '../../core/types.js'
export default {
  name: 'ping',
  aliases: ['p'],
  description: 'Ver la latencia del bot',
  async run({ sock, from, msg }) {
    const start = Date.now()
    const sent = await sock.sendMessage(from, { text: '📡 *Detectando latencia del bot...*' }, { quoted: msg })
    const ms = Date.now() - start
    await sock.sendMessage(from, { text: `✿ \`\`\`##\`\`\` *¡PONG!*\n> Latencia *${ms} ms*`, edit: sent.key })
  }
} satisfies Plugin
