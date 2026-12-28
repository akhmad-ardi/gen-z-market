import InvalidOrderTransitionException from '#exceptions/invalid_order_transition_exception'
import Order, { type OrderStatus } from '#models/order'
import MediaService from '#services/media_service'
import OrderLifecycleService from '#services/order_lifecycle_service'
import { cancelOrderValidator, shipOrderValidator } from '#validators/order_validator'
import { errors as httpErrors, type HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

type SellerOrderTab = 'processing' | 'shipped' | 'completed' | 'cancelled'

const SELLER_TABS: readonly SellerOrderTab[] = ['processing', 'shipped', 'completed', 'cancelled']

function parseNumericId(rawId: unknown, request: HttpContext['request']): string {
  const id = String(rawId ?? '')
  if (!/^\d+$/.test(id)) {
    throw new httpErrors.E_ROUTE_NOT_FOUND([request.method(), request.url()])
  }
  return id
}

function parseTabStatus(rawStatus: unknown): SellerOrderTab {
  if (typeof rawStatus !== 'string') {
    return 'processing'
  }
  const normalized = rawStatus.trim()
  return (SELLER_TABS as readonly string[]).includes(normalized)
    ? (normalized as SellerOrderTab)
    : 'processing'
}

function wantsJson(request: HttpContext['request']): boolean {
  return request.accepts(['html', 'json']) === 'json'
}

/**
 * SellerOrdersController handles store-scoped incoming order listings, shipment with
 * required tracking number, and cancellation with atomic stock rollback.
 */
export default class SellerOrdersController {
  async index({ auth, request, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const store = await user.related('store').query().firstOrFail()
    const storeId = String(store.id)

    const activeStatus = parseTabStatus(request.input('status'))
    const rawPage = Number(request.input('page', 1))
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1

    const [orders, countRows, storeLogoUrl] = await Promise.all([
      Order.query()
        .where('store_id', storeId)
        .where('status', activeStatus)
        .preload('items', (itemsQuery) => itemsQuery.orderBy('id', 'asc'))
        .orderBy('created_at', activeStatus === 'processing' ? 'asc' : 'desc')
        .orderBy('id', activeStatus === 'processing' ? 'asc' : 'desc')
        .paginate(page, 20),
      db
        .from('orders')
        .where('store_id', storeId)
        .select('status')
        .count('* as total')
        .groupBy('status'),
      store.logoPath ? MediaService.getUrl(store.logoPath) : Promise.resolve(null),
    ])

    orders.baseUrl('/seller/orders')
    orders.queryString({ status: activeStatus })

    const statusCounts: Record<SellerOrderTab, number> = {
      processing: 0,
      shipped: 0,
      completed: 0,
      cancelled: 0,
    }

    for (const row of countRows as Array<{ status: OrderStatus; total: number | string }>) {
      if (row.status in statusCounts) {
        statusCounts[row.status as SellerOrderTab] = Number(row.total) || 0
      }
    }

    const rawSelectedId = String(request.input('selected', '')).trim()
    const matchedOrder = /^\d+$/.test(rawSelectedId)
      ? orders.all().find((item) => String(item.id) === rawSelectedId)
      : undefined
    const selectedOrder = matchedOrder ?? orders.all()[0] ?? null

    const selectedTotalQty = selectedOrder
      ? selectedOrder.items.reduce((sum, item) => sum + item.quantity, 0)
      : 0

    return view.render('pages/seller/orders/index', {
      store,
      storeLogoUrl,
      orders,
      activeStatus,
      statusCounts,
      selectedOrder,
      selectedTotalQty,
      pendingOrdersCount: statusCounts.processing,
    })
  }

  async ship({ bouncer, params, request, response, session }: HttpContext) {
    const orderId = parseNumericId(params.id, request)
    const order = await Order.query().where('id', orderId).firstOrFail()
    await bouncer.with('OrderPolicy').authorize('ship', order)

    const payload = await request.validateUsing(shipOrderValidator)

    try {
      const shipped = await OrderLifecycleService.shipOrder(order, payload.tracking_number)

      if (wantsJson(request)) {
        return response.send({
          id: Number(shipped.id),
          order_code: shipped.orderCode,
          status: shipped.status,
          tracking_number: shipped.trackingNumber,
          shipped_at: shipped.shippedAt?.toISO() ?? null,
        })
      }

      session.flash('notification', {
        type: 'success',
        message: `Pesanan ${shipped.orderCode} berhasil dikirim dengan resi ${shipped.trackingNumber}.`,
      })
      return response.redirect().withQs({ status: 'shipped' }).toPath('/seller/orders')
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
        return response
          .redirect()
          .withQs({ status: 'processing', selected: String(order.id) })
          .toPath('/seller/orders')
      }

      throw error
    }
  }

  async cancel({ bouncer, params, request, response, session }: HttpContext) {
    const orderId = parseNumericId(params.id, request)
    const order = await Order.query().where('id', orderId).firstOrFail()
    await bouncer.with('OrderPolicy').authorize('cancelAsSeller', order)

    const payload = await request.validateUsing(cancelOrderValidator)

    try {
      const cancelled = await OrderLifecycleService.cancelOrderBySeller(order, payload.reason)

      if (wantsJson(request)) {
        return response.send({
          id: Number(cancelled.id),
          order_code: cancelled.orderCode,
          status: cancelled.status,
          cancel_reason: cancelled.cancelReason,
        })
      }

      session.flash('notification', {
        type: 'success',
        message: `Pesanan ${cancelled.orderCode} dibatalkan dan stok produk telah dikembalikan.`,
      })
      return response.redirect().withQs({ status: 'cancelled' }).toPath('/seller/orders')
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
        return response.redirect().withQs(false).toPath('/seller/orders')
      }

      throw error
    }
  }
}
