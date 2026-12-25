// Perfil dentro de la cuenta (account.profile): nombre, nivel y XP. Mismo formato que el bot anterior.
import { getAccount, saveAccount } from './database.js'

export interface Profile {
  name: string
  birthday: string
  hobby: string
  bio: string
  marriedTo: string
  marriedSince: string
  favGame: string
  gender: string
  level: number
  xp: number
  [key: string]: any
}

export async function getProfile(jid: string): Promise<Profile> {
  const acc = await getAccount(jid)
  acc.profile ||= {
    name: '', birthday: '', hobby: '', bio: '', marriedTo: '', marriedSince: '', favGame: '', gender: '', level: 1, xp: 0
  }
  acc.profile.xp ??= 0
  acc.profile.level ??= 1
  return acc.profile
}

/** Suma lo gastado en compras (insignia "Gran derrochador"). Apuestas, multas y transferencias no cuentan. */
export async function anotarGasto(jid: string, monto: number) {
  if (!(monto > 0)) return
  const eco = ((await getProfile(jid)).eco ||= {})
  const stats = (eco.stats ||= {})
  stats.gastado = (stats.gastado || 0) + monto
  saveAccount(jid)
}

// XP necesaria para subir: nivel * 100
export const xpRequired = (level: number) => level * 100

export async function addXp(jid: string, amount: number) {
  const p = await getProfile(jid)
  p.xp += amount
  let leveledUp = false
  while (p.xp >= xpRequired(p.level)) {
    p.xp -= xpRequired(p.level)
    p.level += 1
    leveledUp = true
  }
  saveAccount(jid)
  return { leveledUp, newLevel: p.level, xpGained: amount }
}

export async function rememberName(jid: string, pushName?: string) {
  if (!pushName) return
  const p = await getProfile(jid)
  if (!p.name) {
    p.name = pushName
    saveAccount(jid)
  }
}
