import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { CheckInModal, NewBookingModal } from '../BookingModals'
import { ModalContext, VisitDrafts } from '../../hooks/useModal'

type CheckInProps = Parameters<typeof CheckInModal>[0]
type Booking = CheckInProps['booking']
type Station = CheckInProps['stations'][number]
type ClientSession = CheckInProps['sessions'][number]

function renderForm(error: string | null, blockedReason: string | null, drafts = new Map<string, unknown>()) {
  return renderToStaticMarkup(
    <ModalContext.Provider value={{ modal: { kind: 'new' }, open: () => {}, close: () => {}, drafts }}>
      <NewBookingModal
        stations={[]}
        nowMs={0}
        actions={{ error, blockedReason, busyKey: null }}
        onClose={() => {}}
        onSubmit={async () => false}
      />
    </ModalContext.Provider>
  )
}

it('restaura o nome ao reabrir a reserva somente no mesmo PC', () => {
  const visit = new VisitDrafts()
  visit.forPlace('a').set('new', { customerName: 'Ana', stationIds: [], mode: 'specific_stations' })
  expect(renderForm(null, null, visit.forPlace('a'))).toContain('value="Ana"')
  expect(renderForm(null, null, visit.forPlace('b'))).not.toContain('value="Ana"')
})

it('descarta do rascunho de check-in a estação que foi ocupada', () => {
  const drafts = new Map<string, unknown>([['checkIn:b1', { selected: ['pc-1'] }]])
  const render = (occupied: boolean): string =>
    renderToStaticMarkup(
      <ModalContext.Provider value={{ modal: null, open: () => {}, close: () => {}, drafts }}>
        <CheckInModal
          booking={{ id: 'b1', mode: 'category_pool', category: 'pc', quantity: 1, stationIds: [], status: 'scheduled', customerName: 'Ana', startsAt: 0, endsAt: 3_600_000 } as unknown as Booking}
          stations={[{ id: 'pc-1', name: 'PC-01', category: 'pc', active: true } as unknown as Station]}
          sessions={occupied ? [{ stationId: 'pc-1', status: 'active' } as unknown as ClientSession] : []}
          bookings={[]}
          nowMs={0}
          actions={{ error: null, blockedReason: null, busyKey: null }}
          onClose={() => {}}
          onSubmit={async () => false}
        />
      </ModalContext.Provider>
    )
  expect(render(false)).toContain('(1/1)')
  expect(render(true)).toContain('(0/1)')
})

it('mostra a falha de gravação dentro da reserva', () => {
  expect(renderForm('Horário indisponível', null)).toMatch(/role="dialog".*Horário indisponível/s)
})

it('explica o bloqueio e desabilita o envio sem conexão', () => {
  const html = renderForm(null, 'Sem acesso ao PC')
  expect(html).toContain('Sem acesso ao PC')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<button).)*Criar reserva/s)
})
