import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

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

async function getWithJar(jar: CookieJar, path: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${getServerUrl()}${path}`, {
    redirect: 'manual',
    headers: {
      cookie: jar.header(),
      ...headers,
    },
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

test.group('Seller store profile & dashboard (T2.5)', (group) => {
  group.each.setup(async () => {
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()
  })

  async function seedSellers() {
    const category = await Category.create({
      name: 'Kopi & Kuliner',
      slug: 'kopi-kuliner',
    })

    const sellerA = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Takengon',
      description: 'Roastery awal.',
    })

    const sellerB = await User.create({
      name: 'Budi Lain',
      email: 'budi-lain@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko Sebelah',
      slug: 'toko-sebelah',
      city: 'Surabaya',
    })

    return { category, sellerA, storeA, sellerB, storeB }
  }

  test('updates store profile, replaces logo, keeps slug stable, and reflects changes in sidebar', async ({
    assert,
  }) => {
    const fakeDisk = drive.fake()
    try {
      const { storeA } = await seedSellers()
      const oldLogoKey = 'stores/22222222-2222-4222-8222-222222222222.png'
      await drive.use().put(oldLogoKey, TINY_PNG)
      storeA.logoPath = oldLogoKey
      await storeA.save()

      const jar = await loginAs('hendra@example.com', 'password123')
      const editRes = await getWithJar(jar, '/seller/store')
      assert.equal(editRes.status, 200)
      const editHtml = await editRes.text()
      assert.include(editHtml, 'Kopi Kebun Gayo')
      assert.include(editHtml, 'Takengon')
      assert.include(editHtml, 'JPG, PNG, atau WebP')
      const csrf = extractCsrf(editHtml)

      const formData = new FormData()
      formData.append('_csrf', csrf)
      formData.append('name', 'Kopi Nusantara Baru')
      formData.append('city', 'Yogyakarta')
      formData.append('description', 'Roastery kopi nusantara segar langsung dari petani.')
      formData.append('logo', new Blob([TINY_PNG], { type: 'image/png' }), 'logo-baru.png')

      const updateRes = await fetch(`${getServerUrl()}/seller/store?_method=PATCH`, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: jar.header() },
        body: formData,
      })
      jar.capture(updateRes)

      assert.equal(updateRes.status, 302)
      assert.equal(
        new URL(updateRes.headers.get('location') ?? '', getServerUrl()).pathname,
        '/seller/store'
      )

      await storeA.refresh()
      assert.equal(storeA.name, 'Kopi Nusantara Baru')
      assert.equal(storeA.city, 'Yogyakarta')
      assert.equal(storeA.description, 'Roastery kopi nusantara segar langsung dari petani.')
      assert.equal(storeA.slug, 'kopi-kebun-gayo')
      assert.isNotNull(storeA.logoPath)
      assert.notEqual(storeA.logoPath, oldLogoKey)
      await fakeDisk.assertMissing(oldLogoKey)
      await fakeDisk.assertExists(storeA.logoPath!)

      // Changes immediately appear in sidebar on /seller/store and /seller/dashboard
      const expectedLogoUrl = await drive.use().getUrl(storeA.logoPath!)
      const refreshedStoreRes = await getWithJar(jar, '/seller/store')
      const refreshedStoreHtml = await refreshedStoreRes.text()
      assert.include(refreshedStoreHtml, 'Kopi Nusantara Baru')
      assert.include(refreshedStoreHtml, 'Yogyakarta')
      assert.include(refreshedStoreHtml, expectedLogoUrl)

      const dashboardRes = await getWithJar(jar, '/seller/dashboard')
      const dashboardHtml = await dashboardRes.text()
      assert.include(dashboardHtml, 'Ringkasan Toko — Kopi Nusantara Baru')
      assert.include(dashboardHtml, expectedLogoUrl)
    } finally {
      drive.restore()
    }
  })

  test('rejects invalid logo .pdf and empty store name with HTTP 422 without changing store', async ({
    assert,
  }) => {
    drive.fake()
    try {
      const { storeA } = await seedSellers()
      const jar = await loginAs('hendra@example.com', 'password123')
      const editRes = await getWithJar(jar, '/seller/store')
      const csrf = extractCsrf(await editRes.text())

      const badNameBody = new FormData()
      badNameBody.append('_csrf', csrf)
      badNameBody.append('name', '')
      badNameBody.append('city', 'Bandung')

      const badNameRes = await fetch(`${getServerUrl()}/seller/store?_method=PATCH`, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: jar.header(), accept: 'application/json' },
        body: badNameBody,
      })
      assert.equal(badNameRes.status, 422)

      const pdfBody = new FormData()
      pdfBody.append('_csrf', csrf)
      pdfBody.append('name', 'Kopi Kebun Gayo')
      pdfBody.append('city', 'Takengon')
      pdfBody.append('logo', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'logo.pdf')

      const pdfRes = await fetch(`${getServerUrl()}/seller/store?_method=PATCH`, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: jar.header(), accept: 'application/json' },
        body: pdfBody,
      })
      assert.equal(pdfRes.status, 422)

      await storeA.refresh()
      assert.equal(storeA.name, 'Kopi Kebun Gayo')
      assert.isNull(storeA.logoPath)
    } finally {
      drive.restore()
    }
  })

  test('allows clearing description and renders store-scoped dashboard metrics & low-stock table', async ({
    assert,
  }) => {
    const { category, storeA, storeB } = await seedSellers()

    // Active healthy stock (storeA)
    await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Arabika Gayo Aman',
      slug: 'arabika-gayo-aman',
      description: 'Produk stok aman milik Toko A.',
      price: 80000,
      stock: 14,
      status: 'active',
    })

    // Active low stock (storeA)
    const lowStockProduct = await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Arabika Flores Tipis',
      slug: 'arabika-flores-tipis',
      description: 'Produk stok menipis milik Toko A.',
      price: 84000,
      stock: 3,
      status: 'active',
    })

    // Inactive product (storeA) - should NOT count as active or low stock
    await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Liberika Musiman Nonaktif',
      slug: 'liberika-musiman-nonaktif',
      description: 'Produk nonaktif milik Toko A.',
      price: 88000,
      stock: 0,
      status: 'inactive',
    })

    // Soft-deleted low-stock product (storeA) - must be excluded
    await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Produk Terhapus Rahasia',
      slug: 'produk-terhapus-rahasia',
      description: 'Produk sudah dihapus.',
      price: 50000,
      stock: 1,
      status: 'active',
      deletedAt: DateTime.now(),
    })

    // Other store low-stock product (storeB) - must be excluded
    await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Produk Tipis Toko Sebelah',
      slug: 'produk-tipis-toko-sebelah',
      description: 'Produk milik Seller B.',
      price: 90000,
      stock: 2,
      status: 'active',
    })

    const jar = await loginAs('hendra@example.com', 'password123')

    // Clearing optional description to empty string succeeds
    const editRes = await getWithJar(jar, '/seller/store')
    const csrf = extractCsrf(await editRes.text())
    const clearDescBody = new FormData()
    clearDescBody.append('_csrf', csrf)
    clearDescBody.append('name', 'Kopi Kebun Gayo')
    clearDescBody.append('city', 'Takengon')
    clearDescBody.append('description', '')

    const clearRes = await fetch(`${getServerUrl()}/seller/store?_method=PATCH`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: jar.header() },
      body: clearDescBody,
    })
    assert.equal(clearRes.status, 302)
    await storeA.refresh()
    assert.isNull(storeA.description)

    // Verify dashboard metrics & tables
    const dashboardRes = await getWithJar(jar, '/seller/dashboard')
    assert.equal(dashboardRes.status, 200)
    const html = await dashboardRes.text()

    assert.include(html, 'Ringkasan Toko — Kopi Kebun Gayo')
    assert.include(html, 'Produk Aktif')
    assert.include(html, '1 produk nonaktif')
    assert.include(html, 'Pesanan Perlu Diproses')
    assert.include(html, 'Rp 0')
    assert.include(html, 'Arabika Flores Tipis')
    assert.include(html, '3 (Tipis)')
    assert.include(html, `/seller/products/${lowStockProduct.id}/edit`)
    assert.notInclude(html, 'Arabika Gayo Aman')
    assert.notInclude(html, 'Produk Terhapus Rahasia')
    assert.notInclude(html, 'Produk Tipis Toko Sebelah')
    assert.include(html, 'Pesanan Perlu Segera Diproses')
    assert.include(html, 'Belum ada pesanan perlu diproses')
  })
})
