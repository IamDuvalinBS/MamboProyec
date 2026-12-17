// Comandos del gacha de Supercell (Brawl Stars, Clash Royale, Clash of Clans, Hay Day, Boom Beach, Squad Busters...).
// Toda la lógica vive en core/GachaSupercell.ts y core/GachaBase.ts.
import { getTarget } from '../../core/utils.js'
import { gachaListo, mostrarColeccion, hacerRoll, ejecutarClaim, COOLDOWN_TIRADA_MS, mostrarTienda, comprarRegalo, darRegalo } from '../../core/GachaBase.js'
import { mostrarTop, buscarPj, usarTicket, ginfo, darTicket } from '../../core/GachaExtra.js'
import { supercellAleatorio, resolverJuego, listaDeJuegos, actualizarSupercell, resumenFuentes, TODOS_LOS_JUEGOS } from '../../core/GachaSupercell.js'
import type { Ctx, Plugin } from '../../core/types.js'

const category = 'supercell'
const CAT = 'supercell'

async function tirar(ctx: Ctx) {
  const { args, reply, sender, from, usedPrefix: p, isOwner } = ctx
  const sub = (args[0] || '').toLowerCase()

  if (sub === 'juegos') {
    await gachaListo()
    const lista = await listaDeJuegos()
    return reply({
      text: [
        '⧼🌟⧽ ```##``` *JUEGOS DE SUPERCELL*',
        '',
        lista.length ? lista.map(j => `${j.emoji} ${j.juego}`).join('\n') : '> Ningún juego responde por ahora.',
        '',
        `> Usa *${p}supercell <juego>* para limitar la tirada, por ejemplo *${p}supercell brawl*.`
      ].join('\n')
    })
  }

  if (sub === 'actualizar' || sub === 'fuentes' || sub === 'estado') {
    if (!isOwner) return reply({ text: '❌ Ese subcomando es solo para owners.' })
    await gachaListo()
    if (sub === 'actualizar') {
      const informe = await actualizarSupercell()
      return reply({ text: ['⧼🔄⧽ ```##``` *SUPERCELL ACTUALIZADO*', '', ...informe.map(i => `${i.ok ? '✅' : '⚠️'} *${i.juego}* ›› ${i.detalle}`)].join('\n') })
    }
    return reply({ text: ['⧼🛰️⧽ ```##``` *FUENTES SUPERCELL*', '', ...resumenFuentes().map(f => `${f.activa ? '✅' : '⚠️'} ${f.emoji} *${f.juego}* (${f.guardados} guardados) ›› ${f.detalle}`), '', `> Usa *${p}supercell actualizar* para volver a leerlas.`].join('\n') })
  }

  let filtro: ReturnType<typeof resolverJuego> = null
  if (sub) {
    filtro = resolverJuego(sub)
    if (!filtro) return reply({ text: `❌ No conozco el juego *${sub}*. Opciones: ${TODOS_LOS_JUEGOS.map(j => j.id).join(', ')}. Mira cuáles responden con *${p}supercell juegos*.` })
  }

  await gachaListo()
  await hacerRoll({
    categoria: CAT,
    obtener: () => supercellAleatorio({ filtro }),
    reply, sender, from, p,
    cooldownMs: COOLDOWN_TIRADA_MS,
    textoVacio: filtro ? `❌ *${filtro.juego}* no está respondiendo ahora mismo. Prueba con otro juego o con *${p}supercell*.` : '❌ Ninguna fuente de Supercell responde por ahora. Intenta de nuevo en unos minutos.'
  })
}

export default [
  { name: 'supercell', aliases: ['sc', 'brawl', 'clash'], category, description: 'Saca un personaje al azar del mundo Supercell para reclutar con .reclutar', usage: '[juego|juegos|actualizar|fuentes]', run: tirar },
  { name: 'reclutar', aliases: ['recluta'], category, description: 'Recluta el personaje de Supercell generado con .supercell', run: ctx => ejecutarClaim(ctx, CAT) },
  {
    name: 'missupercell', aliases: ['missuper'], category, description: 'Muestra tus personajes de Supercell', usage: '[página] [@usuario]',
    async run({ sock, from, msg, sender, args, reply, usedPrefix: p }) {
      await gachaListo()
      await mostrarColeccion({ sock, from, msg, categoria: CAT, sender, dueno: getTarget(msg, args), pagina: parseInt(args[0], 10) || 1, reply, p, titulo: 'Tus personajes Supercell' })
    }
  },
  { name: 'supertop', aliases: ['supercelltop'], category, description: 'Ranking global de quién tiene más personajes de Supercell', run: ctx => mostrarTop(ctx, CAT) },
  { name: 'buscarsuper', aliases: ['buscarsupercell'], category, description: 'Busca un personaje de Supercell por nombre y dice quién lo tiene', usage: '<nombre>', run: ctx => buscarPj(ctx, CAT) },
  { name: 'infosuper', category, description: 'Cooldown de .supercell, tickets y total de personajes', usage: '[@usuario]', run: ctx => ginfo(ctx, CAT) },
  { name: 'ticketsc', aliases: ['ticketsupercell'], category, description: 'Usa un ticket para obtener un personaje de Supercell libre por su ID', usage: '<ID>', run: ctx => usarTicket(ctx, CAT) },
  { name: 'darticketsc', category, owner: true, description: 'Da tickets de Supercell a un usuario', usage: '<cantidad> @usuario', run: ctx => darTicket(ctx, CAT) },
  { name: 'supertienda', aliases: ['supershop'], category, description: 'Tienda de cofres para subir de nivel a tus personajes de Supercell', run: ctx => mostrarTienda(ctx, CAT) },
  { name: 'supercomprar', category, description: 'Compra cofres de Supercell por su número', usage: '<número> [cantidad]', run: ctx => comprarRegalo(ctx, CAT) },
  { name: 'supermejorar', category, description: 'Usa un cofre para subir de nivel a un personaje de Supercell', usage: '<número> [ID] [cantidad]', run: ctx => darRegalo(ctx, CAT) }
] satisfies Plugin[]
