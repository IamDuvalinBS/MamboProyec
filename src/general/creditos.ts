import type { Plugin } from '../../core/types.js'
import { AIRich } from '@fer2809fl/baileys/lib/Modded/message_builder.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort

    try {
      const rich = new AIRich(sock)
        .setTitle(`Créditos — ${nombre}`)
        .addText(`# ✿ ${nombre}\n\n**Creador:** tu nombre\n**Versión:** ${config.version}\n**Librería:** Baileys`)
        .addTable([
          ['Área', 'Responsable'],
          ['Bot', 'tu nombre'],
          ['Soporte', 'tu nombre']
        ])
        .addSuggest(['.menu', '.ping', '.owner'])
        .setFooter(`Versión ${config.version}`)

      await rich.send(from, { forwarded: false, quoted: msg })
    } catch {
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    }
  }
} satisfies Plugin
