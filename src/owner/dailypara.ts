import { col, getAccount, saveAccount } from '../../core/database.js'
import { getTarget, tag } from '../../core/utils.js'
import type { Plugin } from '../../core/types.js'
import { dailyCmd } from '../economia/daily.js'

const OPTIONS = ['pagar', 'reiniciar']

// Un mismo número de México llega como 521… o 52…: se usa el que ya tenga cuenta.
async function resolveNumber(number: string): Promise<string> {
  const variants = /^521\d{10}$/.test(number) ? [number, `52${number.slice(3)}`]
    : /^52\d{10}$/.test(number) ? [`521${number.slice(2)}`, number]
    : [number]
  const jids = variants.map(n => `${n}@s.whatsapp.net`)
  const found = await col('accounts').findOne({ _id: { $in: jids } as any }, { projection: { _id: 1 } })
  return found ? String(found._id) : jids[0]
}

export default {
  name: 'dailypara',
  aliases: ['dailyde', 'claimdaily'],
  description: 'Reclama el daily de otro usuario (solo dueños): el dinero y la racha son de esa persona',
  usage: '@usuario | .dailypara 5219611234567 | .dailypara @usuario pagar',
  dueno: true,
  async run(ctx) {
    const { msg, args, reply } = ctx

    let target = getTarget(msg)
    if (!target) {
      const digits = args.map(a => a.replace(/\D/g, '')).find(d => d.length >= 8 && d.length <= 15)
      if (digits) target = await resolveNumber(digits)
    }
    if (!target) {
      return reply('❌ Indica a quién reclamar el daily: etiqueta al usuario, responde a su mensaje o escribe su número.\nEjemplo: .dailypara @usuario o .dailypara 5219611234567')
    }

    const option = args.map(a => a.toLowerCase()).find(a => OPTIONS.includes(a)) || ''
    const owner = target
    await dailyCmd.run({
      ...ctx,
      sender: owner,
      args: option ? [option] : [],
      account: await getAccount(owner),
      save: () => saveAccount(owner),
      reply: (content, extra = {}) => {
        const body = typeof content === 'string' ? { text: content } : content
        return reply(
          { ...body, text: body.text ? `👤 *DAILY DE ${tag(owner)}* (reclamado por un dueño)\n\n${body.text}` : body.text },
          { ...extra, mentions: [...(body.mentions || []), ...(extra.mentions || []), owner] }
        )
      }
    })
  }
} satisfies Plugin
