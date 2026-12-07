import type { Plugin } from '../../core/types.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, sock, from, msg }) {
    const html = `<html><body style="font-family:sans-serif;text-align:center">
<h1>Créditos</h1>
</body></html>`

    try {
      await sock.sendHtml(from, html, [], msg, {})
    } catch {
      await reply('Créditos')
    }
  }
} satisfies Plugin
