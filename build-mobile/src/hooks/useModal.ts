import { createContext, useContext, useReducer, useState } from 'react'

export type Modal =
  | { kind: 'drawer' | 'new' }
  | { kind: 'checkIn' | 'enable'; id: string }
  | { kind: 'pair'; baseUrl: string; name: string; revokedName?: string; placeId?: string }

// Só vive enquanto o app está montado. Nenhum campo vai para o histórico.
export class VisitDrafts {
  private places = new Map<string | null, Map<string, unknown>>()

  forPlace(id: string | null) {
    let drafts = this.places.get(id)
    if (!drafts) {
      drafts = new Map()
      this.places.set(id, drafts)
    }
    return drafts
  }

  remove(id: string) {
    this.places.get(id)?.clear()
    this.places.delete(id)
  }
}

export const ModalContext = createContext<{
  modal: Modal | null
  open: (modal: Modal) => void
  close: () => void
  drafts: Map<string, unknown>
}>({ modal: null, open: () => {}, close: () => {}, drafts: new Map() })

export function useModal() {
  return useContext(ModalContext)
}

export function useDraft<T extends object>(key: string, initial: () => T) {
  const { drafts } = useModal()
  const [defaults] = useState(initial)
  const [, redraw] = useReducer((version: number) => version + 1, 0)
  const read = () => (drafts.get(key) as T | undefined) ?? defaults
  const update = (changes: Partial<T>) => {
    drafts.set(key, { ...read(), ...changes })
    redraw()
  }
  return { values: read(), update, clear: () => drafts.delete(key) }
}
