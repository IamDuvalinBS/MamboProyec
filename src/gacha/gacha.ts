// Comandos del gacha de waifus. Toda la lógica vive en core/GachaBase.ts
import { getTarget } from '../../core/utils.js'
import { gachaListo, mostrarColeccion, hacerRoll, ejecutarClaim, personajeAleatorio, COOLDOWN_TIRADA_MS, mostrarTienda, comprarRegalo, darRegalo } from '../../core/GachaBase.js'
import { mostrarTop, buscarPj, cimage, ginfo, usarTicket, darTicket, regalar, regalarTodo, confirmarRegalo } from '../../core/GachaExtra.js'
import type { Plugin } from '../../core/types.js'

// category fija: el cargador usaría el nombre de la carpeta ("src")
const category = 'waifu'

export default [
  {
    name: 'rw', aliases: ['rollwaifu'], category, description: 'Genera una waifu al azar para reclamar con .c',
    async run({ from, sender, reply, usedPrefix: p }) {
      await gachaListo()
      await hacerRoll({
        categoria: 'waifu',
        obtener: () => personajeAleatorio('waifu', { soloLibres: true }),
        reply, sender, from, p,
        cooldownMs: COOLDOWN_TIRADA_MS,
        textoVacio: `❌ Todavía no hay waifus en la base. Un owner tiene que usar *${p}yanderandom* para cargar algunas.`
      })
    }
  },
  { name: 'c', aliases: ['claim', 'reclamar'], category, description: 'Reclama la waifu generada con .rw', run: ctx => ejecutarClaim(ctx, 'waifu') },
  {
    name: 'harem', aliases: ['miswaifus'], category, description: 'Muestra tu colección de waifus', usage: '[página] [@usuario]',
    async run({ sock, from, msg, sender, args, reply, usedPrefix: p }) {
      await gachaListo()
      await mostrarColeccion({ sock, from, msg, categoria: 'waifu', sender, dueno: getTarget(msg, args), pagina: parseInt(args[0], 10) || 1, reply, p, titulo: 'Tu harem' })
    }
  },
  { name: 'waifushop', aliases: ['waifutienda'], category, description: 'Muestra la tienda de regalos para tus waifus con sus precios', run: ctx => mostrarTienda(ctx, 'waifu') },
  { name: 'waifucomprar', aliases: ['comprarregalo'], category, description: 'Compra regalos para tus waifus por su número', usage: '<número> [cantidad]', run: ctx => comprarRegalo(ctx, 'waifu') },
  { name: 'waifudar', aliases: ['darregalo'], category, description: 'Da un regalo a una waifu para subirla de nivel', usage: '<número> [ID] [cantidad]', run: ctx => darRegalo(ctx, 'waifu') },
  { name: 'waifutop', aliases: ['rwtop', 'harentop'], category, description: 'Ranking global de quién tiene más waifus', run: mostrarTop },
  { name: 'buscarpj', aliases: ['buscarpersonaje', 'pj'], category, description: 'Busca una waifu por nombre y dice quién la tiene', usage: '<nombre>', run: buscarPj },
  { name: 'cimage', aliases: ['cimg', 'fotowaifu'], category, description: 'Muestra una foto de una waifu por su nombre', usage: '<nombre> [foto]', run: cimage },
  { name: 'ginfo', aliases: ['rwinfo', 'gachacd'], category, description: 'Cooldown de .rw, tickets y total de waifus', usage: '[@usuario]', run: ginfo },
  { name: 'ticket', aliases: ['ticketwaifu'], category, description: 'Usa un ticket para obtener una waifu libre por su ID', usage: '<ID>', run: usarTicket },
  { name: 'darticket', aliases: ['dartickets'], category: 'owner', owner: true, description: 'Da tickets de waifu a un usuario (solo owners)', usage: '<cantidad> @usuario', run: darTicket },
  { name: 'regalar', aliases: ['gift'], category, description: 'Regala una de tus waifus a otro usuario', usage: '<ID> @usuario', run: regalar },
  { name: 'regalartodo', aliases: ['regalarharem'], category, description: 'Regala toda tu colección de waifus (pide confirmación)', usage: '@usuario', run: regalarTodo },
  { name: 'confirmarregalo', category, hidden: true, description: 'Confirma el regalo de .regalartodo', run: confirmarRegalo }
] satisfies Plugin[]
