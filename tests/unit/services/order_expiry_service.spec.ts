import OrdersAutoCancel from '#commands/orders_auto_cancel'
import Category from '#models/category'
import Order from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import User from '#models/user'
import OrderExpiryService from '#services/order_expiry_service'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('OrderExpiryService & orders:auto-cancel command (T4.4)', (group) => {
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

  async function seedFixture() {
    const kopi = await Category.create({ name: 'Kopi & Kuliner', slug: 'kopi-kuliner' })

    const seller = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra-expiry@example.com',
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Takengon',
    })

    const buyer = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-expiry@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const productA = await Product.create({
      storeId: store.id,
      categoryId: kopi.id,
      name: 'Arabika Gayo 250g',
      slug: 'arabika-gayo-250g',
      description: 'Kopi Gayo segar.',
      price: 75000,
      stock: 5,
      status: 'active',
    })

    const productB = await Product.create({
      storeId: store.id,
      categoryId: kopi.id,
      name: 'Robusta Temanggung 500g',
      slug: 'robusta-temanggung-500g',
      description: 'Kopi robusta.',
      price: 90000,
      stock: 10,
      status: 'active',
    })

    return { store, buyer, productA, productB }
  }

  async function createOrderWithItem(params: {
    buyerId: bigint | number
    storeId: bigint | number
    product: Product
    quantity: number
    orderCode: string
    status: 'pending_payment' | 'processing'
    paymentExpiresAt: DateTime
  }) {
    const order = await Order.create({
      orderCode: params.orderCode,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: params.buyerId,
      storeId: params.storeId,
      status: params.status,
      totalAmount: Number(params.product.price) * params.quantity,
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Cisitu Lama No. 42',
      shippingCity: 'Bandung',
      shippingPostalCode: '40135',
      paymentExpiresAt: params.paymentExpiresAt,
      paidAt: params.status === 'processing' ? DateTime.now() : null,
    })

    await OrderItem.create({
      orderId: order.id,
      productId: params.product.id,
      productNameSnapshot: params.product.name,
      unitPriceSnapshot: params.product.price,
      quantity: params.quantity,
      subtotal: Number(params.product.price) * params.quantity,
    })

    return order
  }

  test('cancels only expired pending_payment orders and restores exact item quantities', async ({
    assert,
  }) => {
    const { store, buyer, productA, productB } = await seedFixture()

    const expiredOrder = await createOrderWithItem({
      buyerId: buyer.id,
      storeId: store.id,
      product: productA,
      quantity: 3,
      orderCode: 'ORD-20261227-EXP001',
      status: 'pending_payment',
      paymentExpiresAt: DateTime.now().minus({ hours: 2 }),
    })

    const activeOrder = await createOrderWithItem({
      buyerId: buyer.id,
      storeId: store.id,
      product: productB,
      quantity: 2,
      orderCode: 'ORD-20261228-ACT001',
      status: 'pending_payment',
      paymentExpiresAt: DateTime.now().plus({ hours: 10 }),
    })

    const paidOldOrder = await createOrderWithItem({
      buyerId: buyer.id,
      storeId: store.id,
      product: productB,
      quantity: 4,
      orderCode: 'ORD-20261227-PAI001',
      status: 'processing',
      paymentExpiresAt: DateTime.now().minus({ hours: 5 }),
    })

    const count = await OrderExpiryService.cancelExpiredOrders()
    assert.equal(count, 1)

    const refreshedExpired = await expiredOrder.refresh()
    const refreshedActive = await activeOrder.refresh()
    const refreshedPaid = await paidOldOrder.refresh()

    assert.equal(refreshedExpired.status, 'cancelled')
    assert.equal(refreshedExpired.cancelReason, 'payment_expired')
    assert.equal(refreshedActive.status, 'pending_payment')
    assert.equal(refreshedPaid.status, 'processing')

    const refreshedA = await productA.refresh()
    const refreshedB = await productB.refresh()
    assert.equal(refreshedA.stock, 8)
    assert.equal(refreshedB.stock, 10)
  })

  test('executes orders:auto-cancel ace command and cancels overdue orders', async ({ assert }) => {
    const { store, buyer, productA } = await seedFixture()

    const expiredOrder = await createOrderWithItem({
      buyerId: buyer.id,
      storeId: store.id,
      product: productA,
      quantity: 2,
      orderCode: 'ORD-20261227-CMD001',
      status: 'pending_payment',
      paymentExpiresAt: DateTime.now().minus({ minutes: 10 }),
    })

    const command = await ace.create(OrdersAutoCancel, [])
    await command.exec()
    command.assertSucceeded()

    const refreshedOrder = await expiredOrder.refresh()
    const refreshedProduct = await productA.refresh()
    assert.equal(refreshedOrder.status, 'cancelled')
    assert.equal(refreshedOrder.cancelReason, 'payment_expired')
    assert.equal(refreshedProduct.stock, 7)

    // Running again is idempotent and does not double-restore stock.
    const secondRun = await ace.create(OrdersAutoCancel, [])
    await secondRun.exec()
    secondRun.assertSucceeded()
    const finalProduct = await productA.refresh()
    assert.equal(finalProduct.stock, 7)
  })
})
