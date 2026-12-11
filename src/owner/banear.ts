import { registry, categoryTitle } from '../../core/loader.js'
import { listBans, setBan } from '../../core/database.js'
import type { Ctx, Plugin } from '../../core/types.js'

// .banear / .desbanear / .baneos — desactiva comandos o categorías enteras para todos los usuarios.
// Owners y dueños pueden usarlo y NO les afecta el baneo (siguen pudiendo usar todo). Se guarda en Mongo (baneos).
const PROTEGIDOS = new Set(['banear', 'desbanear', 'baneos'])
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function categorias(): string[] {
  return [...new Set(registry.plugins.map(p => categoryTitle(p.category!)))].filter(c => c !== 'Owner')
}

// "Descargas", "descargas" o "economia" -> título real de la categoría
const categoriaDe = (texto: string) => categorias().find(c => sinTildes(c) === sinTildes(texto)) || null

// ".play" / "play" / "!p" -> todos los nombres del comando (".play", ".mp3"...)
function nombresDe(texto: string): string[] | null {
  const limpio = texto.trim().toLowerCase().replace(/^[.!#]+/, '')
  const plugin = registry.commands.get(limpio)
  return plugin ? [plugin.name!, ...(plugin.aliases || [])].map(n => `.${n.toLowerCase()}`) : null
}

async function run({ command, text, reply, usedPrefix: p }: Ctx) {
  if (command === 'baneos') {
    const { comandos, categorias } = listBans()
    if (!comandos.length && !categorias.length) return reply('✅ No hay nada baneado ahora mismo.')
    return reply([
      '🚫 *BANEADO ACTUALMENTE*',
      '',
      ...(categorias.length ? [`*Categorías::* ${categorias.join(', ')}`] : []),
      ...(comandos.length ? [`*Comandos::* ${comandos.join(', ')}`] : []),
      '',
      '> Los owners y dueños pueden seguir usándolos.'
    ].join('\n'))
  }

  const valor = text.trim()
  if (!valor) return reply(`⚙️ Uso: *${p}${command} <comando o categoría>*\nEjemplo: *${p}${command} Descargas* o *${p}${command} .play*`)

  // Con punto es comando; sin punto se prueba primero como categoría y luego como comando
  const conPunto = /^[.!#]/.test(valor)
  const categoria = conPunto ? null : categoriaDe(valor)
  const nombres = categoria ? null : nombresDe(valor)

  if (!categoria && !nombres) {
    return reply(`⚠️ No encontré ningún comando ni categoría llamada *${valor}*.\n> Si es un comando, escríbelo con el punto: *${p}${command} .play*`)
  }
  if (nombres && nombres.some(n => PROTEGIDOS.has(n.slice(1)))) {
    return reply('⚠️ Los comandos *.banear*, *.desbanear* y *.baneos* no se pueden desactivar.')
  }
  if (nombres && registry.commands.get(nombres[0].slice(1))?.category === 'owner') {
    return reply('⚠️ Los comandos de owners y dueños no necesitan baneo: ellos mismos no se ven afectados.')
  }

  const etiqueta = categoria || nombres!.join(' / ')
  const kind = categoria ? 'categorias' : 'comandos'
  const values = categoria ? [categoria] : nombres!
  const on = command === 'banear'
  await setBan(kind, values, on)
  return reply(on
    ? `🚫 *${etiqueta}* quedó desactivado para todos.\n> Para reactivarlo usa *${p}desbanear ${valor}*.`
    : `✅ *${etiqueta}* quedó reactivado.`)
}

export default [
  { name: 'banear', description: 'Desactiva un comando o una categoría entera para todos', usage: '<comando o categoría>', owner: true, run },
  { name: 'desbanear', description: 'Reactiva un comando o categoría baneada', usage: '<comando o categoría>', owner: true, run },
  { name: 'baneos', description: 'Lista lo que está baneado', owner: true, run }
] satisfies Plugin[]
