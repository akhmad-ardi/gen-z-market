import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import CartService, {
  InsufficientStockError,
  ProductUnavailableError,
} from '#services/cart_service'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

test.group('Cart schema, models & CartService (T3.3)', (group) => {
  group.each.setup(async () => {
    await db.from('cart_items').delete()
    await db.from('carts').delete()
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()

    return async () => {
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
      email: 'hendra-cart@example.com',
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
      email: 'dina-cart@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Kulit Garut Jaya',
      slug: 'kulit-garut-jaya',
      city: 'Garut',
    })

    const buyerA = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-cart@example.com',
      password: 'password123',
      role: 'buyer',
    })
    const buyerB = await User.create({
      name: 'Budi Santoso',
      email: 'budi-cart@example.com',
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
      stock: 4,
      status: 'active',
    })

    return { kopi, storeA, storeB, buyerA, buyerB, coffee, bag }
  }

  test('enforces UNIQUE(buyer_id), UNIQUE(cart_id, product_id), and CHECK(quantity > 0)', async ({
    assert,
  }) => {
    const { buyerA, coffee } = await seedFixture()

    const cart = await Cart.create({ buyerId: buyerA.id })
    await assert.rejects(() => Cart.create({ buyerId: buyerA.id }))

    await CartItem.create({ cartId: cart.id, productId: coffee.id, quantity: 1 })
    await assert.rejects(() =>
      CartItem.create({ cartId: cart.id, productId: coffee.id, quantity: 2 })
    )
    await assert.rejects(() =>
      db.table('cart_items').insert({
        cart_id: String(cart.id),
        product_id: String(coffee.id),
        quantity: 0,
      })
    )
  })

  test('addItem accumulates quantities, enforces stock limit, and rejects unavailable products', async ({
    assert,
  }) => {
    const { kopi, storeA, buyerA, coffee } = await seedFixture()

    const first = await CartService.addItem(buyerA.id, coffee.id, 2)
    assert.equal(first.quantity, 2)

    const merged = await CartService.addItem(buyerA.id, coffee.id, 3)
    assert.equal(String(merged.id), String(first.id))
    assert.equal(merged.quantity, 5)

    let caughtStockError: unknown = null
    try {
      await CartService.addItem(buyerA.id, coffee.id, 1)
    } catch (error) {
      caughtStockError = error
    }
    assert.instanceOf(caughtStockError, InsufficientStockError)
    assert.equal((caughtStockError as InsufficientStockError).status, 422)

    const inactiveProduct = await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Kopi Nonaktif',
      slug: 'kopi-nonaktif',
      description: 'Nonaktif.',
      price: 50000,
      stock: 10,
      status: 'inactive',
    })
    const deletedProduct = await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Kopi Dihapus',
      slug: 'kopi-dihapus',
      description: 'Terhapus.',
      price: 50000,
      stock: 10,
      status: 'active',
      deletedAt: DateTime.now(),
    })

    await assert.rejects(
      () => CartService.addItem(buyerA.id, inactiveProduct.id, 1),
      ProductUnavailableError
    )
    await assert.rejects(
      () => CartService.addItem(buyerA.id, deletedProduct.id, 1),
      ProductUnavailableError
    )
  })

  test('updateQuantity & removeItem enforce stock limits and buyer ownership', async ({
    assert,
  }) => {
    const { buyerA, buyerB, coffee } = await seedFixture()

    const item = await CartService.addItem(buyerA.id, coffee.id, 2)
    const updated = await CartService.updateQuantity(buyerA.id, item.id, 4)
    assert.equal(updated.quantity, 4)

    await assert.rejects(
      () => CartService.updateQuantity(buyerA.id, item.id, 6),
      InsufficientStockError
    )

    // Buyer B cannot update or delete Buyer A's cart item
    await assert.rejects(() => CartService.updateQuantity(buyerB.id, item.id, 1))
    await assert.rejects(() => CartService.removeItem(buyerB.id, item.id))

    await CartService.removeItem(buyerA.id, item.id)
    const grouped = await CartService.getGroupedCart(buyerA.id)
    assert.equal(grouped.totalStores, 0)
    assert.equal(grouped.totalItems, 0)
    assert.equal(grouped.grandTotal, 0)
    assert.isFalse(grouped.hasUnavailableItems)
  })

  test('getGroupedCart splits items across stores with accurate subtotals and flags unavailable items', async ({
    assert,
  }) => {
    const { storeA, storeB, buyerA, coffee, bag } = await seedFixture()

    await CartService.addItem(buyerA.id, coffee.id, 2)
    await CartService.addItem(buyerA.id, bag.id, 1)

    const initial = await CartService.getGroupedCart(buyerA.id)
    assert.equal(initial.totalStores, 2)
    assert.equal(initial.totalItems, 3)
    assert.equal(initial.grandTotal, 450000)
    assert.isFalse(initial.hasUnavailableItems)

    const groupA = initial.groups.find((g) => String(g.store.id) === String(storeA.id))
    const groupB = initial.groups.find((g) => String(g.store.id) === String(storeB.id))
    assert.exists(groupA)
    assert.exists(groupB)
    assert.equal(groupA!.subtotal, 150000)
    assert.equal(groupB!.subtotal, 300000)

    // Seller deactivates coffee & reduces bag stock below cart quantity? First deactivate coffee.
    coffee.status = 'inactive'
    await coffee.save()

    const afterDeactivate = await CartService.getGroupedCart(buyerA.id)
    assert.isTrue(afterDeactivate.hasUnavailableItems)

    const updatedGroupA = afterDeactivate.groups.find(
      (g) => String(g.store.id) === String(storeA.id)
    )
    const updatedGroupB = afterDeactivate.groups.find(
      (g) => String(g.store.id) === String(storeB.id)
    )
    assert.isTrue(updatedGroupA!.hasUnavailableItems)
    assert.isTrue(updatedGroupA!.items[0].isUnavailable)
    assert.include(updatedGroupA!.items[0].unavailableReason ?? '', 'dinonaktifkan')
    assert.isFalse(updatedGroupB!.hasUnavailableItems)

    // Reactivate coffee but drop stock below cart qty (2 -> 1)
    coffee.status = 'active'
    coffee.stock = 1
    await coffee.save()

    const afterStockDrop = await CartService.getGroupedCart(buyerA.id)
    assert.isTrue(afterStockDrop.hasUnavailableItems)
    assert.include(
      afterStockDrop.groups.find((g) => String(g.store.id) === String(storeA.id))!.items[0]
        .unavailableReason ?? '',
      'Stok tersisa 1 unit'
    )
  })
})
