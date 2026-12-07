import type { Plugin } from '../../core/types.js'
import { AIRich } from '@fer2809fl/baileys/lib/Modded/message_builder.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg, args }) {
    const nombre = config.botNameLong || config.botNameShort
    const nivel = Number(args?.[0] ?? 1)

    try {
      const rich = new AIRich(sock).addText(`# ✿ ${nombre}\n\n**Versión:** ${config.version}`)

      if (nivel >= 2) rich.addTable([['Área', 'Responsable'], ['Bot', 'tu nombre']])
      if (nivel >= 3) rich.addSuggest(['.menu', '.ping'])

      await rich.send(from, { forwarded: false, quoted: msg })
      console.log(`credits: nivel ${nivel} enviado`)
    } catch (e) {
      console.error(`credits: falló en nivel ${nivel}`, e)
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    }
  }
} satisfies Plugin
