import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ANIME } from '@consumet/extensions'
import type { Plugin } from '../../core/types.js'

// Zoro murió (-> AniWatch -> HiAnime, cerrado en marzo 2026).
// AnimeKai es el reemplazo vivo. Los dominios rotan: se puede sobreescribir por env.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'

type ProvKey = 'animekai' | 'animepahe' | 'hianime'
const ORDEN: ProvKey[] = ['animekai', 'animepahe', 'hianime']

function nuevoProvider(key: ProvKey): any {
  const p =
    key === 'animekai' ? new ANIME.AnimeKai() :
    key === 'animepahe' ? new ANIME.AnimePahe() :
    new ANIME.Hianime()

  // ANIME_BASE_ANIMEKAI=https://anikai.to  |  ANIME_BASE_HIANIME=https://hianime.ms
  const override = process.env[`ANIME_BASE_${key.toUpperCase()}`]
  if (override) p.baseUrl = override
  return p
}

const MAX_EPISODIOS = 60
const DELAY_MS = 4000
const CALIDAD_PREF = ['720p', '1080p', '480p', '360p', 'default', 'backup']
const LIMITE_VIDEO = 60 * 1024 * 1024 // arriba de esto se manda como documento

type Job = { slug: string; stop: boolean }
const jobs = new Map<string, Job>()
const busqueda = new Map<string, { prov: ProvKey; ids: string[] }>()

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms))
const tmp = (n: string) => join(tmpdir(), `anime-${Date.now()}-${n}`)

function ffmpeg(input: string, output: string, headers: Record<string, string> = {}) {
  return new Promise<void>((res, rej) => {
    const h = Object.entries({ Referer: input, 'User-Agent': UA, ...headers })
      .map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n'

    const p = spawn('ffmpeg', [
      '-y',
      '-headers', h,
      '-user_agent', UA,
      '-protocol_whitelist', 'file,http,https,tcp,tls,crypto',
      '-allowed_extensions', 'ALL',
      '-i', input,
      '-c', 'copy', '-bsf:a', 'aac_adtstoasc',
      output
    ])

    let err = ''
    p.stderr.on('data', d => (err += d))
    p.on('close', c => (c === 0 ? res() : rej(new Error(err.slice(-300)))))
  })
}

function elegirFuente(sources: any[]) {
  for (const q of CALIDAD_PREF) {
    const f = sources.find(s => String(s.quality).toLowerCase() === q)
    if (f) return f
  }
  return sources[0]
}

async function buscarEn(key: ProvKey, titulo: string) {
  const r = await nuevoProvider(key).search(titulo)
  return (r?.results ?? []) as any[]
}

export default {
  name: 'anime',
  aliases: ['an'],
  description: 'Buscar y descargar anime completo',
  async run({ sock, from, msg }) {
    const texto = msg.message?.conversation || msg.message?.extendedTextMessage?.text || ''
    const [sub, ...resto] = texto.trim().split(/\s+/).slice(1)
    const arg = resto.join(' ')

    // ── BUSCAR ────────────────────────────────────────────────
    if (!sub || sub === 'buscar') {
      if (!arg) return sock.sendMessage(from, { text: '✿ Uso: *.anime buscar* <título>' }, { quoted: msg })

      let prov: ProvKey | null = null
      let top: any[] = []

      for (const key of ORDEN) {
        try {
          const r = await buscarEn(key, arg)
          if (r.length) { prov = key; top = r.slice(0, 10); break }
        } catch { /* provider caído, siguiente */ }
      }

      if (!prov) return sock.sendMessage(from, { text: '✿ Sin resultados (o todos los providers caídos).' }, { quoted: msg })

      busqueda.set(from, { prov, ids: top.map(x => x.id) })

      const lista = top
        .map((x, i) => `*${i + 1}.* ${x.title}${x.releaseDate ? ` _(${x.releaseDate})_` : ''}`)
        .join('\n')

      return sock.sendMessage(from, {
        text: `✿ \`\`\`##\`\`\` *Resultados* _(${prov})_\n\n${lista}\n\n> Responde *.anime dl <número>* para descargar.`
      }, { quoted: msg })
    }

    // ── DESCARGAR ─────────────────────────────────────────────
    if (sub === 'dl' || sub === 'descargar') {
      if (jobs.has(from)) return sock.sendMessage(from, { text: '✿ Ya hay una descarga activa. Usa *.anime stop*.' }, { quoted: msg })

      const idx = parseInt(resto[0], 10)
      const cache = busqueda.get(from)
      const slug = cache?.ids[idx - 1]
      if (!slug || !cache) return sock.sendMessage(from, { text: '✿ Índice inválido. Vuelve a buscar.' }, { quoted: msg })

      const provider = nuevoProvider(cache.prov)

      const desde = parseInt(resto.find(a => a.startsWith('--desde='))?.split('=')[1] ?? '1', 10)
      const hastaRaw = parseInt(resto.find(a => a.startsWith('--hasta='))?.split('=')[1] ?? '0', 10)

      const info = await provider.fetchAnimeInfo(slug)
      const eps = (info.episodes ?? []).slice(desde - 1, hastaRaw > 0 ? hastaRaw : undefined)
      if (!eps.length) return sock.sendMessage(from, { text: '✿ Ese anime no tiene episodios disponibles.' }, { quoted: msg })

      const lote = eps.slice(0, MAX_EPISODIOS)
      const sent = await sock.sendMessage(from, {
        text: `✿ \`\`\`##\`\`\` *${info.title}*\n> Descargando *${lote.length}* de *${eps.length}* episodios…`
      }, { quoted: msg })

      jobs.set(from, { slug, stop: false })
      const job = jobs.get(from)!
      let ok = 0, fail = 0

      for (const [i, ep] of lote.entries()) {
        if (job.stop) break

        const base = tmp(`ep${ep.number}`)
        const archivo = `${base}.mp4`

        try {
          const res = await provider.fetchEpisodeSources(ep.id)
          const src = elegirFuente(res.sources ?? [])
          if (!src?.url) throw new Error('sin fuentes')

          const headers = res.headers ?? {}

          if (src.isM3u8) {
            await ffmpeg(src.url, archivo, headers)
          } else {
            const r = await fetch(src.url, { headers: { 'User-Agent': UA, ...headers } })
            if (!r.ok) throw new Error(`HTTP ${r.status}`)
            const { writeFileSync } = await import('node:fs')
            writeFileSync(archivo, Buffer.from(await r.arrayBuffer()))
          }

          const peso = statSync(archivo).size
          const nombre = `${info.title} - EP ${ep.number}.mp4`
          const media = readFileSync(archivo)

          if (peso > LIMITE_VIDEO) {
            await sock.sendMessage(from, {
              document: media, mimetype: 'video/mp4', fileName: nombre,
              caption: `✿ *${info.title}* — EP ${ep.number} · ${(peso / 1048576).toFixed(0)} MB`
            }, { quoted: msg })
          } else {
            await sock.sendMessage(from, {
              video: media, mimetype: 'video/mp4', fileName: nombre,
              caption: `✿ *${info.title}* — EP ${ep.number}`
            }, { quoted: msg })
          }

          ok++
        } catch {
          fail++
        } finally {
          try { rmSync(archivo, { force: true }) } catch {}
        }

        await sock.sendMessage(from, {
          text: `✿ \`\`\`##\`\`\` Progreso *${i + 1}/${lote.length}*\n> OK: ${ok} · Fallos: ${fail}`,
          edit: sent.key
        })

        await esperar(DELAY_MS)
      }

      jobs.delete(from)
      return sock.sendMessage(from, {
        text: `✿ \`\`\`##\`\`\` *${job.stop ? 'Detenido' : 'Completado'}*\n> ${ok} enviados · ${fail} fallidos`
      }, { quoted: msg })
    }

    // ── STOP ──────────────────────────────────────────────────
    if (sub === 'stop') {
      const job = jobs.get(from)
      if (!job) return sock.sendMessage(from, { text: '✿ No hay descargas activas.' }, { quoted: msg })
      job.stop = true
      return sock.sendMessage(from, { text: '✿ Deteniendo tras el episodio actual…' }, { quoted: msg })
    }

    return sock.sendMessage(from, { text: '✿ Uso: *.anime buscar <título>* · *.anime dl <n> [--desde=1 --hasta=12]* · *.anime stop*' }, { quoted: msg })
  }
} satisfies Plugin
