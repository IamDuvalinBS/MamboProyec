import type { Plugin } from '../../core/types.js'
import { enviarRespuestaRica } from './codigo.js'

const prueba4 = {
  name: 'prueba4',
  description: 'Probar formatos ricos',
  owner: true,
  async run({ sock, from, text, reply }) {
    const nuevos = [
      '### Título chico',
      '*cursiva* y `código chiquito`',
      '```\ncaja de código\n```',
      '| Nombre | Poder |\n| --- | --- |\n| Tú | 100 |\n| Yo | 99 |',
      '$x^2 + y^2 = z^2$',
      '- [ ] Tarea pendiente\n- [x] Tarea hecha',
      'Nota al pie[^1]\n\n[^1]: aquí va la nota',
      'H~2~O y x^2^'
    ]
    const dudosos = [
      '||spoiler|| y |||spoiler|||',
      '%%invisible%%',
      '>!spoiler Reddit!<',
      '<!-- comentario -->',
      '[//]: # (invisible)',
      '[spoiler]uno[/spoiler]',
      '<spoiler>dos</spoiler>',
      ':::spoiler\ntres\n:::',
      '<details><summary>Tócame</summary>escondido</details>',
      '<u>subrayado</u> y <mark>marcado</mark>',
      'H<sub>2</sub>O y x<sup>2</sup>'
    ]

    const texto = (String(text).trim() === '2' ? dudosos : nuevos).join('\n\n')
    const ok = await enviarRespuestaRica(sock, from, [{ messageType: 2, messageText: texto }])
    if (!ok) await reply('❌ No se pudo enviar, revisa la consola.')
  }
} satisfies Plugin

export default prueba4
