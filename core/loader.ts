// Carga todos los comandos de /src. La carpeta donde está el archivo = categoría.
// Un comando es un archivo que exporta { name, aliases, description, run } (ver README), o un arreglo de ellos.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROOT, CATEGORY_TITLES, config } from './config.js'
import { log, errMsg } from './logger.js'
import type { Plugin } from './types.js'

const SRC = path.join(ROOT, 'src')

export const registry = {
  commands: new Map<string, Plugin>(), // nombre/alias -> plugin
  plugins: [] as Plugin[], // plugins únicos con comando
  befores: [] as Plugin[], // plugins con before() (se ejecutan en cada mensaje)
  starters: [] as Plugin[], // plugins con start() (al conectar)
  hooks: [] as Plugin[], // plugins con hooks.beforeCommand/afterCommand
  version: 0 // sube en cada recarga (para cachés, ej. el menú)
}

export const categoryTitle = (cat: string) => CATEGORY_TITLES[cat] || cat[0].toUpperCase() + cat.slice(1)

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) yield full
  }
}

export async function loadPlugins() {
  const commands = new Map<string, Plugin>()
  const plugins: Plugin[] = []
  const befores: Plugin[] = []
  const starters: Plugin[] = []
  const hooks: Plugin[] = []
  // Con HOT_RELOAD se importa con sello para saltarse la caché. Sin él se importa normal: los comandos que
  // comparten código (ej. fiado.ts) tienen que ser UNA sola instancia, si no cada uno tendría su propio estado.
  const stamp = config.hotReload ? `?v=${Date.now()}` : ''

  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file)
    try {
      const { default: exported } = (await import(`${pathToFileURL(file).href}${stamp}`)) as { default?: Plugin | Plugin[] }
      if (!exported) continue
      // Un archivo puede exportar un comando o un arreglo de comandos (ej. src/economia/fiados.ts).
      for (const plugin of Array.isArray(exported) ? exported : [exported]) {
        plugin.category ??= path.basename(path.dirname(file))
        if (typeof plugin.before === 'function') befores.push(plugin)
        if (typeof plugin.start === 'function') starters.push(plugin)
        if (plugin.hooks) hooks.push(plugin)
        if (!plugin.name) continue
        plugins.push(plugin)
        for (const n of [plugin.name, ...(plugin.aliases || [])]) {
          const key = n.toLowerCase()
          if (commands.has(key)) log.warn(`El comando "${key}" está repetido (${rel})`)
          commands.set(key, plugin)
        }
      }
    } catch (err) {
      log.error(`Error cargando ${rel}:`, errMsg(err))
    }
  }

  registry.commands = commands
  registry.plugins = plugins
  registry.befores = befores
  registry.starters = starters
  registry.hooks = hooks
  registry.version++
  log.ok(`${plugins.length} comandos cargados`)
}

export function watchPlugins() {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    fs.watch(SRC, { recursive: true }, () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(loadPlugins, 500)
    })
    log.info('Recarga en caliente activada')
  } catch {
    log.warn('Tu Node no soporta fs.watch recursivo; reinicia para ver cambios')
  }
}
