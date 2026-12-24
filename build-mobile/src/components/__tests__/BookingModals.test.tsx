import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NewBookingModal } from '../BookingModals'
import { ModalContext, VisitDrafts } from '../../hooks/useModal'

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

it('mostra a falha de gravação dentro da reserva', () => {
  expect(renderForm('Horário indisponível', null)).toMatch(/role="dialog".*Horário indisponível/s)
})

it('explica o bloqueio e desabilita o envio sem conexão', () => {
  const html = renderForm(null, 'Sem acesso ao PC')
  expect(html).toContain('Sem acesso ao PC')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<button).)*Criar reserva/s)
})
