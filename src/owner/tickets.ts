import { darTicket } from '../../core/GachaExtra.js'
import type { Plugin } from '../../core/types.js'

export default {
  name: 'darticket',
  aliases: ['dartickets'],
  description: 'Da tickets de waifu a un usuario (solo dueños)',
  usage: '<cantidad> @usuario',
  dueno: true,
  run: darTicket
} satisfies Plugin
