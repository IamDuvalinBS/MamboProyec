import type { Plugin } from '../../core/types.js'
import { publicarHtml } from '../../core/GachaBase.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort
    const html = `<html><body style="font-family:sans-serif;text-align:center">
<h1>Créditos</h1><p>Creador: ByDuvalincitoMC</p></body></html>`
    const url = publicarHtml(html)

    if (!url) {
      return reply(
        `✿ *CRÉDITOS — ${nombre}*\n` +
        `_Versión ${config.version}_\n\n` +
        `Hecho con ❤️ en TypeScript + Baileys`
      )
    }

    await sock.sendMixedButtons(from, 'Toca el botón para ver los créditos', [
      { name: 'cta_url', params: { display_text: 'Abrir los créditos del bot 🦈', url, merchant_url: url } }
    ], { footer: 'Mambo', quoted: msg })
  }
} satisfies Plugin
