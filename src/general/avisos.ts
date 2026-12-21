import type { Plugin } from '../../core/types.js'
import avisosEvento from '../owner/avisosevento.js'

// .avisos (público) · abre la misma página que .avisosevento, con los avisos publicados con .addaviso.
// Los avisos viven en ../owner/avisosevento.ts; aquí solo se reutiliza el comando.
export default {
  name: 'avisos',
  aliases: ['updates', 'novedades'],
  description: 'Ver los avisos y novedades del bot',
  run: avisosEvento.run
} satisfies Plugin
