// Logger mínimo, sin dependencias. Calla el spam de libsignal que llena la consola en Termux.
const NOISE = [
  'Session error', 'Bad MAC', 'Failed to decrypt', 'Closing session', 'Opening session',
  'Removing old closed session', 'Migrating session', 'Closing open session', 'Decrypted message with closed session'
]

for (const method of ['error', 'warn', 'info', 'log'] as const) {
  const original = console[method].bind(console)
  console[method] = (...args: unknown[]) => {
    const first = typeof args[0] === 'string' ? args[0] : ''
    if (NOISE.some(n => first.includes(n))) return
    original(...args)
  }
}

const stamp = () => new Date().toLocaleTimeString('es-MX', { hour12: false })
const out = (icon: string, args: unknown[]) => console.log(`${stamp()} ${icon}`, ...args)

export const log = {
  info: (...a: unknown[]) => out('·', a),
  ok: (...a: unknown[]) => out('✔', a),
  warn: (...a: unknown[]) => out('⚠️', a),
  error: (...a: unknown[]) => out('❌', a)
}

/** Mensaje de un error desconocido (catch) */
export const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
