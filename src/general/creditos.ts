import type { Plugin } from '../../core/types.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort
    const html = `<html><body style="font-family:sans-serif;text-align:center">
<h1>Créditos</h1><p>Creador: tu nombre</p></body></html>`

    try {
      await sock.sendMessage(
        from,
        {
          document: Buffer.from(html),
          fileName: 'creditos.html',
          mimetype: 'application/octet-stream'
        },
        { quoted: msg }
      )
    } catch {
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    }
  }
} satisfies Plugin
