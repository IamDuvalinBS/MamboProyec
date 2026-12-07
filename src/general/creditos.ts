import type { Plugin } from '../../core/types.js'
export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply }) {
  await reply(
      `✿ *CRÉDITOS — ${config.botNameLong}*\n` +
      `_Versión ${config.version}_\n\n` +
      `${lineas}\n\n` +
      `${links}\n\n` +
      `Hecho con ❤️ en TypeScript + Baileys`
    )
  }
} satisfies Plugin
