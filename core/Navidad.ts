// Sección navideña del gacha: waifus sacadas de Danbooru (tag merry_christmas).
// Se guardan como waifus normales (se reclaman con .c y salen en .harem), marcadas con meta.navidad.
import { gachaListo, filasPersonajes, personajePorClave, crearPersonajeNuevo, propietarios, personajeAleatorio, encabezado, reclamar } from './GachaBase.js'
import { fmt } from './utils.js'
import type { Ctx } from './types.js'

// ═════════ Suerte ═════════
const PROB_NORMAL = 0.25
const PROB_ESPECIAL = 0.75
const DIAS_ESPECIALES = ['12-24', '12-25', '12-29', '12-30', '12-31']

export const probNavidad = () => {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', month: '2-digit', day: '2-digit' }).format(new Date())
  return DIAS_ESPECIALES.includes(hoy.slice(-5)) ? PROB_ESPECIAL : PROB_NORMAL
}

// ═════════ Danbooru ═════════
// SOLO rating general. Además se descarta todo lo que tenga estas etiquetas.
const PROHIBIDAS = new Set(['loli', 'shota', 'child', 'female_child', 'male_child', 'toddler', 'baby', 'aged_down',
  'nude', 'underwear', 'panties', 'cleavage', 'swimsuit', 'bikini'])

let reserva: any[] = []
let cargando: Promise<void> | null = null

function sirve(x: any) {
  const tags = String(x.tag_string || '').split(' ')
  return x.rating === 'g' && !x.is_deleted && !x.is_banned && x.large_file_url &&
    /\.(jpe?g|png|webp)$/i.test(x.large_file_url) &&
    tags.some(t => /^(\d\+?girls?|multiple_girls)$/.test(t)) && !tags.some(t => PROHIBIDAS.has(t))
}

async function pedirPagina(pagina: number): Promise<any[]> {
  const url = `https://danbooru.donmai.us/posts.json?tags=merry_christmas+rating%3Ag&limit=200&page=${pagina}`
  const r = await fetch(url, { headers: { 'User-Agent': 'MamboBot/1.0' }, signal: AbortSignal.timeout(12_000) })
  if (!r.ok) throw new Error(`Danbooru respondió ${r.status}`)
  return r.json() as Promise<any[]>
}

function recargar() {
  cargando ||= (async () => {
    // A veces la página 1 (lo recién publicado), a veces una antigua
    const pagina = Math.random() < 0.3 ? 1 : 1 + Math.floor(Math.random() * 50)
    const posts = (await pedirPagina(pagina)).filter(sirve)
    reserva = posts.sort(() => Math.random() - 0.5)
  })().finally(() => { cargando = null })
  return cargando
}

const bonito = (tag: string) => tag.replace(/_\([^)]*\)/g, '').split('_').filter(Boolean)
  .map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

function rarezaDe(score: number): [string, number] {
  if (score >= 200) return ['Legendaria', 12000]
  if (score >= 100) return ['Mítica', 8000]
  if (score >= 50) return ['Épica', 5000]
  if (score >= 20) return ['Súper rara', 3000]
  return ['Rara', 2000]
}

async function nuevaNavidena() {
  for (let i = 0; i < 3 && !reserva.length; i++) await recargar()
  while (reserva.length) {
    const x = reserva.pop()
    const [rareza, valor] = rarezaDe(Number(x.score) || 0)
    const clave = `navidad-${x.id}`
    const p = personajePorClave('waifu', clave) || await crearPersonajeNuevo({
      categoria: 'waifu', clave,
      nombre: `${bonito(String(x.tag_string_character || '').split(' ')[0]) || `Chica Navideña ${x.id}`} 🎄`,
      serie: bonito(String(x.tag_string_copyright || '').split(' ')[0] || 'original') || 'Original',
      genero: 'Femenino', rareza, valor, img: x.large_file_url,
      meta: { navidad: true, post: x.id, artista: x.tag_string_artist || '' }
    })
    if (p && !propietarios(p.id).length) return p
  }
  return null
}

const navidenas = () => filasPersonajes('waifu').filter(p => p.meta?.navidad)

/** Lo que usa .rw: con cierta suerte sale una navideña, si no una waifu normal. */
export async function obtenerWaifu() {
  if (Math.random() < probNavidad()) {
    try {
      const p = await nuevaNavidena()
      if (p) return p
    } catch (err) {
      console.warn('[navidad]', (err as Error).message)
      const libres = navidenas().filter(p => !propietarios(p.id).length)
      if (libres.length) return { ...libres[Math.floor(Math.random() * libres.length)] }
    }
  }
  return personajeAleatorio('waifu', { soloLibres: true, origen: 'anime' })
}

/** Canasta navideña: entrega hasta `n` waifus navideñas libres y devuelve las que sí pudo dar. */
export async function regalarNavidenas(usuario: string, n: number) {
  const dadas: { id: number; nombre: string; serie?: string }[] = []
  for (let i = 0; i < n * 3 && dadas.length < n; i++) {
    let w: any = null
    try {
      w = await nuevaNavidena()
    } catch (err) {
      console.warn('[navidad]', (err as Error).message)
    }
    if (!w) {
      // Danbooru falló o no hay nuevas: una navideña libre que ya esté en la base
      const libres = navidenas().filter(x => !propietarios(x.id).length)
      w = libres[Math.floor(Math.random() * libres.length)]
    }
    if (w && reclamar(usuario, w) === 'ok') dadas.push(w)
  }
  return dadas
}

// ═════════ .navidad ═════════
export async function verNavidad({ reply, args, usedPrefix: p }: Ctx) {
  await gachaListo()
  const lista = [...navidenas()].sort((a, b) => b.valor - a.valor || a.id - b.id)
  const suerte = Math.round(probNavidad() * 100)
  if (!lista.length) return reply({ text: `🎄 Todavía no ha salido ninguna navideña. Tira *${p}rw* (suerte de hoy: ${suerte}%).` })
  const total = Math.ceil(lista.length / 15)
  const pagina = Math.min(total, Math.max(1, parseInt(args[0], 10) || 1))
  const libres = lista.filter(w => !propietarios(w.id).length).length
  return reply({
    text: [
      encabezado('🎄', 'SECCIÓN NAVIDEÑA'),
      '',
      `> Suerte de hoy en *${p}rw* ›› *${suerte}%*`,
      `> ${fmt(lista.length)} navideñas, ${fmt(libres)} libres.`,
      '',
      ...lista.slice((pagina - 1) * 15, pagina * 15).map(w => `• #${w.id} ${w.nombre} ›› ${w.serie} ${propietarios(w.id).length ? '🔒' : '✅'}`),
      '',
      `> Página ${pagina}/${total}. Usa *${p}navidad <página>* o *${p}cimage <nombre>* para ver su foto.`
    ].join('\n')
  })
}
