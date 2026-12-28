import Order from '#models/order'
import OrderExpiryService from '#services/order_expiry_service'
import SandboxPaymentGateway from '#services/sandbox_payment_gateway'
import { errors as httpErrors, type HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const ORDER_EXPIRED_MESSAGE = 'Pesanan telah melewati batas waktu pembayaran 24 jam'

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

/**
 * OrdersController handles buyer sandbox payment confirmation with lazy expiry checking.
 */
export default class OrdersController {
  async pay({ auth, params, request, response, session, logger, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const orderId = parseNumericId(params.id, request)
    const order = await Order.query().where('id', orderId).firstOrFail()

    if (String(order.buyerId) !== String(user.id)) {
      logger.warn(
        {
          event: 'auth.idor_denied',
          userId: user.id,
          role: user.role,
          orderId: Number(order.id),
          url: request.url(),
        },
        'Buyer attempted to pay another user order'
      )

      const message = 'Anda tidak memiliki izin untuk membayar pesanan ini.'
      if (wantsJson(request)) {
        return response.status(403).send({
          error: {
            code: 'E_FORBIDDEN_OWNER',
            message,
          },
        })
      }

      const html = await view.render('pages/errors/403', {
        currentRole: user.role,
        requiredRole: 'buyer',
        heading: message,
        userEmail: user.email,
        requestedPath: request.url(),
        store: null,
      })
      return response.status(403).send(html)
    }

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
}
