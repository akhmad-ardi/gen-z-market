import Category from '#models/category'
import Order, { type OrderStatus } from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import User from '#models/user'
import OrderExpiryService from '#services/order_expiry_service'
import { getCsrfFrom, loginAs, resetTestDbAndLimiter, sendForm } from '#tests/helpers/http'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('Order lifecycle validation, seller cancel & auto-cancel expiry (T6.2)', (group) => {
  group.each.setup(async () => {
    await resetTestDbAndLimiter()
    return async () => {
      await resetTestDbAndLimiter()
    }
  })

  async function seedOrderFixture(status: OrderStatus, stock: number, quantity: number) {
    const suffix = randomUUID().slice(0, 8)
    const category = await Category.create({
      name: `Kategori Order ${suffix}`,
      slug: `kategori-order-${suffix}`,
    })

    const seller = await User.create({
      name: 'Seller Order',
      email: `seller-ord-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Toko Order T62',
      slug: `toko-order-${suffix}`,
      city: 'Yogyakarta',
    })

    const buyer = await User.create({
      name: 'Buyer Order',
      email: `buyer-ord-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })

    const product = await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Keramik Jogja',
      slug: `keramik-jogja-${suffix}`,
      description: 'Keramik buatan tangan.',
      price: 100000,
      stock,
      status: 'active',
    })

    const order = await Order.create({
      orderCode: `ORD-20261229-${randomUUID().slice(0, 6).toUpperCase()}`,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: buyer.id,
      storeId: store.id,
      status,
      totalAmount: Number(product.price) * quantity,
      recipientName: 'Siti Aminah',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Malioboro No. 10',
      shippingCity: 'Yogyakarta',
      shippingPostalCode: '55213',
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

    return { seller, product, order }
  }

  test('POST /seller/orders/:id/ship with empty tracking_number returns HTTP 422', async ({
    assert,
  }) => {
    const { seller, order } = await seedOrderFixture('processing', 5, 1)
    const jar = await loginAs(seller.email, 'password123')
    const csrf = await getCsrfFrom(jar, '/seller/orders')

    const res = await sendForm(
      jar,
      'POST',
      `/seller/orders/${order.id}/ship`,
      csrf,
      { tracking_number: '' },
      'application/json',
      '/seller/orders'
    )
    assert.equal(res.status, 422)

    await order.refresh()
    assert.equal(order.status, 'processing')
    assert.isNull(order.trackingNumber)
  })

  test('POST /seller/orders/:id/cancel on processing order sets cancelled and restores stock', async ({
    assert,
  }) => {
    const { seller, product, order } = await seedOrderFixture('processing', 3, 2)
    const jar = await loginAs(seller.email, 'password123')
    const csrf = await getCsrfFrom(jar, '/seller/orders')

    const res = await sendForm(
      jar,
      'POST',
      `/seller/orders/${order.id}/cancel`,
      csrf,
      { reason: 'Stok habis' },
      'application/json',
      '/seller/orders'
    )
    assert.equal(res.status, 200)

    await order.refresh()
    await product.refresh()
    assert.equal(order.status, 'cancelled')
    assert.equal(order.cancelReason, 'Stok habis')
    assert.equal(product.stock, 5)
  })

  test('OrderExpiryService.cancelExpiredOrders cancels overdue pending_payment orders and restores stock', async ({
    assert,
  }) => {
    const { product, order } = await seedOrderFixture('pending_payment', 4, 3)
    order.paymentExpiresAt = DateTime.now().minus({ hours: 2 })
    await order.save()

    const cancelledCount = await OrderExpiryService.cancelExpiredOrders()
    assert.equal(cancelledCount, 1)

    await order.refresh()
    await product.refresh()
    assert.equal(order.status, 'cancelled')
    assert.equal(order.cancelReason, 'payment_expired')
    assert.equal(product.stock, 7)
  })
})
