import CategorySeeder from '#database/seeders/category_seeder'
import Category from '#models/category'
import Product from '#models/product'
import Store from '#models/store'
import User from '#models/user'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

test.group('Category and Product schema, models & seeder (T2.1)', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
    return () => db.rollbackGlobalTransaction()
  })

  async function createStoreAndCategory() {
    const seller = await User.create({
      name: 'Seller Uji',
      email: 'seller-uji@example.com',
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Toko Uji',
      slug: 'toko-uji',
      city: 'Bandung',
    })
    const category = await Category.create({
      name: 'Kopi Uji',
      slug: 'kopi-uji',
    })
    return { store, category }
  }

  test('CategorySeeder is idempotent and seeds the 6 expected categories', async ({ assert }) => {
    const seeder = new CategorySeeder(db.connection())
    await seeder.run()
    await seeder.run()

    const categories = await Category.query().orderBy('slug', 'asc')
    assert.lengthOf(categories, 6)
    assert.deepEqual(
      categories.map((c) => c.slug),
      [
        'elektronik-ringan',
        'fashion-linen',
        'kebutuhan-rumah',
        'kerajinan-keramik',
        'kopi-kuliner',
        'tas-kulit',
      ]
    )
    assert.deepEqual(
      categories.map((c) => c.name),
      [
        'Elektronik Ringan',
        'Fashion & Linen',
        'Kebutuhan Rumah',
        'Kerajinan & Keramik',
        'Kopi & Kuliner',
        'Tas & Kulit',
      ]
    )
  })

  test('resolves Store/Category hasMany Product and Product belongsTo Store/Category with defaults', async ({
    assert,
  }) => {
    const { store, category } = await createStoreAndCategory()

    const created = await store.related('products').create({
      categoryId: category.id,
      name: 'Arabika Gayo 250g',
      slug: 'arabika-gayo-250g',
      description: 'Biji kopi sangrai medium roast.',
      price: 85000,
    })

    // Re-fetch to verify DB-applied defaults (stock, status, deleted_at)
    const product = await Product.query()
      .where('id', String(created.id))
      .preload('store')
      .preload('category')
      .firstOrFail()

    assert.equal(product.stock, 0)
    assert.equal(product.status, 'active')
    assert.isNull(product.imagePath)
    assert.isNull(product.deletedAt)
    assert.equal(product.store.id, store.id)
    assert.equal(product.category.id, category.id)

    await store.load('products')
    assert.lengthOf(store.products, 1)
    assert.equal(store.products[0].id, product.id)

    await category.load('products')
    assert.lengthOf(category.products, 1)
    assert.equal(category.products[0].id, product.id)
  })

  test('rejects invalid price, stock, and status via CHECK constraints', async ({ assert }) => {
    const { store, category } = await createStoreAndCategory()

    const baseRow = {
      store_id: String(store.id),
      category_id: category.id,
      name: 'Produk Invalid',
      description: 'Deskripsi pengujian constraint.',
    }

    await assert.rejects(async () => {
      await db.table('products').insert({
        ...baseRow,
        slug: 'harga-nol',
        price: 0,
        stock: 5,
        status: 'active',
      })
    })

    await assert.rejects(async () => {
      await db.table('products').insert({
        ...baseRow,
        slug: 'harga-negatif',
        price: -1000,
        stock: 5,
        status: 'active',
      })
    })

    await assert.rejects(async () => {
      await db.table('products').insert({
        ...baseRow,
        slug: 'stok-negatif',
        price: 10000,
        stock: -1,
        status: 'active',
      })
    })

    await assert.rejects(async () => {
      await db.table('products').insert({
        ...baseRow,
        slug: 'status-draft',
        price: 10000,
        stock: 1,
        status: 'draft',
      })
    })
  })

  test('enforces unique slug on categories and products tables', async ({ assert }) => {
    const { store, category } = await createStoreAndCategory()

    await assert.rejects(async () => {
      await Category.create({
        name: 'Kategori Duplikat',
        slug: category.slug,
      })
    })

    await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Produk Pertama',
      slug: 'produk-unik',
      description: 'Deskripsi produk pertama.',
      price: 50000,
      stock: 3,
    })

    await assert.rejects(async () => {
      await Product.create({
        storeId: store.id,
        categoryId: category.id,
        name: 'Produk Kedua',
        slug: 'produk-unik',
        description: 'Deskripsi produk kedua.',
        price: 60000,
        stock: 2,
      })
    })

    const fetchedStore = await Store.query().where('id', String(store.id)).firstOrFail()
    assert.equal(fetchedStore.id, store.id)
  })
})
