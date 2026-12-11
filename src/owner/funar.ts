import { funar, desfunar, listFunados, funadoKey } from '../../core/funados.js'
import { isOwner, getTarget, normNumber } from '../../core/utils.js'
import { resolve } from '../../core/identity.js'
import { card } from '../../core/style.js'
import type { Ctx, Plugin } from '../../core/types.js'

// .funar <número> — el bot ignora por completo a ese número. .desfunar lo libera. .funados lista.
// También sirve respondiendo a un mensaje o mencionando. A los owners y dueños no se les puede funar.
const mostrar = (key: string) => (key.endsWith('@lid') ? `ID ${key.split('@')[0]}` : `+${key}`)

async function objetivo({ sock, from, msg, args }: Ctx): Promise<string | null> {
  const jid = getTarget(msg) // mención o mensaje respondido
  if (!jid) {
    const digitos = args.join('').replace(/\D/g, '')
    return digitos.length >= 8 && digitos.length <= 15 ? `${normNumber(digitos)}@s.whatsapp.net` : null
  }
  try {
    return await resolve(sock, jid, { group: from })
  } catch {
    return jid
  }
}

const aviso = (title: string, texto: string) => card({ emoji: '🚫', title, lines: [texto] })

const sinObjetivo = (p: string, cmd: string) =>
  aviso(cmd.toUpperCase(), `Indica el número.\n\n> Ejemplo: *${p}${cmd} 5219611234567*\n> También puedes responder a su mensaje o mencionarlo.`)

export default [
  {
    name: 'funar',
    description: 'Hace que el bot ignore a ese número',
    usage: '<número> | @usuario | responder',
    owner: true,
    async run(ctx) {
      const jid = await objetivo(ctx)
      if (!jid) return ctx.reply(sinObjetivo(ctx.usedPrefix, 'funar'))
      if (isOwner(jid)) return ctx.reply(aviso('FUNAR', 'No puedes funar a un owner ni a un dueño.'))
      const key = funadoKey(jid)
      const nuevo = await funar(jid, ctx.sender)
      return ctx.reply(aviso('FUNAR', nuevo
        ? `${mostrar(key)} fue funado: el bot ya no leerá sus comandos.\n\n> Para liberarlo usa *${ctx.usedPrefix}desfunar ${key.split('@')[0]}*`
        : `${mostrar(key)} ya estaba funado.`))
    }
  },
  {
    name: 'desfunar',
    aliases: ['unfunar'],
    description: 'Quita el funar a un número',
    usage: '<número> | @usuario | responder',
    owner: true,
    async run(ctx) {
      const jid = await objetivo(ctx)
      if (!jid) return ctx.reply(sinObjetivo(ctx.usedPrefix, 'desfunar'))
      const ok = await desfunar(jid)
      return ctx.reply(aviso('DESFUNAR', ok ? `${mostrar(funadoKey(jid))} ya puede usar el bot otra vez.` : `${mostrar(funadoKey(jid))} no estaba funado.`))
    }
  },
  {
    name: 'funados',
    description: 'Lista los números funados',
    owner: true,
    async run({ reply }) {
      const lista = listFunados()
      return reply(lista.length
        ? `⧼🚫⧽ *FUNADOS* (${lista.length})\n\n${lista.map((k, i) => `*${i + 1}.* ${mostrar(k)}`).join('\n')}`
        : aviso('FUNADOS', 'No hay números funados.'))
    }
  }
] satisfies Plugin[]
