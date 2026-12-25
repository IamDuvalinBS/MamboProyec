// Comandos del gacha de waifus. Toda la lógica vive en core/GachaBase.ts
import { getTarget, getContext } from '../../core/utils.js'
import { jidNormalizedUser } from '../../core/baileys.js'
import { gachaListo, mostrarColeccion, hacerRoll, ejecutarClaim, COOLDOWN_TIRADA_MS, mostrarTienda, comprarRegalo, darRegalo } from '../../core/GachaBase.js'
import { mostrarTop, buscarPj, cimage, ginfo, usarTicket, regalar, regalarTodo, confirmarRegalo } from '../../core/GachaExtra.js'
import { obtenerWaifu, verNavidad } from '../../core/Navidad.js'
import type { Plugin } from '../../core/types.js'

// category fija: el cargador usaría el nombre de la carpeta ("src")
const category = 'waifu'

// Si respondes a un mensaje del bot (sin mencionar a nadie) se muestra TU harem, no el del bot.
function duenoHarem(sock: any, msg: any, args: string[]) {
  const dueno = getTarget(msg, args)
  if (!dueno || getContext(msg).mentionedJid?.length) return dueno
  const bot = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j: string) => jidNormalizedUser(j))
  return bot.includes(dueno) ? null : dueno
}

export default [
  {
    name: 'rw', aliases: ['rollwaifu'], category, description: 'Genera una waifu al azar para reclamar con .c',
    async run({ from, sender, reply, usedPrefix: p }) {
      await gachaListo()
      await hacerRoll({
        categoria: 'waifu',
        obtener: obtenerWaifu,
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
      await mostrarColeccion({ sock, from, msg, categoria: 'waifu', sender, dueno: duenoHarem(sock, msg, args), pagina: Number(args.find(a => /^\d{1,4}$/.test(a))) || 1, reply, p, titulo: 'Tu harem' })
    }
  },
  { name: 'navidad', aliases: ['navideñas', 'rwnavidad'], category, description: 'Sección navideña del .rw', usage: '[página]', run: verNavidad },
  { name: 'waifushop', aliases: ['waifutienda'], category, description: 'Muestra la tienda de regalos para tus waifus con sus precios', run: ctx => mostrarTienda(ctx, 'waifu') },
  { name: 'waifucomprar', aliases: ['comprarregalo'], category, description: 'Compra regalos para tus waifus por su número', usage: '<número> [cantidad]', run: ctx => comprarRegalo(ctx, 'waifu') },
  { name: 'waifudar', aliases: ['darregalo'], category, description: 'Da un regalo a una waifu para subirla de nivel', usage: '<número> [ID] [cantidad]', run: ctx => darRegalo(ctx, 'waifu') },
  { name: 'waifutop', aliases: ['rwtop', 'harentop'], category, description: 'Ranking global de quién tiene más waifus', run: mostrarTop },
  { name: 'buscarpj', aliases: ['buscarpersonaje', 'pj'], category, description: 'Busca una waifu por nombre y dice quién la tiene', usage: '<nombre>', run: buscarPj },
  { name: 'cimage', aliases: ['cimg', 'fotowaifu'], category, description: 'Muestra una foto de una waifu por su nombre', usage: '<nombre> [foto]', run: cimage },
  { name: 'ginfo', aliases: ['rwinfo', 'gachacd'], category, description: 'Cooldown de .rw, tickets y total de waifus', usage: '[@usuario]', run: ginfo },
  { name: 'ticket', aliases: ['ticketwaifu'], category, description: 'Usa un ticket para obtener una waifu libre por su ID', usage: '<ID>', run: usarTicket },
  { name: 'regalar', aliases: ['gift'], category, description: 'Regala una de tus waifus a otro usuario', usage: '<ID> @usuario', run: regalar },
  { name: 'regalartodo', aliases: ['regalarharem'], category, description: 'Regala toda tu colección de waifus (pide confirmación)', usage: '@usuario', run: regalarTodo },
  { name: 'confirmarregalo', category, hidden: true, description: 'Confirma el regalo de .regalartodo', run: confirmarRegalo }
] satisfies Plugin[]
