import type { Plugin } from '../../core/types.js'
import { enviarRespuestaRica } from './codigo.js'

const prueba4 = {
  name: 'prueba4',
  description: 'Probar formatos ricos',
  owner: true,
  async run({ sock, from, reply }) {
    const texto = [
      '# Título grande',
      '## Título mediano',
      '==amarillo==',
      '**negrita** y ~~tachado~~',
      '> Esto es una cita',
      '---',
      '- Puntito\n- Otro puntito',
      '1. Uno\n2. Dos',
      '[tócame](https://www.google.com)'
    ].join('\n\n')

    const ok = await enviarRespuestaRica(sock, from, [{ messageType: 2, messageText: texto }])
    if (!ok) await reply('❌ No se pudo enviar, revisa la consola.')
  }
} satisfies Plugin

export default prueba4
