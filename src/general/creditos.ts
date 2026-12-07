import type { Plugin } from '../../core/types.js'
import { Button } from '@fer2809fl/baileys/lib/Modded/message_builder.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort

    try {
      const card = new Button(sock)
        .setImage('https://tudominio.com/creditos.jpg') // opcional, URL o buffer
        .setTitle('Créditos')
        .setBody(`✿ ${nombre}\n\nCreador: tu nombre\nVersión: ${config.version}\nLibrería: Baileys`)
        .setFooter(nombre)
        .addReply('Menú', '.menu')
        .addCopy('Copiar repo', 'https://github.com/tu-usuario/tu-bot')
        .addUrl('GitHub', 'https://github.com/tu-usuario/tu-bot')

      await card.send(from, { quoted: msg })
    } catch {
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    }
  }
} satisfies Plugin
