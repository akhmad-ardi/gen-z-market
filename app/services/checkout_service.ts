import CartEmptyException from '#exceptions/cart_empty_exception'
import InsufficientStockException from '#exceptions/insufficient_stock_exception'
import ProductUnavailableException from '#exceptions/product_unavailable_exception'
import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Order from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import env from '#start/env'
import { Exception } from '@adonisjs/core/exceptions'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import { randomBytes, randomUUID } from 'node:crypto'

export interface CheckoutPayload {
  idempotencyKey: string
  recipientName: string
  recipientPhone: string
  shippingAddress: string
  shippingCity: string
  shippingPostalCode: string
}

export interface CheckoutResult {
  checkoutGroupId: string
  orders: Order[]
  replayed: boolean
}

interface ValidatedCheckoutLine {
  product: Product
  quantity: number
  unitPrice: number
  subtotal: number
}

function compareNumericId(a: string, b: string): number {
  const bigA = BigInt(a)
  const bigB = BigInt(b)
  if (bigA < bigB) return -1
  if (bigA > bigB) return 1
  return 0
}

function generateOrderCode(dateStamp: string): string {
  return `ORD-${dateStamp}-${randomBytes(3).toString('hex').toUpperCase()}`
}

function isIdempotencyUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }
  const err = error as { code?: string; constraint?: string; message?: string }
  const message = String(err.message ?? '')
  if (err.code === '23505') {
    return (
      err.constraint === 'orders_buyer_store_idempotency_unique' ||
      message.includes('orders_buyer_store_idempotency_unique')
    )
  }
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.code === 'SQLITE_CONSTRAINT') {
    return (
      message.includes('orders.buyer_id, orders.store_id, orders.idempotency_key') ||
      message.includes('orders_buyer_store_idempotency_unique')
    )
  }
  return false
}

async function findExistingOrders(
  buyerId: bigint | number,
  idempotencyKey: string,
  client?: TransactionClientContract
): Promise<Order[]> {
  const query = client ? Order.query({ client }) : Order.query()
  return query
    .where('buyer_id', String(buyerId))
    .where('idempotency_key', idempotencyKey)
    .preload('store')
    .preload('items')
    .orderBy('id', 'asc')
}

/**
 * CheckoutService executes atomic multi-store split-order checkout with
 * idempotency protection and deadlock-free pessimistic product row locking.
 */
export default class CheckoutService {
  static async execute(
    buyerId: bigint | number,
    payload: CheckoutPayload
  ): Promise<CheckoutResult> {
    const idempotencyKey = payload.idempotencyKey.trim()
    if (!idempotencyKey || idempotencyKey.length > 64) {
      throw new Exception('Idempotency key checkout tidak valid.', {
        status: 422,
        code: 'E_INVALID_IDEMPOTENCY_KEY',
      })
    }

    try {
      return await db.transaction(async (trx) => {
        const existingOrders = await findExistingOrders(buyerId, idempotencyKey, trx)
        if (existingOrders.length > 0) {
          return {
            checkoutGroupId: existingOrders[0].checkoutGroupId,
            orders: existingOrders,
            replayed: true,
          }
        }

        const cart = await Cart.query({ client: trx }).where('buyer_id', String(buyerId)).first()
        if (!cart) {
          throw new CartEmptyException()
        }

        const cartItems = await CartItem.query({ client: trx })
          .where('cart_id', String(cart.id))
          .orderBy('id', 'asc')
        if (cartItems.length === 0) {
          throw new CartEmptyException()
        }

        // Lock products in ascending ID order to prevent deadlocks under concurrent checkouts.
        const sortedProductIds = [...new Set(cartItems.map((i) => String(i.productId)))].sort(
          compareNumericId
        )
        const lockedProducts = await Product.query({ client: trx })
          .whereIn('id', sortedProductIds)
          .orderBy('id', 'asc')
          .forUpdate()

        const productsById = new Map<string, Product>()
        for (const product of lockedProducts) {
          productsById.set(String(product.id), product)
        }

        const linesByStore = new Map<string, ValidatedCheckoutLine[]>()
        for (const item of cartItems) {
          const product = productsById.get(String(item.productId))
          if (!product || product.deletedAt !== null || product.status !== 'active') {
            throw new ProductUnavailableException(
              item.productId,
              product?.name ?? `Produk #${item.productId}`
            )
          }
          if (product.stock < item.quantity) {
            throw new InsufficientStockException(
              product.id,
              product.name,
              product.stock,
              item.quantity
            )
          }

          const unitPrice = Number(product.price)
          const subtotal = unitPrice * item.quantity
          const storeKey = String(product.storeId)
          const storeLines = linesByStore.get(storeKey) ?? []
          storeLines.push({ product, quantity: item.quantity, unitPrice, subtotal })
          linesByStore.set(storeKey, storeLines)
        }

        const checkoutGroupId = randomUUID()
        const now = DateTime.now()
        const ttlHours = env.get('ORDER_PAYMENT_TTL_HOURS') ?? 24
        const paymentExpiresAt = now.plus({ hours: ttlHours })
        const dateStamp = now.toFormat('yyyyLLdd')
        const sortedStoreIds = [...linesByStore.keys()].sort(compareNumericId)

        const createdOrderIds: string[] = []
        for (const storeKey of sortedStoreIds) {
          const storeLines = linesByStore.get(storeKey)!
          const totalAmount = storeLines.reduce((sum, line) => sum + line.subtotal, 0)

          const order = await Order.create(
            {
              orderCode: generateOrderCode(dateStamp),
              checkoutGroupId,
              idempotencyKey,
              buyerId,
              storeId: storeLines[0].product.storeId,
              status: 'pending_payment',
              totalAmount,
              recipientName: payload.recipientName,
              recipientPhone: payload.recipientPhone,
              shippingAddress: payload.shippingAddress,
              shippingCity: payload.shippingCity,
              shippingPostalCode: payload.shippingPostalCode,
              paymentExpiresAt,
            },
            { client: trx }
          )

          await OrderItem.createMany(
            storeLines.map((line) => ({
              orderId: order.id,
              productId: line.product.id,
              productNameSnapshot: line.product.name,
              unitPriceSnapshot: line.unitPrice,
              quantity: line.quantity,
              subtotal: line.subtotal,
            })),
            { client: trx }
          )

          createdOrderIds.push(String(order.id))
        }

        for (const storeLines of linesByStore.values()) {
          for (const line of storeLines) {
            line.product.stock -= line.quantity
            await line.product.useTransaction(trx).save()
          }
        }

        await trx.from('cart_items').where('cart_id', String(cart.id)).delete()
        cart.updatedAt = now
        await cart.useTransaction(trx).save()

        const orders = await Order.query({ client: trx })
          .whereIn('id', createdOrderIds)
          .preload('store')
          .preload('items')
          .orderBy('id', 'asc')

        return {
          checkoutGroupId,
          orders,
          replayed: false,
        }
      })
    } catch (error) {
      if (isIdempotencyUniqueViolation(error)) {
        const replayedOrders = await findExistingOrders(buyerId, idempotencyKey)
        if (replayedOrders.length > 0) {
          return {
            checkoutGroupId: replayedOrders[0].checkoutGroupId,
            orders: replayedOrders,
            replayed: true,
          }
        }
      }
      throw error
    }
  }
}
