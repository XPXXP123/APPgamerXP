import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameTemplateId, HudState } from '../../shared/types'
import { GamerXpDatabase } from '../db'
import {
  HUD_STATE_SETTING_KEY,
  HudStore,
  TEMPLATE_DEFAULTS,
  createDefaultHudState,
  reduceHudState
} from '../hudStore'

const BASE_NOW = 1_700_000_000_000

let tmpDir: string
let db: GamerXpDatabase | null
let nowValue: number

function clock(): number {
  return nowValue
}

async function openDb(): Promise<GamerXpDatabase> {
  db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
  return db
}

function makeStore(
  database: GamerXpDatabase,
  onStateChange?: (state: HudState) => void
): HudStore {
  return new HudStore({ db: database, now: clock, onStateChange })
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-hudstore-'))
  db = null
  nowValue = BASE_NOW
})

afterEach(() => {
  if (db) {
    db.close()
    db = null
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('reduceHudState', () => {
  it('SET_TEMPLATE aplica os defaults dos 8 templates', () => {
    const base = createDefaultHudState(BASE_NOW)
    const templates = Object.keys(TEMPLATE_DEFAULTS) as GameTemplateId[]
    expect(templates).toHaveLength(8)

    for (const templateId of templates) {
      const def = TEMPLATE_DEFAULTS[templateId]
      const state = reduceHudState(base, { type: 'SET_TEMPLATE', templateId }, BASE_NOW)

      expect(state.templateId).toBe(templateId)
      expect(state.currentMap).toBe(def.map)
      expect(state.seriesFormat).toBe(def.format)
      expect(state.clockSeconds).toBe(def.clockSeconds)
      expect(state.clockRunning).toBe(false)
      expect(state.teamA.side).toBe(def.sideA)
      expect(state.teamB.side).toBe(def.sideB)
      expect(state.teamA.color).toBe(def.colorA)
      expect(state.teamB.color).toBe(def.colorB)
      expect(state.rounds).toEqual([])
      expect(state.currentRound).toBe(1)
      expect(state.isOvertime).toBe(false)
    }
  })

  it('SET_TEMPLATE aceita currentMap customizado e preserva seriesScore', () => {
    let state = createDefaultHudState(BASE_NOW)
    state = reduceHudState(state, { type: 'ADJUST_SCORE', team: 'A', delta: 2, target: 'seriesScore' }, BASE_NOW)
    state = reduceHudState(state, { type: 'SET_TEMPLATE', templateId: 'cs2', currentMap: 'Nuke' }, BASE_NOW)

    expect(state.currentMap).toBe('Nuke')
    expect(state.teamA.seriesScore).toBe(2)
    expect(state.teamA.score).toBe(0)
  })

  it('UPDATE_MATCH faz merge raso de extra e trava clockSeconds em zero', () => {
    let state = createDefaultHudState(BASE_NOW)
    state = reduceHudState(
      state,
      { type: 'UPDATE_MATCH', extra: { layout: 'clean', sponsor: 'x' } },
      BASE_NOW
    )
    state = reduceHudState(
      state,
      { type: 'UPDATE_MATCH', extra: { sponsor: 'y' }, clockSeconds: -5 },
      BASE_NOW
    )

    expect(state.extra).toEqual({ layout: 'clean', sponsor: 'y' })
    expect(state.clockSeconds).toBe(0)
  })

  it('CS2 troca de lado no R12 e entra em OT no R24', () => {
    let state = reduceHudState(
      createDefaultHudState(BASE_NOW),
      { type: 'SET_TEMPLATE', templateId: 'cs2' },
      BASE_NOW
    )
    for (let round = 1; round <= 12; round += 1) {
      state = reduceHudState(
        state,
        { type: 'ADD_ROUND', winner: round % 2 === 0 ? 'B' : 'A', winType: 'elimination' },
        BASE_NOW
      )
    }
    expect(state.teamA.side).toBe('TR')
    expect(state.teamB.side).toBe('CT')

    for (let round = 13; round <= 24; round += 1) {
      state = reduceHudState(
        state,
        { type: 'ADD_ROUND', winner: round % 2 === 0 ? 'B' : 'A', winType: 'elimination' },
        BASE_NOW
      )
    }
    expect(state.isOvertime).toBe(true)
    expect(state.teamA.side).toBe('CT')
    expect(state.teamB.side).toBe('TR')
  })
})

describe('HudStore', () => {
  it('persiste e recarrega o estado entre instâncias de HudStore', async () => {
    const database = await openDb()
    const first = makeStore(database)
    first.dispatch({ type: 'SET_TEMPLATE', templateId: 'cs2' })
    first.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { name: 'Fúria', tag: 'FUR' },
      teamB: { name: 'LOUD', tag: 'LLL' }
    })
    first.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })

    expect(database.getSetting(HUD_STATE_SETTING_KEY)).toBeTruthy()

    const second = makeStore(database)
    expect(second.getState()).toEqual(first.getState())

    // Persistência real em disco: reabre o banco e hidrata de novo.
    const persistedState = second.getState()
    database.close()
    db = null
    const reopened = await openDb()
    const third = makeStore(reopened)
    expect(third.getState()).toEqual(persistedState)

    // Valor inválido em app_settings cai no estado default.
    reopened.setSetting(HUD_STATE_SETTING_KEY, '{nao-e-json')
    const fourth = makeStore(reopened)
    expect(fourth.getState()).toEqual(createDefaultHudState(nowValue))
  })

  it('undo/redo navegam o histórico e no-op não empilha', async () => {
    const database = await openDb()
    const changes: HudState[] = []
    const store = makeStore(database, (state) => changes.push(state))
    const initial = store.getState()

    expect(store.canUndo()).toBe(false)
    expect(store.canRedo()).toBe(false)

    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'cs2' })
    expect(store.canUndo()).toBe(true)
    expect(changes).toHaveLength(1)

    // No-op: rounds vazio -> mesma referência, sem empilhar e sem notificar.
    const before = store.getState()
    const noop = store.dispatch({ type: 'UNDO_ROUND' })
    expect(noop).toBe(before)
    expect(store.getState()).toBe(before)
    expect(changes).toHaveLength(1)

    const undone = store.undo()
    expect(undone.templateId).toBe(initial.templateId)
    expect(store.canUndo()).toBe(false)
    expect(store.canRedo()).toBe(true)
    expect(changes).toHaveLength(2)

    const redone = store.redo()
    expect(redone.templateId).toBe('cs2')
    expect(store.canRedo()).toBe(false)
    expect(changes).toHaveLength(3)

    store.undo()
    expect(store.canUndo()).toBe(false)
    expect(store.undo()).toBe(store.getState())
  })

  it('limita o histórico de undo a 100 entradas', async () => {
    const database = await openDb()
    const store = makeStore(database)

    for (let index = 0; index < 130; index += 1) {
      store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: 1 })
    }
    expect(store.getState().teamA.score).toBe(130)

    let undos = 0
    while (store.canUndo()) {
      store.undo()
      undos += 1
    }

    expect(undos).toBe(100)
    expect(store.getState().teamA.score).toBe(30)
  })

  it('Valorant MR12: R12 troca lados, 12x12 ativa OT, R24+ alterna e undo do R12 reverte', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })

    for (let round = 1; round <= 12; round += 1) {
      store.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 0 ? 'B' : 'A',
        winType: 'elimination'
      })
    }

    let state = store.getState()
    expect(state.rounds).toHaveLength(12)
    expect(state.teamA.score).toBe(6)
    expect(state.teamB.score).toBe(6)
    expect(state.teamA.side).toBe('DEF')
    expect(state.teamB.side).toBe('ATK')
    expect(state.isOvertime).toBe(false)

    // UNDO_ROUND do R12 reverte a troca de lado e o placar.
    state = store.undo()
    expect(state.rounds).toHaveLength(11)
    expect(state.currentRound).toBe(12)
    expect(state.teamA.side).toBe('ATK')
    expect(state.teamB.side).toBe('DEF')
    expect(state.teamA.score).toBe(6)
    expect(state.teamB.score).toBe(5)

    // Reaplica o R12 e completa até 12x12 (R24): OT + troca no R24.
    store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    for (let round = 13; round <= 24; round += 1) {
      store.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 0 ? 'B' : 'A',
        winType: 'elimination'
      })
    }

    state = store.getState()
    expect(state.teamA.score).toBe(12)
    expect(state.teamB.score).toBe(12)
    expect(state.isOvertime).toBe(true)
    expect(state.teamA.side).toBe('ATK')
    expect(state.teamB.side).toBe('DEF')

    // R25 alterna de novo; undo desfaz a alternância.
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    expect(store.getState().teamA.side).toBe('DEF')
    expect(store.getState().currentRound).toBe(26)

    store.undo()
    expect(store.getState().teamA.side).toBe('ATK')
    expect(store.getState().teamA.score).toBe(12)
    expect(store.getState().isOvertime).toBe(true)
  })

  it('UPDATE_ROUND corrige vencedor e recalcula o placar', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    expect(store.getState().teamA.score).toBe(2)

    const corrected = store.dispatch({
      type: 'UPDATE_ROUND',
      roundNumber: 1,
      winner: 'B',
      winType: 'spike_detonated'
    })
    expect(corrected.rounds[0]).toMatchObject({
      roundNumber: 1,
      winner: 'B',
      winnerSide: 'DEF',
      winType: 'spike_detonated'
    })
    expect(corrected.teamA.score).toBe(1)
    expect(corrected.teamB.score).toBe(1)

    // Round inexistente é no-op.
    const before = store.getState()
    const noop = store.dispatch({
      type: 'UPDATE_ROUND',
      roundNumber: 99,
      winner: 'A',
      winType: 'elimination'
    })
    expect(noop).toBe(before)
  })

  it('ADJUST_SCORE trava placar em zero para score e seriesScore', async () => {
    const database = await openDb()
    const store = makeStore(database)

    store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: 3 })
    expect(store.getState().teamA.score).toBe(3)

    store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: -10 })
    expect(store.getState().teamA.score).toBe(0)

    store.dispatch({ type: 'ADJUST_SCORE', team: 'B', delta: 2, target: 'seriesScore' })
    expect(store.getState().teamB.seriesScore).toBe(2)

    store.dispatch({ type: 'ADJUST_SCORE', team: 'B', delta: -5, target: 'seriesScore' })
    expect(store.getState().teamB.seriesScore).toBe(0)
    expect(store.getState().teamB.score).toBe(0)
  })

  it('SET_TEMPLATE rocket-league aplica BO5, 300s e preserva nome/tag/série', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { name: 'Fúria', tag: 'FUR', logoUrl: 'logo-a.png' },
      teamB: { name: 'LOUD', tag: 'LLL' }
    })
    store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: 4, target: 'seriesScore' })
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'rocket-league' })

    const state = store.getState()
    expect(state.seriesFormat).toBe('BO5')
    expect(state.clockSeconds).toBe(300)
    expect(state.currentMap).toBe('DFH Stadium')
    expect(state.teamA).toMatchObject({
      name: 'Fúria',
      tag: 'FUR',
      logoUrl: 'logo-a.png',
      side: 'AZUL',
      color: '#0ea5e9',
      score: 0,
      seriesScore: 4
    })
    expect(state.teamB).toMatchObject({
      name: 'LOUD',
      tag: 'LLL',
      side: 'LARANJA',
      color: '#f97316',
      score: 0
    })
  })

  it('tickClock em Rocket League: countdown, OT no empate e parada sem empate', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'rocket-league' })
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: 2, clockRunning: true })

    expect(store.tickClock()?.clockSeconds).toBe(1)
    const tied = store.tickClock()
    expect(tied?.clockSeconds).toBe(0)
    expect(tied?.isOvertime).toBe(true)
    expect(tied?.clockRunning).toBe(true)

    // Em OT o relógio passa a contar para cima.
    expect(store.tickClock()?.clockSeconds).toBe(1)

    // Sem empate: pausa em zero e para de tiquetaquear.
    store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: 1 })
    store.dispatch({ type: 'UPDATE_MATCH', isOvertime: false, clockSeconds: 1, clockRunning: true })
    const stopped = store.tickClock()
    expect(stopped?.clockSeconds).toBe(0)
    expect(stopped?.clockRunning).toBe(false)
    expect(stopped?.isOvertime).toBe(false)
    expect(store.tickClock()).toBeNull()
  })

  it('tickClock nos demais templates conta para cima e retorna null quando pausado', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })

    expect(store.tickClock()).toBeNull()

    store.dispatch({ type: 'UPDATE_MATCH', clockRunning: true })
    expect(store.tickClock()?.clockSeconds).toBe(1)
    expect(store.tickClock()?.clockSeconds).toBe(2)
  })

  it('startClock é idempotente, avança 1s e stopClock pausa o intervalo', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'UPDATE_MATCH', clockRunning: true })

    vi.useFakeTimers()
    try {
      store.startClock()
      store.startClock()
      vi.advanceTimersByTime(3000)
      expect(store.getState().clockSeconds).toBe(3)

      store.stopClock()
      vi.advanceTimersByTime(5000)
      expect(store.getState().clockSeconds).toBe(3)
    } finally {
      store.stopClock()
      vi.useRealTimers()
    }
  })

  it('RESET_MATCH preserva seriesScore por padrão e zera com resetSeries', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })
    store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: 2, target: 'seriesScore' })
    store.dispatch({ type: 'ADJUST_SCORE', team: 'B', delta: 1, target: 'seriesScore' })
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    store.dispatch({ type: 'UPDATE_MATCH', clockRunning: true, clockSeconds: 42 })

    const kept = store.dispatch({ type: 'RESET_MATCH' })
    expect(kept.teamA).toMatchObject({ score: 0, seriesScore: 2 })
    expect(kept.teamB).toMatchObject({ score: 0, seriesScore: 1 })
    expect(kept.rounds).toEqual([])
    expect(kept.currentRound).toBe(1)
    expect(kept.isOvertime).toBe(false)
    expect(kept.clockRunning).toBe(false)
    expect(kept.clockSeconds).toBe(0)

    const full = store.dispatch({ type: 'RESET_MATCH', resetSeries: true })
    expect(full.teamA.seriesScore).toBe(0)
    expect(full.teamB.seriesScore).toBe(0)

    // Rocket League volta o relógio para os 5 minutos do template.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'rocket-league' })
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: 12 })
    expect(store.dispatch({ type: 'RESET_MATCH' }).clockSeconds).toBe(300)
  })

  it('LOAD_STATE aplica cópia do snapshot com updatedAt novo', async () => {
    const database = await openDb()
    const store = makeStore(database)
    const snapshot = createDefaultHudState(111)
    snapshot.templateId = 'lol'
    snapshot.teamA.name = 'Snapshot A'
    snapshot.rounds.push({
      roundNumber: 1,
      winner: 'A',
      winnerSide: 'AZUL',
      winType: 'elimination'
    })

    nowValue = BASE_NOW + 999
    const loaded = store.dispatch({ type: 'LOAD_STATE', state: snapshot })

    expect(loaded.updatedAt).toBe(nowValue)
    expect(loaded.templateId).toBe('lol')
    expect(loaded.teamA.name).toBe('Snapshot A')
    expect(loaded.rounds).toHaveLength(1)

    // Cópia defensiva: não compartilha referências com o snapshot.
    expect(loaded).not.toBe(snapshot)
    expect(loaded.teamA).not.toBe(snapshot.teamA)
    expect(loaded.teamB).not.toBe(snapshot.teamB)
    expect(loaded.rounds).not.toBe(snapshot.rounds)
    expect(loaded.rounds[0]).not.toBe(snapshot.rounds[0])
    expect(loaded.extra).not.toBe(snapshot.extra)
  })

  it('tickClock não altera undoStack/redoStack e não grava no SQLite a cada segundo', async () => {
    const database = await openDb()
    const setSettingSpy = vi.spyOn(database, 'setSetting')
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })
    store.dispatch({ type: 'UPDATE_MATCH', clockRunning: true })
    store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: 1 })
    store.undo()
    expect(store.canUndo()).toBe(true)
    expect(store.canRedo()).toBe(true)

    setSettingSpy.mockClear()
    for (let i = 0; i < 5; i += 1) {
      nowValue += 1000
      store.tickClock()
    }
    expect(store.getState().clockSeconds).toBe(5)
    expect(store.canUndo()).toBe(true)
    expect(store.canRedo()).toBe(true)
    expect(setSettingSpy).not.toHaveBeenCalled()
  })

  it('coalesce dispatches consecutivos de UPDATE_TEAMS dentro da janela de undo', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'UPDATE_TEAMS', teamA: { name: 'F' } })
    nowValue += 200
    store.dispatch({ type: 'UPDATE_TEAMS', teamA: { name: 'FU' } })
    nowValue += 200
    store.dispatch({ type: 'UPDATE_TEAMS', teamA: { name: 'FUR' } })

    expect(store.getState().teamA.name).toBe('FUR')
    store.undo()
    expect(store.getState().teamA.name).toBe('Time A')
    expect(store.canUndo()).toBe(false)
  })

  it('rejeita SET_TEMPLATE inválido e filtra rounds corrompidos ao carregar do DB', async () => {
    const database = await openDb()
    const corrupted = {
      ...createDefaultHudState(BASE_NOW),
      rounds: [null, {}, { roundNumber: 1, winner: 'A', winnerSide: 'ATK', winType: 'elimination' }]
    }
    database.setSetting(HUD_STATE_SETTING_KEY, JSON.stringify(corrupted))
    const store = makeStore(database)
    expect(store.getState().rounds).toHaveLength(1)

    const before = store.getState()
    const noop = store.dispatch({
      type: 'SET_TEMPLATE',
      templateId: 'jogo-inexistente' as unknown as GameTemplateId
    })
    expect(noop).toBe(before)
  })
})
