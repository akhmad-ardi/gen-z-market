import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

class CookieJar {
  #cookies = new Map<string, string>()

  capture(response: Response) {
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';')
      const eqIdx = pair.indexOf('=')
      if (eqIdx === -1) continue
      const name = pair.slice(0, eqIdx).trim()
      const value = pair.slice(eqIdx + 1).trim()
      if (!value) {
        this.#cookies.delete(name)
      } else {
        this.#cookies.set(name, value)
      }
    }
  }

  header() {
    return Array.from(this.#cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')
  }
}

function getServerUrl(): string {
  const address = server.getNodeServer()?.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test HTTP server is not listening on a TCP port')
  }
  const host =
    address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.address
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
}

async function getWithJar(jar: CookieJar, path: string) {
  const res = await fetch(`${getServerUrl()}${path}`, {
    redirect: 'manual',
    headers: { cookie: jar.header() },
  })
  jar.capture(res)
  return res
}

function extractCsrf(html: string): string {
  const match = html.match(/name=['"]_csrf['"]\s+value=['"]([^'"]+)['"]/)
  if (!match) {
    throw new Error('CSRF input not found in rendered HTML')
  }
  return match[1]
}

async function loginAs(email: string, password: string): Promise<CookieJar> {
  const jar = new CookieJar()
  const loginRes = await getWithJar(jar, '/login')
  const csrf = extractCsrf(await loginRes.text())

  const postRes = await fetch(`${getServerUrl()}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'cookie': jar.header(),
    },
    body: new URLSearchParams({ _csrf: csrf, email, password }).toString(),
  })
  jar.capture(postRes)
  return jar
}

test.group('Product detail & storefront (T3.2)', (group) => {
  group.each.setup(async () => {
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()

    return async () => {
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
      email: 'hendra-detail@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Takengon',
      description: 'Roastery rumahan biji kopi nusantara.',
    })

    const sellerB = await User.create({
      name: 'Dina Putri',
      email: 'dina-detail@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Kulit Garut Jaya',
      slug: 'kulit-garut-jaya',
      city: 'Garut',
      description: 'Kerajinan kulit sapi asli.',
    })

    const buyer = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-detail@example.com',
      password: 'password123',
      role: 'buyer',
    })

    return { kopi, kulit, sellerA, storeA, storeB, buyer }
  }

  test('renders product detail with store card & cart form, and returns 404 for missing or soft-deleted', async ({
    assert,
  }) => {
    const { kopi, storeA } = await seedFixture()

    await Product.createMany([
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Arabika Gayo Washed 250g',
        slug: 'arabika-gayo-washed',
        description: 'Biji kopi single origin Aceh Tengah.',
        price: 78000,
        stock: 14,
        status: 'active',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Produk Dihapus',
        slug: 'produk-dihapus',
        description: 'Sudah soft delete.',
        price: 55000,
        stock: 5,
        status: 'active',
        deletedAt: DateTime.now(),
      },
    ])

    const res = await fetch(`${getServerUrl()}/products/arabika-gayo-washed`)
    const html = await res.text()

    assert.equal(res.status, 200)
    assert.include(html, 'Arabika Gayo Washed 250g')
    assert.include(html, 'Rp 78.000')
    assert.include(html, 'Stok Tersedia: 14 unit')
    assert.include(html, 'Biji kopi single origin Aceh Tengah.')
    assert.include(html, 'Kopi Kebun Gayo')
    assert.include(html, 'Takengon · 1 Produk Aktif')
    assert.include(html, '/stores/kopi-kebun-gayo')
    assert.include(html, 'Lihat Etalase Toko')
    assert.include(html, 'action="/cart/items"')
    assert.include(html, 'Tambah ke Keranjang')

    const missing = await fetch(`${getServerUrl()}/products/tidak-ada`)
    assert.equal(missing.status, 404)

    const deleted = await fetch(`${getServerUrl()}/products/produk-dihapus`)
    assert.equal(deleted.status, 404)
  })

  test('hides add-to-cart form and shows read-only notice for authenticated seller', async ({
    assert,
  }) => {
    const { kopi, storeA } = await seedFixture()

    await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Robusta Temanggung',
      slug: 'robusta-temanggung',
      description: 'Robusta sangrai medium.',
      price: 92000,
      stock: 10,
      status: 'active',
    })

    const sellerJar = await loginAs('hendra-detail@example.com', 'password123')
    const res = await getWithJar(sellerJar, '/products/robusta-temanggung')
    const html = await res.text()

    assert.equal(res.status, 200)
    assert.include(html, 'Anda masuk sebagai akun Penjual (mode baca)')
    assert.notInclude(html, 'action="/cart/items"')
    assert.notInclude(html, '+ Keranjang')
  })

  test('disables purchase button for inactive or out-of-stock products', async ({ assert }) => {
    const { kopi, storeA } = await seedFixture()

    await Product.createMany([
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi Nonaktif',
        slug: 'kopi-nonaktif',
        description: 'Sedang nonaktif.',
        price: 60000,
        stock: 8,
        status: 'inactive',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi Habis',
        slug: 'kopi-habis',
        description: 'Stok kosong.',
        price: 65000,
        stock: 0,
        status: 'active',
      },
    ])

    const inactiveRes = await fetch(`${getServerUrl()}/products/kopi-nonaktif`)
    const inactiveHtml = await inactiveRes.text()
    assert.equal(inactiveRes.status, 200)
    assert.include(inactiveHtml, 'Produk Tidak Tersedia')
    assert.notInclude(inactiveHtml, 'action="/cart/items"')
    assert.include(inactiveHtml, 'disabled')

    const oosRes = await fetch(`${getServerUrl()}/products/kopi-habis`)
    const oosHtml = await oosRes.text()
    assert.equal(oosRes.status, 200)
    assert.include(oosHtml, 'Stok Habis')
    assert.notInclude(oosHtml, 'action="/cart/items"')
    assert.include(oosHtml, 'disabled')
  })

  test('renders storefront with store-only active products, local search, pagination, and 404', async ({
    assert,
  }) => {
    const { kopi, kulit, storeA, storeB } = await seedFixture()

    const batch = Array.from({ length: 21 }, (_, i) => ({
      storeId: storeA.id,
      categoryId: kopi.id,
      name:
        i === 0 ? 'Kopi Arabika Spesial Gayo' : `Kopi Koleksi ${String(i + 1).padStart(2, '0')}`,
      slug: `store-a-kopi-${i + 1}`,
      description: `Deskripsi ${i + 1}`,
      price: 70000 + i * 1000,
      stock: 6,
      status: 'active' as const,
    }))

    await Product.createMany([
      ...batch,
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi A Nonaktif',
        slug: 'kopi-a-nonaktif',
        description: 'Tidak tampil.',
        price: 50000,
        stock: 5,
        status: 'inactive',
      },
      {
        storeId: storeA.id,
        categoryId: kopi.id,
        name: 'Kopi A Habis',
        slug: 'kopi-a-habis',
        description: 'Tidak tampil.',
        price: 50000,
        stock: 0,
        status: 'active',
      },
      {
        storeId: storeB.id,
        categoryId: kulit.id,
        name: 'Dompet Toko B',
        slug: 'dompet-toko-b',
        description: 'Milik toko lain.',
        price: 135000,
        stock: 10,
        status: 'active',
      },
    ])

    const storeRes = await fetch(`${getServerUrl()}/stores/kopi-kebun-gayo`)
    const storeHtml = await storeRes.text()

    assert.equal(storeRes.status, 200)
    assert.include(storeHtml, 'Kopi Kebun Gayo')
    assert.include(storeHtml, 'Takengon · 21 Produk Aktif')
    assert.include(storeHtml, 'Roastery rumahan biji kopi nusantara.')
    assert.include(storeHtml, 'Menampilkan 1–20 dari 21 produk aktif')
    assert.equal((storeHtml.match(/<article /g) ?? []).length, 20)
    assert.notInclude(storeHtml, 'Kopi A Nonaktif')
    assert.notInclude(storeHtml, 'Kopi A Habis')
    assert.notInclude(storeHtml, 'Dompet Toko B')

    const page2Res = await fetch(`${getServerUrl()}/stores/kopi-kebun-gayo?page=2`)
    const page2Html = await page2Res.text()
    assert.equal(page2Res.status, 200)
    assert.include(page2Html, 'Menampilkan 21–21 dari 21 produk aktif')
    assert.equal((page2Html.match(/<article /g) ?? []).length, 1)

    const searchRes = await fetch(`${getServerUrl()}/stores/kopi-kebun-gayo?q=Spesial`)
    const searchHtml = await searchRes.text()
    assert.equal(searchRes.status, 200)
    assert.include(searchHtml, 'Kopi Arabika Spesial Gayo')
    assert.include(searchHtml, 'Menampilkan 1–1 dari 1 produk aktif')
    assert.include(searchHtml, 'Takengon · 21 Produk Aktif')

    const missingStore = await fetch(`${getServerUrl()}/stores/toko-fiktif`)
    assert.equal(missingStore.status, 404)
  })
})
