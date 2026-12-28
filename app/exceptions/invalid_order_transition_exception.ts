import type { OrderStatus } from '#models/order'
import { Exception } from '@adonisjs/core/exceptions'

export interface InvalidOrderTransitionOptions {
  status?: 409 | 422
  code?: string
  fromStatus?: OrderStatus
  targetStatus?: OrderStatus
}

/**
 * Raised when an order status transition violates the state machine or required invariants.
 */
export default class InvalidOrderTransitionException extends Exception {
  static status = 409
  static code = 'E_INVALID_ORDER_TRANSITION'

  readonly fromStatus?: OrderStatus
  readonly targetStatus?: OrderStatus

  constructor(message: string, options: InvalidOrderTransitionOptions = {}) {
    super(message, {
      status: options.status ?? 409,
      code: options.code ?? 'E_INVALID_ORDER_TRANSITION',
    })
    this.fromStatus = options.fromStatus
    this.targetStatus = options.targetStatus
  }
}
