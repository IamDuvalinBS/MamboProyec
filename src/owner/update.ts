// .update = baja lo nuevo de GitHub (git fetch + merge), instala dependencias si cambiaron y reinicia el bot.
// Funciona en Termux, VPS, Railway y Render (solo dueños). Con `npm start` el supervisor lo vuelve a encender.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ROOT, config } from '../../core/config.js'
import { card } from '../../core/style.js'
import { restartBot, sleep } from '../../core/utils.js'
import { log, errMsg } from '../../core/logger.js'
import { generateWAMessageFromContent, proto } from '../../core/baileys.js'
import type { Plugin, Sock, Msg } from '../../core/types.js'

const execFileAsync = promisify(execFile)
const MAX_OUTPUT = 1500
const MAX_LIST = 12

let running = false

const isWin = process.platform === 'win32'
const cut = (text: string) => (text.length > MAX_OUTPUT ? `…${text.slice(-MAX_OUTPUT)}` : text)
const detail = (e: any) => String(e?.stderr || e?.message || e)

// Busca el npm-cli.js de este Node. Así npm se ejecuta con el propio Node, sin depender del PATH ni de npm.cmd (Windows).
function npmCliPath(): string | null {
  const nodeDir = path.dirname(process.execPath)
  const candidates = [
    process.env.npm_execpath,
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  ]
  return candidates.find(c => c && /npm-cli\.js$/i.test(c) && fs.existsSync(c)) || null
}

// Ejecuta un comando en la carpeta del bot. npm se lanza con el propio Node; si no se encuentra el npm-cli.js,
// en Windows se usa npm.cmd con shell.
async function run(command: string, args: string[], timeoutMs = 120_000): Promise<string> {
  let cmd = command
  let argv = args
  let shell = false
  if (command === 'npm') {
    const cli = npmCliPath()
    if (cli) {
      cmd = process.execPath
      argv = [cli, ...args]
    } else if (isWin) {
      cmd = 'npm.cmd'
      shell = true
    }
  }
  const { stdout, stderr } = await execFileAsync(cmd, argv, {
    cwd: ROOT,
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
    shell,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  })
  return `${stdout}${stderr}`.trim()
}

// De dónde traer los cambios: remoto "origin" → cualquier otro remoto → GIT_REMOTE_URL → URL con RENDER_GIT_REPO_SLUG.
// Render clona el repo pero no deja "origin": en ese caso se usa la URL directo en fetch, sin tocar la configuración de git.
async function githubRemote(): Promise<string> {
  let remotes: string[] = []
  try { remotes = (await run('git', ['remote'], 15_000)).split(/\s+/).filter(Boolean) } catch {}
  if (remotes.includes('origin')) return 'origin'
  if (remotes.length) return remotes[0]
  const url = String(process.env.GIT_REMOTE_URL || '').trim()
  if (url) return url
  const slug = String(process.env.RENDER_GIT_REPO_SLUG || '').trim().replace(/^\/+|\/+$/g, '')
  if (/^[\w.-]+\/[\w.-]+$/.test(slug)) return `https://github.com/${slug}.git`
  throw Object.assign(new Error('sin remoto de git'), { stderr: 'No hay remoto de git configurado (sin origin ni GIT_REMOTE_URL).' })
}

// Rama a actualizar. Render y otros hostings dejan git "sin rama" (HEAD separado): por eso fetch + merge y no `git pull`.
async function githubBranch(remote: string): Promise<string> {
  try {
    const current = (await run('git', ['symbolic-ref', '--short', '-q', 'HEAD'], 15_000)).trim()
    if (current) return current
  } catch {}
  for (const v of [process.env.GIT_BRANCH, process.env.RENDER_GIT_BRANCH]) if (v) return v
  try {
    const r = await run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], 15_000)
    const name = r.trim().replace(/^origin\//, '')
    if (name) return name
  } catch {}
  try {
    const r = await run('git', ['ls-remote', '--symref', remote, 'HEAD'], 30_000)
    const m = r.match(/ref:\s+refs\/heads\/(\S+)\s+HEAD/)
    if (m) return m[1]
  } catch {}
  return 'main'
}

// Trae lo nuevo sin depender de estar en una rama. --autostash guarda y devuelve los cambios locales en vez de rechazar el update.
async function pullChanges(): Promise<void> {
  const remote = await githubRemote()
  const branch = await githubBranch(remote)
  await run('git', ['fetch', remote, branch])
  try {
    await run('git', ['merge', '--ff-only', '--autostash', 'FETCH_HEAD'])
  } catch (e) {
    // Git viejo sin --autostash: se reintenta sin esa opción.
    if (/unknown option|unrecognized|usage: git merge/i.test(detail(e))) await run('git', ['merge', '--ff-only', 'FETCH_HEAD'])
    else throw e
  }
}

function gitHint(text: string): string {
  if (/fast-forward|diverg|unrelated histories/i.test(text)) return 'El bot tiene cambios propios que chocan con GitHub (se editó algo directamente en el servidor).'
  if (/would be overwritten|local changes|conflict/i.test(text)) return 'Hay archivos modificados en el bot que chocan con los de GitHub.'
  if (/could not resolve host|unable to access|timed out|timeout|network|ssl/i.test(text)) return 'No se pudo conectar con GitHub. Revisa la conexión a internet del servidor.'
  if (/authentication|could not read username|repository not found|denied/i.test(text)) return 'GitHub no dejó entrar: si el repositorio es privado hace falta un token en la URL del remoto.'
  if (/sin remoto de git|no hay remoto/i.test(text)) return 'Este servidor no dejó configurado el repositorio. Agrega la variable GIT_REMOTE_URL con la URL de tu repositorio de GitHub.'
  if (/not a git repository/i.test(text)) return 'Esta carpeta no es un repositorio de git (se subió como zip, sin clonar).'
  return 'Git no pudo traer los cambios. Puede haber archivos modificados en el bot o un problema de conexión.'
}

// Render: pide un redespliegue con el Deploy Hook (Settings → Deploy Hook). Es la forma permanente de actualizar allí.
async function redeployRender(): Promise<{ ok: boolean; reason?: string }> {
  const hook = process.env.RENDER_DEPLOY_HOOK || process.env.DEPLOY_HOOK_URL
  if (!hook) return { ok: false, reason: 'missing' }
  const res = await fetch(hook, { method: 'POST' })
  return res.ok ? { ok: true } : { ok: false, reason: `Render respondió ${res.status}` }
}

const list = (items: string[]) => {
  if (!items.length) return ['• Ninguno']
  const shown = items.slice(0, MAX_LIST).map(i => `> 📄 [${i}]`)
  if (items.length > MAX_LIST) shown.push(`> … y ${items.length - MAX_LIST} más`)
  return shown
}

// Nombre del comando de un archivo de src/ (name: '...'); si no lo encuentra, el nombre del archivo.
function commandName(file: string): string {
  try {
    const m = fs.readFileSync(path.join(ROOT, file), 'utf8').match(/name:\s*['"`]([^'"`]+)['"`]/)
    if (m) return m[1]
  } catch {}
  return path.basename(file, path.extname(file))
}

const isCommand = (f: string) => /^src\/.+\.ts$/.test(f) && !path.basename(f).startsWith('_')

// Revisa la sintaxis de un .ts sin ejecutarlo (usa esbuild, que ya viene con tsx). Si esbuild no está, no bloquea nada.
async function syntaxError(file: string): Promise<string | null> {
  try {
    const esbuild: any = await import('esbuild')
    await esbuild.transform(fs.readFileSync(path.join(ROOT, file), 'utf8'), { loader: 'ts', format: 'esm', sourcefile: file })
    return null
  } catch (e: any) {
    if (e?.errors?.length) return e.errors.map((x: any) => `${x.location ? `línea ${x.location.line}: ` : ''}${x.text}`).join('\n')
    return null
  }
}

// Botón "Reiniciar" (quick_reply): al pulsarlo, el id del botón entra como comando.
async function sendWithRestartButton(sock: Sock, from: string, msg: Msg, text: string, buttonId: string): Promise<boolean> {
  try {
    if (!proto) return false
    const built = await generateWAMessageFromContent(
      from,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2, messageSecret: crypto.randomBytes(32) },
            interactiveMessage: {
              body: { text },
              footer: { text: config.botNameShort },
              header: { title: '', subtitle: '', hasMediaAttachment: false },
              nativeFlowMessage: {
                buttons: [{ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 Reiniciar', id: buttonId }) }]
              }
            }
          }
        }
      },
      { userJid: sock.user?.id, quoted: msg }
    )
    const bizNode = {
      tag: 'biz',
      attrs: {},
      content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }]
    }
    await sock.relayMessage(from, built.message, { messageId: built.key.id, additionalNodes: [bizNode] })
    return true
  } catch (err) {
    log.warn('[update] No se pudo enviar el botón:', errMsg(err))
    return false
  }
}

export default {
  name: 'update',
  aliases: ['actualizar', 'reiniciar'],
  description: 'Actualizar el bot desde GitHub y reiniciarlo (solo dueños)',
  usage: '| .update reiniciar | .update deploy (Render)',
  dueno: true,
  async run({ sock, from, msg, command, args, usedPrefix, reply }) {
    if (running) return reply('⏳ Ya hay una actualización en curso.')
    running = true

    try {
      const option = (args[0] || '').toLowerCase()
      const onlyRestart = command === 'reiniciar' || option === 'reiniciar'

      if (option === 'deploy') {
        const r = await redeployRender()
        if (r.ok) {
          return reply(card({
            emoji: '🚀',
            title: 'REDESPLIEGUE PEDIDO',
            story: 'Render va a bajar la última versión de GitHub y reiniciar el bot. Tarda entre 1 y 3 minutos.',
            tip: 'Si la sesión de WhatsApp no se guarda en MongoDB, puede pedir vincular de nuevo.'
          }))
        }
        return reply(card({
          emoji: '⚙️',
          title: 'REDESPLIEGUE NO DISPONIBLE',
          story: r.reason === 'missing'
            ? 'Falta la variable RENDER_DEPLOY_HOOK. En Render: Settings → Deploy Hook, copia la URL y agrégala en Environment con ese nombre.'
            : `No se pudo pedir el redespliegue (${r.reason}).`
        }))
      }

      if (!onlyRestart) {
        await reply('🔄 Buscando actualizaciones en GitHub…')

        const before = (await run('git', ['rev-parse', 'HEAD'])).trim()
        try {
          await pullChanges()
        } catch (e) {
          const d = detail(e)
          return reply(card({
            emoji: '❌',
            title: 'NO SE PUDO ACTUALIZAR',
            story: gitHint(d),
            lines: [`\`\`\`${cut(d)}\`\`\``],
            tip: 'El bot sigue encendido con la versión actual.'
          }))
        }
        const after = (await run('git', ['rev-parse', 'HEAD'])).trim()

        if (before === after) {
          return reply(card({
            emoji: '✅',
            title: 'TODO AL DÍA',
            story: 'El bot ya tiene la última versión, no hay nada que actualizar.',
            tip: `Usa *${usedPrefix}update reiniciar* si solo quieres reiniciarlo.`
          }))
        }

        const changed: string[] = []
        const deleted: string[] = []
        const rows = (await run('git', ['diff', '--name-status', '--no-renames', before, after])).split('\n').filter(Boolean)
        for (const row of rows) {
          const [status, ...rest] = row.split('\t')
          ;(status === 'D' ? deleted : changed).push(rest.join('\t'))
        }

        for (const file of changed.filter(f => /\.ts$/.test(f) && fs.existsSync(path.join(ROOT, f)))) {
          const err = await syntaxError(file)
          if (err) {
            return reply(card({
              emoji: '⛔',
              title: 'ACTUALIZACIÓN CON ERRORES',
              story: `El archivo *${file}* trae errores de sintaxis, por eso no se reinició el bot.`,
              lines: [`\`\`\`${cut(err)}\`\`\``],
              tip: 'El bot sigue encendido con la versión anterior cargada en memoria.'
            }))
          }
        }

        if (changed.some(f => f === 'package.json' || f === 'package-lock.json')) {
          await reply('📦 Cambiaron las dependencias, instalando…')
          try {
            await run('npm', ['install', '--no-audit', '--no-fund'], 5 * 60_000)
          } catch (e) {
            return reply(`❌ Falló *npm install*:\n\`\`\`${cut(detail(e))}\`\`\``)
          }
        }

        const commands = [...new Set(changed.filter(isCommand).map(commandName))]
        const text = card({
          emoji: '✅',
          title: 'UPDATE COMPLETADO',
          lines: [
            `🛠️ *${changed.length}* ${changed.length === 1 ? 'archivo nuevo/actualizado' : 'archivos nuevos/actualizados'}`,
            `🗑️ *${deleted.length}* ${deleted.length === 1 ? 'archivo eliminado' : 'archivos eliminados'}`,
            '',
            '📄 *DOCUMENTOS EDITADOS:*',
            ...list(changed),
            '',
            '🗑️ *DOCUMENTOS ELIMINADOS:*',
            ...list(deleted),
            '',
            '🧩 *COMANDOS EDITADOS:*',
            ...(commands.length ? commands.map(c => `• ${c}`) : ['• Ninguno'])
          ]
        })

        const note = process.env.RENDER
          ? `${text}\n\n> En Render este cambio dura hasta que el servicio se reinicie. Para dejarlo fijo usa *${usedPrefix}update deploy* o *Manual Deploy*.`
          : text
        const sent = await sendWithRestartButton(sock, from, msg, note, `${usedPrefix}update reiniciar`)
        if (!sent) await reply(`${text}\n\n> Usa *${usedPrefix}update reiniciar* para aplicar los cambios.`)
        return
      }

      await reply(card({ emoji: '🔁', title: 'REINICIANDO BOT', story: 'Reiniciando el bot, vuelvo en unos segundos.' }))
      await sleep(1000)
      await restartBot()
    } catch (err) {
      log.error('Error en .update:', errMsg(err))
      await reply(`❌ Error actualizando: ${errMsg(err)}`)
    } finally {
      running = false
    }
  }
} satisfies Plugin
