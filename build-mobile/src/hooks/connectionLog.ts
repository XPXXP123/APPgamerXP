// Registra no log do app as transições de conexão, sem repetir a mesma.
import { appLog, type AppLog } from '../lib/appLog'

export type ConnectionLogState = 'connecting' | 'online' | 'reconnecting' | 'offline' | 'revoked'

const MESSAGES: Record<ConnectionLogState, string> = {
  connecting: 'Conectando ao PC',
  online: 'PC online',
  reconnecting: 'Reconectando ao PC',
  offline: 'PC offline',
  revoked: 'Acesso revogado pelo PC'
}

export function createConnectionLogger(
  placeName: string,
  log: AppLog = appLog
): (state: ConnectionLogState) => void {
  let last: ConnectionLogState | null = null
  return (state) => {
    // Revogado é final para esta conexão: o fechamento do stream não vira "offline".
    if (state === last || last === 'revoked') return
    last = state
    const level = state === 'online' || state === 'connecting' ? 'info' : 'warn'
    log[level]('connection', MESSAGES[state], { place: placeName })
  }
}
