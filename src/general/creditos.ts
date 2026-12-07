import type { Plugin } from '../../core/types.js'
import nodeHtmlToImage from 'node-html-to-image'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort
    const html = `<html><body style="margin:0;width:720px;height:900px;
display:flex;flex-direction:column;align-items:center;justify-content:center;
background:#111;color:#fff;font-family:sans-serif;text-align:center">
<h1 style="font-size:64px;margin:0 0 12px">Créditos</h1>
<hr style="width:80px;border:1px solid #555">
<p style="color:#bbb;font-size:22px;margin-top:24px">
Creador: tu nombre<br>Versión ${config.version}<br>Librería: Baileys</p>
</body></html>`

    try {
      const image = await nodeHtmlToImage({
        html,
        puppeteerArgs: { args: ['--no-sandbox'] }
      })

      await sock.sendMessage(
        from,
        { image, caption: `✿ *CRÉDITOS — ${nombre}*` },
        { quoted: msg }
      )
    } catch {
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    }
  }
} satisfies Plugin
