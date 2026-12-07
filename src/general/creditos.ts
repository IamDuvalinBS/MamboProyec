import type { Plugin } from '../../core/types.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort
    const html = `<html><body style="font-family:sans-serif;text-align:center;background:#1b1b2f;color:#fff;padding:20px">
<h1>✿ Créditos</h1>
<h3>👑 Creador</h3><p>Tu nombre</p>
<h3>🛠️ Programación</h3><p>Tu nombre</p>
<hr>
<p>Hecho con ❤️ en TypeScript + Baileys</p>
</body></html>`

await sock.sendHtml(from, html, [], msg, {})
    try {
      await sock.sendHtml(from, html, [], msg, {})
    } catch {
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    }
  }
} satisfies Plugin
