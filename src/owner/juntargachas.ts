// COMANDO DE UN SOLO USO: junta en Mongo todas las categorías del gacha en una sola ("waifu").
// Ningún otro archivo lo importa: después de usarlo puedes borrarlo sin romper nada.
//   .juntargachas            -> solo muestra lo que va a cambiar (no toca nada)
//   .juntargachas confirmar  -> respaldo, junta todo, elimina dragones y personajes sin imagen, y reinicia el bot
import { col } from '../../core/database.js'
import type { Plugin } from '../../core/types.js'

const DESTINO = 'waifu'
// categoría vieja -> [origen en el bot nuevo, prefijo de clave, juego]
const VIEJAS: Record<string, [origen: string, prefijo: string, juego?: string]> = {
  supercell: ['supercell', ''],
  brawler: ['supercell', 'brawl:', 'Brawl Stars'],
  clash: ['supercell', 'cr:', 'Clash Royale'],
  pokemon: ['pokemon', 'pokemon:'],
  snake: ['snake', 'snake:'],
  cod: ['cod', 'cod:'],
  dragon: ['dragon', 'dragon:'] // se mueve y enseguida se elimina (junto con sus tickets/comida ya convertidos)
}
const CATS = Object.keys(VIEJAS)
const ITEMS = new RegExp(`\\|(ticket:(${CATS.join('|')})|pity:(${CATS.join('|')})|(${CATS.join('|')}):comida:\\d+)$`)
const SUFIJO = '_antes_de_juntar'

let ocupado = false

// 'rota' solo si es seguro que no existe (sin URL, 404 o 410). Si el sitio bloquea o no responde, se conserva.
async function revisarUrl(url: string): Promise<'ok' | 'rota' | 'duda'> {
  if (url.startsWith('snake:')) return 'ok'
  if (!/^https?:\/\//i.test(url)) return 'rota'
  try {
    const r = await fetch(url, { headers: { 'User-Agent': /donmai/i.test(url) ? 'MamboBot/1.0' : 'Mozilla/5.0 (compatible; MamboBot/1.0)' }, signal: AbortSignal.timeout(10_000) })
    await r.body?.cancel()
    if (r.status === 404 || r.status === 410) return 'rota'
    return r.ok && !/^text\//i.test(r.headers.get('content-type') || '') ? 'ok' : 'duda'
  } catch {
    return 'duda'
  }
}

async function sinImagen(p: any) {
  const urls = [p.img, ...(p.meta?.alt || []), ...(p.meta?.galeria || [])].filter(Boolean).map(String)
  for (const url of urls) if (await revisarUrl(url) !== 'rota') return false
  return true
}

const esDragon = (p: any) => p.categoria === 'dragon' || p.meta?.origen === 'dragon'

async function eliminar(ids: any[]) {
  for (let i = 0; i < ids.length; i += 500) {
    const lote = ids.slice(i, i + 500)
    for (const [nombre, filtro] of [
      ['gacha_propiedad', { char_id: { $in: lote } }],
      ['gacha_niveles_log', { char_id: { $in: lote } }],
      ['gacha_personajes', { _id: { $in: lote } }]
    ] as const) {
      await respaldar(nombre, filtro)
      await col(nombre).deleteMany(filtro as any)
    }
  }
}

async function limpiar() {
  const todos: any[] = await col('gacha_personajes').find({ categoria: DESTINO }).toArray()
  const dragones = todos.filter(esDragon)
  await eliminar(dragones.map(p => p._id))

  const resto = todos.filter(p => !esDragon(p))
  const rotos: any[] = []
  let siguiente = 0
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (siguiente < resto.length) {
      const p = resto[siguiente++]
      if (await sinImagen(p)) rotos.push(p._id)
    }
  }))
  // si "falla" más de la mitad, lo más probable es que el problema sea la red: no se borra ninguno
  const sospechoso = rotos.length > 20 && rotos.length > resto.length / 2
  if (!sospechoso) await eliminar(rotos)
  return { dragones: dragones.length, rotos: rotos.length, sospechoso, revisados: resto.length }
}

async function respaldar(nombre: string, filtro: any) {
  const docs = await col(nombre).find(filtro).toArray()
  if (!docs.length) return
  // $setOnInsert: si vuelves a correr el comando, no pisa el respaldo original
  await col(nombre + SUFIJO).bulkWrite(docs.map(({ _id, ...resto }) => ({
    updateOne: { filter: { _id }, update: { $setOnInsert: resto }, upsert: true }
  })), { ordered: false })
}

async function juntar() {
  const filtroCat = { categoria: { $in: CATS } }
  const filtroItems = { item: { $regex: /^(ticket:|pity:)|:comida:/ } }
  await respaldar('gacha_personajes', filtroCat)
  await respaldar('gacha_niveles_log', filtroCat)
  await respaldar('gacha_inventario', filtroItems)

  const personajes = col('gacha_personajes')
  let movidos = 0
  for (const p of await personajes.find(filtroCat).toArray()) {
    const [origen, prefijo, juego] = VIEJAS[p.categoria]
    const original = String(p.clave)
    let clave = prefijo && !original.startsWith(prefijo) ? prefijo + original : original
    if (await personajes.findOne({ categoria: DESTINO, clave })) clave = `${clave}#${p._id}`
    const meta: Record<string, any> = { ...(p.meta || {}), origen, categoriaVieja: p.categoria }
    if (juego) meta.juego ??= juego
    await personajes.updateOne({ _id: p._id }, { $set: { categoria: DESTINO, clave, meta } })
    movidos++
  }

  const inventario = col('gacha_inventario')
  let items = 0
  for (const d of await inventario.find(filtroItems).toArray()) {
    const id = String(d._id)
    if (!ITEMS.test(id)) continue
    const item = String(d.item)
    const nuevo = item.startsWith('ticket:') ? `ticket:${DESTINO}`
      : item.startsWith('pity:') ? `pity:${DESTINO}`
      : `${DESTINO}:comida:${item.split(':')[2]}`
    const _id = `${d.usuario}|${nuevo}` as any
    const cantidad = Number(d.cantidad) || 0
    // la garantía (pity) no se suma: se queda la más alta
    const cambio = item.startsWith('pity:') ? { $max: { cantidad } } : { $inc: { cantidad } }
    await inventario.updateOne({ _id }, { ...cambio, $setOnInsert: { usuario: d.usuario, item: nuevo } }, { upsert: true })
    await inventario.deleteOne({ _id: d._id })
    items++
  }

  await col('gacha_niveles_log').updateMany(filtroCat, { $set: { categoria: DESTINO } })
  return { movidos, items }
}

export default {
  name: 'juntargachas',
  description: 'Junta las categorías del gacha en Mongo (un solo uso, solo dueños)',
  usage: '[confirmar]',
  dueno: true,
  async run({ args, reply, usedPrefix: p }) {
    if (ocupado) return reply('⏳ Ya se están juntando los gachas.')
    const grupos = await col('gacha_personajes').aggregate([{ $group: { _id: '$categoria', n: { $sum: 1 } } }]).toArray()
    const resumen = grupos.map(g => `> ${g._id} ›› ${g.n}`).join('\n') || '> (sin personajes)'
    const pendientes = grupos.filter(g => CATS.includes(String(g._id))).reduce((a, g) => a + g.n, 0)

    if ((args[0] || '').toLowerCase() !== 'confirmar') {
      return reply([
        '*JUNTAR GACHAS* (vista previa, todavía no cambié nada)', '',
        resumen, '',
        `Se moverían *${pendientes}* personajes a la categoría *${DESTINO}*.`,
        'Además se *eliminan* los dragones y los personajes sin imagen, también de las colecciones de quien los tenga (queda respaldo).',
        'Antes de confirmar *apaga MaxiProyec* y cualquier otro bot que use la misma base.',
        `Para hacerlo: *${p}juntargachas confirmar*`
      ].join('\n'))
    }

    ocupado = true
    try {
      await reply('⏳ Haciendo respaldo, juntando y revisando imágenes. Puede tardar varios minutos; no tires del gacha.')
      const r = await juntar()
      const l = await limpiar()
      const auto = process.env.MAMBO_SUPERVISADO === '1'
      await reply([
        '✅ *Gachas juntados*', '',
        `> Personajes movidos ›› ${r.movidos}`,
        `> Tickets, comida y garantía movidos ›› ${r.items}`,
        `> Dragones eliminados ›› ${l.dragones}`,
        l.sospechoso
          ? `> ⚠️ ${l.rotos} de ${l.revisados} imágenes fallaron: parece problema de red, no borré ninguno.`
          : `> Sin imagen eliminados ›› ${l.rotos} (de ${l.revisados} revisados)`,
        `> Respaldo ›› colecciones que terminan en ${SUFIJO}`, '',
        auto ? 'Reiniciando el bot para que lea los cambios...' : '*Reinicia el bot ahora* para que lea los cambios.'
      ].join('\n'))
      if (auto) setTimeout(() => process.exit(42), 1500)
    } finally {
      ocupado = false
    }
  }
} satisfies Plugin
