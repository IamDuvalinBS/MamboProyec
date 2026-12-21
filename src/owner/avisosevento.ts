import { config } from '../../core/config.js'
import { FIRMA } from '../../core/style.js'
import { log, errMsg } from '../../core/logger.js'
import * as Gacha from '../../core/GachaBase.js'
import type { Plugin } from '../../core/types.js'
import { col } from '../../core/database.js'
import { cargarEvento, eventoActivo, eventoRestante } from '../trabajos/pesca.js'
import { formatTime } from '../../core/utils.js'

// .avisos · UPDATES - AVISOS
// Página dentro del chat (igual que el harem) con las novedades del bot y un botón al canal oficial.
// Se publican con .addaviso; cada #Sección nueva crea su pestaña sola.
//
// Formato dentro de "texto" (el de WhatsApp + subrayados extra):
//   *negrita*   _cursiva_   ~tachado~   `código`   > cita (al inicio de la línea)
//   ```texto```  subrayado fino; si va al inicio del texto es el título grande centrado
//   __texto__    subrayado ondulado
//   ==texto==    marcador (resaltado suave)
//   ++texto++    subrayado doble

export interface Aviso {
  fecha: string
  tipo: 'UPDATE' | 'AVISO' | 'EVENTO'
  titulo: string
  texto: string
  seccion?: string
}

export const SECCION_DEFECTO = 'Economía'

// ═════════ Formato del texto ═════════
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

const COLORES = 6 // clases c0..c5 del CSS

/** Convierte el texto de un aviso a HTML: se escapa primero y luego se aplican las marcas. */
function formato(raw: string): string {
  const guardados: string[] = []
  const guardar = (html: string) => `\u0000${guardados.push(html) - 1}\u0000`
  let n = 0
  let s = esc(raw)

  // 1) Bloques que no deben formatearse por dentro
  s = s.replace(/```([\s\S]+?)```/g, (_, t: string) => guardar(`<span class="sub c${n++ % COLORES}">${t.trim()}</span>`))
  s = s.replace(/`([^`\n]+)`/g, (_, t: string) => guardar(`<code>${t}</code>`))

  // 2) Marcas de a dos caracteres (antes que las de uno, para que "__" no se confunda con "_")
  const doble = (marca: string, clase: string) => {
    const m = marca.replace(/[+*?^$.()[\]{}|\\]/g, '\\$&')
    s = s.replace(new RegExp(`${m}(?!\\s)([^\\n]+?)(?<!\\s)${m}`, 'g'), (_, t: string) => `<span class="${clase} c${n++ % COLORES}">${t}</span>`)
  }
  doble('__', 'ond')
  doble('==', 'mar')
  doble('++', 'dob')

  // 3) Marcas de WhatsApp (no se activan dentro de palabras: snake_case, 2*3, etc.)
  const una = (marca: string, etiqueta: string) => {
    const m = marca === '*' ? '\\*' : marca
    s = s.replace(new RegExp(`(^|[^\\p{L}\\p{N}${m}])${m}(?!\\s)([^\\n${m}]+?)(?<!\\s)${m}(?![\\p{L}\\p{N}])`, 'gu'), (_, pre: string, t: string) => `${pre}<${etiqueta}>${t}</${etiqueta}>`)
  }
  una('*', 'b')
  una('_', 'i')
  una('~', 's')

  // 4) Citas y saltos de línea
  s = s
    .split('\n')
    .map(l => (/^&#62;\s?/.test(l) ? `<blockquote>${l.replace(/^&#62;\s?/, '')}</blockquote>` : l))
    .join('\n')
    .replace(/<\/blockquote>\n(?=<blockquote>)/g, '</blockquote>')
    .replace(/\n(?=<blockquote>)/g, '')
    .replace(/(<\/blockquote>)\n/g, '$1')
    .replace(/\n/g, '<br>')

  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => guardados[Number(i)])
}

// ═════════ Página ═════════
const CLASE_TIPO = { UPDATE: 'up', AVISO: 'av', EVENTO: 'ev' } as const
const ETIQ_TIPO = { UPDATE: '🚀 UPDATE', AVISO: '📣 AVISO', EVENTO: '🎄 EVENTO' } as const
const ICONO_TIPO = { UPDATE: '🚀', AVISO: '📣', EVENTO: '🎄' } as const

export function htmlAvisos(avisos: Aviso[], canal: string, banner = ''): string {
  const tarjeta = (a: Aviso) => {
    // Si el texto empieza con ```TÍTULO```, ese es el único título (grande y centrado)
    const m = a.texto.match(/^\s*```([\s\S]+?)```[ \t]*(\p{Extended_Pictographic}\uFE0F?)?\s*/u)
    const titulo = m ? `<h2 class="hero"><span>${esc(m[1].trim())}</span> ${m[2] || ''}</h2>` : `<h2>${esc(a.titulo)}</h2>`
    return `<article class="card">
<div class="top"><span class="tag ${CLASE_TIPO[a.tipo]}">${ETIQ_TIPO[a.tipo]}</span><time>${esc(a.fecha)}</time></div>
${titulo}
<div class="txt">${formato(m ? a.texto.slice(m[0].length) : a.texto)}</div></article>`
  }

  // Una pestaña por sección, en el orden del aviso más nuevo de cada una
  const secciones = new Map<string, { nombre: string; avisos: Aviso[] }>()
  for (const a of avisos) {
    const nombre = a.seccion || SECCION_DEFECTO
    const clave = nombre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    if (!secciones.has(clave)) secciones.set(clave, { nombre, avisos: [] })
    secciones.get(clave)!.avisos.push(a)
  }
  const lista = [...secciones.values()]
  const radios = lista.map((_, i) => `<input type="radio" name="sec" id="s${i}"${i ? '' : ' checked'}>`).join('')
  const pestanas = lista.map((x, i) => `<label for="s${i}">${esc(x.nombre)}</label>`).join('')
  const paneles = lista.map((x, i) => `<section id="p${i}">${x.avisos.map(tarjeta).join('')}</section>`).join('')
  const reglas = lista.map((_, i) => `#s${i}:checked~main #p${i}{display:grid}#s${i}:checked~nav label[for=s${i}]{background:#e9eef7;color:#0e1420}`).join('')
  const tarjetas = paneles
  const cinta = banner ? `<div class="evt">🎄 ${esc(banner)}</div>` : ''
  const boton = canal ? `<a class="btn" href="${esc(canal)}" target="_blank" rel="noopener">📢 IR AL CANAL OFICIAL</a>` : ''
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--sub:#8da9b9}
html,body{overflow-x:hidden;background:#0e1420;color:#e9eef7;font-family:sans-serif;line-height:1.5}
header{padding:16px 12px 12px;text-align:center;background:linear-gradient(#1a2440,#0e1420);border-bottom:1px solid #26314d}
header h1{font-size:19px;letter-spacing:.5px}header p{font-size:12px;color:#93a0bb;margin-top:2px}
main{padding:10px 10px 84px;display:grid;gap:10px}
.card{background:#151c2c;border:1px solid #26314d;border-radius:14px;padding:12px;animation:entra .4s both}
.top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
.tag{font-size:10px;font-weight:bold;padding:2px 8px;border-radius:99px;letter-spacing:.4px}
.tag.up{background:rgba(124,196,255,.18);color:#a9d8ff}.tag.av{background:rgba(255,216,107,.18);color:#ffe29a}.tag.ev{background:rgba(139,224,164,.18);color:#a9ecc0}
.evt{margin:10px 12px 0;padding:9px 12px;border-radius:12px;background:rgba(139,224,164,.14);border:1px solid rgba(139,224,164,.35);color:#c4f3d3;font-size:13px;text-align:center}
time{font-size:11px;color:#8794ae}
h2{font-size:15px;margin-bottom:6px;overflow-wrap:anywhere}
.txt{font-size:13.5px;overflow-wrap:anywhere}
b{font-weight:700;color:#fff}s{opacity:.6}
code{font-family:monospace;font-size:12.5px;background:rgba(255,255,255,.08);padding:1px 5px;border-radius:5px}
blockquote{border-left:3px solid #3b4a72;padding-left:8px;margin:4px 0;color:#c3cde0}
.mar,.ond,.dob{color:inherit;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.sub{text-decoration:underline;text-decoration-color:var(--sub);text-decoration-thickness:2px;text-underline-offset:4px}
.hero{text-align:center;font-size:21px;font-weight:700;margin:10px 0 14px}
.hero span{display:inline-block;padding-bottom:6px;border-bottom:2px solid var(--sub)}
input[name=sec]{position:absolute;opacity:0}
nav{display:flex;gap:8px;overflow-x:auto;padding:10px 10px 0}
nav label{flex:none;padding:6px 14px;border-radius:99px;border:1px solid #26314d;font-size:13px;font-weight:bold;cursor:pointer}
main section{display:none;gap:10px}
${reglas}
.mar{padding:0 2px;border-radius:3px;background:linear-gradient(transparent 45%,var(--b) 45%,var(--b) 92%,transparent 92%)}
.ond{text-decoration:underline wavy var(--l);text-underline-offset:4px;text-decoration-thickness:1.5px}
.dob{text-decoration:underline double var(--l);text-underline-offset:3px}
.c0{--b:rgba(255,216,107,.26);--l:rgba(255,216,107,.75);--s:#ffe27a;--s2:#ff9cc2}
.c1{--b:rgba(124,196,255,.26);--l:rgba(124,196,255,.75);--s:#8fd3ff;--s2:#ffe27a}
.c2{--b:rgba(255,158,199,.26);--l:rgba(255,158,199,.75);--s:#ff9cc2;--s2:#7fe0f0}
.c3{--b:rgba(139,224,164,.26);--l:rgba(139,224,164,.75);--s:#9be8b0;--s2:#c4a5ff}
.c4{--b:rgba(196,165,255,.26);--l:rgba(196,165,255,.75);--s:#cdb3ff;--s2:#7fe0f0}
.c5{--b:rgba(255,178,122,.26);--l:rgba(255,178,122,.75);--s:#ffbd8a;--s2:#8fd3ff}
.bar{position:fixed;left:0;right:0;bottom:0;padding:10px 12px;background:linear-gradient(transparent,#0e1420 35%);text-align:center}
.btn{display:block;max-width:420px;margin:0 auto;padding:12px;border-radius:12px;background:#25d366;color:#06210f;font-weight:bold;font-size:14px;text-decoration:none}
footer{text-align:center;font-size:10px;color:#6f7c96;padding:4px 0 8px}
@keyframes entra{from{opacity:0;transform:translateY(12px)}}
</style></head><body>
<header><h1>📣 UPDATES · AVISOS</h1><p>Novedades de ${esc(config.botNameShort)}</p></header>
${cinta}${radios}<nav>${pestanas}</nav><main>${tarjetas || '<p style="text-align:center;color:#93a0bb;padding:30px 0">Todavía no hay avisos.</p>'}<footer>${esc(FIRMA)}</footer></main>
<div class="bar">${boton}</div></body></html>`
}

// ═════════ Avisos guardados en la base de datos ═════════
const DOC_AVISOS = 'avisos'
const MAX_AVISOS = 30
const memoria: { lista: Aviso[] | null } = { lista: null }

export async function listarAvisos(): Promise<Aviso[]> {
  if (memoria.lista) return memoria.lista
  try {
    const d: any = await col('config').findOne({ _id: DOC_AVISOS as any })
    memoria.lista = Array.isArray(d?.lista) ? d.lista : []
  } catch (err) {
    log.warn('avisos cargar:', errMsg(err))
    memoria.lista = []
  }
  return memoria.lista!
}

async function guardarAvisos(lista: Aviso[]) {
  memoria.lista = lista
  await col('config').updateOne({ _id: DOC_AVISOS as any }, { $set: { lista } }, { upsert: true })
}

export async function agregarAviso(a: Aviso): Promise<number> {
  const lista = [a, ...(await listarAvisos())].slice(0, MAX_AVISOS)
  await guardarAvisos(lista)
  return lista.length
}

export async function borrarTodos(): Promise<number> {
  const total = (await listarAvisos()).length
  await guardarAvisos([])
  return total
}

export async function borrarAviso(n: number): Promise<Aviso | null> {
  const lista = [...(await listarAvisos())]
  if (!Number.isInteger(n) || n < 1 || n > lista.length) return null
  const [quitado] = lista.splice(n - 1, 1)
  await guardarAvisos(lista)
  return quitado
}

// ═════════ Comando ═════════
const resumenTexto = (canal: string, AVISOS: Aviso[]) =>
  `📣 *UPDATES - AVISOS*\n${AVISOS.slice(0, 3).map(a => `> ${ICONO_TIPO[a.tipo]} ${a.titulo} · ${a.fecha}`).join('\n') || '> Todavía no hay avisos.'}${canal ? `\n\n📢 Canal oficial: ${canal}` : ''}`

export default {
  name: 'avisosevento',
  aliases: ['paginaavisos'],
  description: 'Ver los avisos y novedades del bot',
  owner: true,
  async run({ sock, from, msg, reply }) {
    const canal = config.channelLink
    await cargarEvento()
    const lista = await listarAvisos()
    const banner = eventoActivo() ? `EVENTO DE PESCA ACTIVO · termina en ${formatTime(eventoRestante())}` : ''
    const html = htmlAvisos(lista, canal, banner)
    const resumen = (banner ? `🎄 *${banner}*\n\n` : '') + resumenTexto(canal, lista)
    try {
      // whatsapp.com va como fuente de confianza para que el botón del canal pueda abrirse desde la página
      const fuentes = ['astabot.hidenplay.net', 'unpkg.com', 'cdn.jsdelivr', 'whatsapp.com']
      if (await Gacha.enviarHtmlEmbebido({ sock, from, msg, titulo: '📣 Updates - Avisos', html, pestana: 'AVISOS', fuentes })) return
      // Respaldo 1: botón con enlace a la página
      const url = Gacha.publicarHtml(html)
      if (url && typeof sock.sendMixedButtons === 'function') {
        return await sock.sendMixedButtons(from, resumen, [
          { name: 'cta_url', params: { display_text: '📣 Abrir avisos', url, merchant_url: url } },
          ...(canal ? [{ name: 'cta_url', params: { display_text: '📢 Canal oficial', url: canal, merchant_url: canal } }] : [])
        ], { footer: FIRMA, quoted: msg })
      }
      if (typeof sock.sendHtml === 'function') return await sock.sendHtml(from, html, [], msg, {})
    } catch (err) {
      log.warn('avisos:', errMsg(err))
    }
    // Respaldo 2: texto
    return reply(resumen)
  }
} satisfies Plugin
