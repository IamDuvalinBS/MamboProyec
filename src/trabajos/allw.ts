import { card } from '../../core/style.js'
import { money, fmt } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { ensureKarma } from '../economia/daily.js'
import { avisoNivel, ejecutarTrabajo, nombreDe, trabajosRegistrados } from '../economia/oficios.js'

const conSigno = (n: number) => `${n < 0 ? '-' : '+'}${money(Math.abs(n))}`

export default {
  name: 'allw',
  aliases: ['todostrabajos'],
  description: 'Reclamar todos los trabajos disponibles (respeta cada espera)',
  async run({ sender, reply }) {
    await ensureKarma()
    const lineas: string[] = []
    let balance = 0
    let xpTotal = 0
    let nivel: number | null = null
    let realizados = 0

    for (const t of trabajosRegistrados.values()) {
      // conRacha=false: .allw no suma ni rompe la racha de victorias
      const r = await ejecutarTrabajo(sender, t, { conRacha: false })
      if (r.enEspera) continue
      realizados++
      const delta = r.exito ? r.monto : -r.monto
      balance += delta
      xpTotal += r.xp
      if (r.subioNivel) nivel = r.nivel
      const emoji = r.emoji || (r.exito ? t.emoji : t.emojiFallo || '⚠️')
      lineas.push(`${emoji} *${nombreDe(t)}* ›› ${r.exito && r.pago ? r.pago : conSigno(delta)}`)
    }

    if (!realizados) return reply('⏳ Todos los trabajos se encuentran en espera. Intenta nuevamente más tarde.')

    await reply(card({
      emoji: '📋', title: 'RESUMEN DE TRABAJOS',
      story: `Se completaron ${realizados} trabajos disponibles en esta ocasión.`,
      lines: [...lineas, '', `📊 *BALANCE::* ${conSigno(balance)}`, `✨ *EXPERIENCIA::* +${fmt(xpTotal)}`],
      tip: 'Usa *.dep* para guardar tu dinero.'
    }))
    if (nivel) await reply(avisoNivel(nivel))
  }
} satisfies Plugin
