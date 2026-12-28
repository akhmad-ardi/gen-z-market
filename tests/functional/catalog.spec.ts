import { clearCategoriesCache } from '#controllers/catalog_controller'
import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

function getServerUrl(): string {
  const address = server.getNodeServer()?.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test HTTP server is not listening on a TCP port')
  }
  const host =
    address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.address
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
}

async function getCatalogHtml(path: string): Promise<{ status: number; html: string }> {
  const res = await fetch(`${getServerUrl()}${path}`)
  const html = await res.text()
  return { status: res.status, html }
}

test.group('Public catalog (T3.1)', (group) => {
  group.each.setup(async () => {
    clearCategoriesCache()
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()

    return async () => {
      clearCategoriesCache()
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
      email: 'hendra-katalog@example.com',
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
      email: 'dina-katalog@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Kulit Garut Jaya',
      slug: 'kulit-garut-jaya',
      city: 'Garut',
    })

    return { kopi, kulit, storeA, storeB }
  }

  test('shows only active in-stock non-deleted products and highlights low stock', async ({
    assert,
  }) => {
    const { kopi, kulit, storeA, storeB } = await seedFixture()

    await Product.createMany([
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Arabika Gayo Washed 250g',
        slug: 'arabika-gayo-washed',
        description: 'Kopi arabika segar dari Gayo.',
        price: 78000,
        stock: 14,
        status: 'active',
      },
      {
        storeId: storeB.id,
        categoryId: kulit.id,
        name: 'Tas Selempang Kulit Pull-Up',
        slug: 'tas-selempang-kulit',
        description: 'Tas kulit sapi pull-up.',
        price: 345000,
        stock: 3,
        status: 'active',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Produk Nonaktif Rahasia',
        slug: 'produk-nonaktif',
        description: 'Tidak boleh tampil.',
        price: 50000,
        stock: 10,
        status: 'inactive',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Produk Stok Habis',
        slug: 'produk-stok-habis',
        description: 'Stok kosong.',
        price: 60000,
        stock: 0,
        status: 'active',
      },
      {
        storeId: storeB.id,
        categoryId: kulit.id,
        name: 'Produk Sudah Dihapus',
        slug: 'produk-sudah-dihapus',
        description: 'Soft deleted.',
        price: 90000,
        stock: 8,
        status: 'active',
        deletedAt: DateTime.now(),
      },
    ])

    const { status, html } = await getCatalogHtml('/')

    assert.equal(status, 200)
    assert.include(html, 'Arabika Gayo Washed 250g')
    assert.include(html, 'Tas Selempang Kulit Pull-Up')
    assert.include(html, 'Kopi Kebun Gayo')
    assert.include(html, 'Kulit Garut Jaya')
    assert.include(html, '/products/arabika-gayo-washed')
    assert.include(html, '/stores/kopi-kebun-gayo')
    assert.include(html, 'Stok 14')
    assert.include(html, 'Sisa 3')
    assert.include(html, 'bg-status-warning-bg')
    assert.include(html, 'text-status-warning-text')
    assert.include(html, 'Menampilkan 1–2 dari 2 produk aktif')

    assert.notInclude(html, 'Produk Nonaktif Rahasia')
    assert.notInclude(html, 'Produk Stok Habis')
    assert.notInclude(html, 'Produk Sudah Dihapus')
  })

  test('paginates maximum 20 products per page and preserves query params', async ({ assert }) => {
    const { kopi, storeA } = await seedFixture()

    const items = Array.from({ length: 22 }, (_, i) => ({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: `Kopi Batch ${String(i + 1).padStart(2, '0')}`,
      slug: `kopi-batch-${i + 1}`,
      description: `Batch kopi ke-${i + 1}.`,
      price: 50000 + i * 1000,
      stock: 5,
      status: 'active' as const,
    }))
    await Product.createMany(items)

    const page1 = await getCatalogHtml('/?category=kopi-kuliner&sort=price_asc&page=1')
    assert.equal(page1.status, 200)
    assert.include(page1.html, 'Menampilkan 1–20 dari 22 produk aktif')
    assert.equal((page1.html.match(/<article /g) ?? []).length, 20)
    assert.include(page1.html, 'category=kopi-kuliner')
    assert.include(page1.html, 'sort=price_asc')
    assert.include(page1.html, 'page=2')

    const page2 = await getCatalogHtml('/?category=kopi-kuliner&sort=price_asc&page=2')
    assert.equal(page2.status, 200)
    assert.include(page2.html, 'Menampilkan 21–22 dari 22 produk aktif')
    assert.equal((page2.html.match(/<article /g) ?? []).length, 2)
  })

  test('combines search q, category slug, price range, and sort order accurately', async ({
    assert,
  }) => {
    const { kopi, kulit, storeA, storeB } = await seedFixture()

    await Product.createMany([
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi Robusta Temanggung',
        slug: 'kopi-robusta-temanggung',
        description: 'Robusta sangrai medium.',
        price: 90000,
        stock: 10,
        status: 'active',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi Arabika Kintamani',
        slug: 'kopi-arabika-kintamani',
        description: 'Arabika Bali citrus.',
        price: 150000,
        stock: 7,
        status: 'active',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi Luwak Spesial',
        slug: 'kopi-luwak-spesial',
        description: 'Di luar batas harga maksimum.',
        price: 400000,
        stock: 2,
        status: 'active',
      },
      {
        storeId: storeB.id,
        categoryId: kulit.id,
        name: 'Dompet Kopi Kulit',
        slug: 'dompet-kopi-kulit',
        description: 'Kategori berbeda.',
        price: 120000,
        stock: 9,
        status: 'active',
      },
    ])

    const asc = await getCatalogHtml(
      '/?q=kopi&category=kopi-kuliner&min_price=80000&max_price=200000&sort=price_asc'
    )
    assert.equal(asc.status, 200)
    assert.include(asc.html, 'Menampilkan 1–2 dari 2 produk aktif')
    assert.include(asc.html, 'Kopi Robusta Temanggung')
    assert.include(asc.html, 'Kopi Arabika Kintamani')
    assert.notInclude(asc.html, 'Kopi Luwak Spesial')
    assert.notInclude(asc.html, 'Dompet Kopi Kulit')
    assert.isBelow(
      asc.html.indexOf('Kopi Robusta Temanggung'),
      asc.html.indexOf('Kopi Arabika Kintamani')
    )

    const desc = await getCatalogHtml(
      '/?q=kopi&category=kopi-kuliner&min_price=80000&max_price=200000&sort=price_desc'
    )
    assert.equal(desc.status, 200)
    assert.isBelow(
      desc.html.indexOf('Kopi Arabika Kintamani'),
      desc.html.indexOf('Kopi Robusta Temanggung')
    )
  })

  test('renders empty state with reset link and handles invalid query params safely', async ({
    assert,
  }) => {
    const { kopi, storeA } = await seedFixture()

    await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Teh Hijau Pucuk',
      slug: 'teh-hijau-pucuk',
      description: 'Teh hijau daun pilihan.',
      price: 45000,
      stock: 6,
      status: 'active',
    })

    const missing = await getCatalogHtml('/?q=MatchaLangka')
    assert.equal(missing.status, 200)
    assert.include(missing.html, 'Produk tidak ditemukan')
    assert.include(missing.html, 'MatchaLangka')
    assert.include(missing.html, 'Reset Filter')

    const unknownCategory = await getCatalogHtml('/?category=tidak-ada')
    assert.equal(unknownCategory.status, 200)
    assert.include(unknownCategory.html, 'Produk tidak ditemukan')
    assert.notInclude(unknownCategory.html, 'Teh Hijau Pucuk')

    const weirdParams = await getCatalogHtml('/?page=-1&min_price=abc&max_price=xyz&sort=random')
    assert.equal(weirdParams.status, 200)
    assert.include(weirdParams.html, 'Teh Hijau Pucuk')
  })

  test('renders Figma 12:112 empty search title, catalog skeleton, and truncates long product/store names', async ({
    assert,
  }) => {
    const { kopi } = await seedFixture()
    const longOwner = await User.create({
      name: 'Pemilik Tenun',
      email: 'tenun-long@example.com',
      password: 'password123',
      role: 'seller',
    })
    const longStore = await longOwner.related('store').create({
      name: 'Sentra Kerajinan Tenun Ikat Sikka Mandiri Flores Nusa Tenggara Timur',
      slug: 'sentra-kerajinan-tenun-ikat-sikka-mandiri',
      city: 'Maumere',
    })
    const longProductName =
      'Kain Tenun Ikat Tradisional Sikka Maumere Pewarna Alam Indigo Motif Daun Pohon Hayat Ukuran Besar 200x110cm Edisi Kolektor'

    await Product.create({
      storeId: longStore.id,
      categoryId: kopi.id,
      name: longProductName,
      slug: 'kain-tenun-ikat-sikka-panjang',
      description: 'Tenun ikat panjang untuk stress test UI.',
      price: 1420000,
      stock: 4,
      status: 'active',
    })

    const emptySearch = await getCatalogHtml('/?q=sepatu%20lari')
    assert.equal(emptySearch.status, 200)
    assert.include(emptySearch.html, 'Produk tidak ditemukan untuk &quot;sepatu lari&quot;')
    assert.include(emptySearch.html, 'Reset Filter')
    assert.include(emptySearch.html, 'animate-pulse')

    const stress = await getCatalogHtml('/')
    assert.equal(stress.status, 200)
    assert.include(stress.html, longProductName)
    assert.include(stress.html, 'line-clamp-2')
    assert.include(stress.html, 'truncate')
    assert.include(stress.html, 'animate-pulse')
  })
})
