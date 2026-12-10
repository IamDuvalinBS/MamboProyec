import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../../core/config.js'
import { log, errMsg } from '../../core/logger.js'
import type { Plugin, Sock } from '../../core/types.js'

const SIGNATURE_B64 =
  "TklYRUwuTWVzc2FnZUJ1aWxkZXJWNC44LVZlcmlmaWNhdGlvblNpZ25hdHVyZS5NZXRhZGF0YXcJdgmzQZeb4w==";
const CERT_CHAIN_B64 = [
  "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"
];

const FIRMA_BOT = Buffer.from(SIGNATURE_B64, 'base64')
const CADENA_BOT = CERT_CHAIN_B64.map(item => Buffer.from(item, 'base64'))
const JID_BOT = '867051314767696@bot'

const IGNORAR = new Set(['node_modules', 'auth_info', 'data', 'database', 'cache', 'tmp'])
const EXT_TEXTO = new Set(['.ts', '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.md', '.txt', '.sh', '.yaml', '.yml'])
const PROTEGIDO = /(^|\/)(\.env[^/]*|firebase-key[^/]*|.*credenciales.*|.*secret.*|.*creds.*|.*llave.*)$/i
const MAX_ARCHIVO = 600 * 1024
const MAX_CARACTERES = Number(process.env.CODIGO_MAX_CARACTERES) || 60000
const TAMANOS_RESPALDO = [15000, 6000]

// Tipos de color del bloque de código de WhatsApp
const DEFAULT = 0, KEYWORD = 1, METHOD = 2, STRING = 3, NUMBER = 4, COMMENT = 5

type Parte = { desde: number; hasta: number; codigo: string }

export async function enviarRespuestaRica(sock: Sock, from: string, submensajes: Record<string, any>[]): Promise<boolean> {
  if (!from || !submensajes?.length || typeof sock?.relayMessage !== 'function') return false
  const responseId = `AstaRica_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
  const messageId = typeof sock.generateMessageTag === 'function' ? await sock.generateMessageTag() : crypto.randomBytes(8).toString('hex').toUpperCase()
  try {
    await sock.relayMessage(
      from,
      {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2,
          botMetadata: {
            messageDisclaimerText: '',
            botResponseId: responseId,
            verificationMetadata: { proofs: [{ version: 1, useCase: 1, signature: FIRMA_BOT, certificateChain: CADENA_BOT }] }
          }
        },
        botForwardedMessage: {
          message: {
            richResponseMessage: {
              messageType: 1,
              submessages: submensajes,
              contextInfo: { forwardingScore: 1, isForwarded: true, forwardedAiBotMessageInfo: { botJid: JID_BOT }, forwardOrigin: 4 }
            }
          }
        }
      },
      { messageId }
    )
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
  return ['js', 'mjs', 'cjs'].includes(ext) ? 'js' : ext || 'txt'
}

function colorear(codigo: string, lenguaje: string) {
  if (!['js', 'ts', 'json'].includes(lenguaje)) return [{ highlightType: DEFAULT, codeContent: codigo }]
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
  usage: '<comando o archivo>',
  owner: true,
  async run({ sock, from, msg, args, usedPrefix, reply }) {
    const fichas = args.filter(Boolean)
    const forzarTexto = fichas.some(f => f.toLowerCase() === 'texto')
    const limpias = fichas.filter(f => f.toLowerCase() !== 'texto')
    let parte = 1
    if (limpias.length > 1 && /^\d+$/.test(limpias[limpias.length - 1])) parte = Number(limpias.pop())
    const consulta = limpias.join(' ')

    if (!consulta) {
      return reply({ text: `📄 Uso: *${usedPrefix}codigo <comando o archivo>*\n> Ejemplos: *${usedPrefix}codigo kiss*, *${usedPrefix}codigo hug*, *${usedPrefix}codigo core/style.ts*, *${usedPrefix}codigo kiss texto* (sin formato rico). Todo el archivo va en un solo mensaje.` })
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
