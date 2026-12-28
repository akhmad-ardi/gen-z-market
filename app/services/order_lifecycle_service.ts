import InvalidOrderTransitionException from '#exceptions/invalid_order_transition_exception'
import Order from '#models/order'
import OrderExpiryService from '#services/order_expiry_service'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const MIN_TRACKING_NUMBER_LENGTH = 5
const MAX_TRACKING_NUMBER_LENGTH = 64
const MAX_CANCEL_REASON_LENGTH = 120
const DEFAULT_SELLER_CANCEL_REASON = 'cancelled_by_seller'

/**
 * OrderLifecycleService enforces strict order state transitions with row-level locking and ACID stock rollback.
 */
export default class OrderLifecycleService {
  static async shipOrder(order: Order, trackingNumber: string): Promise<Order> {
    const trimmedTracking = trackingNumber.trim()
    if (trimmedTracking.length < MIN_TRACKING_NUMBER_LENGTH) {
      throw new InvalidOrderTransitionException(
        `Nomor resi wajib diisi minimal ${MIN_TRACKING_NUMBER_LENGTH} karakter.`,
        {
          status: 422,
          code: 'E_INVALID_TRACKING_NUMBER',
          fromStatus: order.status,
          targetStatus: 'shipped',
        }
      )
    }

    if (trimmedTracking.length > MAX_TRACKING_NUMBER_LENGTH) {
      throw new InvalidOrderTransitionException(
        `Nomor resi maksimal ${MAX_TRACKING_NUMBER_LENGTH} karakter.`,
        {
          status: 422,
          code: 'E_INVALID_TRACKING_NUMBER',
          fromStatus: order.status,
          targetStatus: 'shipped',
        }
      )
    }

    return db.transaction(async (trx) => {
      const locked = await Order.query({ client: trx })
        .where('id', String(order.id))
        .forUpdate()
        .firstOrFail()

      if (locked.status !== 'processing') {
        throw new InvalidOrderTransitionException(
          `Pesanan dengan status '${locked.status}' tidak dapat dikirim.`,
          {
            status: 409,
            fromStatus: locked.status,
            targetStatus: 'shipped',
          }
        )
      }

      locked.status = 'shipped'
      locked.trackingNumber = trimmedTracking
      locked.shippedAt = DateTime.now()
      await locked.useTransaction(trx).save()
      return locked
    })
  }

  static async cancelOrderBySeller(order: Order, reason?: string | null): Promise<Order> {
    const trimmedReason = reason?.trim()
    const normalizedReason = (
      trimmedReason && trimmedReason.length > 0 ? trimmedReason : DEFAULT_SELLER_CANCEL_REASON
    ).slice(0, MAX_CANCEL_REASON_LENGTH)

    const cancelledOrder = await db.transaction(async (trx) => {
      const locked = await Order.query({ client: trx })
        .where('id', String(order.id))
        .forUpdate()
        .firstOrFail()

      if (locked.status !== 'pending_payment' && locked.status !== 'processing') {
        throw new InvalidOrderTransitionException(
          `Pesanan dengan status '${locked.status}' tidak dapat dibatalkan.`,
          {
            status: 409,
            fromStatus: locked.status,
            targetStatus: 'cancelled',
          }
        )
      }

      locked.status = 'cancelled'
      locked.cancelReason = normalizedReason
      await locked.useTransaction(trx).save()
      await OrderExpiryService.restoreStockForOrders(trx, [String(locked.id)])
      return locked
    })

    logger.info(
      {
        event: 'order.cancelled_by_seller',
        orderId: Number(cancelledOrder.id),
        orderCode: cancelledOrder.orderCode,
        reason: cancelledOrder.cancelReason,
      },
      'Order cancelled by seller and stock restored'
    )

    return cancelledOrder
  }

  static async confirmReceivedByBuyer(order: Order): Promise<Order> {
    return db.transaction(async (trx) => {
      const locked = await Order.query({ client: trx })
        .where('id', String(order.id))
        .forUpdate()
        .firstOrFail()

      if (locked.status !== 'shipped') {
        throw new InvalidOrderTransitionException(
          `Pesanan dengan status '${locked.status}' belum dapat dikonfirmasi diterima.`,
          {
            status: 409,
            fromStatus: locked.status,
            targetStatus: 'completed',
          }
        )
      }

      locked.status = 'completed'
      locked.completedAt = DateTime.now()
      await locked.useTransaction(trx).save()
      return locked
    })
  }
}
