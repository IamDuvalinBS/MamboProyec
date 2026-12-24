import type { Plugin } from '../../core/types.js'
import { enviarRespuestaRica } from './codigo.js'

const prueba4 = {
  name: 'prueba4',
  description: 'Probar formatos ricos',
  owner: true,
  async run({ sock, from, text, reply }) {
    const texto = String(text || [
      'A: %%hola mundo%%',
      'B: %%%%hola mundo%%%%',
      'C: ||hola mundo||',
      'D: ||||hola mundo||||',
      'E: ==hola mundo=='
    ].join('\n\n'))

    const ok = await enviarRespuestaRica(sock, from, [{ messageType: 2, messageText: texto }])
    if (!ok) await reply('❌ No se pudo enviar, revisa la consola.')
  }
} satisfies Plugin

export default prueba4
