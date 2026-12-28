import InvalidOrderTransitionException from '#exceptions/invalid_order_transition_exception'
import Category from '#models/category'
import Order, { type OrderStatus } from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import type Store from '#models/store'
import User from '#models/user'
import OrderLifecycleService from '#services/order_lifecycle_service'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('Order state machine transitions (T6.1)', (group) => {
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

  async function seedBaseEntities() {
    const suffix = randomUUID().slice(0, 8)
    const category = await Category.create({
      name: `Kategori State ${suffix}`,
      slug: `kategori-state-${suffix}`,
    })
    const seller = await User.create({
      name: 'Seller State',
      email: `seller-state-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Toko State',
      slug: `toko-state-${suffix}`,
      city: 'Bandung',
    })
    const buyer = await User.create({
      name: 'Buyer State',
      email: `buyer-state-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })
    const product = await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Lampu Meja Rotan',
      slug: `lampu-meja-${suffix}`,
      description: 'Lampu meja minimalis.',
      price: 150000,
      stock: 5,
      status: 'active',
    })

    return { buyer, store, product }
  }

  async function createOrder(
    buyer: User,
    store: Store,
    product: Product,
    status: OrderStatus,
    quantity = 2
  ) {
    const order = await Order.create({
      orderCode: `ORD-20261228-${randomUUID().slice(0, 6).toUpperCase()}`,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: buyer.id,
      storeId: store.id,
      status,
      totalAmount: Number(product.price) * quantity,
      recipientName: 'Siti Aminah',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Braga No. 12',
      shippingCity: 'Bandung',
      shippingPostalCode: '40111',
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
    })

    await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      productNameSnapshot: product.name,
      unitPriceSnapshot: product.price,
      quantity,
      subtotal: Number(product.price) * quantity,
    })

    return order
  }

  async function assertIllegalTransition(
    assert: {
      instanceOf: (val: unknown, cls: typeof InvalidOrderTransitionException, msg?: string) => void
      equal: (actual: unknown, expected: unknown, msg?: string) => void
    },
    label: string,
    action: () => Promise<unknown>,
    expectedCode?: string
  ) {
    let caught: unknown
    try {
      await action()
    } catch (error) {
      caught = error
    }
    assert.instanceOf(caught, InvalidOrderTransitionException, label)
    assert.equal((caught as InvalidOrderTransitionException).status, 409, label)
    if (expectedCode) {
      assert.equal((caught as InvalidOrderTransitionException).code, expectedCode, label)
    }
  }

  test('completes full valid lifecycle: pending_payment -> processing -> shipped -> completed', async ({
    assert,
  }) => {
    const { buyer, store, product } = await seedBaseEntities()
    const order = await createOrder(buyer, store, product, 'pending_payment')

    const { order: processingOrder, confirmation } = await OrderLifecycleService.payOrder(order)
    assert.equal(processingOrder.status, 'processing')
    assert.isNotNull(processingOrder.paidAt)
    assert.isTrue(confirmation.paid)

    const shippedOrder = await OrderLifecycleService.shipOrder(processingOrder, 'JNE-123456789')
    assert.equal(shippedOrder.status, 'shipped')
    assert.equal(shippedOrder.trackingNumber, 'JNE-123456789')
    assert.isNotNull(shippedOrder.shippedAt)

    const completedOrder = await OrderLifecycleService.confirmReceivedByBuyer(shippedOrder)
    assert.equal(completedOrder.status, 'completed')
    assert.isNotNull(completedOrder.completedAt)
  })

  test('allows seller cancellation from pending_payment and processing and restores stock', async ({
    assert,
  }) => {
    const { buyer, store, product } = await seedBaseEntities()

    const pendingOrder = await createOrder(buyer, store, product, 'pending_payment', 2)
    const cancelledPending = await OrderLifecycleService.cancelOrderBySeller(
      pendingOrder,
      'Permintaan pembeli'
    )
    assert.equal(cancelledPending.status, 'cancelled')
    assert.equal(cancelledPending.cancelReason, 'Permintaan pembeli')

    await product.refresh()
    assert.equal(product.stock, 7)

    const processingOrder = await createOrder(buyer, store, product, 'processing', 1)
    const cancelledProcessing = await OrderLifecycleService.cancelOrderBySeller(
      processingOrder,
      'Stok rusak'
    )
    assert.equal(cancelledProcessing.status, 'cancelled')
    assert.equal(cancelledProcessing.cancelReason, 'Stok rusak')

    await product.refresh()
    assert.equal(product.stock, 8)
  })

  test('rejects every illegal state transition with InvalidOrderTransitionException (409)', async ({
    assert,
  }) => {
    const { buyer, store, product } = await seedBaseEntities()

    const pending = await createOrder(buyer, store, product, 'pending_payment')
    const processing = await createOrder(buyer, store, product, 'processing')
    const shipped = await createOrder(buyer, store, product, 'shipped')
    const completed = await createOrder(buyer, store, product, 'completed')
    const cancelled = await createOrder(buyer, store, product, 'cancelled')

    const illegalTransitions: Array<{ label: string; run: () => Promise<unknown> }> = [
      {
        label: 'completed -> cancelled',
        run: () => OrderLifecycleService.cancelOrderBySeller(completed),
      },
      {
        label: 'processing -> completed',
        run: () => OrderLifecycleService.confirmReceivedByBuyer(processing),
      },
      {
        label: 'shipped -> cancelled',
        run: () => OrderLifecycleService.cancelOrderBySeller(shipped),
      },
      {
        label: 'pending_payment -> shipped',
        run: () => OrderLifecycleService.shipOrder(pending, 'JNE-123456'),
      },
      {
        label: 'pending_payment -> completed',
        run: () => OrderLifecycleService.confirmReceivedByBuyer(pending),
      },
      { label: 'processing -> processing', run: () => OrderLifecycleService.payOrder(processing) },
      { label: 'shipped -> processing', run: () => OrderLifecycleService.payOrder(shipped) },
      { label: 'completed -> processing', run: () => OrderLifecycleService.payOrder(completed) },
      { label: 'cancelled -> processing', run: () => OrderLifecycleService.payOrder(cancelled) },
      {
        label: 'cancelled -> shipped',
        run: () => OrderLifecycleService.shipOrder(cancelled, 'JNE-123456'),
      },
      {
        label: 'cancelled -> completed',
        run: () => OrderLifecycleService.confirmReceivedByBuyer(cancelled),
      },
      {
        label: 'cancelled -> cancelled',
        run: () => OrderLifecycleService.cancelOrderBySeller(cancelled),
      },
    ]

    for (const transition of illegalTransitions) {
      await assertIllegalTransition(assert, transition.label, transition.run)
    }

    await product.refresh()
    assert.equal(product.stock, 5)
  })

  test('payOrder cancels expired pending_payment orders and rejects failed gateway confirmation', async ({
    assert,
  }) => {
    const { buyer, store, product } = await seedBaseEntities()

    const expiredOrder = await createOrder(buyer, store, product, 'pending_payment', 2)
    expiredOrder.paymentExpiresAt = DateTime.now().minus({ minutes: 5 })
    await expiredOrder.save()

    await assertIllegalTransition(
      assert,
      'expired pending_payment -> processing',
      () => OrderLifecycleService.payOrder(expiredOrder),
      'E_ORDER_EXPIRED'
    )
    await expiredOrder.refresh()
    await product.refresh()
    assert.equal(expiredOrder.status, 'cancelled')
    assert.equal(expiredOrder.cancelReason, 'payment_expired')
    assert.equal(product.stock, 7)

    const validOrder = await createOrder(buyer, store, product, 'pending_payment', 1)
    await assertIllegalTransition(
      assert,
      'failed gateway -> processing',
      () =>
        OrderLifecycleService.payOrder(validOrder, {
          confirmPayment: async () => ({
            paid: false,
            reference: 'SBX-FAIL',
            provider: 'sandbox',
          }),
        }),
      'E_PAYMENT_FAILED'
    )
    await validOrder.refresh()
    assert.equal(validOrder.status, 'pending_payment')
  })
})
