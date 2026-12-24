// Persistência Multi-Place no dispositivo.
//
// No APK/PWA usa localStorage (Capacitor WebView persiste no sandbox do app).
// Em Node/Vitest, onde localStorage não existe, cai num armazenamento em memória
// para manter a mesma API testável. Nunca usa sessionStorage (não pode deslogar
// ao fechar o app).
import type { SavedPlace } from '../types/place'

export const PLACES_STORAGE_KEY = 'gamerxp:places'
export const ACTIVE_PLACE_STORAGE_KEY = 'gamerxp:activePlaceId'

// Último snapshot de cada Place.
export const snapshotStorageKey = (placeId: string): string => `gamerxp:snapshot:${placeId}`

// Subconjunto da API de Storage usada aqui (localStorage ou memória).
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function createMemoryStorage(): KeyValueStorage {
  const data = new Map<string, string>()
  return {
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, String(value))
    },
    removeItem: (key) => {
      data.delete(key)
    }
  }
}

let memoryFallback: KeyValueStorage | null = null

// localStorage quando disponível (browser/PWA/Capacitor); memória em Node.
export function getDefaultStorage(): KeyValueStorage {
  try {
    // Guarda por `window` evita o localStorage experimental do Node (Vitest).
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
  } catch {
    // Acesso bloqueado (iframe sandbox, privacy mode): usa memória.
  }
  memoryFallback ??= createMemoryStorage()
  return memoryFallback
}

function isSavedPlace(value: unknown): value is SavedPlace {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.placeId === 'string' &&
    typeof record.name === 'string' &&
    typeof record.baseUrl === 'string' &&
    typeof record.token === 'string' &&
    typeof record.pairedAt === 'number' &&
    (record.lastSyncedAt === null || typeof record.lastSyncedAt === 'number')
  )
}

// Classe com storage injetável: testes usam createMemoryStorage() isolado.
export class PlaceStorage {
  constructor(private readonly storage: KeyValueStorage = getDefaultStorage()) {}

  loadPlaces(): SavedPlace[] {
    const raw = this.storage.getItem(PLACES_STORAGE_KEY)
    if (!raw) return []
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.filter(isSavedPlace)
    } catch {
      // Registro corrompido: não derruba o app, apenas ignora.
      return []
    }
  }

  savePlaces(places: SavedPlace[]): void {
    this.storage.setItem(PLACES_STORAGE_KEY, JSON.stringify(places))
  }

  upsertPlace(place: SavedPlace): SavedPlace[] {
    const places = this.loadPlaces()
    const index = places.findIndex((item) => item.id === place.id)
    if (index >= 0) places[index] = place
    else places.push(place)
    this.savePlaces(places)
    return places
  }

  removePlace(id: string): SavedPlace[] {
    const places = this.loadPlaces().filter((item) => item.id !== id)
    this.savePlaces(places)
    this.storage.removeItem(snapshotStorageKey(id))
    if (this.getActivePlaceId() === id) {
      this.setActivePlaceId(places.length > 0 ? places[0].id : null)
    }
    return places
  }

  saveSnapshot(id: string, serialized: string): void {
    // Uma resposta REST ou um evento SSE pode chegar após a remoção.
    if (this.loadPlaces().some((place) => place.id === id)) {
      this.storage.setItem(snapshotStorageKey(id), serialized)
    }
  }

  hasSnapshot(id: string): boolean {
    return this.storage.getItem(snapshotStorageKey(id)) !== null
  }

  getActivePlaceId(): string | null {
    return this.storage.getItem(ACTIVE_PLACE_STORAGE_KEY)
  }

  setActivePlaceId(id: string | null): void {
    if (id === null) this.storage.removeItem(ACTIVE_PLACE_STORAGE_KEY)
    else this.storage.setItem(ACTIVE_PLACE_STORAGE_KEY, id)
  }

  getActivePlace(): SavedPlace | null {
    const places = this.loadPlaces()
    if (places.length === 0) return null
    const activeId = this.getActivePlaceId()
    return places.find((item) => item.id === activeId) ?? places[0]
  }

  // Atualiza lastSyncedAt após um snapshot/SSE bem-sucedido.
  touchPlace(id: string, at: number = Date.now()): SavedPlace[] {
    const places = this.loadPlaces().map((item) =>
      item.id === id ? { ...item, lastSyncedAt: at } : item
    )
    this.savePlaces(places)
    return places
  }

  clear(): void {
    this.storage.removeItem(PLACES_STORAGE_KEY)
    this.storage.removeItem(ACTIVE_PLACE_STORAGE_KEY)
  }
}

// Instância padrão do app (localStorage no dispositivo, memória em testes).
export const placeStorage = new PlaceStorage()

export const loadPlaces = (): SavedPlace[] => placeStorage.loadPlaces()
export const savePlaces = (places: SavedPlace[]): void => placeStorage.savePlaces(places)
export const upsertPlace = (place: SavedPlace): SavedPlace[] => placeStorage.upsertPlace(place)
export const removePlace = (id: string): SavedPlace[] => placeStorage.removePlace(id)
export const getActivePlaceId = (): string | null => placeStorage.getActivePlaceId()
export const setActivePlaceId = (id: string | null): void => placeStorage.setActivePlaceId(id)
export const getActivePlace = (): SavedPlace | null => placeStorage.getActivePlace()
export const touchPlace = (id: string, at?: number): SavedPlace[] =>
  placeStorage.touchPlace(id, at)
