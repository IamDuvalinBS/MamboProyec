import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ANIME } from '@consumet/extensions'
import type { Plugin } from '../../core/types.js'

const provider = new ANIME.Zoro()

// Ajustes
const MAX_EPISODIOS = 60        // tope duro por comando (evita bans y RAM)
const DELAY_MS = 4000           // pausa entre episodios
const CALIDAD_PREF = ['1080p', '720p', '480p', '360p', 'default', 'backup']

type Job = { slug: string; stop: boolean }
const jobs = new Map<string, Job>()
const busqueda = new Map<string, string[]>() // from -> slugs cacheados

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms))
const tmp = (n: string) => join(tmpdir(), `anime-${Date.now()}-${n}`)

function ffmpeg(input: string, output: string): Promise<void> {
  return new Promise((res, rej) => {
    const p = spawn('ffmpeg', ['-y', '-i', input, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', output])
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

      const r = await provider.search(arg)
      if (!r.results.length) return sock.sendMessage(from, { text: '✿ Sin resultados.' }, { quoted: msg })

      const top = r.results.slice(0, 10)
      busqueda.set(from, top.map(x => x.id))

      const lista = top
        .map((x, i) => `*${i + 1}.* ${x.title}${x.releaseDate ? ` _(${x.releaseDate})_` : ''}`)
        .join('\n')

      return sock.sendMessage(from, {
        text: `✿ \`\`\`##\`\`\` *Resultados*\n\n${lista}\n\n> Responde *.anime dl <número>* para descargar.`
      }, { quoted: msg })
    }

    // ── DESCARGAR ─────────────────────────────────────────────
    if (sub === 'dl' || sub === 'descargar') {
      if (jobs.has(from)) return sock.sendMessage(from, { text: '✿ Ya hay una descarga activa. Usa *.anime stop*.' }, { quoted: msg })

      const idx = parseInt(resto[0], 10)
      const slug = busqueda.get(from)?.[idx - 1]
      if (!slug) return sock.sendMessage(from, { text: '✿ Índice inválido. Vuelve a buscar.' }, { quoted: msg })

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
        try {
          const src = elegirFuente((await provider.fetchEpisodeSources(ep.id)).sources)
          let archivo = `${base}.mp4`

          if (src.isM3u8) {
            await ffmpeg(src.url, archivo)
          } else {
            const buf = Buffer.from(await (await fetch(src.url)).arrayBuffer())
            archivo = `${base}.mp4`
            const { writeFileSync } = await import('node:fs')
            writeFileSync(archivo, buf)
          }

          await sock.sendMessage(from, {
            video: readFileSync(archivo),
            mimetype: 'video/mp4',
            fileName: `${info.title} - EP ${ep.number}.mp4`,
            caption: `✿ *${info.title}* — EP ${ep.number}`
          }, { quoted: msg })

          ok++
        } catch {
          fail++
        } finally {
          try { rmSync(`${base}.mp4`, { force: true }) } catch {}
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
