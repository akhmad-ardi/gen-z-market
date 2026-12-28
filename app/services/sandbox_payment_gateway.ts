import type PaymentGatewayContract from '#contracts/payment_gateway'
import type { PaymentConfirmationResult } from '#contracts/payment_gateway'
import type Order from '#models/order'

/**
 * Instant-confirmation payment gateway used for MVP sandbox flows.
 */
export default class SandboxPaymentGateway implements PaymentGatewayContract {
  async confirmPayment(order: Order): Promise<PaymentConfirmationResult> {
    return {
      paid: true,
      reference: `SBX-${order.orderCode}`,
      provider: 'sandbox',
    }
  }
}
