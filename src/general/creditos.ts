import type { Plugin } from '../../core/types.js'
export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config }) {
  await reply(
      `✿ *CRÉDITOS — ${config.botNameLog}*\n` +
      `_Versión ${config.version}_\n\n` +
      `Hecho con ❤️ en TypeScript + Baileys`
    )
  }
} satisfies Plugin
