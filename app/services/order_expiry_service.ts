import Order from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'

function compareNumericId(a: string, b: string): number {
  const bigA = BigInt(a)
  const bigB = BigInt(b)
  if (bigA < bigB) return -1
  if (bigA > bigB) return 1
  return 0
}

/**
 * OrderExpiryService cancels overdue pending_payment orders and restores product stock atomically.
 */
export default class OrderExpiryService {
  static async restoreStockForOrders(
    trx: TransactionClientContract,
    orderIds: string[]
  ): Promise<void> {
    if (orderIds.length === 0) {
      return
    }

    const items = await OrderItem.query({ client: trx }).whereIn('order_id', orderIds)
    const qtyByProductId = new Map<string, number>()

    for (const item of items) {
      const key = String(item.productId)
      qtyByProductId.set(key, (qtyByProductId.get(key) ?? 0) + item.quantity)
    }

    if (qtyByProductId.size === 0) {
      return
    }

    // Lock products in ascending ID order to match CheckoutService and prevent deadlocks.
    const sortedProductIds = [...qtyByProductId.keys()].sort(compareNumericId)
    const lockedProducts = await Product.query({ client: trx })
      .whereIn('id', sortedProductIds)
      .orderBy('id', 'asc')
      .forUpdate()

    for (const product of lockedProducts) {
      const restoreQty = qtyByProductId.get(String(product.id)) ?? 0
      if (restoreQty > 0) {
        product.stock += restoreQty
        await product.useTransaction(trx).save()
      }
    }
  }

  static async cancelExpiredOrders(now: DateTime = DateTime.now()): Promise<number> {
    const cancelledCount = await db.transaction(async (trx) => {
      const cutoff = now.toFormat(trx.dialect.dateTimeFormat)
      const expiredOrders = await Order.query({ client: trx })
        .where('status', 'pending_payment')
        .where('payment_expires_at', '<=', cutoff)
        .orderBy('id', 'asc')
        .ifDialect('postgres', (qb) => {
          qb.forUpdate().skipLocked()
        })

      if (expiredOrders.length === 0) {
        return 0
      }

      const orderIds: string[] = []
      for (const order of expiredOrders) {
        order.status = 'cancelled'
        order.cancelReason = 'payment_expired'
        await order.useTransaction(trx).save()
        orderIds.push(String(order.id))
      }

      await OrderExpiryService.restoreStockForOrders(trx, orderIds)
      return expiredOrders.length
    })

    logger.info({ event: 'order.auto_cancelled', count: cancelledCount }, 'Auto-cancel run done')
    return cancelledCount
  }

  static async cancelSingleExpiredOrder(
    orderId: bigint | number,
    now: DateTime = DateTime.now()
  ): Promise<boolean> {
    const cancelled = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('id', String(orderId))
        .forUpdate()
        .first()

      if (!order || order.status !== 'pending_payment' || order.paymentExpiresAt > now) {
        return false
      }

      order.status = 'cancelled'
      order.cancelReason = 'payment_expired'
      await order.useTransaction(trx).save()
      await OrderExpiryService.restoreStockForOrders(trx, [String(order.id)])
      return true
    })

    if (cancelled) {
      logger.info(
        {
          event: 'order.auto_cancelled',
          count: 1,
          orderId: Number(orderId),
          trigger: 'lazy_check',
        },
        'Expired order cancelled during lazy expiry check'
      )
    }

    return cancelled
  }
}
