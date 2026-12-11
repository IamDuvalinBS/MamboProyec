import { recuperarMisionesDiarias } from '../economia/logros.js'
import type { Plugin } from '../../core/types.js'

export default {
  name: 'recuperarmisiones',
  description: 'Cuenta las misiones hechas antes de corregir el registro (solo dueños)',
  dueno: true,
  async run({ reply }) {
    const r = await recuperarMisionesDiarias()
    await reply([
      '📋 *MISIONES RECUPERADAS*',
      '',
      `Cuentas con misiones vigentes:: *${r.revisadas}*`,
      `Cuentas corregidas:: *${r.cuentas}*`,
      `Misiones actualizadas:: *${r.misiones}*`,
      '',
      '> Solo se recuperan cofre, daily, semanal, trivia y trabajos hechos después de que empezaron sus misiones del día.'
    ].join('\n'))
  }
} satisfies Plugin
