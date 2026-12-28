import InvalidOrderTransitionException from '#exceptions/invalid_order_transition_exception'
import Category from '#models/category'
import Order, { type OrderStatus } from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import User from '#models/user'
import OrderLifecycleService from '#services/order_lifecycle_service'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('OrderLifecycleService state machine (T5.1)', (group) => {
  group.each.setup(async () => {
    await db.from('order_items').delete()
    await db.from('orders').delete()
    await db.from('cart_items').delete()
    await db.from('carts').delete()
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()

    return async () => {
      await db.from('order_items').delete()
      await db.from('orders').delete()
      await db.from('cart_items').delete()
      await db.from('carts').delete()
      await db.from('products').delete()
      await db.from('categories').delete()
      await db.from('stores').delete()
      await db.from('users').delete()
    }
  })

  async function seedOrderWithItems(status: OrderStatus) {
    const suffix = randomUUID().slice(0, 8)
    const category = await Category.create({
      name: `Kerajinan Lifecycle ${suffix}`,
      slug: `kerajinan-lifecycle-${suffix}`,
    })
    const seller = await User.create({
      name: 'Seller Lifecycle',
      email: `seller-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Toko Lifecycle',
      slug: `toko-lifecycle-${suffix}`,
      city: 'Yogyakarta',
    })
    const buyer = await User.create({
      name: 'Buyer Lifecycle',
      email: `buyer-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })

    const productA = await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Cangkir Keramik',
      slug: `cangkir-${randomUUID().slice(0, 8)}`,
      description: 'Cangkir buatan tangan.',
      price: 50000,
      stock: 3,
    })
    const productB = await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Teko Tanah Liat',
      slug: `teko-${randomUUID().slice(0, 8)}`,
      description: 'Teko klasik.',
      price: 120000,
      stock: 1,
    })

    const order = await Order.create({
      orderCode: `ORD-20261228-${randomUUID().slice(0, 6).toUpperCase()}`,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: buyer.id,
      storeId: store.id,
      status,
      totalAmount: 220000,
      recipientName: 'Rina',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Malioboro No. 10',
      shippingCity: 'Yogyakarta',
      shippingPostalCode: '55213',
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
    })

    await OrderItem.createMany([
      {
        orderId: order.id,
        productId: productA.id,
        productNameSnapshot: productA.name,
        unitPriceSnapshot: productA.price,
        quantity: 2,
        subtotal: 100000,
      },
      {
        orderId: order.id,
        productId: productB.id,
        productNameSnapshot: productB.name,
        unitPriceSnapshot: productB.price,
        quantity: 1,
        subtotal: 120000,
      },
    ])

    return { order, productA, productB }
  }

  test('shipOrder transitions processing to shipped and rejects invalid tracking or status', async ({
    assert,
  }) => {
    const { order } = await seedOrderWithItems('processing')

    for (const invalidTracking of ['', '    ', '1234', 'X'.repeat(65)]) {
      let caught: unknown
      try {
        await OrderLifecycleService.shipOrder(order, invalidTracking)
      } catch (err) {
        caught = err
      }
      assert.instanceOf(caught, InvalidOrderTransitionException)
      assert.equal((caught as InvalidOrderTransitionException).status, 422)
      assert.equal((caught as InvalidOrderTransitionException).code, 'E_INVALID_TRACKING_NUMBER')
    }

    const shipped = await OrderLifecycleService.shipOrder(order, '  JNE-YOG99281723  ')
    assert.equal(shipped.status, 'shipped')
    assert.equal(shipped.trackingNumber, 'JNE-YOG99281723')
    assert.isNotNull(shipped.shippedAt)

    for (const status of ['pending_payment', 'shipped', 'completed', 'cancelled'] as const) {
      const { order: other } = await seedOrderWithItems(status)
      let caught: unknown
      try {
        await OrderLifecycleService.shipOrder(other, 'JNE-VALID123')
      } catch (err) {
        caught = err
      }
      assert.instanceOf(caught, InvalidOrderTransitionException)
      assert.equal((caught as InvalidOrderTransitionException).status, 409)
    }
  })

  test('cancelOrderBySeller cancels pending_payment or processing and restores stock atomically', async ({
    assert,
  }) => {
    for (const status of ['pending_payment', 'processing'] as const) {
      const { order, productA, productB } = await seedOrderWithItems(status)
      const cancelled = await OrderLifecycleService.cancelOrderBySeller(order, '  Stok rusak  ')

      assert.equal(cancelled.status, 'cancelled')
      assert.equal(cancelled.cancelReason, 'Stok rusak')

      await productA.refresh()
      await productB.refresh()
      assert.equal(productA.stock, 5)
      assert.equal(productB.stock, 2)
    }

    const { order: defaultReasonOrder } = await seedOrderWithItems('processing')
    const cancelledDefault = await OrderLifecycleService.cancelOrderBySeller(
      defaultReasonOrder,
      '   '
    )
    assert.equal(cancelledDefault.cancelReason, 'cancelled_by_seller')

    for (const forbidden of ['shipped', 'completed', 'cancelled'] as const) {
      const { order, productA, productB } = await seedOrderWithItems(forbidden)
      let caught: unknown
      try {
        await OrderLifecycleService.cancelOrderBySeller(order, 'Terlambat')
      } catch (err) {
        caught = err
      }
      assert.instanceOf(caught, InvalidOrderTransitionException)
      assert.equal((caught as InvalidOrderTransitionException).status, 409)

      await productA.refresh()
      await productB.refresh()
      assert.equal(productA.stock, 3)
      assert.equal(productB.stock, 1)
    }
  })

  test('confirmReceivedByBuyer transitions only shipped to completed', async ({ assert }) => {
    const { order } = await seedOrderWithItems('shipped')
    const completed = await OrderLifecycleService.confirmReceivedByBuyer(order)

    assert.equal(completed.status, 'completed')
    assert.isNotNull(completed.completedAt)

    for (const forbidden of ['pending_payment', 'processing', 'completed', 'cancelled'] as const) {
      const { order: other } = await seedOrderWithItems(forbidden)
      let caught: unknown
      try {
        await OrderLifecycleService.confirmReceivedByBuyer(other)
      } catch (err) {
        caught = err
      }
      assert.instanceOf(caught, InvalidOrderTransitionException)
      assert.equal((caught as InvalidOrderTransitionException).status, 409)
    }
  })
})
