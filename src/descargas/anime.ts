import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Plugin } from '../../core/types.js'

/* ── autodeps ─────────────────────────────────────────────────────────────
   Zoro murió (-> AniWatch -> HiAnime, cerrado marzo 2026).
   AnimeKai (anikai.*) está caído y rotando dominios. AnimePahe sigue vivo:
   es el principal, con los otros dos como respaldo.
   La librería se carga dinámicamente: si node_modules se vació, se reinstala. */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'
const PAQUETE = '@consumet/extensions'
const ENTRADA = 'node_modules/@consumet/extensions/dist/index.js'

let ANIME: any = null
let META: any = null
let FFMPEG = 'ffmpeg'
let init: Promise<void> | null = null
let listo = false

function raiz(): string {
  const inicios = [process.env.ANIME_ROOT, process.cwd(), dirname(process.argv[1] ?? process.cwd())]
  for (const ini of inicios) {
    if (!ini) continue
    let dir = ini
    for (let i = 0; i < 6; i++) {
      if (existsSync(join(dir, 'package.json'))) return dir
      const up = dirname(dir)
      if (up === dir) break
      dir = up
    }
  }
  return process.cwd()
}

function npmBin(): string | null {
  for (const c of [process.env.NPM_BIN, 'npm', 'pnpm', 'yarn'].filter(Boolean) as string[]) {
    if (spawnSync(c, ['--version'], { stdio: 'ignore' }).status === 0) return c
  }
  return null
}

function instalar(dir: string, paquetes: string[]): Promise<void> {
  return new Promise((res, rej) => {
    const bin = npmBin()
    if (!bin) return rej(new Error('no hay npm/pnpm/yarn en el PATH'))

    const args = bin.endsWith('yarn')
      ? ['add', ...paquetes]
      : ['i', ...paquetes, '--no-save', '--no-package-lock', '--no-audit', '--no-fund', '--loglevel=error']

    const p = spawn(bin, args, { cwd: dir, env: { ...process.env, NODE_ENV: '' } })
    let salida = ''
    const reloj = setTimeout(() => p.kill('SIGKILL'), 240_000)

    p.stdout.on('data', d => (salida += d))
    p.stderr.on('data', d => (salida += d))
    p.on('close', c => {
      clearTimeout(reloj)
      c === 0 ? res() : rej(new Error(`(${bin}) ${salida.slice(-300)}`))
    })
  })
}

async function cargar(ruta: string): Promise<any> {
  return import(process.platform === 'win32' ? pathToFileURL(ruta).href : ruta)
}

function hayFfmpegSistema(): boolean {
  return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
}

async function resolverFfmpeg(dir: string): Promise<string> {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH
  if (hayFfmpegSistema()) return 'ffmpeg'

  try {
    const inst = await cargar(join(dir, 'node_modules/@ffmpeg-installer/ffmpeg/index.js'))
    const ruta = (inst.default ?? inst).path
    if (ruta && existsSync(ruta)) return ruta
  } catch { /* cae al fallback */ }

  const estatico = join(dir, 'node_modules/ffmpeg-static/index.js')
  if (existsSync(estatico)) {
    const f = await cargar(estatico)
    if (typeof f.default === 'string') return f.default
  }
  return 'ffmpeg'
}

async function asegurar(): Promise<void> {
  if (init) return init

  init = (async () => {
    const dir = raiz()
    const entrada = join(dir, ENTRADA)

    if (!existsSync(entrada)) {
      if (!existsSync(join(dir, 'node_modules'))) mkdirSync(join(dir, 'node_modules'), { recursive: true })
      await instalar(dir, [`${PAQUETE}@latest`])
    }

    const mod = await cargar(entrada)
    ANIME = mod.ANIME ?? mod.default?.ANIME
    META = mod.META ?? mod.default?.META
    if (!ANIME?.AnimePahe) throw new Error('el paquete no expone ANIME.AnimePahe')

    FFMPEG = await resolverFfmpeg(dir)
    listo = true
  })()

  init.catch(() => { init = null }) // si falla, el próximo comando reintenta
  return init
}

/* ── providers ────────────────────────────────────────────────────────── */

type ProvKey = 'animepahe' | 'animekai' | 'hianime'
const ORDEN: ProvKey[] = ['animepahe', 'animekai', 'hianime']

// dominios vivos por defecto; se sobreescriben con ANIME_BASE_<PROV>
const BASE_POR_DEFECTO: Record<ProvKey, string> = {
  animepahe: 'https://animepahe.com', // .pw y .org también sirven
  animekai: 'https://anikai.to',      // caído, rotando
  hianime: 'https://hianime.to'       // cerrado marzo 2026
}

function baseDe(key: ProvKey): string {
  return process.env[`ANIME_BASE_${key.toUpperCase()}`] ?? BASE_POR_DEFECTO[key]
}

function nuevoProvider(key: ProvKey): any {
  const p =
    key === 'animepahe' ? new ANIME.AnimePahe() :
    key === 'animekai' ? new ANIME.AnimeKai() :
    new ANIME.Hianime()

  p.baseUrl = baseDe(key)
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

    const p = spawn(FFMPEG, [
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

// AniList resuelve erratas: "Ciberpunk Edruners" -> "Cyberpunk: Edgerunners"
async function corregirTitulo(bruto: string): Promise<string | null> {
  if (!META?.Anilist || bruto.length < 4) return null
  try {
    const r = await new META.Anilist().search(bruto)
    const t = r?.results?.[0]?.title
    const limpio = t?.english ?? t?.romaji
    return limpio && limpio.toLowerCase() !== bruto.toLowerCase() ? limpio : null
  } catch {
    return null
  }
}

export default {
  name: 'anime',
  aliases: ['an'],
  description: 'Buscar y descargar anime completo',
  async run({ sock, from, msg }) {
    const texto = msg.message?.conversation || msg.message?.extendedTextMessage?.text || ''
    const partes = texto.trim().split(/\s+/).slice(1)

    const VERBOS = new Set(['buscar', 'dl', 'descargar', 'stop', 'deps'])
    let sub = (partes[0] ?? '').toLowerCase()
    let resto = partes.slice(1)

    // sin verbo => todo es título
    if (sub && !VERBOS.has(sub)) { resto = partes; sub = 'buscar' }

    // las banderas no van en la búsqueda
    const arg = resto.filter(a => !a.startsWith('--')).join(' ').trim()

    // ── DEPS ──────────────────────────────────────────────────
    if (sub === 'deps') {
      const dir = raiz()
      if (resto[0] === '--reparar') {
        rmSync(join(dir, 'node_modules', PAQUETE), { recursive: true, force: true })
        init = null
        listo = false
        try { await asegurar() } catch (e: any) {
          return sock.sendMessage(from, { text: `✿ Reparación fallida:\n\`${e.message}\`` }, { quoted: msg })
        }
      }
      const bases = ORDEN.map(k => `${k}: ${baseDe(k)}`).join('\n> ')
      return sock.sendMessage(from, {
        text: `✿ *deps*\n> node: ${process.version}\n> raíz: \`${dir}\`\n> ${PAQUETE}: ${existsSync(join(dir, ENTRADA)) ? 'OK' : 'FALTA'}\n> ffmpeg: ${hayFfmpegSistema() ? 'sistema' : FFMPEG === 'ffmpeg' ? 'no' : 'empaquetado'}\n> npm: ${npmBin() ?? 'no'}\n> orden: ${ORDEN.join(' > ')}\n> ${bases}`
      }, { quoted: msg })
    }

    // ── BUSCAR ────────────────────────────────────────────────
    if (!sub || sub === 'buscar') {
      if (!arg) return sock.sendMessage(from, { text: '✿ Uso: *.anime buscar* <título>' }, { quoted: msg })

      let aviso: any = null
      if (!listo) aviso = await sock.sendMessage(from, { text: '✿ Preparando dependencias…' }, { quoted: msg })
      try {
        await asegurar()
      } catch (e: any) {
        return sock.sendMessage(from, { text: `✿ No pude preparar las dependencias:\n\`${e.message}\`\n\n> Decláralas en el package.json y redeploya.` }, { quoted: msg })
      }
      if (aviso) { try { await sock.sendMessage(from, { delete: aviso.key }) } catch {} }

      const fallos: string[] = []
      let prov: ProvKey | null = null
      let top: any[] = []
      let usada = arg

      const intentar = async (consultas: string[]) => {
        for (const key of ORDEN) {
          for (const q of consultas) {
            try {
              const r = await buscarEn(key, q)
              if (r.length) { prov = key; top = r.slice(0, 10); usada = q; return true }
            } catch (e: any) {
              fallos.push(`${key}: ${String(e?.message ?? e).slice(0, 80)}`)
            }
          }
        }
        return false
      }

      // 1) tal cual  2) sin el número final  3) con el título corregido por AniList
      const consultas = [arg]
      const sinNumero = arg.replace(/\s+\d{1,4}$/, '').trim()
      if (sinNumero && sinNumero !== arg) consultas.push(sinNumero)

      let ok = await intentar(consultas)
      if (!ok) {
        const corregido = await corregirTitulo(sinNumero || arg)
        if (corregido) ok = await intentar([corregido])
      }

      if (!prov || !ok) {
        const cola = fallos.length ? `\n\n> ${[...new Set(fallos)].slice(-3).join('\n> ')}` : ''
        return sock.sendMessage(from, {
          text: `✿ Sin resultados para *${arg}*.${cola}\n\n> Revisa la ortografía o prueba otro título.`
        }, { quoted: msg })
      }

      busqueda.set(from, { prov, ids: top.map(x => x.id) })

      const lista = top
        .map((x, i) => `*${i + 1}.* ${x.title}${x.releaseDate ? ` _(${x.releaseDate})_` : ''}`)
        .join('\n')
      const nota = usada !== arg ? ` · busqué "${usada}"` : ''

      return sock.sendMessage(from, {
        text: `✿ \`\`\`##\`\`\` *Resultados* _(${prov}${nota})_\n\n${lista}\n\n> Responde *.anime dl <número>* para descargar.`
      }, { quoted: msg })
    }

    // ── DESCARGAR ─────────────────────────────────────────────
    if (sub === 'dl' || sub === 'descargar') {
      if (jobs.has(from)) return sock.sendMessage(from, { text: '✿ Ya hay una descarga activa. Usa *.anime stop*.' }, { quoted: msg })

      const idx = parseInt(resto[0], 10)
      const cache = busqueda.get(from)
      const slug = cache?.ids[idx - 1]
      if (!cache || !slug) return sock.sendMessage(from, { text: '✿ Índice inválido. Vuelve a buscar.' }, { quoted: msg })

      try { await asegurar() } catch (e: any) {
        return sock.sendMessage(from, { text: `✿ Deps incompletas: \`${e.message}\`` }, { quoted: msg })
      }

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
      let okEp = 0, fail = 0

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
            if (!r.body) throw new Error('respuesta vacía')
            await pipeline(Readable.fromWeb(r.body as any), createWriteStream(archivo)) // directo al disco
          }

          const peso = statSync(archivo).size
          const nombre = `${info.title} - EP ${ep.number}.mp4`
          const media = { url: archivo } // se envía leyendo el archivo por partes, sin cargarlo entero en RAM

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

          okEp++
        } catch {
          fail++
        } finally {
          try { rmSync(archivo, { force: true }) } catch {}
        }

        await sock.sendMessage(from, {
          text: `✿ \`\`\`##\`\`\` Progreso *${i + 1}/${lote.length}*\n> OK: ${okEp} · Fallos: ${fail}`,
          edit: sent.key
        })

        await esperar(DELAY_MS)
      }

      jobs.delete(from)
      return sock.sendMessage(from, {
        text: `✿ \`\`\`##\`\`\` *${job.stop ? 'Detenido' : 'Completado'}*\n> ${okEp} enviados · ${fail} fallidos`
      }, { quoted: msg })
    }

    // ── STOP ──────────────────────────────────────────────────
    if (sub === 'stop') {
      const job = jobs.get(from)
      if (!job) return sock.sendMessage(from, { text: '✿ No hay descargas activas.' }, { quoted: msg })
      job.stop = true
      return sock.sendMessage(from, { text: '✿ Deteniendo tras el episodio actual…' }, { quoted: msg })
    }

    return sock.sendMessage(from, { text: '✿ Uso: *.anime <título>* · *.anime buscar <título>* · *.anime dl <n> [--desde=1 --hasta=12]* · *.anime stop* · *.anime deps*' }, { quoted: msg })
  }
} satisfies Plugin
