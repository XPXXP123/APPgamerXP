import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NewBookingModal } from '../BookingModals'

function renderForm(error: string | null, blockedReason: string | null) {
  return renderToStaticMarkup(
    <NewBookingModal
      stations={[]}
      nowMs={0}
      actions={{ error, blockedReason, busyKey: null }}
      onClose={() => {}}
      onSubmit={async () => false}
    />
  )
}

it('mostra a falha de gravação dentro da reserva', () => {
  expect(renderForm('Horário indisponível', null)).toMatch(/role="dialog".*Horário indisponível/s)
})

it('explica o bloqueio e desabilita o envio sem conexão', () => {
  const html = renderForm(null, 'Sem acesso ao PC')
  expect(html).toContain('Sem acesso ao PC')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<button).)*Criar reserva/s)
})
