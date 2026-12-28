import type PaymentGatewayContract from '#contracts/payment_gateway'
import type { PaymentConfirmationResult } from '#contracts/payment_gateway'
import InvalidOrderTransitionException from '#exceptions/invalid_order_transition_exception'
import Order from '#models/order'
import OrderExpiryService from '#services/order_expiry_service'
import SandboxPaymentGateway from '#services/sandbox_payment_gateway'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const MIN_TRACKING_NUMBER_LENGTH = 5
const MAX_TRACKING_NUMBER_LENGTH = 64
const MAX_CANCEL_REASON_LENGTH = 120
const DEFAULT_SELLER_CANCEL_REASON = 'cancelled_by_seller'
const ORDER_EXPIRED_MESSAGE = 'Pesanan telah melewati batas waktu pembayaran 24 jam'
const INVALID_PAYMENT_STATUS_MESSAGE = 'Pesanan ini tidak berada pada status menunggu pembayaran.'

export interface PayOrderResult {
  order: Order
  confirmation: PaymentConfirmationResult
}

/**
 * OrderLifecycleService enforces strict order state transitions with row-level locking and ACID stock rollback.
 */
export default class OrderLifecycleService {
  static async payOrder(
    order: Order,
    gateway: PaymentGatewayContract = new SandboxPaymentGateway()
  ): Promise<PayOrderResult> {
    const now = DateTime.now()

    if (order.status === 'pending_payment' && order.paymentExpiresAt <= now) {
      await OrderExpiryService.cancelSingleExpiredOrder(order.id, now)
      throw new InvalidOrderTransitionException(ORDER_EXPIRED_MESSAGE, {
        status: 409,
        code: 'E_ORDER_EXPIRED',
        fromStatus: order.status,
        targetStatus: 'processing',
      })
    }

    if (order.status !== 'pending_payment') {
      throw new InvalidOrderTransitionException(INVALID_PAYMENT_STATUS_MESSAGE, {
        status: 409,
        code: 'E_INVALID_ORDER_STATUS',
        fromStatus: order.status,
        targetStatus: 'processing',
      })
    }

    const confirmation = await gateway.confirmPayment(order)

    const result = await db.transaction(async (trx) => {
      const locked = await Order.query({ client: trx })
        .where('id', String(order.id))
        .forUpdate()
        .firstOrFail()

      const txNow = DateTime.now()
      if (locked.status !== 'pending_payment') {
        return { outcome: 'invalid_status' as const, order: locked }
      }

      if (locked.paymentExpiresAt <= txNow) {
        locked.status = 'cancelled'
        locked.cancelReason = 'payment_expired'
        await locked.useTransaction(trx).save()
        await OrderExpiryService.restoreStockForOrders(trx, [String(locked.id)])
        return { outcome: 'expired' as const, order: locked }
      }

      if (!confirmation.paid) {
        return { outcome: 'payment_failed' as const, order: locked }
      }

      locked.status = 'processing'
      locked.paidAt = txNow
      await locked.useTransaction(trx).save()
      return { outcome: 'paid' as const, order: locked }
    })

    if (result.outcome === 'expired') {
      logger.info(
        {
          event: 'order.auto_cancelled',
          count: 1,
          orderId: Number(result.order.id),
          trigger: 'lazy_check',
        },
        'Expired order cancelled during payment transaction'
      )

      throw new InvalidOrderTransitionException(ORDER_EXPIRED_MESSAGE, {
        status: 409,
        code: 'E_ORDER_EXPIRED',
        fromStatus: 'pending_payment',
        targetStatus: 'processing',
      })
    }

    if (result.outcome === 'invalid_status') {
      throw new InvalidOrderTransitionException(INVALID_PAYMENT_STATUS_MESSAGE, {
        status: 409,
        code: 'E_INVALID_ORDER_STATUS',
        fromStatus: result.order.status,
        targetStatus: 'processing',
      })
    }

    if (result.outcome === 'payment_failed') {
      throw new InvalidOrderTransitionException('Pembayaran sandbox gagal dikonfirmasi.', {
        status: 409,
        code: 'E_PAYMENT_FAILED',
        fromStatus: result.order.status,
        targetStatus: 'processing',
      })
    }

    return { order: result.order, confirmation }
  }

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
