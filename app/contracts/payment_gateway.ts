import type Order from '#models/order'

export interface PaymentConfirmationResult {
  paid: boolean
  reference: string
  provider: string
}

/**
 * Contract for payment gateway implementations so the sandbox provider
 * can be swapped with Midtrans/Xendit without changing order workflows.
 */
export default interface PaymentGatewayContract {
  confirmPayment(order: Order): Promise<PaymentConfirmationResult>
}
