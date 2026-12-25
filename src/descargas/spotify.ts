import { gastarDescarga } from '../../core/descargasSub.js'
// .spotify / .sp / .spdl — busca (Deezer) y descarga canciones de Spotify.
//  · Con enlace de Spotify: baja el audio con StellarWA y, si falla, con Delirius.
//  · Con nombre: muestra una lista (canciones y álbumes de Deezer); al elegir una canción se busca su enlace de Spotify y,
//    si no se puede bajar, se usa el mismo motor de YouTube de .play (src/descargas/play.ts). Los álbumes salen en ZIP (album.ts).
//  · Si el teléfono no muestra la lista, se manda texto numerado y se responde con el número de la opción.
import crypto from 'node:crypto'
import { resolveLink, download, toWhatsAppAudio, react, safeName } from './play.js'
import { getDeezerAlbum, sendAlbumZip } from './album.js'
import { log, errMsg } from '../../core/logger.js'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '../../core/baileys.js'
import type { Plugin, Sock, Msg } from '../../core/types.js'

const API_SPOTIFY = 'https://api.stellarwa.xyz/dl/spotify'
const API_SPOTIFY_FALLBACK = 'https://api.delirius.store/download/spotify'
const API_DEEZER = 'https://api.deezer.com/search/track'
const API_DEEZER_ALBUM = 'https://api.deezer.com/search/album'
const API_DEEZER_TRACK = 'https://api.deezer.com/track'
const API_DEEZER_ALBUM_ID = 'https://api.deezer.com/album'
const SPOTIFY_KEY = process.env.STELLARWA_KEY || 'api-7dSKm'
const FOOTER = 'Pᴏᴡᴇʀᴇᴅ Bʏ • ItsDuva'
const CHOICE_TTL_MS = 5 * 60 * 1000
const TRACKS_SHOWN = 7
const ALBUMS_SHOWN = 3

interface Song { audio: Buffer; title: string; seconds?: number; mimetype?: string }

const reason = (e: unknown) => errMsg(e).split('\n')[0]
const clip = (t: unknown, max: number) => {
  const s = String(t || '').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

async function getJson(url: string, params: Record<string, string | number> = {}, timeoutMs = 20_000): Promise<any> {
  const u = new URL(url)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v))
  const res = await fetch(u, { signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// ═════════ Descarga ═════════

// Audio de un enlace de canción de Spotify. Prueba StellarWA y, si falla, Delirius.
export async function downloadSpotify(link: string): Promise<Song> {
  const providers: [string, string, Record<string, string>][] = [
    ['StellarWA', API_SPOTIFY, { url: link, key: SPOTIFY_KEY }],
    ['Delirius', API_SPOTIFY_FALLBACK, { url: link }]
  ]
  let last: unknown = null
  for (const [name, api, params] of providers) {
    try {
      const data = await getJson(api, params, 30_000)
      const r = data?.data || data?.result || data
      const audioUrl = r?.dl || r?.download || r?.downloadUrl || r?.url
      if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) throw new Error('no devolvió el enlace del audio')
      const res = await fetch(audioUrl, { signal: AbortSignal.timeout(60_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const audio = Buffer.from(await res.arrayBuffer())
      if (!audio.length) throw new Error('audio vacío')
      return { audio, title: r.title || r.name || 'cancion' }
    } catch (err) {
      last = err
      log.warn(`[Spotify] ${name} falló: ${reason(err)}`)
    }
  }
  throw last || new Error('No se pudo descargar de Spotify.')
}

// Enlace de Spotify de una canción por nombre. Se revisa la respuesta completa buscando el primer open.spotify.com/track/<id>.
async function findSpotifyLink(text: string): Promise<string | null> {
  const q = encodeURIComponent(text)
    const searchers: [string, string][] = [
    ['StellarWA', `https://api.stellarwa.xyz/search/spotify?query=${q}&key=${SPOTIFY_KEY}`],
    ['Delirius', `https://api.delirius.store/search/spotify?q=${q}&limit=5`]
  ]
  for (const [name, url] of searchers) {
    try {
      const data = await getJson(url)
      const id = JSON.stringify(data).replace(/\\\//g, '/').match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/i)?.[1]
      if (id) return `https://open.spotify.com/track/${id}`
      log.warn(`[Spotify] búsqueda ${name}: sin enlace de canción`)
    } catch (err) {
      log.warn(`[Spotify] búsqueda ${name} falló: ${reason(err)}`)
    }
  }
  return null
}

// Respaldo por nombre: se identifica la canción en Deezer (título + artista) y el audio se baja con el motor de .play
async function downloadByName(text: string): Promise<Song> {
  let query = text
  let title = text
  try {
    const data = await getJson(API_DEEZER, { q: text, limit: 5 })
    const song = (data?.data || []).find((t: any) => t.title && t.artist?.name)
    if (song) {
      title = `${song.artist.name} - ${song.title}`
      query = `${song.artist.name} ${song.title} audio`
    }
  } catch (err) {
    log.warn(`[Spotify] Deezer falló: ${reason(err)}; se busca con el texto tal cual`)
  }
  const link = await resolveLink(query)
  const file = await download(link, 'audio')
  const { audio, mimetype } = await toWhatsAppAudio(file, { title, channel: '' })
  return { audio, title, mimetype }
}

// Una canción por artista + título: primero Spotify, y si no se puede, YouTube.
export async function fetchSong(artist: string, title: string, seconds?: number): Promise<Song> {
  const query = `${artist} ${title}`
  let result: Song | undefined
  const link = await findSpotifyLink(query)
  if (link) {
    try { result = await downloadSpotify(link) } catch (err) { log.warn(`[Spotify] ${link} no se pudo bajar (${reason(err)}); se usa YouTube`) }
  }
  if (!result) result = await downloadByName(query)
  return { audio: result.audio, mimetype: result.mimetype, title: `${artist} - ${title}`, seconds }
}

async function sendSong(sock: Sock, from: string, msg: Msg, song: Song) {
  const name = safeName(song.title, 'cancion')
  const ext = song.mimetype === 'audio/mp4' ? 'm4a' : 'mp3'
  await sock.sendMessage(from, {
    audio: song.audio,
    mimetype: song.mimetype || 'audio/mpeg',
    fileName: `${name}.${ext}`,
    ptt: false,
    seconds: song.seconds || undefined
  }, { quoted: msg })
}

async function downloadById(id: string): Promise<Song> {
  const data = await getJson(`${API_DEEZER_TRACK}/${id}`)
  if (!data?.title || !data?.artist?.name) throw new Error('No encontré esa canción. Vuelve a buscarla.')
  return fetchSong(data.artist.name, data.title, data.duration)
}

async function handleChoice(sock: Sock, from: string, msg: Msg, type: 't' | 'a', id: string) {
  try {
    await react(sock, from, msg, '⏳')
    if (type === 'a') await sendAlbumZip({ sock, from, msg, album: await getDeezerAlbum(id) })
    else await sendSong(sock, from, msg, await downloadById(id))
    await react(sock, from, msg, '✅')
  } catch (err) {
    log.error('[Spotify]', errMsg(err))
    await react(sock, from, msg, '❌')
    await sock.sendMessage(from, { text: `> ✘ ${errMsg(err) || 'Error al descargar.'}` }, { quoted: msg })
  }
}

// ═════════ Resultados de búsqueda ═════════

async function searchOptions(text: string) {
  const [tracks, albums] = await Promise.all([
    getJson(API_DEEZER, { q: text, limit: TRACKS_SHOWN }).then(r => r?.data || []).catch(() => []),
    getJson(API_DEEZER_ALBUM, { q: text, limit: ALBUMS_SHOWN }).then(r => r?.data || []).catch(() => [])
  ])
  return {
    tracks: (tracks as any[]).filter(p => p?.id && p.title && p.artist?.name).slice(0, TRACKS_SHOWN),
    albums: (albums as any[]).filter(a => a?.id && a.title && a.artist?.name).slice(0, ALBUMS_SHOWN)
  }
}

function header(query: string, tracks: any[], albums: any[]): string {
  return [
    '⧼📚⧽ ```##``` *SPOTIFY DOWNLOAD*',
    '',
    '🐋˒ ˙ ˓ *Busqueda / search:*',
    `> ${query}`,
    '',
    '⧼🌺⧽ ```##``` *RESULTADOS*',
    '',
    '🎧˒ ˙ ˓ *Canciones:*',
    `> ${tracks.length} canciones encontradas`,
    '📚˒ ˙ ˓  *Álbumes:*',
    `> ${albums.length} álbum encontrados`
  ].join('\n')
}

function fallbackText(query: string, tracks: any[], albums: any[]): string {
  const lines = [header(query, tracks, albums), '']
  let n = 1
  if (tracks.length) {
    lines.push('*Canciones*')
    tracks.forEach(p => lines.push(`${n++}. ${p.title} — ${p.artist.name} • ${clock(p.duration || 0)}`))
    lines.push('')
  }
  if (albums.length) {
    lines.push('*Álbumes*')
    albums.forEach(a => lines.push(`${n++}. 💿 ${a.title} — ${a.artist.name} • ${a.nb_tracks ?? '?'} canciones`))
    lines.push('')
  }
  lines.push('> Responde con el número de la opción que deseas.')
  return lines.join('\n')
}

const BIZ_NODE = {
  tag: 'biz',
  attrs: {},
  content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
}

interface ListSection { title: string; rows: { title: string; description: string; id: string }[] }

// Mensaje con botón "📋 Lista" (desplegable). Al elegir una fila, su id entra al handler como comando.
// Devuelve false si el teléfono/servidor no lo acepta (entonces se manda el texto numerado).
async function sendList(sock: Sock, from: string, msg: Msg, o: { text: string; footer: string; image: Buffer | null; button: string; sections: ListSection[] }): Promise<boolean> {
  try {
    if (!proto) return false
    let head: Record<string, any> = { title: '', subtitle: '', hasMediaAttachment: false }
    if (o.image) {
      try {
        const media = await prepareWAMessageMedia({ image: o.image }, { upload: sock.waUploadToServer })
        head = { title: '', subtitle: '', hasMediaAttachment: true, ...media }
      } catch (err) {
        log.warn('[Spotify] No se pudo subir la portada:', reason(err))
      }
    }
    const buttons = [{
      name: 'single_select',
      buttonParamsJson: JSON.stringify({ title: o.button, sections: o.sections.map(s => ({ title: s.title, rows: s.rows.map(r => ({ header: '', ...r })) })) })
    }]
    const built = await generateWAMessageFromContent(
      from,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
            interactiveMessage: { body: { text: o.text }, footer: { text: o.footer }, header: head, nativeFlowMessage: { buttons } }
          }
        }
      },
      { userJid: sock.user?.id, quoted: msg }
    )
    await sock.relayMessage(from, built.message, { messageId: built.key.id, additionalNodes: [BIZ_NODE] })
    return true
  } catch (err) {
    log.warn('[Spotify] No se pudo enviar la lista:', reason(err))
    return false
  }
}

// Opciones pendientes del texto numerado (cuando no se pudo mandar la lista): chat+usuario -> opciones
const pending = new Map<string, { options: { type: 't' | 'a'; id: string }[]; expires: number }>()

// ═════════ Comando ═════════

export default {
  name: 'spotify',
  aliases: ['sp', 'spdl'],
  description: 'Busca o descarga canciones de Spotify',
  usage: '<nombre o enlace>',

  // Responder con el número de la opción (solo si la lista no se pudo mostrar)
  async before({ sock, from, sender, msg, body, isOwner, reply }) {
    const key = `${from}:${sender}`
    const wait = pending.get(key)
    if (!wait) return
    if (Date.now() > wait.expires) return void pending.delete(key)
    const t = body.trim()
    if (!/^\d+$/.test(t)) return
    const n = parseInt(t, 10)
    if (n < 1 || n > wait.options.length) return
    pending.delete(key)
    const op = wait.options[n - 1]
    const aviso = await gastarDescarga(sock, isOwner)
    if (aviso) { await reply(aviso); return true }
    await handleChoice(sock, from, msg, op.type, op.id)
    return true
  },

  async run({ sock, from, sender, msg, text, usedPrefix, reply, isOwner }) {
    const query = text.trim()
    if (!query) return reply(`🎵 *SPOTIFY*\n\n> ${usedPrefix}spotify nombre de la canción\n> ${usedPrefix}spotify enlace de Spotify`)

    // Elección de la lista (el botón manda ".spotify #t123" / ".spotify #a123")
    const choice = query.match(/^#([ta])(\d+)$/i)
    if (choice) {
      const aviso = await gastarDescarga(sock, isOwner)
      if (aviso) return reply(aviso)
      return handleChoice(sock, from, msg, choice[1].toLowerCase() as 't' | 'a', choice[2])
    }

    const id = query.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/([A-Za-z0-9]+)/i)?.[1]
      || query.match(/spotify:track:([A-Za-z0-9]+)/i)?.[1]
    if (id) {
      const aviso = await gastarDescarga(sock, isOwner)
      if (aviso) return reply(aviso)
      try {
        await react(sock, from, msg, '⏳')
        await sendSong(sock, from, msg, await downloadSpotify(`https://open.spotify.com/track/${id}`))
        await react(sock, from, msg, '✅')
      } catch (err) {
        log.error('[Spotify]', errMsg(err))
        await react(sock, from, msg, '❌')
        await reply(`> ✘ ${errMsg(err) || 'Error al descargar la canción.'}`)
      }
      return
    }

    if (/^https?:\/\//i.test(query)) return reply('> ✘ Usa un enlace de una canción de Spotify o escribe el nombre.')

    await react(sock, from, msg, '🔎')
    const { tracks, albums } = await searchOptions(query)
    if (!tracks.length && !albums.length) {
      await react(sock, from, msg, '❌')
      return reply('> ✘ No se encontraron resultados para esa búsqueda.')
    }

    let cover: Buffer | null = null
    try {
      const url = tracks[0]?.album?.cover_xl || albums[0]?.cover_xl
      if (url) {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
        if (res.ok) cover = Buffer.from(await res.arrayBuffer())
      }
    } catch {}

    const sections: ListSection[] = []
    if (tracks.length) {
      sections.push({
        title: 'Canciones',
        rows: tracks.map(p => ({
          title: clip(p.title_short || p.title, 24),
          description: clip(`${p.artist.name} • ${p.album?.title || 'Sencillo'} • ${clock(p.duration || 0)}`, 72),
          id: `${usedPrefix}spotify #t${p.id}`
        }))
      })
    }
    if (albums.length) {
      sections.push({
        title: 'Álbumes',
        rows: albums.map(a => ({
          title: `💿 ${clip(a.title, 21)}`,
          description: clip(`${a.artist.name} • ${a.nb_tracks ?? '?'} canciones`, 72),
          id: `${usedPrefix}spotify #a${a.id}`
        }))
      })
    }

    const sent = await sendList(sock, from, msg, {
      text: `${header(query, tracks, albums)}\n\n> Toca el botón de *📋 Lista* para descargar.`,
      footer: FOOTER,
      image: cover,
      button: '📋 Lista',
      sections
    })
    if (sent) return

    // Respaldo: texto numerado y se espera el número de la opción
    pending.set(`${from}:${sender}`, {
      options: [...tracks.map(p => ({ type: 't' as const, id: String(p.id) })), ...albums.map(a => ({ type: 'a' as const, id: String(a.id) }))],
      expires: Date.now() + CHOICE_TTL_MS
    })
    const body = fallbackText(query, tracks, albums)
    await sock.sendMessage(from, cover ? { image: cover, caption: body } : { text: body }, { quoted: msg })
  }
} satisfies Plugin
