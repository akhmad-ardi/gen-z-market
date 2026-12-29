import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import User from '#models/user'
import {
  type CookieJar,
  getCsrfFrom,
  loginAs,
  resetTestDbAndLimiter,
  sendForm,
} from '#tests/helpers/http'
import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'

test.group('Stock concurrency anti-overselling on stock = 1 (T6.3)', (group) => {
  group.each.setup(async () => {
    await resetTestDbAndLimiter()
    return async () => {
      await resetTestDbAndLimiter()
    }
  })

  async function checkout(jar: CookieJar, csrf: string, recipientName: string) {
    return sendForm(
      jar,
      'POST',
      '/checkout',
      csrf,
      {
        idempotency_key: randomUUID(),
        recipient_name: recipientName,
        recipient_phone: '081234567890',
        shipping_address: 'Jl. Dago No. 42, Coblong',
        shipping_city: 'Kota Bandung',
        shipping_postal_code: '40135',
      },
      'application/json'
    )
  }

  test('allows exactly 1 checkout and rejects the other with 409 when 2 buyers race for stock = 1', async ({
    assert,
  }) => {
    const suffix = randomUUID().slice(0, 8)
    const category = await Category.create({
      name: `Kategori Flash ${suffix}`,
      slug: `kategori-flash-${suffix}`,
    })

    const seller = await User.create({
      name: 'Seller Flash',
      email: `seller-race-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Toko Flash T63',
      slug: `toko-flash-${suffix}`,
      city: 'Bandung',
    })

    const product = await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Jaket Edisi Terbatas',
      slug: `jaket-terbatas-${suffix}`,
      description: 'Hanya tersedia 1 unit.',
      price: 150000,
      stock: 1,
      status: 'active',
    })

    const buyerA = await User.create({
      name: 'Buyer A',
      email: `buyer-a-race-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })
    const buyerB = await User.create({
      name: 'Buyer B',
      email: `buyer-b-race-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })

    const cartA = await Cart.create({ buyerId: buyerA.id })
    const cartB = await Cart.create({ buyerId: buyerB.id })
    await CartItem.create({ cartId: cartA.id, productId: product.id, quantity: 1 })
    await CartItem.create({ cartId: cartB.id, productId: product.id, quantity: 1 })

    const jarA = await loginAs(buyerA.email, 'password123')
    const jarB = await loginAs(buyerB.email, 'password123')
    const csrfA = await getCsrfFrom(jarA, '/checkout')
    const csrfB = await getCsrfFrom(jarB, '/checkout')

    const [resA, resB] = await Promise.all([
      checkout(jarA, csrfA, 'Buyer A'),
      checkout(jarB, csrfB, 'Buyer B'),
    ])

    const statuses = [resA.status, resB.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [201, 409])

    const winnerRes = resA.status === 201 ? resA : resB
    const loserRes = resA.status === 201 ? resB : resA
    const winnerCart = resA.status === 201 ? cartA : cartB
    const loserCart = resA.status === 201 ? cartB : cartA

    const winnerBody = (await winnerRes.json()) as {
      replayed: boolean
      orders: Array<{ id: number }>
    }
    assert.isFalse(winnerBody.replayed)
    assert.lengthOf(winnerBody.orders, 1)

    const loserBody = (await loserRes.json()) as { error?: { code?: string } }
    assert.equal(loserBody.error?.code, 'E_INSUFFICIENT_STOCK')

    await product.refresh()
    assert.equal(product.stock, 0)

    const orders = await Order.query()
    assert.lengthOf(orders, 1)

    const winnerItems = await CartItem.query().where('cart_id', String(winnerCart.id))
    const loserItems = await CartItem.query().where('cart_id', String(loserCart.id))
    assert.lengthOf(winnerItems, 0)
    assert.lengthOf(loserItems, 1)
  })
})
