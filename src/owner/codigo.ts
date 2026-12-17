import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT } from '../../core/config.js'
import { proto } from '../../core/baileys.js'
import { publicarDescarga } from '../../core/server.js'
import { ZipWriter } from '../descargas/album.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin, Sock } from '../../core/types.js'

const JID_BOT = '867051314767696@bot'

const IGNORAR = new Set(['node_modules', 'auth_info', 'data', 'database', 'cache', 'tmp'])
const EXT_TEXTO = new Set(['.ts', '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.md', '.txt', '.sh', '.yaml', '.yml'])
const PROTEGIDO = /(^|\/)(\.env[^/]*|firebase-key[^/]*|.*credenciales.*|.*secret.*|.*creds.*|.*llave.*)$/i
// Un .ts con "creds" o "secret" en el nombre es código, no un secreto: sí va en el ZIP
const EXT_CODIGO = /\.(ts|js|mjs|cjs)$/i
const MAX_ARCHIVO = 600 * 1024
const MAX_CARACTERES = Number(process.env.CODIGO_MAX_CARACTERES) || 60000
const TAMANOS_RESPALDO = [15000, 6000]

// Tipos de color del bloque de código de WhatsApp
const DEFAULT = 0, KEYWORD = 1, METHOD = 2, STRING = 3, NUMBER = 4, COMMENT = 5

type Parte = { desde: number; hasta: number; codigo: string }

// Mismo envoltorio que .richtest (el que sí se ve en tu WhatsApp): sin la firma de verificación fija que se copió de Maxi.
// Antes de enviar comprueba que el fork de Baileys no borre campos (p. ej. el bloque de código) al codificar el mensaje:
// si los borra, devuelve false y .codigo cae solo al modo texto en vez de mandar un mensaje con el título y nada más.
export async function enviarRespuestaRica(sock: Sock, from: string, submensajes: Record<string, any>[]): Promise<boolean> {
  if (!from || !submensajes?.length || typeof sock?.relayMessage !== 'function') return false
  const content = {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata: { botResponseId: crypto.randomUUID() }
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          contextInfo: { isForwarded: true, forwardingScore: 1, forwardedAiBotMessageInfo: { botJid: JID_BOT }, forwardOrigin: 4 },
          submessages: submensajes
        }
      }
    }
  }
  try {
    const check: any = proto.Message.decode(proto.Message.encode(proto.Message.fromObject(content)).finish())
    const rica = check.botForwardedMessage?.message?.richResponseMessage
    const completo = submensajes.every((sub, i) => {
      const vuelto = rica?.submessages?.[i]
      if (!vuelto) return false
      if (sub.codeMetadata) return Boolean(vuelto.codeMetadata?.codeBlocks?.length)
      if (sub.messageText) return Boolean(vuelto.messageText)
      return true
    })
    if (!completo) {
      log.warn('Respuesta rica: este fork de Baileys borra campos del mensaje; se usa el modo texto.')
      return false
    }
    await sock.relayMessage(from, content, {})
    return true
  } catch (err) {
    log.warn(`Respuesta rica: falló el envío (${errMsg(err)})`)
    return false
  }
}

const RE_JS = new RegExp(
  [
    "(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)",
    "(\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|`(?:\\\\.|[^`\\\\])*`)",
    "(\\b0x[0-9a-fA-F]+\\b|\\b\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?\\b)",
    "\\b(import|export|from|default|const|let|var|function|async|await|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|try|catch|finally|throw|typeof|instanceof|in|of|null|undefined|true|false|this|static|yield|delete|void|interface|type|enum|implements|public|private|protected|readonly|as|satisfies|declare|namespace|abstract)\\b",
    "([A-Za-z_$][\\w$]*)(?=\\s*\\()"
  ].join("|"),
  "g"
);

const lenguajeDe = (ruta: string) => {
  const ext = path.extname(ruta).slice(1).toLowerCase()
  return ['js', 'mjs', 'cjs', 'ts'].includes(ext) ? 'javascript' : ext || 'txt'
}

function colorear(codigo: string, lenguaje: string) {
  if (!['javascript', 'json'].includes(lenguaje)) return [{ highlightType: DEFAULT, codeContent: codigo }]
  const bloques: { highlightType: number; codeContent: string }[] = []
  const poner = (tipo: number, texto: string) => {
    if (!texto) return
    const ultimo = bloques[bloques.length - 1]
    if (ultimo && ultimo.highlightType === tipo) ultimo.codeContent += texto
    else bloques.push({ highlightType: tipo, codeContent: texto })
  }
  let desde = 0
  RE_JS.lastIndex = 0
  for (let m = RE_JS.exec(codigo); m; m = RE_JS.exec(codigo)) {
    poner(DEFAULT, codigo.slice(desde, m.index))
    const tipo = m[1] !== undefined ? COMMENT : m[2] !== undefined ? STRING : m[3] !== undefined ? NUMBER : m[4] !== undefined ? KEYWORD : METHOD
    poner(tipo, m[0])
    desde = m.index + m[0].length
    if (m[0].length === 0) RE_JS.lastIndex++
  }
  poner(DEFAULT, codigo.slice(desde))
  return bloques
}

// Corta el archivo por líneas en trozos de ~maximo caracteres
function partirCodigo(texto: string, maximo = MAX_CARACTERES): Parte[] {
  const lineas = texto.replace(/\r\n/g, '\n').split('\n')
  const partes: Parte[] = []
  let actual: string[] = []
  let tam = 0
  let inicio = 1
  lineas.forEach((linea, i) => {
    const largo = linea.length + 1
    if (tam + largo > maximo && actual.length) {
      partes.push({ desde: inicio, hasta: i, codigo: actual.join('\n') })
      actual = []
      tam = 0
      inicio = i + 1
    }
    actual.push(linea.length > maximo ? `${linea.slice(0, maximo)} …` : linea)
    tam += Math.min(largo, maximo)
  })
  if (actual.length) partes.push({ desde: inicio, hasta: lineas.length, codigo: actual.join('\n') })
  return partes
}

function listar(dir = ROOT): string[] {
  const rutas: string[] = []
  let entradas: fs.Dirent[]
  try {
    entradas = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return rutas
  }
  for (const e of entradas) {
    const abs = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (!IGNORAR.has(e.name) && !e.name.startsWith('.')) rutas.push(...listar(abs))
      continue
    }
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/')
    if (e.isFile() && EXT_TEXTO.has(path.extname(e.name).toLowerCase()) && !PROTEGIDO.test(rel)) rutas.push(rel)
  }
  return rutas
}

function definesComando(rel: string, nombre: string): boolean {
  const esc = nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`name:\\s*['"]${esc}['"]|aliases:\\s*\\[[^\\]]*['"]${esc}['"]`, 'i')
  try {
    return re.test(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
  } catch {
    return false
  }
}

// Busca por ruta, nombre de archivo, nombre/alias de comando o coincidencia parcial. Devuelve rutas relativas.
function buscar(consulta: string): string[] {
  const q = consulta.trim().replace(/^[./\\]+/, '').replace(/\\/g, '/').toLowerCase()
  if (!q) return []
  const archivos = listar()
  const orden = (a: string, b: string) => a.length - b.length || a.localeCompare(b)
  const por = (filtro: (rel: string) => boolean) => archivos.filter(filtro).sort(orden)

  const exactos = por(r => {
    const l = r.toLowerCase()
    return l === q || l.endsWith(`/${q}`)
  })
  if (exactos.length) return exactos
  const sinExtension = por(r => path.parse(r).name.toLowerCase() === q)
  if (sinExtension.length) return sinExtension
  const deComando = por(r => r.startsWith('src/') && definesComando(r, q))
  if (deComando.length) return deComando
  return por(r => r.toLowerCase().includes(q))
}

// ═════════ .codigo zip: todo el bot en un ZIP ═════════
// Fuera del ZIP: librerías, sesión de WhatsApp, temporales y archivos .env / credenciales.
const FUERA_ZIP = new Set(['node_modules', 'auth_info', '.git', '.npm', '.cache', 'cache', 'tmp', 'bin'])

function listarTodo(dir = ROOT): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const abs = path.join(dir, e.name)
    if (e.isDirectory()) return FUERA_ZIP.has(e.name) ? [] : listarTodo(abs)
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/')
    const secreto = e.name !== '.env.example' && PROTEGIDO.test(rel) && !EXT_CODIGO.test(e.name)
    return e.isFile() && !secreto && !e.name.endsWith('.zip') ? [rel] : []
  })
}

let creandoZip = false

async function crearZip() {
  const marca = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 16).replace(' ', '_').replace(':', '-')
  const name = `MamboProyec-${marca}.zip`
  const file = path.join(os.tmpdir(), 'mambo-codigo.zip') // siempre el mismo: nunca se acumulan
  const zip = new ZipWriter(file)
  const archivos = listarTodo()
  for (const rel of archivos) await zip.add(`MamboProyec-main/${rel}`, await fs.promises.readFile(path.join(ROOT, rel)))
  await zip.close()
  return { file, name, total: archivos.length }
}

interface EnvioOpciones {
  sock: Sock
  from: string
  reply: (c: string | Record<string, any>) => Promise<any>
  rel: string
  texto: string
  desdeParte: number
  forzarTexto: boolean
  prefijo: string
}

// Normalmente el archivo completo va en UN solo mensaje en estilo Meta AI; si WhatsApp lo rechaza se reintenta en trozos más chicos.
async function enviarCodigo({ sock, from, reply, rel, texto, desdeParte, forzarTexto, prefijo }: EnvioOpciones) {
  const lenguaje = lenguajeDe(rel)
  const maxPartes = 3

  const mandarRico = (p: Parte, total: number, n: number) => {
    const titulo = `${rel}${total > 1 ? ` — parte ${n}/${total}` : ''} (líneas ${p.desde}-${p.hasta})`
    return enviarRespuestaRica(sock, from, [
      { messageType: 2, messageText: titulo },
      { messageType: 5, codeMetadata: { codeLanguage: lenguaje, codeBlocks: colorear(p.codigo, lenguaje) } }
    ])
  }

  if (!forzarTexto) {
    for (const tam of [MAX_CARACTERES, ...TAMANOS_RESPALDO]) {
      const partes = partirCodigo(texto, tam)
      const total = partes.length
      const inicio = Math.min(Math.max(1, desdeParte), total)
      const fin = Math.min(total, inicio + maxPartes - 1)
      if (!(await mandarRico(partes[inicio - 1], total, inicio))) continue
      for (let n = inicio + 1; n <= fin; n++) await mandarRico(partes[n - 1], total, n)
      if (fin < total) await reply({ text: `> Faltan ${total - fin} parte(s). Sigue con *${prefijo}codigo ${rel} ${fin + 1}*.` })
      return
    }
  }

  const partes = partirCodigo(texto, 3500)
  const total = partes.length
  const inicio = Math.min(Math.max(1, desdeParte), total)
  const fin = Math.min(total, inicio + 5)
  for (let n = inicio; n <= fin; n++) {
    const p = partes[n - 1]
    await reply({ text: `📄 *${rel}${total > 1 ? ` — parte ${n}/${total}` : ''}* (líneas ${p.desde}-${p.hasta})\n\`\`\`\n${p.codigo}\n\`\`\`` })
  }
  if (fin < total) await reply({ text: `> Faltan ${total - fin} parte(s). Sigue con *${prefijo}codigo ${rel} ${fin + 1} texto*.` })
}

export default {
  name: 'codigo',
  aliases: ['vercodigo', 'verarchivo'],
  description: 'Muestra el código de un comando o archivo del bot',
  usage: '<comando o archivo | zip>',
  dueno: true,
  async run({ sock, from, sender, isGroup, msg, args, usedPrefix, reply }) {
    if (/^\.?zip$/i.test(args.join(' ').trim())) {
      // Lleva todo el código: en un grupo se manda al privado de quien lo pidió
      const destino = isGroup ? sender : from
      if (creandoZip) return reply('⏳ Ya estoy armando un ZIP, espera un momento.')
      creandoZip = true
      try {
        const { file, name, total } = await crearZip()
        const enlace = publicarDescarga(file, name)
        await sock.sendMessage(destino, {
          document: { url: file },
          mimetype: 'application/zip',
          fileName: name,
          caption: `📦 *${total} archivos*\n\n⬇️ Para guardarlo en *Descargas*, abre este enlace en tu navegador (dura 10 min):\n${enlace}\n\n⚠️ Incluye claves escritas en el código: no lo compartas.`
        })
        if (isGroup) await reply({ text: '📩 Te mandé el ZIP al privado.' })
      } catch (err) {
        await reply({ text: `❌ No pude crear el ZIP: ${errMsg(err)}` })
      } finally {
        creandoZip = false
      }
      return
    }

    const fichas = args.filter(Boolean)
    const forzarTexto = fichas.some(f => f.toLowerCase() === 'texto')
    const limpias = fichas.filter(f => f.toLowerCase() !== 'texto')
    let parte = 1
    if (limpias.length > 1 && /^\d+$/.test(limpias[limpias.length - 1])) parte = Number(limpias.pop())
    const consulta = limpias.join(' ')

    if (!consulta) {
      return reply({ text: `📄 Uso: *${usedPrefix}codigo <comando o archivo>*\n> Ejemplos: *${usedPrefix}codigo kiss*, *${usedPrefix}codigo hug*, *${usedPrefix}codigo core/style.ts*, *${usedPrefix}codigo kiss texto* (sin formato rico). Todo el archivo va en un solo mensaje.\n> Todo el bot: *${usedPrefix}codigo zip*` })
    }

    const hallados = buscar(consulta)
    if (!hallados.length) return reply({ text: `❌ No encontré ningún archivo ni comando que coincida con *${consulta}*.` })
    if (hallados.length > 1) {
      const lista = hallados.slice(0, 12).map(r => `• ${r}`).join('\n')
      return reply({ text: `🔎 Hay ${hallados.length} archivos parecidos, escribe la ruta completa:\n${lista}${hallados.length > 12 ? '\n…' : ''}` })
    }

    const rel = hallados[0]
    const abs = path.join(ROOT, rel)
    try {
      const { size } = fs.statSync(abs)
      if (size > MAX_ARCHIVO) {
        await reply({ text: `📦 *${rel}* pesa ${(size / 1024).toFixed(0)} KB, es demasiado para mostrarlo en pantalla. Te lo mando como archivo.` })
        await sock.sendMessage(from, { document: { url: abs }, mimetype: 'text/plain', fileName: path.basename(rel) }, { quoted: msg })
        return
      }
      await enviarCodigo({ sock, from, reply, rel, texto: fs.readFileSync(abs, 'utf8'), desdeParte: parte, forzarTexto, prefijo: usedPrefix })
    } catch (err) {
      await reply({ text: `❌ No pude leer *${rel}*: ${errMsg(err)}` })
    }
  }
} satisfies Plugin
