// Reddit: video, imagen o galería de un post. Motores: yt-dlp → JSON público del post.
import type { Plugin } from '../../core/types.js'
import { log } from '../../core/logger.js'
import { crearComandoRed, jsonDe, mediaConYtDlp, primeraLinea, HEADERS, type Media } from './tiktok.js'

async function obtenerMediaReddit(link: string): Promise<Media[]> {
  let errorYt: unknown = null
  try {
    return await mediaConYtDlp(link)
  } catch (e) {
    errorYt = e
    log.warn(`[redes] yt-dlp (Reddit) falló: ${primeraLinea(e)}`)
  }

  // Los enlaces cortos (redd.it, /s/) se siguen hasta el post real.
  let real = link
  if (/redd\.it|\/s\//i.test(link)) {
    try {
      real = (await fetch(link, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(15_000) })).url || link
    } catch {}
  }

  let post: any
  try {
    const data = await jsonDe(`${real.split('?')[0].replace(/\/?$/, '.json')}?raw_json=1`, { headers: HEADERS })
    post = data?.[0]?.data?.children?.[0]?.data
  } catch (e) {
    throw errorYt || e
  }
  if (!post) throw errorYt || new Error('No se pudo leer ese post de Reddit.')

  const medias: Media[] = []
  if (post.is_gallery && post.gallery_data?.items) {
    for (const it of post.gallery_data.items.slice(0, 10)) {
      const url = post.media_metadata?.[it.media_id]?.s?.u
      if (url) medias.push({ type: 'image', url })
    }
  } else if (post.secure_media?.reddit_video?.fallback_url) {
    medias.push({ type: 'video', url: post.secure_media.reddit_video.fallback_url }) // sin audio: último recurso
  } else if (post.url && /\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(post.url)) {
    medias.push({ type: 'image', url: post.url })
  }
  if (!medias.length) throw errorYt || new Error('Ese post no tiene un video o imagen descargable (puede ser un enlace externo o solo texto).')
  return medias
}

export default crearComandoRed({
  name: 'reddit',
  description: 'Descarga el video, la imagen o la galería de un post de Reddit',
  emoji: '👽',
  titulo: 'REDDIT DOWNLOAD',
  regexLink: /reddit\.com|redd\.it/i,
  ejemploLink: '.reddit https://www.reddit.com/r/comunidad/comments/abc123/titulo/',
  obtenerPorLink: obtenerMediaReddit
}) satisfies Plugin
