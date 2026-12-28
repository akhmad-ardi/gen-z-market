import InvalidOrderTransitionException from '#exceptions/invalid_order_transition_exception'
import Order, { type OrderStatus } from '#models/order'
import OrderExpiryService from '#services/order_expiry_service'
import OrderLifecycleService from '#services/order_lifecycle_service'
import SandboxPaymentGateway from '#services/sandbox_payment_gateway'
import { errors as httpErrors, type HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const ORDER_EXPIRED_MESSAGE = 'Pesanan telah melewati batas waktu pembayaran 24 jam'
const VALID_STATUSES: readonly OrderStatus[] = [
  'pending_payment',
  'processing',
  'shipped',
  'completed',
  'cancelled',
]

function parseNumericId(rawId: unknown, request: HttpContext['request']): string {
  const id = String(rawId ?? '')
  if (!/^\d+$/.test(id)) {
    throw new httpErrors.E_ROUTE_NOT_FOUND([request.method(), request.url()])
  }
  return id
}

function wantsJson(request: HttpContext['request']): boolean {
  return request.accepts(['html', 'json']) === 'json'
}

function parseStatusFilter(rawStatus: unknown): OrderStatus | null {
  if (typeof rawStatus !== 'string') {
    return null
  }
  const normalized = rawStatus.trim()
  return (VALID_STATUSES as readonly string[]).includes(normalized)
    ? (normalized as OrderStatus)
    : null
}

/**
 * BuyerOrdersController manages buyer order history filtering, sandbox payment,
 * and receipt confirmation protected by role middleware and OrderPolicy.
 */
export default class BuyerOrdersController {
  async index({ auth, request, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const userId = String(user.id)
    const activeStatus = parseStatusFilter(request.input('status'))
    const rawPage = Number(request.input('page', 1))
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1

    const ordersQuery = Order.query()
      .where('buyer_id', userId)
      .preload('store')
      .preload('items', (itemsQuery) => itemsQuery.orderBy('id', 'asc'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')

    if (activeStatus) {
      ordersQuery.where('status', activeStatus)
    }

    const [orders, countRows, cartCountRow] = await Promise.all([
      ordersQuery.paginate(page, 20),
      db
        .from('orders')
        .where('buyer_id', userId)
        .select('status')
        .count('* as total')
        .groupBy('status'),
      db
        .from('cart_items')
        .join('carts', 'carts.id', 'cart_items.cart_id')
        .where('carts.buyer_id', userId)
        .sum('cart_items.quantity as total')
        .first(),
    ])

    orders.baseUrl('/orders')
    if (activeStatus) {
      orders.queryString({ status: activeStatus })
    }

    const statusCounts: Record<'all' | OrderStatus, number> = {
      all: 0,
      pending_payment: 0,
      processing: 0,
      shipped: 0,
      completed: 0,
      cancelled: 0,
    }

    for (const row of countRows as Array<{ status: OrderStatus; total: number | string }>) {
      const count = Number(row.total) || 0
      if (row.status in statusCounts) {
        statusCounts[row.status] = count
        statusCounts.all += count
      }
    }

    const cartCount = Number((cartCountRow as { total?: number | string | null })?.total ?? 0) || 0

    return view.render('pages/buyer/orders/index', {
      orders,
      activeStatus,
      statusCounts,
      cartCount,
    })
  }

  async pay({ bouncer, params, request, response, session, logger }: HttpContext) {
    const orderId = parseNumericId(params.id, request)
    const order = await Order.query().where('id', orderId).firstOrFail()
    await bouncer.with('OrderPolicy').authorize('pay', order)

    const now = DateTime.now()

    if (order.status === 'pending_payment' && order.paymentExpiresAt <= now) {
      await OrderExpiryService.cancelSingleExpiredOrder(order.id, now)
      if (wantsJson(request)) {
        return response.status(409).send({
          error: {
            code: 'E_ORDER_EXPIRED',
            message: ORDER_EXPIRED_MESSAGE,
          },
        })
      }

      session.flash('notification', {
        type: 'error',
        message: ORDER_EXPIRED_MESSAGE,
      })
      return response.redirect().withQs(false).toPath('/orders')
    }

    if (order.status !== 'pending_payment') {
      const message = 'Pesanan ini tidak berada pada status menunggu pembayaran.'
      if (wantsJson(request)) {
        return response.status(409).send({
          error: {
            code: 'E_INVALID_ORDER_STATUS',
            message,
          },
        })
      }

      session.flash('notification', {
        type: 'warning',
        message,
      })
      return response.redirect().withQs(false).toPath('/orders')
    }

    const gateway = new SandboxPaymentGateway()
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

      if (wantsJson(request)) {
        return response.status(409).send({
          error: {
            code: 'E_ORDER_EXPIRED',
            message: ORDER_EXPIRED_MESSAGE,
          },
        })
      }

      session.flash('notification', {
        type: 'error',
        message: ORDER_EXPIRED_MESSAGE,
      })
      return response.redirect().withQs(false).toPath('/orders')
    }

    if (result.outcome !== 'paid') {
      const message =
        result.outcome === 'invalid_status'
          ? 'Pesanan ini tidak berada pada status menunggu pembayaran.'
          : 'Pembayaran sandbox gagal dikonfirmasi.'
      if (wantsJson(request)) {
        return response.status(409).send({
          error: {
            code:
              result.outcome === 'invalid_status' ? 'E_INVALID_ORDER_STATUS' : 'E_PAYMENT_FAILED',
            message,
          },
        })
      }

      session.flash('notification', {
        type: 'warning',
        message,
      })
      return response.redirect().withQs(false).toPath('/orders')
    }

    logger.info(
      {
        event: 'order.paid',
        orderId: Number(result.order.id),
        orderCode: result.order.orderCode,
        provider: confirmation.provider,
        reference: confirmation.reference,
      },
      'Order payment confirmed via sandbox gateway'
    )

    if (wantsJson(request)) {
      return response.send({
        id: Number(result.order.id),
        order_code: result.order.orderCode,
        status: result.order.status,
        paid_at: result.order.paidAt?.toISO() ?? null,
        payment_reference: confirmation.reference,
      })
    }

    session.flash('notification', {
      type: 'success',
      message: `Pembayaran untuk pesanan ${result.order.orderCode} berhasil dikonfirmasi.`,
    })
    return response.redirect().withQs(false).toPath('/orders')
  }

  async confirm({ bouncer, params, request, response, session }: HttpContext) {
    const orderId = parseNumericId(params.id, request)
    const order = await Order.query().where('id', orderId).firstOrFail()
    await bouncer.with('OrderPolicy').authorize('confirmReceived', order)

    try {
      const completed = await OrderLifecycleService.confirmReceivedByBuyer(order)

      if (wantsJson(request)) {
        return response.send({
          id: Number(completed.id),
          order_code: completed.orderCode,
          status: completed.status,
          completed_at: completed.completedAt?.toISO() ?? null,
        })
      }

      session.flash('notification', {
        type: 'success',
        message: `Pesanan ${completed.orderCode} telah dikonfirmasi diterima.`,
      })
      return response.redirect().withQs(false).toPath('/orders')
    } catch (error) {
      if (error instanceof InvalidOrderTransitionException) {
        if (wantsJson(request)) {
          return response.status(error.status).send({
            error: {
              code: error.code,
              message: error.message,
            },
          })
        }

        session.flash('notification', {
          type: 'warning',
          message: error.message,
        })
        return response.redirect().withQs(false).toPath('/orders')
      }

      throw error
    }
  }
}
