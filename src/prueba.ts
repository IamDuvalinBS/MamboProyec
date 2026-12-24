import type { Plugin } from '../../core/types.js'
import { enviarRespuestaRica } from './codigo.js'

const prueba3 = {
  name: 'prueba3',
  aliases: ['pruebas3'],
  description: 'Título amarillo',
  owner: true,
  async run({ sock, from, text, reply }) {
    // Cada línea va entre == para que salga resaltada
    const texto = String(text || 'Hola mundo')
      .split('\n')
      .map(l => (l.trim() ? `==${l.trim()}==` : ''))
      .join('\n')

    const ok = await enviarRespuestaRica(sock, from, [{ messageType: 2, messageText: texto }])
    if (!ok) await reply('❌ No se pudo enviar el texto resaltado, revisa la consola.')
  }
} satisfies Plugin

export default prueba3
