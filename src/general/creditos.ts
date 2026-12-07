import type { Plugin } from '../../core/types.js'

export default {
  name: 'credits',
  aliases: ['creditos'],
  description: 'Ver los creditos',
  async run({ reply, config, sock, from, msg }) {
    const nombre = config.botNameLong || config.botNameShort
    const html = `<html><body style="font-family:sans-serif;text-align:center">
<h1>Créditos</h1><p>Creador: tu nombre</p></body></html>`

    const original = sock.sendMessage.bind(sock)
    sock.sendMessage = ((jid: string, content: any, opts?: any) =>
      original(jid, {
        ...content,
        fileName: 'creditos.html',
        mimetype: 'application/octet-stream'
      }, opts)) as typeof sock.sendMessage

    try {
      await sock.sendHtml(from, html, [], msg, {})
    } catch {
      await reply(`✿ *CRÉDITOS — ${nombre}*\n_Versión ${config.version}_`)
    } finally {
      sock.sendMessage = original as typeof sock.sendMessage
    }
  }
} satisfies Plugin
