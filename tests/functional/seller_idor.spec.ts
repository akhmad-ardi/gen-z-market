import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import User from '#models/user'
import { getCsrfFrom, loginAs, resetTestDbAndLimiter, sendForm } from '#tests/helpers/http'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('Seller anti-IDOR 403 protection (T6.2)', (group) => {
  group.each.setup(async () => {
    await resetTestDbAndLimiter()
    return async () => {
      await resetTestDbAndLimiter()
    }
  })

  test('blocks Seller A from updating, deleting Seller B product and shipping Seller B order with HTTP 403', async ({
    assert,
  }) => {
    const category = await Category.create({
      name: 'Tas Kulit T62',
      slug: 'tas-kulit-t62',
    })

    const sellerA = await User.create({
      name: 'Seller A',
      email: 'seller-a-idor-t62@example.com',
      password: 'password123',
      role: 'seller',
    })
    await sellerA.related('store').create({
      name: 'Toko A IDOR',
      slug: 'toko-a-idor-t62',
      city: 'Bandung',
    })

    const sellerB = await User.create({
      name: 'Seller B',
      email: 'seller-b-idor-t62@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko B IDOR',
      slug: 'toko-b-idor-t62',
      city: 'Garut',
    })

    const buyer = await User.create({
      name: 'Buyer IDOR',
      email: 'buyer-idor-t62@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const productB = await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Tas Kulit Asli B',
      slug: 'tas-kulit-asli-b-t62',
      description: 'Milik Seller B.',
      price: 250000,
      stock: 5,
      status: 'active',
    })

    const orderB = await Order.create({
      orderCode: `ORD-20261229-IDOR01`,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: buyer.id,
      storeId: storeB.id,
      status: 'processing',
      totalAmount: 250000,
      recipientName: 'Buyer IDOR',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Asia Afrika No. 1',
      shippingCity: 'Bandung',
      shippingPostalCode: '40111',
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
    })

    const sellerAJar = await loginAs('seller-a-idor-t62@example.com', 'password123')
    const csrf = await getCsrfFrom(sellerAJar, '/seller/products')

    const patchRes = await sendForm(
      sellerAJar,
      'PATCH',
      `/seller/products/${productB.id}`,
      csrf,
      {
        category_id: String(category.id),
        name: 'Hijacked Name',
        description: 'Hijacked description',
        price: '1000',
        stock: '99',
      },
      'application/json',
      '/seller/products'
    )
    assert.equal(patchRes.status, 403)
    const patchBody = (await patchRes.json()) as { error?: { code?: string } }
    assert.equal(patchBody.error?.code, 'E_FORBIDDEN_OWNER')

    const deleteRes = await sendForm(
      sellerAJar,
      'DELETE',
      `/seller/products/${productB.id}`,
      csrf,
      {},
      'application/json',
      '/seller/products'
    )
    assert.equal(deleteRes.status, 403)
    const deleteBody = (await deleteRes.json()) as { error?: { code?: string } }
    assert.equal(deleteBody.error?.code, 'E_FORBIDDEN_OWNER')

    const shipRes = await sendForm(
      sellerAJar,
      'POST',
      `/seller/orders/${orderB.id}/ship`,
      csrf,
      { tracking_number: 'JNE-IDOR999' },
      'application/json',
      '/seller/orders'
    )
    assert.equal(shipRes.status, 403)
    const shipBody = (await shipRes.json()) as { error?: { code?: string } }
    assert.equal(shipBody.error?.code, 'E_FORBIDDEN_OWNER')

    await productB.refresh()
    assert.equal(productB.name, 'Tas Kulit Asli B')
    assert.equal(Number(productB.price), 250000)
    assert.equal(productB.stock, 5)
    assert.isNull(productB.deletedAt)

    await orderB.refresh()
    assert.equal(orderB.status, 'processing')
    assert.isNull(orderB.trackingNumber)
    assert.isNull(orderB.shippedAt)
  })
})
