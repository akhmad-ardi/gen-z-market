import CartEmptyException from '#exceptions/cart_empty_exception'
import InsufficientStockException from '#exceptions/insufficient_stock_exception'
import ProductUnavailableException from '#exceptions/product_unavailable_exception'
import Order from '#models/order'
import CartService from '#services/cart_service'
import CheckoutService from '#services/checkout_service'
import env from '#start/env'
import { checkoutValidator } from '#validators/checkout_validator'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'

function wantsJson(request: HttpContext['request']): boolean {
  return request.accepts(['html', 'json']) === 'json'
}

/**
 * CheckoutController handles multi-store split-order checkout previews,
 * atomic order creation, and 409 Conflict stock/availability error handling.
 */
export default class CheckoutController {
  async index({ auth, response, session, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const cart = await CartService.getGroupedCart(user.id)

    if (cart.groups.length === 0) {
      session.flash('notification', {
        type: 'warning',
        message: 'Keranjang belanja Anda masih kosong. Tambahkan produk terlebih dahulu.',
      })
      return response.redirect().withQs(false).toPath('/cart')
    }

    if (cart.hasUnavailableItems) {
      session.flash('notification', {
        type: 'warning',
        message: 'Hapus atau sesuaikan produk yang tidak tersedia sebelum melanjutkan ke checkout.',
      })
      return response.redirect().withQs(false).toPath('/cart')
    }

    const idempotencyKey = randomUUID()
    const ttlHours = env.get('ORDER_PAYMENT_TTL_HOURS') ?? 24

    return view.render('pages/checkout/index', {
      cart,
      idempotencyKey,
      ttlHours,
    })
  }

  async store({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const payload = await request.validateUsing(checkoutValidator)
    const ttlHours = env.get('ORDER_PAYMENT_TTL_HOURS') ?? 24

    try {
      const result = await CheckoutService.execute(user.id, {
        idempotencyKey: payload.idempotency_key,
        recipientName: payload.recipient_name,
        recipientPhone: payload.recipient_phone,
        shippingAddress: payload.shipping_address,
        shippingCity: payload.shipping_city,
        shippingPostalCode: payload.shipping_postal_code,
      })

      if (wantsJson(request)) {
        return response.status(result.replayed ? 200 : 201).send({
          checkout_group_id: result.checkoutGroupId,
          replayed: result.replayed,
          orders: result.orders.map((order) => ({
            id: Number(order.id),
            order_code: order.orderCode,
            store_id: Number(order.storeId),
            store_name: order.store.name,
            status: order.status,
            total_amount: Number(order.totalAmount),
            payment_expires_at: order.paymentExpiresAt.toISO(),
          })),
        })
      }

      session.flash('notification', {
        type: 'success',
        message: `${result.orders.length} pesanan berhasil dibuat. Selesaikan pembayaran dalam ${ttlHours} jam.`,
      })
      return response.redirect().withQs(false).toPath('/orders')
    } catch (error) {
      if (error instanceof InsufficientStockException) {
        if (wantsJson(request)) {
          return response.status(409).send({
            error: {
              code: error.code,
              message: error.message,
              details: {
                product_id: Number(error.productId),
                available_stock: error.availableStock,
              },
            },
          })
        }

        session.flash('notification', {
          type: 'warning',
          message: error.message,
        })
        return response.redirect().withQs(false).toPath('/cart')
      }

      if (error instanceof ProductUnavailableException) {
        if (wantsJson(request)) {
          return response.status(409).send({
            error: {
              code: error.code,
              message: error.message,
              details: {
                product_id: Number(error.productId),
              },
            },
          })
        }

        session.flash('notification', {
          type: 'warning',
          message: error.message,
        })
        return response.redirect().withQs(false).toPath('/cart')
      }

      if (error instanceof CartEmptyException) {
        if (wantsJson(request)) {
          return response.status(422).send({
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
        return response.redirect().withQs(false).toPath('/cart')
      }

      throw error
    }
  }

  async ordersPlaceholder({ auth, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const [orders, cartCountRow] = await Promise.all([
      Order.query()
        .where('buyer_id', String(user.id))
        .preload('store')
        .preload('items')
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc'),
      db
        .from('cart_items')
        .join('carts', 'carts.id', 'cart_items.cart_id')
        .where('carts.buyer_id', String(user.id))
        .sum('cart_items.quantity as total')
        .first(),
    ])

    const cartCount = Number((cartCountRow as { total?: number | string | null })?.total ?? 0) || 0

    return view.render('pages/orders/placeholder', {
      orders,
      cartCount,
    })
  }
}
