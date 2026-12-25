import { gastarDescarga } from '../../core/descargasSub.js'
// .play2 / .album — busca un álbum y lo manda completo en un ZIP.
// Los datos del álbum (artista, nombre, canciones) vienen de Deezer; el audio de cada canción se baja con el motor de YouTube de .play
// (src/descargas/play.ts). El ZIP se arma en este mismo archivo, sin librerías extra. spotify.ts también usa sendAlbumZip().
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { resolveLink, download, toWhatsAppAudio, safeName } from './play.js'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '../../core/baileys.js'
import { card } from '../../core/style.js'
import { sleep, tag } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin, Sock, Msg } from '../../core/types.js'

const API_DEEZER_ALBUM = 'https://api.deezer.com/search/album'
const API_DEEZER_ALBUM_ID = 'https://api.deezer.com/album'
const FOOTER = 'Pᴏᴡᴇʀᴇᴅ Bʏ • ItsDuva'
const CHOICE_TTL_MS = 10 * 60 * 1000
const ALBUMS_SHOWN = 3
const ALBUM_MAX_TRACKS = Number(process.env.ALBUM_MAX_TRACKS) || 30
const ZIP_LIMIT_MB = Number(process.env.DOC_LIMIT_MB) || 100
const UPLOAD_MAX_MS = 10 * 60 * 1000

export interface Album {
  id: string
  name: string
  artist: string
  cover: string
  trackCount: number
}

const clip = (t: unknown, max: number) => {
  const s = String(t || '').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
const field = (emoji: string, label: string, value: string) => `${emoji} *${label}:*\n> ${value}`

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

const toAlbum = (a: any): Album => ({ id: String(a.id), name: a.title, artist: a.artist?.name || '—', cover: a.cover_xl || a.cover_big || '', trackCount: a.nb_tracks ?? 0 })

export async function searchAlbums(query: string, limit = ALBUMS_SHOWN): Promise<Album[]> {
  const data = await getJson(`${API_DEEZER_ALBUM}?q=${encodeURIComponent(query)}&limit=${limit}`)
  return ((data?.data || []) as any[]).filter(a => a?.id && a.title && a.artist?.name).slice(0, limit).map(toAlbum)
}

export async function getDeezerAlbum(id: string): Promise<Album> {
  const a = await getJson(`${API_DEEZER_ALBUM_ID}/${id}`)
  if (!a?.title || !a?.artist?.name) throw new Error('No encontré ese álbum. Vuelve a buscarlo.')
  return toAlbum(a)
}

// ═════════ ZIP mínimo (sin compresión: el mp3 ya viene comprimido) ═════════

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export class ZipWriter {
  private out: fs.WriteStream
  private offset = 0
  private entries: { name: Buffer; crc: number; size: number; offset: number }[] = []
  private time: number
  private date: number

  constructor(file: string) {
    this.out = fs.createWriteStream(file)
    const d = new Date()
    this.time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
    this.date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  }

  private write(buf: Buffer): Promise<void> {
    this.offset += buf.length
    return new Promise((resolve, reject) => this.out.write(buf, err => (err ? reject(err) : resolve())))
  }

  async add(name: string, data: Buffer) {
    const nameBuf = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50, 0)
    h.writeUInt16LE(20, 4)
    h.writeUInt16LE(0x0800, 6) // nombres en UTF-8
    h.writeUInt16LE(0, 8) // sin compresión
    h.writeUInt16LE(this.time, 10)
    h.writeUInt16LE(this.date, 12)
    h.writeUInt32LE(crc, 14)
    h.writeUInt32LE(data.length, 18)
    h.writeUInt32LE(data.length, 22)
    h.writeUInt16LE(nameBuf.length, 26)
    this.entries.push({ name: nameBuf, crc, size: data.length, offset: this.offset })
    await this.write(h)
    await this.write(nameBuf)
    await this.write(data)
  }

  async close() {
    const start = this.offset
    for (const e of this.entries) {
      const c = Buffer.alloc(46)
      c.writeUInt32LE(0x02014b50, 0)
      c.writeUInt16LE(20, 4)
      c.writeUInt16LE(20, 6)
      c.writeUInt16LE(0x0800, 8)
      c.writeUInt16LE(0, 10)
      c.writeUInt16LE(this.time, 12)
      c.writeUInt16LE(this.date, 14)
      c.writeUInt32LE(e.crc, 16)
      c.writeUInt32LE(e.size, 20)
      c.writeUInt32LE(e.size, 24)
      c.writeUInt16LE(e.name.length, 28)
      c.writeUInt32LE(e.offset, 42)
      await this.write(c)
      await this.write(e.name)
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(this.entries.length, 8)
    end.writeUInt16LE(this.entries.length, 10)
    end.writeUInt32LE(this.offset - start, 12)
    end.writeUInt32LE(start, 16)
    await this.write(end)
    await new Promise<void>((resolve, reject) => this.out.end((err?: Error | null) => (err ? reject(err) : resolve())))
  }
}

// ═════════ Descarga del álbum ═════════

async function youtubeTrack(artist: string, title: string) {
  const link = await resolveLink(`${artist} ${title} audio`)
  const tmp = await download(link, 'audio')
  const { audio, ext } = await toWhatsAppAudio(tmp, { title, channel: artist })
  return { audio, ext }
}

// Solo se baja un álbum a la vez: cuida la RAM y el procesador del teléfono.
let busy = false
const sentCache = new Map<string, any>() // álbumes completos ya enviados: se reenvían sin volver a bajar

async function buildZip(album: Album): Promise<{ file: string; name: string; added: number; failed: string[]; sizeMB: number }> {
  const data = await getJson(`${API_DEEZER_ALBUM_ID}/${album.id}/tracks?limit=100`)
  const tracks: any[] = ((data?.data || []) as any[]).filter(t => t?.title).slice(0, ALBUM_MAX_TRACKS)
  if (!tracks.length) throw new Error('No pude encontrar las canciones de ese álbum.')

  const name = `${safeName(`${album.artist} - ${album.name}`, 'album')}.zip`
  const file = path.join(os.tmpdir(), `album_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.zip`)
  const zip = new ZipWriter(file)
  const failed: string[] = []
  let added = 0

  try {
    for (const [i, t] of tracks.entries()) {
      const artist = t.artist?.name || album.artist
      try {
        const { audio, ext } = await youtubeTrack(artist, t.title)
        await zip.add(`${String(i + 1).padStart(2, '0')} - ${safeName(t.title, 'cancion')}.${ext}`, audio)
        added++
      } catch (err) {
        failed.push(t.title)
        log.warn(`[album] ${t.title} falló: ${errMsg(err).split('\n')[0]}`)
      }
      await sleep(500)
    }
    await zip.close()
  } catch (err) {
    fs.rmSync(file, { force: true })
    throw err
  }

  if (!added) {
    fs.rmSync(file, { force: true })
    throw new Error('No se pudo descargar ninguna canción del álbum.')
  }
  const sizeMB = fs.statSync(file).size / (1024 * 1024)
  if (sizeMB > ZIP_LIMIT_MB) {
    fs.rmSync(file, { force: true })
    throw new Error(`El ZIP pesa ${sizeMB.toFixed(0)} MB y el límite es ${ZIP_LIMIT_MB} MB.`)
  }
  return { file, name, added, failed, sizeMB }
}

export async function sendAlbumZip({ sock, from, msg, album }: { sock: Sock; from: string; msg: Msg; album: Album }) {
  const reply = (content: Record<string, any>) => sock.sendMessage(from, content, { quoted: msg, mediaUploadTimeoutMs: UPLOAD_MAX_MS })
  const cacheKey = album.id

  const cached = sentCache.get(cacheKey)
  if (cached) {
    try {
      await sock.sendMessage(from, { forward: cached }, { quoted: msg })
      return
    } catch {
      sentCache.delete(cacheKey)
    }
  }

  if (busy) return void (await reply({ text: '⚠️ Ya hay un álbum descargándose. Espera a que termine e inténtalo de nuevo.' }))
  busy = true
  let zipFile: string | null = null

  try {
    await reply({
      text: card({
        emoji: '⏳',
        title: 'DESCARGANDO ÁLBUM',
        lines: [
          field('🧸', 'Artista / Compositor', album.artist),
          field('🫯', 'Nombre de álbum', album.name),
          field('🔈', 'Canciones totales', `${album.trackCount} canciones`)
        ],
        tip: 'Procesando el álbum. Esto puede tardar varios minutos; no envíes otra solicitud mientras tanto.'
      })
    }).catch(() => {})

    const zip = await buildZip(album)
    zipFile = zip.file
    const note = zip.failed.length ? `\n\n⚠️ No se pudieron descargar ${zip.failed.length} canción(es): ${zip.failed.slice(0, 5).join(', ')}${zip.failed.length > 5 ? '…' : ''}` : ''
    const sent = await reply({
      document: { url: zip.file },
      mimetype: 'application/zip',
      fileName: zip.name,
      caption: `🎶 ${album.name} — ${album.artist}\n${zip.added} canciones · ${zip.sizeMB.toFixed(1)}MB${note}`
    })
    // Un álbum incompleto no se guarda en caché para poder reintentarlo completo.
    if (!zip.failed.length && sent?.message) {
      sentCache.set(cacheKey, sent)
      if (sentCache.size > 10) sentCache.delete(sentCache.keys().next().value!)
    }
  } catch (err) {
    await reply({ text: `❌ No se pudo descargar el álbum.\n> ${errMsg(err)}` }).catch(() => {})
  } finally {
    busy = false
    if (zipFile) fs.rmSync(zipFile, { force: true })
  }
}

const BIZ_NODE = {
  tag: 'biz',
  attrs: {},
  content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
}

// Botones de respuesta rápida (uno por álbum). Al tocarlos, su id entra al handler como comando.
async function sendAlbumButtons(sock: Sock, from: string, msg: Msg, o: { text: string; image: Buffer | null; mentions: string[]; buttons: { text: string; id: string }[] }): Promise<boolean> {
  try {
    if (!proto) return false
    let head: Record<string, any> = { title: '', subtitle: '', hasMediaAttachment: false }
    if (o.image) {
      try {
        const media = await prepareWAMessageMedia({ image: o.image }, { upload: sock.waUploadToServer })
        head = { title: '', subtitle: '', hasMediaAttachment: true, ...media }
      } catch (err) {
        log.warn('[album] No se pudo subir la portada:', errMsg(err))
      }
    }
    const built = await generateWAMessageFromContent(
      from,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
            interactiveMessage: {
              body: { text: o.text },
              footer: { text: FOOTER },
              header: head,
              nativeFlowMessage: { buttons: o.buttons.map(b => ({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: b.text, id: b.id }) })) },
              contextInfo: { mentionedJid: o.mentions }
            }
          }
        }
      },
      { userJid: sock.user?.id, quoted: msg }
    )
    await sock.relayMessage(from, built.message, { messageId: built.key.id, additionalNodes: [BIZ_NODE] })
    return true
  } catch (err) {
    log.warn('[album] No se pudieron enviar los botones:', errMsg(err))
    return false
  }
}

// ═════════ Comando ═════════

// Botones: token -> álbumes mostrados (cualquiera puede tocar el botón). Texto numerado: chat+usuario -> álbumes.
const byToken = new Map<string, { albums: Album[]; expires: number }>()
const byUser = new Map<string, { albums: Album[]; expires: number }>()

function cardAlbums(albums: Album[], sender: string): string {
  const lines: string[] = []
  for (const a of albums) lines.push(field('🧸', 'Artista / Compositor', a.artist), field('🫯', 'Nombre de álbum', a.name), field('🔈', 'Canciones totales', `${a.trackCount} canciones`), '')
  lines.push('⚙️ *SELECCIONA EL ÁLBUM*', '')
  albums.forEach((a, i) => lines.push(`*[${a.artist}]::* ${i + 1}`))
  return card({
    emoji: '🌻',
    title: 'YOUTUBE 2 DOWNLOAD',
    story: `Petición solicitada por ${tag(sender)}.`,
    lines: ['🌟 *ÁLBUMES QUE COINCIDEN*', '', ...lines],
    tip: 'Usa los botones para elegir el álbum que realmente deseas para descargar.'
  })
}

export default {
  name: 'play2',
  aliases: ['album'],
  description: 'Busca un álbum y lo manda completo en ZIP',
  usage: '<álbum> [artista]',

  // Responder con el número del álbum (si los botones no se mostraron)
  async before({ sock, from, sender, msg, body, isOwner, reply }) {
    const key = `${from}:${sender}`
    const wait = byUser.get(key)
    if (!wait) return
    if (Date.now() > wait.expires) return void byUser.delete(key)
    const t = body.trim()
    if (!/^\d+$/.test(t)) return
    const n = parseInt(t, 10)
    if (n < 1 || n > wait.albums.length) return
    byUser.delete(key)
    const aviso = await gastarDescarga(sock, isOwner)
    if (aviso) { await reply(aviso); return true }
    await sendAlbumZip({ sock, from, msg, album: wait.albums[n - 1] })
    return true
  },

  async run({ sock, from, sender, msg, text, usedPrefix, reply, isOwner }) {
    const query = text.trim()
    if (!query) {
      return reply(card({
        emoji: '🌻',
        title: 'YOUTUBE 2 DOWNLOAD',
        lines: [`*Uso:* ${usedPrefix}play2 <álbum> [artista]`, `*Ejemplo:* ${usedPrefix}play2 Un verano sin ti Bad Bunny`],
        tip: 'Te mostraré los álbumes que coincidan y podrás elegir cuál descargar. Se envía todo en un solo archivo ZIP.'
      }), { mentions: [sender] })
    }

    // Botón: ".play2 #token.indice"
    const pick = query.match(/^#([a-z0-9]+)\.(\d+)$/i)
    if (pick) {
      const entry = byToken.get(pick[1])
      const album = entry && entry.expires > Date.now() ? entry.albums[Number(pick[2])] : null
      if (!album) return reply(`⌛ Este botón ya expiró. Vuelve a usar *${usedPrefix}play2*.`)
      const aviso = await gastarDescarga(sock, isOwner)
      if (aviso) return reply(aviso)
      return sendAlbumZip({ sock, from, msg, album })
    }

    await reply(card({ emoji: '🔎', title: 'YOUTUBE 2 DOWNLOAD', lines: [`💭 *Búsqueda:*\n> ${query}`], tip: 'Buscando álbumes. Esto puede tardar unos segundos.' }))

    let albums: Album[]
    try {
      albums = await searchAlbums(query)
    } catch (err) {
      return reply(`❌ No se pudo completar la búsqueda de álbumes.\n> ${errMsg(err)}`)
    }
    if (!albums.length) return reply('❌ No se encontraron álbumes con ese nombre. Prueba agregando el nombre del artista.')

    let cover: Buffer | null = null
    try {
      if (albums[0].cover) {
        const res = await fetch(albums[0].cover, { signal: AbortSignal.timeout(15_000) })
        if (res.ok) cover = Buffer.from(await res.arrayBuffer())
      }
    } catch {}

    const now = Date.now()
    for (const [k, v] of byToken) if (v.expires <= now) byToken.delete(k)
    const token = crypto.randomBytes(4).toString('hex')
    byToken.set(token, { albums, expires: now + CHOICE_TTL_MS })
    byUser.set(`${from}:${sender}`, { albums, expires: now + CHOICE_TTL_MS })

    await sock.sendPresenceUpdate('composing', from).catch(() => {})
    await sleep(500 + Math.floor(Math.random() * 700))

    const body = cardAlbums(albums, sender)
    const sent = await sendAlbumButtons(sock, from, msg, {
      text: body,
      image: cover,
      mentions: [sender],
      buttons: albums.map((a, i) => ({ text: `${i + 1}. ${clip(a.artist, 18)}`, id: `${usedPrefix}play2 #${token}.${i}` }))
    })
    if (sent) return

    // Respaldo sin botones: foto + texto, o solo texto
    const fallback = `${body}\n\n> También puedes responder con el número del álbum (1, 2 o 3).`
    await sock.sendMessage(from, cover ? { image: cover, caption: fallback, mentions: [sender] } : { text: fallback, mentions: [sender] }, { quoted: msg })
  }
} satisfies Plugin
