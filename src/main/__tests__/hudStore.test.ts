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
  isRoundOvertime,
  reduceHudState,
  shouldSwapSidesOnRoundEnd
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
  it('SET_TEMPLATE aplica os defaults dos 12 templates', () => {
    const base = createDefaultHudState(BASE_NOW)
    const templates = Object.keys(TEMPLATE_DEFAULTS) as GameTemplateId[]
    expect(templates).toHaveLength(12)
    expect(templates).toEqual(
      expect.arrayContaining(['ow2', 'marvel-rivals', 'fortnite', 'brawlhalla'])
    )
    expect(TEMPLATE_DEFAULTS.ow2.clockSeconds).toBe(240)
    expect(TEMPLATE_DEFAULTS['marvel-rivals'].clockSeconds).toBe(240)
    expect(TEMPLATE_DEFAULTS.fortnite.clockSeconds).toBe(0)
    expect(TEMPLATE_DEFAULTS.brawlhalla.clockSeconds).toBe(480)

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

  it('CS2 MR3 OT: R24 troca e ativa OT, R25/R26 mantêm lados, R27 troca e undo/UNDO_ROUND revertem', async () => {
    expect(shouldSwapSidesOnRoundEnd(24, 'cs2')).toBe(true)
    expect(shouldSwapSidesOnRoundEnd(25, 'cs2')).toBe(false)
    expect(shouldSwapSidesOnRoundEnd(26, 'cs2')).toBe(false)
    expect(shouldSwapSidesOnRoundEnd(27, 'cs2')).toBe(true)
    expect(shouldSwapSidesOnRoundEnd(30, 'cs2')).toBe(true)

    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'cs2' })

    for (let round = 1; round <= 12; round += 1) {
      store.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 0 ? 'B' : 'A',
        winType: 'elimination'
      })
    }
    expect(store.getState().teamA.side).toBe('TR')
    expect(store.getState().teamB.side).toBe('CT')
    expect(store.getState().isOvertime).toBe(false)

    for (let round = 13; round <= 24; round += 1) {
      store.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 0 ? 'B' : 'A',
        winType: 'elimination'
      })
    }
    expect(store.getState().isOvertime).toBe(true)
    expect(store.getState().teamA.side).toBe('CT')
    expect(store.getState().teamB.side).toBe('TR')

    // R25 e R26 não trocam de lado em CS2 MR3 OT.
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    expect(store.getState().teamA.side).toBe('CT')
    expect(store.getState().teamB.side).toBe('TR')
    expect(store.getState().isOvertime).toBe(true)

    store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    expect(store.getState().teamA.side).toBe('CT')
    expect(store.getState().teamB.side).toBe('TR')
    expect(store.getState().isOvertime).toBe(true)

    // R27 troca de lado.
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    expect(store.getState().rounds).toHaveLength(27)
    expect(store.getState().teamA.side).toBe('TR')
    expect(store.getState().teamB.side).toBe('CT')
    expect(store.getState().isOvertime).toBe(true)

    // store.undo() do R27 reverte a troca de lado.
    const undone = store.undo()
    expect(undone.rounds).toHaveLength(26)
    expect(undone.currentRound).toBe(27)
    expect(undone.teamA.side).toBe('CT')
    expect(undone.teamB.side).toBe('TR')
    expect(undone.isOvertime).toBe(true)

    // Reaplica R27 e valida simetria via dispatch({ type: 'UNDO_ROUND' }).
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    expect(store.getState().teamA.side).toBe('TR')
    expect(store.getState().teamB.side).toBe('CT')

    const undoneR27 = store.dispatch({ type: 'UNDO_ROUND' })
    expect(undoneR27.rounds).toHaveLength(26)
    expect(undoneR27.currentRound).toBe(27)
    expect(undoneR27.teamA.side).toBe('CT')
    expect(undoneR27.teamB.side).toBe('TR')
    expect(undoneR27.isOvertime).toBe(true)

    // UNDO_ROUND de R26 e R25 mantêm lados; UNDO_ROUND de R24 reverte lado e desativa OT.
    const undoneR26 = store.dispatch({ type: 'UNDO_ROUND' })
    expect(undoneR26.rounds).toHaveLength(25)
    expect(undoneR26.teamA.side).toBe('CT')
    expect(undoneR26.teamB.side).toBe('TR')
    expect(undoneR26.isOvertime).toBe(true)

    const undoneR25 = store.dispatch({ type: 'UNDO_ROUND' })
    expect(undoneR25.rounds).toHaveLength(24)
    expect(undoneR25.teamA.side).toBe('CT')
    expect(undoneR25.teamB.side).toBe('TR')
    expect(undoneR25.isOvertime).toBe(true)

    const undoneR24 = store.dispatch({ type: 'UNDO_ROUND' })
    expect(undoneR24.rounds).toHaveLength(23)
    expect(undoneR24.teamA.side).toBe('TR')
    expect(undoneR24.teamB.side).toBe('CT')
    expect(undoneR24.isOvertime).toBe(false)
  })

  it('R6: troca no R6, 6-6 (R12) ativa OT e troca, R13 troca e undo/UNDO_ROUND do R12 revertem OT e lado', async () => {
    expect(isRoundOvertime('r6', 11, 6, 5)).toBe(false)
    expect(isRoundOvertime('r6', 12, 6, 6)).toBe(true)

    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'r6' })

    for (let round = 1; round <= 5; round += 1) {
      store.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 0 ? 'B' : 'A',
        winType: 'elimination'
      })
    }
    expect(store.getState().teamA.side).toBe('ATK')
    expect(store.getState().teamB.side).toBe('DEF')
    expect(store.getState().isOvertime).toBe(false)

    // R6 (3-3) troca lados sem ativar OT.
    store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    expect(store.getState().teamA.score).toBe(3)
    expect(store.getState().teamB.score).toBe(3)
    expect(store.getState().teamA.side).toBe('DEF')
    expect(store.getState().teamB.side).toBe('ATK')
    expect(store.getState().isOvertime).toBe(false)

    for (let round = 7; round <= 11; round += 1) {
      store.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 0 ? 'B' : 'A',
        winType: 'elimination'
      })
    }
    expect(store.getState().teamA.score).toBe(6)
    expect(store.getState().teamB.score).toBe(5)
    expect(store.getState().teamA.side).toBe('DEF')
    expect(store.getState().teamB.side).toBe('ATK')
    expect(store.getState().isOvertime).toBe(false)

    // R12 (6-6) ativa OT e troca lados.
    store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    expect(store.getState().teamA.score).toBe(6)
    expect(store.getState().teamB.score).toBe(6)
    expect(store.getState().isOvertime).toBe(true)
    expect(store.getState().teamA.side).toBe('ATK')
    expect(store.getState().teamB.side).toBe('DEF')

    // R13 troca lados novamente.
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    expect(store.getState().teamA.side).toBe('DEF')
    expect(store.getState().teamB.side).toBe('ATK')
    expect(store.getState().isOvertime).toBe(true)
    expect(store.getState().currentRound).toBe(14)

    // undo() do R13 volta para R12; undo() do R12 desativa OT e reverte lados.
    const backToR12 = store.undo()
    expect(backToR12.rounds).toHaveLength(12)
    expect(backToR12.teamA.side).toBe('ATK')
    expect(backToR12.teamB.side).toBe('DEF')
    expect(backToR12.isOvertime).toBe(true)

    const backToR11 = store.undo()
    expect(backToR11.rounds).toHaveLength(11)
    expect(backToR11.currentRound).toBe(12)
    expect(backToR11.teamA.score).toBe(6)
    expect(backToR11.teamB.score).toBe(5)
    expect(backToR11.teamA.side).toBe('DEF')
    expect(backToR11.teamB.side).toBe('ATK')
    expect(backToR11.isOvertime).toBe(false)

    // Reaplica R12 e valida UNDO_ROUND também desativando OT e revertendo lados.
    store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    expect(store.getState().isOvertime).toBe(true)
    expect(store.getState().teamA.side).toBe('ATK')
    expect(store.getState().teamB.side).toBe('DEF')

    const undoneR12 = store.dispatch({ type: 'UNDO_ROUND' })
    expect(undoneR12.rounds).toHaveLength(11)
    expect(undoneR12.currentRound).toBe(12)
    expect(undoneR12.teamA.side).toBe('DEF')
    expect(undoneR12.teamB.side).toBe('ATK')
    expect(undoneR12.isOvertime).toBe(false)
  })

  it('limpa extra em SET_TEMPLATE e RESET_MATCH, preservando layout em generic', async () => {
    const database = await openDb()
    const store = makeStore(database)

    // SET_TEMPLATE limpa extra para não vazar telemetria de outro jogo.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'lol' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: { lolDragonsA: ['infernal', 'ocean'], lolTowersB: 2, lolBaronTeam: 'A' }
    })
    expect(store.getState().extra).toEqual({
      lolDragonsA: ['infernal', 'ocean'],
      lolTowersB: 2,
      lolBaronTeam: 'A'
    })

    const valorant = store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })
    expect(valorant.extra).toEqual({})

    // RESET_MATCH limpa extra em lol.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'lol' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: { lolDragonsA: ['mountain'], lolBaronTeam: 'B' }
    })
    const resetLol = store.dispatch({ type: 'RESET_MATCH' })
    expect(resetLol.extra).toEqual({})

    // RESET_MATCH em generic preserva apenas chaves de layout existentes e reseta genericCounterValue para 1.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'generic' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: {
        genericIcon: 'trophy',
        genericUnit: 'pts',
        genericCounterLabel: 'Fase',
        genericShowClock: false,
        genericCounterValue: 5,
        temporaryNote: 'x'
      }
    })
    const resetGenericFull = store.dispatch({ type: 'RESET_MATCH' })
    expect(resetGenericFull.extra).toEqual({
      genericIcon: 'trophy',
      genericUnit: 'pts',
      genericCounterLabel: 'Fase',
      genericShowClock: false,
      genericCounterValue: 1
    })

    // Subconjunto de chaves de layout: não injeta chaves ausentes.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'generic' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: { genericIcon: 'kart-flag', genericCounterValue: 4 }
    })
    const resetGenericPartial = store.dispatch({ type: 'RESET_MATCH' })
    expect(resetGenericPartial.extra).toEqual({
      genericIcon: 'kart-flag',
      genericCounterValue: 1
    })
  })

  it('vitória regulamentar 13–11 (24 rounds) em Valorant/CS2 mantém isOvertime falso', async () => {
    const database = await openDb()
    for (const templateId of ['valorant', 'cs2'] as const) {
      const store = makeStore(database)
      store.dispatch({ type: 'SET_TEMPLATE', templateId })

      for (let round = 1; round <= 13; round += 1) {
        store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
      }
      for (let round = 14; round <= 24; round += 1) {
        store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
      }
      expect(store.getState().rounds).toHaveLength(24)
      expect(store.getState().teamA.score).toBe(13)
      expect(store.getState().teamB.score).toBe(11)
      expect(store.getState().isOvertime).toBe(false)

      // 12–12 ativa OT; UPDATE_ROUND voltando para 13–11 desativa OT.
      store.dispatch({ type: 'UPDATE_ROUND', roundNumber: 1, winner: 'B', winType: 'elimination' })
      expect(store.getState().teamA.score).toBe(12)
      expect(store.getState().teamB.score).toBe(12)
      expect(store.getState().isOvertime).toBe(true)

      store.dispatch({ type: 'UPDATE_ROUND', roundNumber: 1, winner: 'A', winType: 'elimination' })
      expect(store.getState().teamA.score).toBe(13)
      expect(store.getState().teamB.score).toBe(11)
      expect(store.getState().isOvertime).toBe(false)
    }
  })

  it('vitória regulamentar 7–5 (12 rounds) em R6 mantém isOvertime falso', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'r6' })

    for (let round = 1; round <= 7; round += 1) {
      store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    }
    for (let round = 8; round <= 12; round += 1) {
      store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    }
    expect(store.getState().rounds).toHaveLength(12)
    expect(store.getState().teamA.score).toBe(7)
    expect(store.getState().teamB.score).toBe(5)
    expect(store.getState().isOvertime).toBe(false)

    // 6–6 ativa OT; UPDATE_ROUND voltando para 7–5 desativa OT.
    store.dispatch({ type: 'UPDATE_ROUND', roundNumber: 1, winner: 'B', winType: 'elimination' })
    expect(store.getState().isOvertime).toBe(true)

    store.dispatch({ type: 'UPDATE_ROUND', roundNumber: 1, winner: 'A', winType: 'elimination' })
    expect(store.getState().isOvertime).toBe(false)
  })

  it('UPDATE_ROUND sem winnerSide no 2º half preserva ou inverte o lado histórico do R1', async () => {
    const database = await openDb()
    const store = makeStore(database)
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })

    // R1: A vence como ATK; completa até R13 para inverter lados atuais (A=DEF, B=ATK).
    store.dispatch({ type: 'ADD_ROUND', winner: 'A', winType: 'elimination' })
    for (let round = 2; round <= 13; round += 1) {
      store.dispatch({ type: 'ADD_ROUND', winner: 'B', winType: 'elimination' })
    }
    expect(store.getState().teamA.side).toBe('DEF')
    expect(store.getState().rounds[0].winnerSide).toBe('ATK')

    // Mesmo vencedor sem winnerSide: preserva ATK histórico (não usa DEF atual).
    const sameWinner = store.dispatch({
      type: 'UPDATE_ROUND',
      roundNumber: 1,
      winner: 'A',
      winType: 'spike_detonated'
    })
    expect(sameWinner.rounds[0]).toMatchObject({
      winner: 'A',
      winnerSide: 'ATK',
      winType: 'spike_detonated'
    })

    // Troca de vencedor sem winnerSide: inverte para o lado histórico oposto (DEF).
    const swappedWinner = store.dispatch({
      type: 'UPDATE_ROUND',
      roundNumber: 1,
      winner: 'B',
      winType: 'spike_defused'
    })
    expect(swappedWinner.rounds[0]).toMatchObject({
      winner: 'B',
      winnerSide: 'DEF',
      winType: 'spike_defused'
    })
  })

  it('LOAD_STATE clona profundamente arrays dentro de extra', async () => {
    const database = await openDb()
    const store = makeStore(database)
    const dragons = ['infernal', 'ocean']
    const snapshot = createDefaultHudState(BASE_NOW)
    snapshot.templateId = 'lol'
    snapshot.extra = { lolDragonsA: dragons, lolBaronTeam: 'A' }

    const loaded = store.dispatch({ type: 'LOAD_STATE', state: snapshot })
    dragons.push('elder')

    expect(loaded.extra).toEqual({ lolDragonsA: ['infernal', 'ocean'], lolBaronTeam: 'A' })
    expect(store.getState().extra).toEqual({ lolDragonsA: ['infernal', 'ocean'], lolBaronTeam: 'A' })
  })

  it('SET_TEMPLATE limpa extra preservando hudTextScale e removendo hudFontPreset/hudCustomFont', async () => {
    const database = await openDb()
    const store = makeStore(database)

    // Sem hudTextScale: extra zera completamente, removendo fonte preset e customizada.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'lol' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: { hudFontPreset: 'orbitron', hudCustomFont: 'Impact', lolBaronTeam: 'A' }
    })
    const clearedAll = store.dispatch({ type: 'SET_TEMPLATE', templateId: 'ow2' })
    expect(clearedAll.extra).toEqual({})

    // Com hudTextScale: preserva apenas hudTextScale e limpa fontes/telemetria do jogo anterior.
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: {
        hudTextScale: 120,
        hudFontPreset: 'orbitron',
        hudCustomFont: 'Impact',
        ow2ProgressA: '75m'
      }
    })
    const keptScale = store.dispatch({ type: 'SET_TEMPLATE', templateId: 'marvel-rivals' })
    expect(keptScale.extra).toEqual({ hudTextScale: 120 })
  })

  it('RESET_MATCH preserva tipografia e reseta corretamente Fortnite e Brawlhalla', async () => {
    const database = await openDb()
    const store = makeStore(database)

    // Template geral (OW2): preserva tipografia e remove estado da partida.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'ow2' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: {
        hudFontPreset: 'orbitron',
        hudCustomFont: 'Rajdhani',
        hudTextScale: 115,
        ow2ProgressA: '88m'
      }
    })
    expect(store.dispatch({ type: 'RESET_MATCH' }).extra).toEqual({
      hudFontPreset: 'orbitron',
      hudCustomFont: 'Rajdhani',
      hudTextScale: 115
    })

    // Fortnite: preserva tipografia, modo/tamanho/partida e nomes; reseta stats de players e counters.
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'fortnite' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: {
        hudFontPreset: 'lilita-one',
        hudCustomFont: 'Burbank',
        hudTextScale: 110,
        fnSquadMode: 'versus',
        fnSquadSize: 2,
        fnMatchNumber: 3,
        fnPlayersA: [
          { name: 'Ninja', kills: 7, assists: 2, alive: false },
          { name: 'Bugha', kills: 5, assists: 4, alive: true }
        ],
        fnPlayersB: [{ name: 'RivalX', kills: 3, assists: 1, alive: false }],
        fnPlacementA: 2,
        fnPlacementB: 4,
        fnPointsA: 45,
        fnPointsB: 30,
        fnStormPhase: 5,
        fnAliveRemaining: 12,
        transientKey: 'drop'
      }
    })
    const resetFortnite = store.dispatch({ type: 'RESET_MATCH' })
    expect(resetFortnite.extra).toEqual({
      hudFontPreset: 'lilita-one',
      hudCustomFont: 'Burbank',
      hudTextScale: 110,
      fnSquadMode: 'versus',
      fnSquadSize: 2,
      fnMatchNumber: 3,
      fnPlayersA: [
        { name: 'Ninja', kills: 0, assists: 0, alive: true },
        { name: 'Bugha', kills: 0, assists: 0, alive: true }
      ],
      fnPlayersB: [{ name: 'RivalX', kills: 0, assists: 0, alive: true }],
      fnPlacementA: 0,
      fnPlacementB: 0,
      fnPointsA: 0,
      fnPointsB: 0,
      fnStormPhase: 1,
      fnAliveRemaining: 100
    })

    // Brawlhalla: preserva tipografia e metadados, reseta stocks para bhMaxStocks com clamp [1, 6].
    store.dispatch({ type: 'SET_TEMPLATE', templateId: 'brawlhalla' })
    store.dispatch({
      type: 'UPDATE_MATCH',
      extra: {
        hudFontPreset: 'bungee',
        hudCustomFont: 'Chakra Petch',
        hudTextScale: 95,
        bhMode: '1v1',
        bhBracket: 'GRAND FINALS',
        bhLegendA: 'Mordex',
        bhLegendB: 'Bodvar',
        bhMaxStocks: 4,
        bhStocksA: 1,
        bhStocksB: 2,
        bhDamageA: 140
      }
    })
    expect(store.dispatch({ type: 'RESET_MATCH' }).extra).toEqual({
      hudFontPreset: 'bungee',
      hudCustomFont: 'Chakra Petch',
      hudTextScale: 95,
      bhMode: '1v1',
      bhBracket: 'GRAND FINALS',
      bhLegendA: 'Mordex',
      bhLegendB: 'Bodvar',
      bhMaxStocks: 4,
      bhStocksA: 4,
      bhStocksB: 4
    })

    store.dispatch({ type: 'UPDATE_MATCH', extra: { bhMaxStocks: 99, bhStocksA: 1, bhStocksB: 1 } })
    const clampedHigh = store.dispatch({ type: 'RESET_MATCH' })
    expect(clampedHigh.extra.bhMaxStocks).toBe(6)
    expect(clampedHigh.extra.bhStocksA).toBe(6)
    expect(clampedHigh.extra.bhStocksB).toBe(6)

    store.dispatch({ type: 'UPDATE_MATCH', extra: { bhMaxStocks: 0, bhStocksA: 3, bhStocksB: 3 } })
    const clampedLow = store.dispatch({ type: 'RESET_MATCH' })
    expect(clampedLow.extra.bhMaxStocks).toBe(1)
    expect(clampedLow.extra.bhStocksA).toBe(1)
    expect(clampedLow.extra.bhStocksB).toBe(1)
  })

  it('RESET_MATCH restaura clockSeconds a partir de TEMPLATE_DEFAULTS', async () => {
    const database = await openDb()
    const store = makeStore(database)
    const expectations: Array<[GameTemplateId, number]> = [
      ['ow2', 240],
      ['marvel-rivals', 240],
      ['brawlhalla', 480],
      ['rocket-league', 300],
      ['fortnite', 0]
    ]

    for (const [templateId, expectedClock] of expectations) {
      store.dispatch({ type: 'SET_TEMPLATE', templateId })
      store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: 77, clockRunning: true })
      const reset = store.dispatch({ type: 'RESET_MATCH' })
      expect(reset.clockSeconds).toBe(expectedClock)
      expect(reset.clockRunning).toBe(false)
    }
  })

  it('sanitiza valores numéricos em UPDATE_TEAMS, UPDATE_MATCH e ADJUST_SCORE', async () => {
    const database = await openDb()
    const store = makeStore(database)

    store.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { score: 5, seriesScore: 2 },
      teamB: { score: 3, seriesScore: 1 }
    })
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: 120 })

    // NaN e Infinity mantêm o valor inteiro anterior.
    store.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { score: Number.NaN, seriesScore: Number.POSITIVE_INFINITY }
    })
    expect(store.getState().teamA.score).toBe(5)
    expect(store.getState().teamA.seriesScore).toBe(2)

    // Negativos são travados em zero.
    store.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { score: -7, seriesScore: -3 }
    })
    expect(store.getState().teamA.score).toBe(0)
    expect(store.getState().teamA.seriesScore).toBe(0)

    // Floats são arredondados para baixo.
    store.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { score: 3.9, seriesScore: 2.7 }
    })
    expect(store.getState().teamA.score).toBe(3)
    expect(store.getState().teamA.seriesScore).toBe(2)

    // UPDATE_MATCH clockSeconds.
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: Number.NaN })
    expect(store.getState().clockSeconds).toBe(120)
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: Number.POSITIVE_INFINITY })
    expect(store.getState().clockSeconds).toBe(120)
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: -42 })
    expect(store.getState().clockSeconds).toBe(0)
    store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: 89.8 })
    expect(store.getState().clockSeconds).toBe(89)

    // ADJUST_SCORE com delta NaN ou Infinity é no-op para score e seriesScore.
    const beforeAdjust = store.getState()
    expect(store.dispatch({ type: 'ADJUST_SCORE', team: 'A', delta: Number.NaN })).toBe(beforeAdjust)
    expect(
      store.dispatch({
        type: 'ADJUST_SCORE',
        team: 'A',
        delta: Number.POSITIVE_INFINITY,
        target: 'seriesScore'
      })
    ).toBe(beforeAdjust)
    expect(Number.isNaN(store.getState().teamA.score)).toBe(false)
    expect(Number.isNaN(store.getState().teamA.seriesScore)).toBe(false)
    expect(store.getState().teamA.score).toBe(3)
    expect(store.getState().teamA.seriesScore).toBe(2)
  })

  it('LOAD_STATE clona profundamente objetos de jogadores do Fortnite dentro de extra', async () => {
    const database = await openDb()
    const store = makeStore(database)
    const playersA = [{ name: 'Alpha', kills: 4, assists: 1, alive: true }]
    const playersB = [{ name: 'Beta', kills: 2, assists: 3, alive: false }]
    const snapshot = createDefaultHudState(BASE_NOW)
    snapshot.templateId = 'fortnite'
    snapshot.extra = { fnPlayersA: playersA, fnPlayersB: playersB }

    const loaded = store.dispatch({ type: 'LOAD_STATE', state: snapshot })

    playersA[0].name = 'Mutated Alpha'
    playersA[0].kills = 99
    playersA[0].alive = false
    playersA.push({ name: 'Extra', kills: 1, assists: 0, alive: true })
    playersB[0].name = 'Mutated Beta'
    playersB[0].kills = 50
    playersB[0].alive = true

    const expectedExtra = {
      fnPlayersA: [{ name: 'Alpha', kills: 4, assists: 1, alive: true }],
      fnPlayersB: [{ name: 'Beta', kills: 2, assists: 3, alive: false }]
    }
    expect(loaded.extra).toEqual(expectedExtra)
    expect(store.getState().extra).toEqual(expectedExtra)
  })

  it('tickClock faz contagem regressiva e para em 0 para ow2, marvel-rivals e brawlhalla', async () => {
    const database = await openDb()
    const store = makeStore(database)

    for (const templateId of ['ow2', 'marvel-rivals', 'brawlhalla'] as const) {
      store.dispatch({ type: 'SET_TEMPLATE', templateId })
      store.dispatch({ type: 'UPDATE_MATCH', clockSeconds: 2, clockRunning: true })

      const t1 = store.tickClock()
      expect(t1?.clockSeconds).toBe(1)
      expect(t1?.clockRunning).toBe(true)
      expect(t1?.isOvertime).toBe(false)

      const t2 = store.tickClock()
      expect(t2?.clockSeconds).toBe(0)
      expect(t2?.clockRunning).toBe(false)
      expect(t2?.isOvertime).toBe(false)
    }
  })
})
