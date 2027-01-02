// Comandos del gacha (todos juntos en .rw). Lógica: core/GachaBase.ts y core/GachaFuentes.ts
import { getTarget, getContext } from '../../core/utils.js'
import { jidNormalizedUser } from '../../core/baileys.js'
import { gachaListo, mostrarColeccion, hacerRoll, ejecutarClaim, COOLDOWN_TIRADA_MS, mostrarTienda, comprarRegalo, darRegalo, llenarReserva } from '../../core/GachaBase.js'
import { mostrarTop, buscarPj, cimage, ginfo, usarTicket, regalar, regalarTodo, confirmarRegalo } from '../../core/GachaExtra.js'
import { verNavidad } from '../../core/Navidad.js'
import { cualquierPersonaje, actualizarMinecraft } from '../../core/GachaFuentes.js'
import { actualizarSupercell, resumenFuentes } from '../../core/GachaSupercell.js'
import type { Ctx, Plugin } from '../../core/types.js'

// category fija: el cargador usaría el nombre de la carpeta ("src")
const category = 'waifu'

// Si respondes a un mensaje del bot (sin mencionar a nadie) se muestra TU harem, no el del bot.
function duenoHarem(sock: any, msg: any, args: string[]) {
  const dueno = getTarget(msg, args)
  if (!dueno || getContext(msg).mentionedJid?.length) return dueno
  const bot = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j: string) => jidNormalizedUser(j))
  return bot.includes(dueno) ? null : dueno
}

async function tirar(ctx: Ctx) {
  const { args, reply, sender, from, usedPrefix: p, isOwner } = ctx
  const sub = (args[0] || '').toLowerCase()

  if (sub === 'actualizar' || sub === 'fuentes') {
    if (!isOwner) return reply({ text: '❌ Ese subcomando es solo para owners.' })
    await gachaListo()
    if (sub === 'fuentes') {
      return reply({ text: ['*FUENTES SUPERCELL*', '', ...resumenFuentes().map(f => `${f.activa ? '✅' : '⚠️'} ${f.juego} ›› ${f.detalle}`)].join('\n') })
    }
    await reply({ text: '⏳ Actualizando Supercell y Minecraft, puede tardar un par de minutos...' })
    const sc = await actualizarSupercell()
    const mc = await actualizarMinecraft()
    return reply({
      text: [
        '*GACHA ACTUALIZADO*', '',
        ...sc.map(i => `${i.ok ? '✅' : '⚠️'} ${i.juego} ›› ${i.detalle}`),
        `⛏️ Minecraft ›› ${mc.listos}/${mc.total} con imagen`,
        ...(mc.faltan.length ? ['', `Sin imagen: ${mc.faltan.join(', ')}`] : [])
      ].join('\n')
    })
  }

  await gachaListo()
  await hacerRoll({
    categoria: 'waifu',
    obtener: cualquierPersonaje,
    reply, sender, from, p,
    cooldownMs: COOLDOWN_TIRADA_MS,
    textoVacio: '❌ No salió ningún personaje con imagen. Intenta de nuevo en un momento.'
  })
}

export default [
  { name: 'rw', aliases: ['rollwaifu', 'gacha'], category, description: 'Saca un personaje al azar (anime, Pokémon, Supercell, Minecraft y más)', run: tirar,
    // al conectar el bot se dejan personajes listos para que la primera tirada no tarde
    start: () => { gachaListo().then(() => llenarReserva(cualquierPersonaje)).catch(() => {}) }
  },
  { name: 'c', aliases: ['claim', 'reclamar', 'reclutar', 'recluta'], category, description: 'Reclama el personaje generado con .rw', run: ctx => ejecutarClaim(ctx, 'waifu') },
  {
    name: 'harem', aliases: ['miswaifus', 'missupercell', 'missuper'], category, description: 'Muestra tu colección completa', usage: '[página] [@usuario]',
    async run({ sock, from, msg, sender, args, reply, usedPrefix: p }) {
      await gachaListo()
      await mostrarColeccion({ sock, from, msg, categoria: 'waifu', sender, dueno: duenoHarem(sock, msg, args), pagina: Number(args.find(a => /^\d{1,4}$/.test(a))) || 1, reply, p, titulo: 'Tu harem' })
    }
  },
  { name: 'navidad', aliases: ['navideñas', 'rwnavidad'], category, description: 'Sección navideña del .rw', usage: '[página]', run: verNavidad },
  { name: 'waifushop', aliases: ['waifutienda'], category, description: 'Tienda de regalos para subir de nivel a tus personajes', run: ctx => mostrarTienda(ctx, 'waifu') },
  { name: 'waifucomprar', aliases: ['comprarregalo'], category, description: 'Compra regalos por su número', usage: '<número> [cantidad]', run: ctx => comprarRegalo(ctx, 'waifu') },
  { name: 'waifudar', aliases: ['darregalo'], category, description: 'Da un regalo a un personaje para subirlo de nivel', usage: '<número> [ID] [cantidad]', run: ctx => darRegalo(ctx, 'waifu') },
  { name: 'waifutop', aliases: ['rwtop', 'harentop', 'supertop'], category, description: 'Ranking global de quién tiene más personajes', run: mostrarTop },
  { name: 'buscarpj', aliases: ['buscarpersonaje', 'pj', 'buscarsuper'], category, description: 'Busca un personaje por nombre y dice quién lo tiene', usage: '<nombre>', run: buscarPj },
  { name: 'cimage', aliases: ['cimg', 'fotowaifu'], category, description: 'Muestra una foto de un personaje por su nombre', usage: '<nombre> [foto]', run: cimage },
  { name: 'ginfo', aliases: ['rwinfo', 'gachacd'], category, description: 'Cooldown de .rw, tickets y total de personajes', usage: '[@usuario]', run: ginfo },
  { name: 'ticket', aliases: ['ticketwaifu', 'ticketsc'], category, description: 'Usa un ticket para obtener un personaje libre por su ID', usage: '<ID>', run: usarTicket },
  { name: 'regalar', aliases: ['gift'], category, description: 'Regala uno de tus personajes a otro usuario', usage: '<ID> @usuario', run: regalar },
  { name: 'regalartodo', aliases: ['regalarharem'], category, description: 'Regala toda tu colección (pide confirmación)', usage: '@usuario', run: regalarTodo },
  { name: 'confirmarregalo', category, hidden: true, description: 'Confirma el regalo de .regalartodo', run: confirmarRegalo }
] satisfies Plugin[]
