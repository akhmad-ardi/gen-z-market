import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import User from '#models/user'
import { getCsrfFrom, loginAs, resetTestDbAndLimiter, sendForm } from '#tests/helpers/http'
import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'

test.group('Checkout split-order, idempotency & unavailable guard (T6.2)', (group) => {
  group.each.setup(async () => {
    await resetTestDbAndLimiter()
    return async () => {
      await resetTestDbAndLimiter()
    }
  })

  async function seedTwoStoreCart() {
    const suffix = randomUUID().slice(0, 8)
    const category = await Category.create({
      name: `Kategori Checkout ${suffix}`,
      slug: `kategori-checkout-${suffix}`,
    })

    const sellerA = await User.create({
      name: 'Seller A',
      email: `seller-a-co-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Toko Kopi A',
      slug: `toko-kopi-a-${suffix}`,
      city: 'Takengon',
    })

    const sellerB = await User.create({
      name: 'Seller B',
      email: `seller-b-co-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko Kulit B',
      slug: `toko-kulit-b-${suffix}`,
      city: 'Garut',
    })

    const buyer = await User.create({
      name: 'Buyer Checkout',
      email: `buyer-co-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })
    const cart = await Cart.create({ buyerId: buyer.id })

    const productA = await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Arabika Gayo',
      slug: `arabika-gayo-${suffix}`,
      description: 'Kopi Gayo pilihan.',
      price: 75000,
      stock: 5,
      status: 'active',
    })
    const productB = await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Tas Kulit',
      slug: `tas-kulit-${suffix}`,
      description: 'Tas kulit asli.',
      price: 300000,
      stock: 4,
      status: 'active',
    })

    await CartItem.createMany([
      { cartId: cart.id, productId: productA.id, quantity: 2 },
      { cartId: cart.id, productId: productB.id, quantity: 1 },
    ])

    return { storeA, storeB, buyer, cart, productA, productB }
  }

  function checkoutFields(idempotencyKey: string): Record<string, string> {
    return {
      idempotency_key: idempotencyKey,
      recipient_name: 'Rina Kusuma',
      recipient_phone: '081234567890',
      shipping_address: 'Jl. Dago No. 42, Coblong',
      shipping_city: 'Kota Bandung',
      shipping_postal_code: '40135',
    }
  }

  test('splits 2-store cart into 2 orders in DB and clears cart_items', async ({ assert }) => {
    const { storeA, storeB, buyer, cart, productA, productB } = await seedTwoStoreCart()
    const jar = await loginAs(buyer.email, 'password123')
    const csrf = await getCsrfFrom(jar, '/checkout')

    const res = await sendForm(
      jar,
      'POST',
      '/checkout',
      csrf,
      checkoutFields(randomUUID()),
      'application/json'
    )
    assert.equal(res.status, 201)

    const body = (await res.json()) as {
      checkout_group_id: string
      replayed: boolean
      orders: Array<{ store_id: number; total_amount: number }>
    }
    assert.isFalse(body.replayed)
    assert.lengthOf(body.orders, 2)

    const persistedOrders = await Order.query().where('checkout_group_id', body.checkout_group_id)
    assert.lengthOf(persistedOrders, 2)

    const totalByStore = new Map(
      persistedOrders.map((o) => [String(o.storeId), Number(o.totalAmount)])
    )
    assert.equal(totalByStore.get(String(storeA.id)), 150000)
    assert.equal(totalByStore.get(String(storeB.id)), 300000)

    const remainingItems = await CartItem.query().where('cart_id', String(cart.id))
    assert.lengthOf(remainingItems, 0)

    await productA.refresh()
    await productB.refresh()
    assert.equal(productA.stock, 3)
    assert.equal(productB.stock, 3)
  })

  test('duplicate POST /checkout with same idempotency_key does not create duplicate orders', async ({
    assert,
  }) => {
    const { buyer, productA, productB } = await seedTwoStoreCart()
    const jar = await loginAs(buyer.email, 'password123')
    const csrf = await getCsrfFrom(jar, '/checkout')
    const key = randomUUID()

    const firstRes = await sendForm(
      jar,
      'POST',
      '/checkout',
      csrf,
      checkoutFields(key),
      'application/json'
    )
    assert.equal(firstRes.status, 201)
    const firstBody = (await firstRes.json()) as {
      replayed: boolean
      orders: Array<{ id: number }>
    }
    assert.isFalse(firstBody.replayed)

    const secondRes = await sendForm(
      jar,
      'POST',
      '/checkout',
      csrf,
      checkoutFields(key),
      'application/json'
    )
    assert.equal(secondRes.status, 200)
    const secondBody = (await secondRes.json()) as {
      replayed: boolean
      orders: Array<{ id: number }>
    }
    assert.isTrue(secondBody.replayed)
    assert.deepEqual(
      secondBody.orders.map((o) => o.id),
      firstBody.orders.map((o) => o.id)
    )

    const allOrders = await Order.query().where('buyer_id', String(buyer.id))
    assert.lengthOf(allOrders, 2)

    await productA.refresh()
    await productB.refresh()
    assert.equal(productA.stock, 3)
    assert.equal(productB.stock, 3)
  })

  test('rejects checkout with HTTP 409 when a product in cart is deactivated by seller', async ({
    assert,
  }) => {
    const { buyer, productA, productB } = await seedTwoStoreCart()
    const jar = await loginAs(buyer.email, 'password123')
    const csrf = await getCsrfFrom(jar, '/checkout')

    productA.status = 'inactive'
    await productA.save()

    const res = await sendForm(
      jar,
      'POST',
      '/checkout',
      csrf,
      checkoutFields(randomUUID()),
      'application/json'
    )
    assert.equal(res.status, 409)
    const body = (await res.json()) as { error?: { code?: string } }
    assert.equal(body.error?.code, 'E_PRODUCT_UNAVAILABLE')

    const allOrders = await Order.query()
    assert.lengthOf(allOrders, 0)

    await productB.refresh()
    assert.equal(productB.stock, 4)
  })
})
