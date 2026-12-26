import { policies } from '#generated/policies'
import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import { Bouncer, errors as bouncerErrors } from '@adonisjs/bouncer'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

test.group('ProductPolicy anti-IDOR (T2.3)', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
    return () => db.rollbackGlobalTransaction()
  })

  async function seedTwoSellersWithProducts() {
    const category = await Category.create({
      name: 'Kopi Policy',
      slug: 'kopi-policy',
    })

    const sellerA = await User.create({
      name: 'Seller A',
      email: 'seller-a-policy@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Toko A',
      slug: 'toko-a-policy',
      city: 'Bandung',
    })
    const productA = await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Produk A',
      slug: 'produk-a-policy',
      description: 'Produk milik Seller A.',
      price: 50000,
      stock: 10,
    })

    const sellerB = await User.create({
      name: 'Seller B',
      email: 'seller-b-policy@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko B',
      slug: 'toko-b-policy',
      city: 'Jakarta',
    })
    const productB = await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Produk B',
      slug: 'produk-b-policy',
      description: 'Produk milik Seller B.',
      price: 75000,
      stock: 5,
    })

    return { sellerA, sellerB, productA, productB }
  }

  test('allows seller to manage their own product (with and without preloaded store)', async ({
    assert,
  }) => {
    const { sellerA, productA } = await seedTwoSellersWithProducts()

    // Without preloaded store (lazy lookup in policy)
    const bouncerLazy = new Bouncer(() => sellerA, undefined, policies)
    assert.isTrue(await bouncerLazy.with('ProductPolicy').allows('manage', productA))
    await bouncerLazy.with('ProductPolicy').authorize('manage', productA)

    // With preloaded store
    await sellerA.load('store')
    const bouncerPreloaded = new Bouncer(() => sellerA, undefined, policies)
    assert.isTrue(await bouncerPreloaded.with('ProductPolicy').allows('manage', productA))
  })

  test('denies seller A from managing seller B product (anti-IDOR 403)', async ({ assert }) => {
    const { sellerA, productB } = await seedTwoSellersWithProducts()
    const bouncer = new Bouncer(() => sellerA, undefined, policies)

    assert.isTrue(await bouncer.with('ProductPolicy').denies('manage', productB))

    let caught: unknown
    try {
      await bouncer.with('ProductPolicy').authorize('manage', productB)
    } catch (err) {
      caught = err
    }

    assert.instanceOf(caught, bouncerErrors.E_AUTHORIZATION_FAILURE)
    assert.equal((caught as { status?: number }).status, 403)
  })

  test('denies buyer and storeless seller with HTTP 403', async ({ assert }) => {
    const { productA } = await seedTwoSellersWithProducts()

    const buyer = await User.create({
      name: 'Buyer Uji',
      email: 'buyer-policy@example.com',
      password: 'password123',
      role: 'buyer',
    })
    const buyerBouncer = new Bouncer(() => buyer, undefined, policies)
    assert.isTrue(await buyerBouncer.with('ProductPolicy').denies('manage', productA))

    const storelessSeller = await User.create({
      name: 'Seller Tanpa Toko',
      email: 'seller-no-store@example.com',
      password: 'password123',
      role: 'seller',
    })
    const sellerBouncer = new Bouncer(() => storelessSeller, undefined, policies)
    assert.isTrue(await sellerBouncer.with('ProductPolicy').denies('manage', productA))
  })
})
