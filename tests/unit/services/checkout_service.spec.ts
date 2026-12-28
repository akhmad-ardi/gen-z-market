import CartEmptyException from '#exceptions/cart_empty_exception'
import InsufficientStockException from '#exceptions/insufficient_stock_exception'
import ProductUnavailableException from '#exceptions/product_unavailable_exception'
import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import User from '#models/user'
import CheckoutService, { type CheckoutPayload } from '#services/checkout_service'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('CheckoutService atomic split-order & idempotency (T4.2)', (group) => {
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
    const kulit = await Category.create({ name: 'Tas & Kulit', slug: 'tas-kulit' })

    const sellerA = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra-checkout@example.com',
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
      email: 'dina-checkout@example.com',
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
      email: 'rina-checkout@example.com',
      password: 'password123',
      role: 'buyer',
    })
    const cart = await Cart.create({ buyerId: buyer.id })

    const coffee = await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Arabika Gayo 250g',
      slug: 'arabika-gayo-250g',
      description: 'Kopi Gayo segar.',
      price: 75000,
      stock: 5,
      status: 'active',
    })

    const bag = await Product.create({
      storeId: storeB.id,
      categoryId: kulit.id,
      name: 'Tas Kulit Pull-Up',
      slug: 'tas-kulit-pull-up',
      description: 'Tas kulit asli.',
      price: 300000,
      stock: 3,
      status: 'active',
    })

    return { storeA, storeB, buyer, cart, coffee, bag }
  }

  function makePayload(overrides: Partial<CheckoutPayload> = {}): CheckoutPayload {
    return {
      idempotencyKey: randomUUID(),
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Cisitu Lama No. 42',
      shippingCity: 'Kota Bandung',
      shippingPostalCode: '40135',
      ...overrides,
    }
  }

  test('splits 2-store cart into 2 orders with same checkout_group_id, snapshots, decremented stock, and cleared cart', async ({
    assert,
  }) => {
    const { storeA, storeB, buyer, cart, coffee, bag } = await seedFixture()
    await CartItem.create({ cartId: cart.id, productId: coffee.id, quantity: 2 })
    await CartItem.create({ cartId: cart.id, productId: bag.id, quantity: 1 })

    const result = await CheckoutService.execute(buyer.id, makePayload())

    assert.isFalse(result.replayed)
    assert.lengthOf(result.orders, 2)

    const [orderA, orderB] = result.orders
    assert.equal(orderA.checkoutGroupId, result.checkoutGroupId)
    assert.equal(orderB.checkoutGroupId, result.checkoutGroupId)
    assert.notEqual(orderA.orderCode, orderB.orderCode)
    assert.match(orderA.orderCode, /^ORD-\d{8}-[A-F0-9]{6}$/)
    assert.match(orderB.orderCode, /^ORD-\d{8}-[A-F0-9]{6}$/)

    assert.equal(String(orderA.storeId), String(storeA.id))
    assert.equal(String(orderB.storeId), String(storeB.id))
    assert.equal(Number(orderA.totalAmount), 150000)
    assert.equal(Number(orderB.totalAmount), 300000)
    assert.equal(orderA.status, 'pending_payment')
    assert.equal(orderA.items[0].productNameSnapshot, 'Arabika Gayo 250g')
    assert.equal(Number(orderA.items[0].unitPriceSnapshot), 75000)
    assert.equal(orderB.items[0].productNameSnapshot, 'Tas Kulit Pull-Up')
    assert.equal(Number(orderB.items[0].unitPriceSnapshot), 300000)

    const refreshedCoffee = await coffee.refresh()
    const refreshedBag = await bag.refresh()
    assert.equal(refreshedCoffee.stock, 3)
    assert.equal(refreshedBag.stock, 2)

    const remainingCartItems = await CartItem.query().where('cart_id', String(cart.id))
    assert.lengthOf(remainingCartItems, 0)

    // Updating product name & price later must not mutate order item snapshots.
    refreshedCoffee.name = 'Arabika Gayo Edisi Baru'
    refreshedCoffee.price = 99000
    await refreshedCoffee.save()

    const reloadedOrderA = await Order.query()
      .where('id', String(orderA.id))
      .preload('items')
      .firstOrFail()
    assert.equal(reloadedOrderA.items[0].productNameSnapshot, 'Arabika Gayo 250g')
    assert.equal(Number(reloadedOrderA.items[0].unitPriceSnapshot), 75000)
  })

  test('rolls back completely when second item lacks stock so first item stock stays untouched', async ({
    assert,
  }) => {
    const { buyer, cart, coffee, bag } = await seedFixture()
    await CartItem.create({ cartId: cart.id, productId: coffee.id, quantity: 2 })
    await CartItem.create({ cartId: cart.id, productId: bag.id, quantity: 5 })

    let caughtError: unknown = null
    try {
      await CheckoutService.execute(buyer.id, makePayload())
    } catch (error) {
      caughtError = error
    }

    assert.instanceOf(caughtError, InsufficientStockException)
    assert.equal((caughtError as InsufficientStockException).status, 409)
    assert.equal((caughtError as InsufficientStockException).availableStock, 3)

    const refreshedCoffee = await coffee.refresh()
    const refreshedBag = await bag.refresh()
    assert.equal(refreshedCoffee.stock, 5)
    assert.equal(refreshedBag.stock, 3)

    const orders = await Order.query().where('buyer_id', String(buyer.id))
    assert.lengthOf(orders, 0)

    const remainingCartItems = await CartItem.query().where('cart_id', String(cart.id))
    assert.lengthOf(remainingCartItems, 2)
  })

  test('rolls back when any cart item is inactive or soft-deleted', async ({ assert }) => {
    const { buyer, cart, coffee, bag } = await seedFixture()
    await CartItem.create({ cartId: cart.id, productId: coffee.id, quantity: 1 })
    await CartItem.create({ cartId: cart.id, productId: bag.id, quantity: 1 })

    bag.status = 'inactive'
    await bag.save()

    let inactiveError: unknown = null
    try {
      await CheckoutService.execute(buyer.id, makePayload())
    } catch (error) {
      inactiveError = error
    }
    assert.instanceOf(inactiveError, ProductUnavailableException)
    assert.equal((inactiveError as ProductUnavailableException).status, 409)

    bag.status = 'active'
    bag.deletedAt = DateTime.now()
    await bag.save()

    await assert.rejects(
      () => CheckoutService.execute(buyer.id, makePayload()),
      ProductUnavailableException
    )

    const refreshedCoffee = await coffee.refresh()
    assert.equal(refreshedCoffee.stock, 5)
    const orders = await Order.query().where('buyer_id', String(buyer.id))
    assert.lengthOf(orders, 0)
  })

  test('replays existing orders without duplicating records or double-decrementing stock for same idempotencyKey', async ({
    assert,
  }) => {
    const { buyer, cart, coffee, bag } = await seedFixture()
    await CartItem.create({ cartId: cart.id, productId: coffee.id, quantity: 2 })
    await CartItem.create({ cartId: cart.id, productId: bag.id, quantity: 1 })

    const payload = makePayload()
    const first = await CheckoutService.execute(buyer.id, payload)
    const second = await CheckoutService.execute(buyer.id, payload)

    assert.isFalse(first.replayed)
    assert.isTrue(second.replayed)
    assert.equal(second.checkoutGroupId, first.checkoutGroupId)
    assert.deepEqual(
      second.orders.map((o) => String(o.id)),
      first.orders.map((o) => String(o.id))
    )

    const allOrders = await Order.query().where('buyer_id', String(buyer.id))
    assert.lengthOf(allOrders, 2)

    const refreshedCoffee = await coffee.refresh()
    const refreshedBag = await bag.refresh()
    assert.equal(refreshedCoffee.stock, 3)
    assert.equal(refreshedBag.stock, 2)
  })

  test('throws CartEmptyException when buyer has no cart or empty cart', async ({ assert }) => {
    const { buyer } = await seedFixture()

    await assert.rejects(() => CheckoutService.execute(buyer.id, makePayload()), CartEmptyException)

    const buyerWithoutCart = await User.create({
      name: 'No Cart Buyer',
      email: 'nocart-checkout@example.com',
      password: 'password123',
      role: 'buyer',
    })

    let caughtError: unknown = null
    try {
      await CheckoutService.execute(buyerWithoutCart.id, makePayload())
    } catch (error) {
      caughtError = error
    }
    assert.instanceOf(caughtError, CartEmptyException)
    assert.equal((caughtError as CartEmptyException).status, 422)
  })
})
