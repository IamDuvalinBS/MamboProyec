import type { Plugin } from '../../core/types.js'

export default {
  name: 'richtest',
  aliases: ['rich'],
  description: 'Prueba de rich markdown',
  owner: true,
  async run({ sock, from, msg, reply }) {
    try {
      await sock.sendMessage(from, {
        richResponse: [
          { text: '# 🧪 Prueba Rich Markdown\n**Negrita**, *cursiva*, ~~tachado~~ y `código`\n\n## Lista\n- Economía\n- Casino\n- Descargas\n\n> Esto es una cita\n\n[Un enlace](https://github.com)' },
          { code: "const saludo = (nombre) => `Hola ${nombre}`\nconsole.log(saludo('Mambo'))", language: 'javascript' },
          { table: [['Comando', 'Función'], ['.ping', 'Latencia'], ['.mambo', 'Prender/apagar']] }
        ]
      }, { quoted: msg })
    } catch (err) {
      await reply(`❌ No se pudo enviar el rich: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
} satisfies Plugin
