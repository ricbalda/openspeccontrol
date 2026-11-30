// Textos de la actualización automática (Fase 9): lo que dice la píldora y lo
// que responde Ayuda → Buscar actualizaciones en cada estado. Puro, sin React.

import type { UpdateState } from '@shared/protocol.ts'

/** Lo que la píldora muestra; null = nada que decir (desactivada, al día, comprobando o con error). */
export function pillLabel(s: UpdateState | null): string | null {
  if (!s?.latest) return null
  if (s.status === 'available') return `Downloading ${s.latest}`
  if (s.status === 'downloading') return `Downloading ${s.latest} (${s.progress ?? 0}%)`
  if (s.status === 'downloaded') return `Restart to update to ${s.latest}`
  return null
}

/** La respuesta de Ayuda → Buscar actualizaciones…: un mensaje por estado. */
export function checkResult(s: UpdateState): { text: string; level: 'info' | 'error' } {
  switch (s.status) {
    case 'disabled':
      return {
        text:
          s.reason === 'env'
            ? 'Updates are disabled (OSC_NO_UPDATE_CHECK=1).'
            : 'Automatic updates only work in the installed app, not in development.',
        level: 'info'
      }
    case 'idle':
      return { text: `You're up to date (${s.current}).`, level: 'info' }
    case 'checking':
      return { text: 'Checking for updates…', level: 'info' }
    case 'available':
    case 'downloading':
      return {
        text: `A new version (${s.latest}) is available; it is downloading in the background.`,
        level: 'info'
      }
    case 'downloaded':
      return {
        text: `Version ${s.latest} is ready: click "Restart to update to ${s.latest}".`,
        level: 'info'
      }
    case 'error':
      return {
        text: `Could not check for updates: ${s.error ?? 'unknown error'}`,
        level: 'error'
      }
  }
}
