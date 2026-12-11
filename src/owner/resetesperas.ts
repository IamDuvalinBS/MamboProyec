import { resetCooldowns } from '../../core/database.js'
import { cooldowns as gachaCooldowns } from '../../core/GachaBase.js'
import { getTarget, tag } from '../../core/utils.js'
import { card } from '../../core/style.js'
import { trabajosRegistrados } from '../economia/oficios.js'
import type { Plugin } from '../../core/types.js'

// Esperas de economía que se reinician (las misiones diarias NO se tocan)
const CLAVES_ECONOMIA = ['daily', 'semanal', 'cofre', 'trivia', 'calculo', 'bombardear']

export default {
  name: 'resetesperas',
  aliases: ['resetcd'],
  description: 'Reinicia las esperas de economía y las tiradas de gacha (solo dueños)',
  usage: '[@usuario]',
  dueno: true,
  async run({ msg, args, reply }) {
    let objetivo = getTarget(msg)
    if (!objetivo) {
      const numero = args.map(a => a.replace(/\D/g, '')).find(n => n.length >= 8 && n.length <= 15)
      if (numero) objetivo = `${numero}@s.whatsapp.net`
    }

    const claves = [...new Set([...CLAVES_ECONOMIA, ...trabajosRegistrados.keys()])]
    const cuentas = await resetCooldowns(claves, objetivo)

    // Tiradas de gacha (en memoria): roll:<categoría>:<usuario>
    let tiradas = 0
    for (const clave of [...gachaCooldowns.keys()]) {
      if (!clave.startsWith('roll:')) continue
      if (objetivo && !clave.endsWith(`:${objetivo}`)) continue
      gachaCooldowns.delete(clave)
      tiradas++
    }

    await reply(
      card({
        emoji: '🧹',
        title: 'ESPERAS REINICIADAS!',
        story: objetivo
          ? `Se reiniciaron las esperas de economía y las tiradas de gacha de ${tag(objetivo)}.`
          : 'Se reiniciaron las esperas de economía y las tiradas de gacha de todos los usuarios.',
        lines: [`👥 *CUENTAS AFECTADAS::* ${cuentas}`, `🎲 *TIRADAS GACHA REINICIADAS::* ${tiradas}`],
        tip: 'Los comandos de economía y las tiradas ya pueden utilizarse nuevamente.'
      }),
      objetivo ? { mentions: [objetivo] } : {}
    )
  }
} satisfies Plugin
