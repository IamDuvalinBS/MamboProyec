import type { Plugin } from '../../core/types.js'
import { enviarRespuestaRica } from './codigo.js'

const prueba3 = {
  name: 'prueba3',
  aliases: ['pruebas3'],
  description: 'Prueba de colores',
  owner: true,
  async run({ sock, from, reply }) {
    const ok = await enviarRespuestaRica(sock, from, [{
      messageType: 5,
      codeMetadata: { codeLanguage: 'javascript', codeBlocks: [
        { highlightType: 1, codeContent: 'Tipo 1\n' },
        { highlightType: 2, codeContent: 'Tipo 2\n' },
        { highlightType: 3, codeContent: 'Tipo 3\n' },
        { highlightType: 4, codeContent: 'Tipo 4\n' },
        { highlightType: 5, codeContent: 'Tipo 5' }
      ] }
    }])

    if (!ok) await reply('❌ No se pudo enviar, revisa la consola.')
  }
} satisfies Plugin

export default prueba3
