// GachaFuentes: todo lo que puede salir en .rw (anime, Supercell, Pokémon, Minecraft, Snake, COD),
// en una sola bolsa: cada personaje tiene la misma probabilidad de salir.
// Variables: GACHA_MINECRAFT_WIKI (por defecto https://minecraft.wiki)
import { log, errMsg } from './logger.js'
import { filasPersonajes, origenDe, personajePorClave, crearPersonajeNuevo, personajeAleatorio, disponible } from './GachaBase.js'
import { supercellAleatorio, totalSupercell } from './GachaSupercell.js'
import { obtenerWaifu } from './Navidad.js'
import { snakeAlAzar, TOTAL_SNAKES } from './GachaSnake.js'

const CATEGORIA = 'waifu'
const UA = 'MamboBot/1.0 (gacha)'
const azar = <T>(lista: T[]): T => lista[Math.floor(Math.random() * lista.length)]

function semilla(texto: string): number {
  let h = 2166136261
  for (const c of texto) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619) >>> 0 }
  return h
}

async function pedirJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) })
  if (!r.ok) throw new Error(`${new URL(url).host} respondió ${r.status}`)
  return r.json()
}

/** Uno que ya esté en la base (para cuando una fuente falla o tarda). */
const guardado = (origen: string) => personajeAleatorio(CATEGORIA, { origen, soloLibres: true })

// ═════════ Pokémon (PokeAPI) ═════════
const ULTIMO_DEX = 1025
const rarezaPorBST = (bst: number) => bst >= 600 ? 'Legendaria' : bst >= 530 ? 'Épica' : bst >= 450 ? 'Rara' : bst >= 350 ? 'Poco común' : 'Común'

async function pokemon() {
  const id = Math.floor(Math.random() * ULTIMO_DEX) + 1
  const ya = personajePorClave(CATEGORIA, `pokemon:${id}`)
  if (ya) return ya
  const data = await pedirJson(`https://pokeapi.co/api/v2/pokemon/${id}`)
  const st = Object.fromEntries(data.stats.map((s: any) => [s.stat.name, s.base_stat])) as Record<string, number>
  const bst = Object.values(st).reduce((a, b) => a + b, 0)
  return crearPersonajeNuevo({
    categoria: CATEGORIA, clave: `pokemon:${id}`,
    nombre: String(data.name).replace(/-/g, ' ').replace(/\b\p{L}/gu, (c: string) => c.toUpperCase()),
    serie: 'Pokémon', rareza: rarezaPorBST(bst), valor: bst * 20,
    img: data.sprites?.other?.['official-artwork']?.front_default || data.sprites?.front_default
      || `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`,
    stats: { hp: st.hp, atk: st.attack, def: st.defense, spe: st.speed, tipos: data.types.map((t: any) => t.type.name) },
    meta: { origen: 'pokemon' }
  })
}

// ═════════ Minecraft: skins, mobs y variantes ═════════
const WIKI_MC = (process.env.GACHA_MINECRAFT_WIKI || 'https://minecraft.wiki').replace(/\/+$/, '')

const RAREZAS = [
  { nombre: 'Común', peso: 45, valor: 2000 }, { nombre: 'Poco común', peso: 25, valor: 4000 },
  { nombre: 'Rara', peso: 16, valor: 8000 }, { nombre: 'Épica', peso: 9, valor: 24000 },
  { nombre: 'Mítica', peso: 3, valor: 42000 }, { nombre: 'Legendaria', peso: 2, valor: 82000 }
]
const JEFES = ['Ender Dragon', 'Wither', 'Warden', 'Elder Guardian']

const MOBS = [
  'Creeper', 'Zombie', 'Skeleton', 'Spider', 'Cave Spider', 'Enderman', 'Witch', 'Slime', 'Magma Cube', 'Blaze', 'Ghast',
  'Piglin', 'Piglin Brute', 'Hoglin', 'Zoglin', 'Zombified Piglin', 'Wither Skeleton', 'Stray', 'Husk', 'Drowned', 'Bogged',
  'Phantom', 'Guardian', 'Shulker', 'Silverfish', 'Endermite', 'Vindicator', 'Evoker', 'Pillager', 'Ravager', 'Vex', 'Breeze',
  'Creaking', 'Villager', 'Wandering Trader', 'Iron Golem', 'Snow Golem', 'Allay', 'Bee', 'Bat', 'Squid', 'Glow Squid',
  'Dolphin', 'Turtle', 'Polar Bear', 'Goat', 'Camel', 'Sniffer', 'Armadillo', 'Strider', 'Donkey', 'Mule', 'Skeleton Horse',
  'Cod', 'Salmon', 'Pufferfish', 'Tadpole', 'Ocelot', 'Copper Golem', 'Happy Ghast', ...JEFES
]
const VARIANTES: [base: string, nombres: string[]][] = [
  ['Cow', ['Temperate Cow', 'Warm Cow', 'Cold Cow']],
  ['Pig', ['Temperate Pig', 'Warm Pig', 'Cold Pig']],
  ['Chicken', ['Temperate Chicken', 'Warm Chicken', 'Cold Chicken']],
  ['Wolf', ['Pale Wolf', 'Woods Wolf', 'Ashen Wolf', 'Black Wolf', 'Chestnut Wolf', 'Rusty Wolf', 'Spotted Wolf', 'Striped Wolf', 'Snowy Wolf']],
  ['Cat', ['Tabby Cat', 'Tuxedo Cat', 'Red Cat', 'Siamese Cat', 'British Shorthair Cat', 'Calico Cat', 'Persian Cat', 'Ragdoll Cat', 'White Cat', 'Jellie Cat', 'Black Cat']],
  ['Frog', ['Temperate Frog', 'Warm Frog', 'Cold Frog']],
  ['Axolotl', ['Lucy Axolotl', 'Wild Axolotl', 'Gold Axolotl', 'Cyan Axolotl', 'Blue Axolotl']],
  ['Sheep', ['White Sheep', 'Black Sheep', 'Brown Sheep', 'Pink Sheep', 'Red Sheep', 'Blue Sheep', 'Lime Sheep']],
  ['Rabbit', ['Brown Rabbit', 'White Rabbit', 'Black Rabbit', 'Gold Rabbit', 'Toast']],
  ['Fox', ['Fox', 'Snow Fox']],
  ['Parrot', ['Red Parrot', 'Blue Parrot', 'Green Parrot', 'Cyan Parrot', 'Gray Parrot']],
  ['Llama', ['Creamy Llama', 'White Llama', 'Brown Llama', 'Gray Llama']],
  ['Panda', ['Panda', 'Brown Panda', 'Lazy Panda', 'Playful Panda', 'Weak Panda']],
  ['Mooshroom', ['Red Mooshroom', 'Brown Mooshroom']],
  ['Horse', ['White Horse', 'Chestnut Horse', 'Black Horse', 'Creamy Horse']]
]
const SKINS: [usuario: string, nombre: string][] = [
  ['MHF_Steve', 'Steve'], ['MHF_Alex', 'Alex'], ['Notch', 'Notch'], ['jeb_', 'Jeb'], ['Dinnerbone', 'Dinnerbone'],
  ['Technoblade', 'Technoblade'], ['Dream', 'Dream'], ['TommyInnit', 'TommyInnit'], ['Tubbo', 'Tubbo'], ['Ph1LzA', 'Philza'],
  ['Grian', 'Grian'], ['Mumbo', 'Mumbo Jumbo'], ['GoodTimeWithScar', 'GoodTimesWithScar'], ['CaptainSparklez', 'CaptainSparklez'],
  ['DanTDM', 'DanTDM'], ['Vegetta777', 'Vegetta777'], ['Rubius', 'Rubius'], ['AuronPlay', 'AuronPlay'], ['Quackity', 'Quackity']
]

interface EntradaMc { nombre: string; tipo: 'Skin' | 'Mob' | 'Variante'; base?: string; usuario?: string }
const CATALOGO_MC: EntradaMc[] = [
  ...SKINS.map(([usuario, nombre]) => ({ nombre, usuario, tipo: 'Skin' as const })),
  ...MOBS.map(nombre => ({ nombre, tipo: 'Mob' as const })),
  ...VARIANTES.flatMap(([base, nombres]) => nombres.map(nombre => ({ nombre, base, tipo: 'Variante' as const })))
]

const claveMc = (e: EntradaMc) => `mc:${e.tipo.toLowerCase()}:${(e.usuario || e.nombre).toLowerCase().replace(/[^a-z0-9_]+/g, '-')}`
const sinImagen = new Map<string, number>() // clave -> hasta cuándo no volver a buscarla

/** Render más nuevo de la wiki con ese nombre exacto ("Warm Cow JE2 BE2.png"). */
async function imagenDeWiki(nombre: string): Promise<string | null> {
  const url = `${WIKI_MC}/api.php?action=query&list=allimages&aiprefix=${encodeURIComponent(nombre)}&ailimit=100&aiprop=url&format=json&formatversion=2`
  const data = await pedirJson(url)
  const patron = new RegExp(`^${nombre}(?: JE(\\d+))?(?: BE(\\d+))?\\.png$`, 'i')
  const hallados = (data.query?.allimages || [])
    .map((x: any) => {
      const m = patron.exec(String(x.name).replace(/_/g, ' '))
      return m ? { url: String(x.url), je: Number(m[1] || 0), be: Number(m[2] || 0) } : null
    })
    .filter(Boolean)
    .sort((a: any, b: any) => b.je - a.je || b.be - a.be)
  return hallados[0]?.url || null
}

async function crearMc(e: EntradaMc) {
  const clave = claveMc(e)
  const ya = personajePorClave(CATEGORIA, clave)
  if (ya) return ya
  if ((sinImagen.get(clave) || 0) > Date.now()) return null
  const img = e.usuario ? `https://mc-heads.net/body/${e.usuario}/300` : await imagenDeWiki(e.nombre)
  if (!img) {
    sinImagen.set(clave, Date.now() + 6 * 3_600_000)
    return null
  }
  let x = semilla(`rareza:${clave}`) % RAREZAS.reduce((a, r) => a + r.peso, 0)
  const rareza = JEFES.includes(e.nombre) ? RAREZAS[RAREZAS.length - 1] : RAREZAS.find(r => (x -= r.peso) < 0) || RAREZAS[0]
  return crearPersonajeNuevo({
    categoria: CATEGORIA, clave, nombre: e.nombre, serie: `Minecraft · ${e.tipo}${e.base ? ` de ${e.base}` : ''}`,
    rareza: rareza.nombre, valor: rareza.valor + (semilla(`valor:${clave}`) % 400), img,
    meta: { origen: 'minecraft', tipo: e.tipo }
  })
}

async function minecraft() {
  for (let i = 0; i < 3; i++) {
    const p = await crearMc(azar(CATALOGO_MC))
    if (p) return p
  }
  return crearMc(azar(CATALOGO_MC.filter(e => e.usuario)))
}

/** Busca todas las imágenes de Minecraft y dice cuáles no aparecieron (solo owners). */
export async function actualizarMinecraft() {
  sinImagen.clear()
  let listos = 0
  const faltan: string[] = []
  for (const e of CATALOGO_MC) {
    try {
      if (await crearMc(e)) listos++
      else faltan.push(e.nombre)
    } catch (err) {
      faltan.push(`${e.nombre} (${errMsg(err)})`)
    }
    await new Promise(r => setTimeout(r, 250))
  }
  return { total: CATALOGO_MC.length, listos, faltan }
}

// ═════════ Selector ═════════
const ESPERA_FUENTE_MS = 3000
// total = cuántos personajes tiene cada fuente; así ninguno tiene más suerte que otro
const enBase = (origen: string) => filasPersonajes(CATEGORIA).filter(f => origenDe(f) === origen && disponible(f)).length
const FUENTES: [origen: string, total: () => number, obtener: () => Promise<any> | any][] = [
  ['anime', () => enBase('anime'), obtenerWaifu],
  ['supercell', totalSupercell, () => supercellAleatorio()],
  ['pokemon', () => ULTIMO_DEX, pokemon],
  ['minecraft', () => CATALOGO_MC.length, minecraft],
  ['snake', () => TOTAL_SNAKES, () => crearPersonajeNuevo(snakeAlAzar())],
  ['cod', () => enBase('cod'), () => guardado('cod')] // sin fuente automática: solo los que ya estén en la base
]

/** Si la fuente tarda demasiado o falla, se usa uno que ya esté guardado. */
async function intentar([origen, , obtener]: (typeof FUENTES)[number]) {
  let temporizador: ReturnType<typeof setTimeout> | undefined
  const tarde = new Promise(r => { temporizador = setTimeout(r, ESPERA_FUENTE_MS, null) })
  try {
    const p = await Promise.race([Promise.resolve(obtener()), tarde])
    return p && disponible(p as any) ? p as any : guardado(origen)
  } catch (err) {
    log.warn(`[gacha] ${origen}: ${errMsg(err)}`)
    return guardado(origen)
  } finally {
    clearTimeout(temporizador)
  }
}

/** Personaje al azar de todo el gacha. */
export async function cualquierPersonaje() {
  const pendientes = FUENTES.map(fuente => ({ fuente, total: Math.max(1, fuente[1]()) }))
  while (pendientes.length) {
    let x = Math.random() * pendientes.reduce((a, f) => a + f.total, 0)
    const i = Math.max(0, pendientes.findIndex(f => (x -= f.total) < 0))
    const [{ fuente }] = pendientes.splice(i, 1)
    const p = await intentar(fuente)
    if (p) return p
  }
  return personajeAleatorio(CATEGORIA, { soloLibres: true })
}
