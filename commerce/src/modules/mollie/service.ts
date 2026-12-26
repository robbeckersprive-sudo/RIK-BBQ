import { AbstractPaymentProvider } from '@medusajs/framework/utils'
import type {
  AuthorizePaymentInput, CancelPaymentInput, CapturePaymentInput, DeletePaymentInput, GetPaymentStatusInput,
  InitiatePaymentInput, PaymentProviderInput, PaymentSessionStatus, RefundPaymentInput, RetrievePaymentInput,
  UpdatePaymentInput, WebhookActionResult
} from '@medusajs/framework/types'
import { amountInCents, createPayment, readPayment, readRefund, type MolliePayment } from '../../lib/mollie'

// Medusa stuurt zowel getallen als BigNumber-waarden en bij een restitutie raw_amount.
function cents(input: unknown, currency = 'eur') {
  const amount = input && typeof input === 'object' && 'value' in input ? input.value : input
  const match = String(amount).match(/^(\d+)(?:\.(\d{1,2})0*)?$/)
  if (!match || currency.toLowerCase() !== 'eur') throw new Error('Controleer het bedrag en de valuta.')
  const result = Number(match[1] + (match[2] || '').padEnd(2, '0'))
  if (!Number.isSafeInteger(result) || result < 1) throw new Error('Ongeldig bedrag.')
  return result
}

function sessionStatus(payment: MolliePayment): PaymentSessionStatus {
  if ((payment.amountRefunded && amountInCents(payment.amountRefunded)) ||
    (payment.amountChargedBack && amountInCents(payment.amountChargedBack))) return 'error'
  switch (payment.status) {
    // Een autorisatie bij Mollie is nog geen betaling. Medusa boekt pas na de aparte verificatie.
    case 'paid': return 'authorized'
    case 'authorized': case 'pending': case 'open': return 'pending'
    case 'canceled': case 'expired': return 'canceled'
    case 'failed': return 'error'
  }
}

async function verified({ data, context }: PaymentProviderInput) {
  if (!data || typeof data.paymentId !== 'string' ||
    (context?.session_id && context.session_id !== data.session_id)) {
    throw new Error('De betaalsessie ontbreekt of komt niet overeen.')
  }
  const payment = await readPayment(data.paymentId)
  if (payment.metadata.attempt !== data.attempt || amountInCents(payment.amount) !== data.amountCents) {
    throw new Error('De betaalpoging of het bedrag komt niet overeen.')
  }
  return { payment, data: { ...data, mollieStatus: payment.status } }
}

export default class MollieProvider extends AbstractPaymentProvider {
  static identifier = 'mollie'

  constructor(container: Record<string, unknown>, options: Record<string, unknown>) {
    super(container, options)
  }

  async initiatePayment(input: InitiatePaymentInput) {
    const attempt = input.data?.attempt
    if (typeof attempt !== 'string') throw new Error('De betaalpoging ontbreekt.')
    const amountCents = cents(input.amount, input.currency_code)
    const payment = await createPayment(attempt, amountCents)
    return {
      id: payment.id,
      data: { ...input.data, attempt, paymentId: payment.id, checkoutUrl: payment._links!.checkout!.href,
        amountCents, mollieStatus: payment.status }
    }
  }

  async authorizePayment(input: AuthorizePaymentInput) {
    const { payment, data } = await verified(input)
    return { status: sessionStatus(payment), data }
  }

  async getPaymentStatus(input: GetPaymentStatusInput) {
    return this.authorizePayment(input)
  }

  async retrievePayment(input: RetrievePaymentInput) {
    const { data } = await verified(input)
    return { data }
  }

  async updatePayment(input: UpdatePaymentInput) {
    if (cents(input.amount, input.currency_code) !== input.data?.amountCents) {
      throw new Error('De prijs is gewijzigd. Controleer je box opnieuw.')
    }
    return this.getPaymentStatus(input)
  }

  async capturePayment(input: CapturePaymentInput) {
    const { payment, data } = await verified(input)
    if (sessionStatus(payment) !== 'authorized') throw new Error('Mollie heeft de betaling niet bevestigd.')
    // Hosted Checkout heeft het bedrag al ontvangen. Alleen de boeking in Medusa volgt.
    return { data }
  }

  async cancelPayment(input: CancelPaymentInput) {
    const { payment, data } = await verified(input)
    if (!['canceled', 'failed', 'expired'].includes(payment.status)) {
      throw new Error('De betaling is bij Mollie nog niet beëindigd.')
    }
    return { data }
  }

  async deletePayment(input: DeletePaymentInput) {
    // Na een mislukte lokale sessieopslag kan Medusa alleen het originele verzoek teruggeven.
    if (!input.data?.paymentId) return { data: input.data }
    return this.cancelPayment(input)
  }

  async refundPayment(input: RefundPaymentInput) {
    // De server maakt de restitutie eenmalig aan. Hier alleen de afgeronde restitutie teruglezen.
    const key = input.context?.idempotency_key || ''
    const match = /^rookgoed:([0-9a-f-]{36}):(re_[A-Za-z0-9_-]+)$/i.exec(key)
    if (!match) throw new Error('Registreer de restitutie eerst bij Mollie via de beheeractie.')
    const { payment, data } = await verified(input)
    const refund = await readRefund(payment.id, match[2])
    if (payment.status !== 'paid' || refund.status !== 'refunded' ||
      refund.metadata?.refund !== match[1] || amountInCents(refund.amount) !== cents(input.amount)) {
      throw new Error('Mollie heeft deze restitutie nog niet bevestigd.')
    }
    return { data: { ...data, lastRefundId: refund.id } }
  }

  async getWebhookActionAndData(): Promise<WebhookActionResult> {
    // Alleen de serverroute /webhooks/mollie koppelt de geverifieerde status aan een aanvraag.
    return { action: 'not_supported' }
  }
}
