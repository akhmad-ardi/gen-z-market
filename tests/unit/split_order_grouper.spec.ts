import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import User from '#models/user'
import CartService from '#services/cart_service'
import CheckoutService from '#services/checkout_service'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'

test.group('Split order grouper across 3 stores (T6.1)', (group) => {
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

  async function seedThreeStoreCart() {
    const suffix = randomUUID().slice(0, 8)
    const category = await Category.create({
      name: `Kategori Split ${suffix}`,
      slug: `kategori-split-${suffix}`,
    })

    const sellerA = await User.create({
      name: 'Seller Satu',
      email: `seller-a-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Toko Satu',
      slug: `toko-satu-${suffix}`,
      city: 'Bandung',
    })

    const sellerB = await User.create({
      name: 'Seller Dua',
      email: `seller-b-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko Dua',
      slug: `toko-dua-${suffix}`,
      city: 'Yogyakarta',
    })

    const sellerC = await User.create({
      name: 'Seller Tiga',
      email: `seller-c-${suffix}@example.com`,
      password: 'password123',
      role: 'seller',
    })
    const storeC = await sellerC.related('store').create({
      name: 'Toko Tiga',
      slug: `toko-tiga-${suffix}`,
      city: 'Surabaya',
    })

    const buyer = await User.create({
      name: 'Buyer Split',
      email: `buyer-split-${suffix}@example.com`,
      password: 'password123',
      role: 'buyer',
    })
    const cart = await Cart.create({ buyerId: buyer.id })

    const prodA1 = await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Kopi A1',
      slug: `kopi-a1-${suffix}`,
      description: 'Produk A1.',
      price: 75000,
      stock: 10,
      status: 'active',
    })
    const prodA2 = await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Teh A2',
      slug: `teh-a2-${suffix}`,
      description: 'Produk A2.',
      price: 45000,
      stock: 10,
      status: 'active',
    })
    const prodB1 = await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Keramik B1',
      slug: `keramik-b1-${suffix}`,
      description: 'Produk B1.',
      price: 120000,
      stock: 10,
      status: 'active',
    })
    const prodC1 = await Product.create({
      storeId: storeC.id,
      categoryId: category.id,
      name: 'Tas C1',
      slug: `tas-c1-${suffix}`,
      description: 'Produk C1.',
      price: 250000,
      stock: 10,
      status: 'active',
    })
    const prodC2 = await Product.create({
      storeId: storeC.id,
      categoryId: category.id,
      name: 'Dompet C2',
      slug: `dompet-c2-${suffix}`,
      description: 'Produk C2.',
      price: 30000,
      stock: 10,
      status: 'active',
    })

    // Interleave cart insertion across stores to prove grouping is independent of insertion order.
    await CartItem.createMany([
      { cartId: cart.id, productId: prodA1.id, quantity: 2 }, // 150.000
      { cartId: cart.id, productId: prodB1.id, quantity: 3 }, // 360.000
      { cartId: cart.id, productId: prodC1.id, quantity: 1 }, // 250.000
      { cartId: cart.id, productId: prodA2.id, quantity: 1 }, // 45.000
      { cartId: cart.id, productId: prodC2.id, quantity: 2 }, // 60.000
    ])

    return { storeA, storeB, storeC, buyer, cart }
  }

  test('groups 5 cart items from 3 stores into 3 accurate store subtotals and grand total', async ({
    assert,
  }) => {
    const { storeA, storeB, storeC, buyer } = await seedThreeStoreCart()

    const grouped = await CartService.getGroupedCart(buyer.id)

    assert.equal(grouped.totalStores, 3)
    assert.lengthOf(grouped.groups, 3)
    assert.equal(grouped.totalItems, 9)
    assert.isFalse(grouped.hasUnavailableItems)

    const subtotalByStoreId = new Map(grouped.groups.map((g) => [String(g.store.id), g.subtotal]))
    const itemCountByStoreId = new Map(
      grouped.groups.map((g) => [String(g.store.id), g.items.length])
    )

    assert.equal(itemCountByStoreId.get(String(storeA.id)), 2)
    assert.equal(itemCountByStoreId.get(String(storeB.id)), 1)
    assert.equal(itemCountByStoreId.get(String(storeC.id)), 2)

    assert.equal(subtotalByStoreId.get(String(storeA.id)), 195000)
    assert.equal(subtotalByStoreId.get(String(storeB.id)), 360000)
    assert.equal(subtotalByStoreId.get(String(storeC.id)), 310000)

    const sumOfSubtotals = grouped.groups.reduce((sum, g) => sum + g.subtotal, 0)
    assert.equal(grouped.grandTotal, 865000)
    assert.equal(grouped.grandTotal, sumOfSubtotals)
  })

  test('executes split checkout for 3 stores into 3 orders matching grouped subtotals and clears cart', async ({
    assert,
  }) => {
    const { storeA, storeB, storeC, buyer, cart } = await seedThreeStoreCart()

    const result = await CheckoutService.execute(buyer.id, {
      idempotencyKey: randomUUID(),
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Dago No. 99',
      shippingCity: 'Bandung',
      shippingPostalCode: '40135',
    })

    assert.isFalse(result.replayed)
    assert.lengthOf(result.orders, 3)

    const persistedOrders = await Order.query().where('checkout_group_id', result.checkoutGroupId)
    assert.lengthOf(persistedOrders, 3)

    const storeIds = new Set(persistedOrders.map((o) => String(o.storeId)))
    assert.equal(storeIds.size, 3)

    const totalByStoreId = new Map(
      persistedOrders.map((o) => [String(o.storeId), Number(o.totalAmount)])
    )
    assert.equal(totalByStoreId.get(String(storeA.id)), 195000)
    assert.equal(totalByStoreId.get(String(storeB.id)), 360000)
    assert.equal(totalByStoreId.get(String(storeC.id)), 310000)

    const grandTotal = persistedOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0)
    assert.equal(grandTotal, 865000)

    const remainingCartItems = await CartItem.query().where('cart_id', String(cart.id))
    assert.lengthOf(remainingCartItems, 0)
  })
})
