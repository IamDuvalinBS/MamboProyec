// .letra: busca la letra de una canción (LRCLIB y, de respaldo, lyrics.ovh).
import { card } from '../../core/style.js'
import { enviarNativeFlow } from '../../core/GachaBase.js'
import { getContext } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin } from '../../core/types.js'

const LRCLIB = 'https://lrclib.net/api'
const LYRICS_OVH = 'https://api.lyrics.ovh/v1'
const ESPERA_MS = 4000
const MAX_MENSAJE = 3800
const ALTERNATIVAS = 3
const esperas = new Map<string, number>()

interface Cancion { titulo: string; artista: string; album: string; letra: string }

const recortar = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t)

async function json(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': 'MamboBot' }, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function buscar(consulta: string): Promise<any[]> {
  const datos = await json(`${LRCLIB}/search?q=${encodeURIComponent(consulta)}`)
  const vistos = new Set<string>()
  return (Array.isArray(datos) ? datos : [])
    .filter(c => c?.id && c.trackName && c.artistName && String(c.plainLyrics || '').trim())
    .filter(c => {
      const clave = `${c.trackName}|${c.artistName}`.toLowerCase()
      if (vistos.has(clave)) return false
      vistos.add(clave)
      return true
    })
    .slice(0, ALTERNATIVAS + 1)
}

async function cancionPorId(id: string): Promise<Cancion> {
  const c = await json(`${LRCLIB}/get/${id}`)
  const letra = String(c?.plainLyrics || '').trim()
  if (!letra) throw new Error('esa canción no tiene letra disponible')
  return { titulo: c.trackName, artista: c.artistName, album: c.albumName || '', letra }
}

// Respaldo si LRCLIB no encuentra nada y el usuario escribió "artista - canción".
async function respaldo(consulta: string): Promise<Cancion | null> {
  const [artista, ...resto] = consulta.split(/\s+[-–—]\s+/)
  if (!resto.length) return null
  const titulo = resto.join(' - ')
  try {
    const d = await json(`${LYRICS_OVH}/${encodeURIComponent(artista)}/${encodeURIComponent(titulo)}`)
    const letra = String(d?.lyrics || '').trim()
    return letra ? { titulo, artista, album: '', letra } : null
  } catch {
    return null
  }
}

// Parte la letra en mensajes sin cortar estrofas por la mitad.
function trozos(letra: string): string[] {
  const salida: string[] = []
  let actual = ''
  for (const estrofa of letra.replace(/\r/g, '').split(/\n{2,}/)) {
    if (actual && actual.length + estrofa.length + 2 > MAX_MENSAJE) { salida.push(actual); actual = '' }
    actual = actual ? `${actual}\n\n${estrofa}` : estrofa
  }
  if (actual) salida.push(actual)
  return salida
}

export default {
  name: 'letra', aliases: ['letras', 'lyrics'], category: 'Tools', description: 'Buscar la letra de una canción', usage: '<canción>',
  async run({ sock, from, sender, msg, text, reply, usedPrefix: p }) {
    const cx = getContext(msg)
    const citado = cx.quotedMessage?.conversation || cx.quotedMessage?.extendedTextMessage?.text || ''
    const consulta = (text || citado).trim()
    if (!consulta) {
      return reply(card({
        emoji: '🎤', title: 'LETRA',
        lines: [`⧼✏️⧽ *Uso*:: ${p}letra <canción>`, `⧼💡⧽ *Ejemplo*:: ${p}letra Fuerza Regida - Bella`],
        tip: 'Si no la encuentra, prueba con el formato "artista - canción".'
      }))
    }

    const eleccion = consulta.match(/^#(\d+)$/)
    if (!eleccion) {
      const falta = (esperas.get(sender) || 0) + ESPERA_MS - Date.now()
      if (falta > 0) return reply(`⏳ Espera ${Math.ceil(falta / 1000)}s antes de buscar de nuevo.`)
      esperas.set(sender, Date.now())
    }
    await sock.sendMessage(from, { react: { text: '🔎', key: msg.key } }).catch(() => {})

    let cancion: Cancion | null = null
    let otras: any[] = []
    try {
      if (eleccion) {
        cancion = await cancionPorId(eleccion[1])
      } else {
        let encontradas: any[] = []
        try { encontradas = await buscar(consulta) } catch (err) { log.warn('[letra] La búsqueda falló: ' + errMsg(err)) }
        if (encontradas.length) {
          cancion = await cancionPorId(encontradas[0].id)
          otras = encontradas.slice(1)
        } else {
          cancion = await respaldo(consulta)
        }
      }
    } catch (err) {
      log.warn('Error en .letra: ' + errMsg(err))
      await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {})
      return reply(`❌ No pude obtener la letra: ${errMsg(err)}.`)
    }
    if (!cancion) {
      await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {})
      return reply('❌ No encontré resultados. Prueba con el formato "artista - canción".')
    }

    const cabecera = card({
      emoji: '🎤', title: 'LETRA',
      lines: [`⧼🎧⧽ *Canción*:: ${cancion.titulo}`, `⧼👤⧽ *Artista*:: ${cancion.artista}`, ...(cancion.album ? [`⧼💿⧽ *Álbum*:: ${cancion.album}`] : [])]
    })
    const partes = trozos(cancion.letra)
    for (let i = 0; i < partes.length; i++) {
      await sock.sendMessage(from, { text: i === 0 ? `${cabecera}\n\n${partes[i]}` : partes[i] }, i === 0 ? { quoted: msg } : {})
    }
    await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {})

    if (otras.length) {
      const botones = otras.map(c => ({ name: 'quick_reply', params: { display_text: recortar(`${c.trackName} — ${c.artistName}`, 40), id: `${p}letra #${c.id}` } }))
      const texto = '¿No era esa? Toca una de estas canciones:'
      if (!(await enviarNativeFlow({ sock, from, msg, texto, footer: '', botones }))) {
        await sock.sendMessage(from, { text: `${texto}\n${otras.map(c => `> ${p}letra #${c.id}  (${c.trackName} — ${c.artistName})`).join('\n')}` })
      }
    }
  }
} satisfies Plugin
