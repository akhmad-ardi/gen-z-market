import Category from '#models/category'
import Order from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import Store from '#models/store'
import User from '#models/user'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('Order & OrderItem schema and models (T4.1)', (group) => {
  group.each.setup(async () => {
    await db.from('order_items').delete()
    await db.from('orders').delete()
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()

    return async () => {
      await db.from('order_items').delete()
      await db.from('orders').delete()
      await db.from('products').delete()
      await db.from('categories').delete()
      await db.from('stores').delete()
      await db.from('users').delete()
    }
  })

  async function seedFixture() {
    const kopi = await Category.create({ name: 'Kopi & Kuliner', slug: 'kopi-kuliner' })

    const sellerA = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra-order@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Takengon',
    })

    const sellerB = await User.create({
      name: 'Dina Putri',
      email: 'dina-order@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Kulit Garut Jaya',
      slug: 'kulit-garut-jaya',
      city: 'Garut',
    })

    const buyer = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-order@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const coffee = await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Arabika Gayo 250g',
      slug: 'arabika-gayo-250g',
      description: 'Kopi Gayo segar.',
      price: 75000,
      stock: 10,
      status: 'active',
    })

    return { storeA, storeB, buyer, coffee }
  }

  function orderPayload(overrides: Partial<Parameters<typeof Order.create>[0]> = {}) {
    return {
      orderCode: 'ORD-20261228-AAA111',
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      status: 'pending_payment' as const,
      totalAmount: 150000,
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Merdeka No. 10',
      shippingCity: 'Bandung',
      shippingPostalCode: '40111',
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
      ...overrides,
    }
  }

  test('creates orders with snapshot items and preloads User/Store/OrderItem/Product relations', async ({
    assert,
  }) => {
    const { storeA, buyer, coffee } = await seedFixture()

    const order = await Order.create(
      orderPayload({
        buyerId: buyer.id,
        storeId: storeA.id,
      })
    )
    await OrderItem.create({
      orderId: order.id,
      productId: coffee.id,
      productNameSnapshot: coffee.name,
      unitPriceSnapshot: coffee.price,
      quantity: 2,
      subtotal: Number(coffee.price) * 2,
    })

    const loaded = await Order.query()
      .where('id', String(order.id))
      .preload('buyer')
      .preload('store')
      .preload('items', (q) => q.preload('product'))
      .firstOrFail()

    assert.equal(loaded.status, 'pending_payment')
    assert.equal(String(loaded.buyer.id), String(buyer.id))
    assert.equal(String(loaded.store.id), String(storeA.id))
    assert.lengthOf(loaded.items, 1)
    assert.equal(loaded.items[0].productNameSnapshot, 'Arabika Gayo 250g')
    assert.equal(Number(loaded.items[0].unitPriceSnapshot), 75000)
    assert.equal(String(loaded.items[0].product.id), String(coffee.id))

    const buyerWithOrders = await User.query()
      .where('id', String(buyer.id))
      .preload('orders')
      .firstOrFail()
    assert.lengthOf(buyerWithOrders.orders, 1)

    const storeWithOrders = await Store.query()
      .where('id', String(storeA.id))
      .preload('orders')
      .firstOrFail()
    assert.lengthOf(storeWithOrders.orders, 1)
  })

  test('enforces UNIQUE(buyer_id, store_id, idempotency_key) while allowing split orders across stores', async ({
    assert,
  }) => {
    const { storeA, storeB, buyer } = await seedFixture()
    const checkoutGroupId = randomUUID()
    const idempotencyKey = randomUUID()

    await Order.create(
      orderPayload({
        orderCode: 'ORD-20261228-000001',
        checkoutGroupId,
        idempotencyKey,
        buyerId: buyer.id,
        storeId: storeA.id,
      })
    )

    // Same buyer + same idempotency_key + different store => allowed (split order)
    await Order.create(
      orderPayload({
        orderCode: 'ORD-20261228-000002',
        checkoutGroupId,
        idempotencyKey,
        buyerId: buyer.id,
        storeId: storeB.id,
        totalAmount: 300000,
      })
    )

    // Same buyer + same store + same idempotency_key => rejected
    await assert.rejects(() =>
      Order.create(
        orderPayload({
          orderCode: 'ORD-20261228-000003',
          checkoutGroupId,
          idempotencyKey,
          buyerId: buyer.id,
          storeId: storeA.id,
        })
      )
    )
  })

  test('enforces CHECK constraints on order status, total_amount, and order_items quantity/amounts', async ({
    assert,
  }) => {
    const { storeA, buyer, coffee } = await seedFixture()
    const expiresAt = DateTime.now().plus({ hours: 24 }).toISO()

    // Invalid status
    await assert.rejects(() =>
      db.table('orders').insert({
        order_code: 'ORD-20261228-BAD001',
        checkout_group_id: randomUUID(),
        idempotency_key: randomUUID(),
        buyer_id: String(buyer.id),
        store_id: String(storeA.id),
        status: 'invalid_status',
        total_amount: 50000,
        recipient_name: 'Rina',
        recipient_phone: '08123',
        shipping_address: 'Jl. Test',
        shipping_city: 'Bandung',
        shipping_postal_code: '40111',
        payment_expires_at: expiresAt,
      })
    )

    // Non-positive total_amount
    await assert.rejects(() =>
      db.table('orders').insert({
        order_code: 'ORD-20261228-BAD002',
        checkout_group_id: randomUUID(),
        idempotency_key: randomUUID(),
        buyer_id: String(buyer.id),
        store_id: String(storeA.id),
        status: 'pending_payment',
        total_amount: 0,
        recipient_name: 'Rina',
        recipient_phone: '08123',
        shipping_address: 'Jl. Test',
        shipping_city: 'Bandung',
        shipping_postal_code: '40111',
        payment_expires_at: expiresAt,
      })
    )

    const validOrder = await Order.create(
      orderPayload({
        buyerId: buyer.id,
        storeId: storeA.id,
      })
    )

    // quantity <= 0
    await assert.rejects(() =>
      db.table('order_items').insert({
        order_id: String(validOrder.id),
        product_id: String(coffee.id),
        product_name_snapshot: coffee.name,
        unit_price_snapshot: 75000,
        quantity: 0,
        subtotal: 75000,
      })
    )

    // unit_price_snapshot <= 0
    await assert.rejects(() =>
      db.table('order_items').insert({
        order_id: String(validOrder.id),
        product_id: String(coffee.id),
        product_name_snapshot: coffee.name,
        unit_price_snapshot: 0,
        quantity: 1,
        subtotal: 75000,
      })
    )

    // subtotal <= 0
    await assert.rejects(() =>
      db.table('order_items').insert({
        order_id: String(validOrder.id),
        product_id: String(coffee.id),
        product_name_snapshot: coffee.name,
        unit_price_snapshot: 75000,
        quantity: 1,
        subtotal: 0,
      })
    )
  })

  test('creates required indexes including partial index idx_orders_pending_expiry', async ({
    assert,
  }) => {
    const dialect = db.connection().dialect.name
    if (dialect === 'sqlite3' || dialect === 'better-sqlite3') {
      const rows = (await db
        .from('sqlite_master')
        .where('type', 'index')
        .whereIn('tbl_name', ['orders', 'order_items'])
        .select('name', 'sql')) as Array<{ name: string; sql: string | null }>
      const names = rows.map((r) => r.name)

      assert.include(names, 'idx_orders_buyer_status')
      assert.include(names, 'idx_orders_store_status')
      assert.include(names, 'idx_orders_pending_expiry')
      assert.include(names, 'idx_order_items_order_id')

      const partialIndex = rows.find((r) => r.name === 'idx_orders_pending_expiry')
      assert.exists(partialIndex?.sql)
      assert.include(partialIndex!.sql!, "status = 'pending_payment'")
    }
  })
})
