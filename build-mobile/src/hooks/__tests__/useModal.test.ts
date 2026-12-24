import { expect, it } from 'vitest'
import { VisitDrafts } from '../useModal'

it('separa rascunhos por PC, reserva e visita e apaga os do PC removido', () => {
  const visit = new VisitDrafts()
  const drafts = visit.forPlace('a')
  drafts.set('checkIn:1', { selected: ['pc1'] })
  expect(visit.forPlace('a').get('checkIn:1')).toEqual({ selected: ['pc1'] })
  expect(drafts.get('checkIn:2')).toBeUndefined()
  expect(visit.forPlace('b').size).toBe(0)
  expect(new VisitDrafts().forPlace('a').size).toBe(0)
  visit.forPlace('b').set('new', { customerName: 'B' })
  visit.remove('a')
  expect(visit.forPlace('a').size).toBe(0)
  expect(visit.forPlace('b').get('new')).toEqual({ customerName: 'B' })
})
