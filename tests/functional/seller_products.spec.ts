import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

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

async function getCsrfFrom(jar: CookieJar, path: string): Promise<string> {
  const res = await getWithJar(jar, path)
  return extractCsrf(await res.text())
}

test.group('Seller products CRUD & anti-IDOR HTTP (T2.4)', (group) => {
  group.each.setup(async () => {
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()
  })

  async function seedTwoSellers() {
    const category = await Category.create({
      name: 'Kopi & Kuliner',
      slug: 'kopi-kuliner',
    })

    const sellerA = await User.create({
      name: 'Seller A',
      email: 'seller-a-crud@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Toko Kopi A',
      slug: 'toko-kopi-a',
      city: 'Bandung',
    })

    const sellerB = await User.create({
      name: 'Seller B',
      email: 'seller-b-crud@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko Kopi B',
      slug: 'toko-kopi-b',
      city: 'Jakarta',
    })

    return { category, sellerA, storeA, sellerB, storeB }
  }

  test('creates product with uploaded PNG image, ignores store_id tampering, and lists it', async ({
    assert,
  }) => {
    const fakeDisk = drive.fake()
    try {
      const { category, storeA, storeB } = await seedTwoSellers()
      const jar = await loginAs('seller-a-crud@example.com', 'password123')

      const createPage = await getWithJar(jar, '/seller/products/create')
      assert.equal(createPage.status, 200)
      const createHtml = await createPage.text()
      assert.include(createHtml, 'JPG, PNG, atau WebP')
      assert.include(createHtml, 'Maks 2 MB')
      const csrf = extractCsrf(createHtml)

      const formData = new FormData()
      formData.append('_csrf', csrf)
      formData.append('store_id', String(storeB.id)) // Attempt tampering
      formData.append('name', 'Biji Kopi Arabika Gayo Washed 250g')
      formData.append('category_id', String(category.id))
      formData.append('price', '78000')
      formData.append('stock', '3')
      formData.append('description', 'Kopi Arabika Gayo dengan profil rasa cokelat dan karamel.')
      formData.append('status', 'active')
      formData.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'gayo.png')

      const storeRes = await fetch(`${getServerUrl()}/seller/products`, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: jar.header() },
        body: formData,
      })
      jar.capture(storeRes)

      assert.equal(storeRes.status, 302)
      assert.equal(
        new URL(storeRes.headers.get('location') ?? '', getServerUrl()).pathname,
        '/seller/products'
      )

      const created = await Product.query().firstOrFail()
      assert.equal(String(created.storeId), String(storeA.id)) // Never storeB
      assert.equal(created.price, 78000)
      assert.equal(created.stock, 3)
      assert.equal(created.status, 'active')
      assert.isNotNull(created.imagePath)
      assert.match(created.slug, /^biji-kopi-arabika-gayo-washed-250g-[0-9a-f]{6}$/)
      await fakeDisk.assertExists(created.imagePath!)

      const listRes = await getWithJar(jar, '/seller/products')
      assert.equal(listRes.status, 200)
      const listHtml = await listRes.text()
      assert.include(listHtml, 'Biji Kopi Arabika Gayo Washed 250g')
      assert.include(listHtml, 'Rp 78.000')
      assert.include(listHtml, '3 (Tipis)')
      assert.include(listHtml, 'text-status-warning-text')
      assert.include(listHtml, 'table-fixed')
      assert.include(listHtml, 'min-w-[1030px]')
      assert.include(listHtml, 'overflow-x-auto')
      assert.include(
        listHtml,
        'onsubmit="return confirm(\'Nonaktifkan produk ini? Produk tidak akan tampil di katalog pembeli.\')"'
      )
    } finally {
      drive.restore()
    }
  })

  test('rejects invalid price, stock, and .pdf upload with HTTP 422 JSON', async ({ assert }) => {
    drive.fake()
    try {
      const { category } = await seedTwoSellers()
      const jar = await loginAs('seller-a-crud@example.com', 'password123')
      const csrf = await getCsrfFrom(jar, '/seller/products/create')

      // Invalid price & stock
      const badBody = new FormData()
      badBody.append('_csrf', csrf)
      badBody.append('name', 'Produk Salah')
      badBody.append('category_id', String(category.id))
      badBody.append('price', '0')
      badBody.append('stock', '-1')
      badBody.append('description', 'Deskripsi minimal sepuluh karakter.')

      const badRes = await fetch(`${getServerUrl()}/seller/products`, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: jar.header(), accept: 'application/json' },
        body: badBody,
      })
      assert.equal(badRes.status, 422)

      // Invalid .pdf file
      const pdfBody = new FormData()
      pdfBody.append('_csrf', csrf)
      pdfBody.append('name', 'Produk PDF')
      pdfBody.append('category_id', String(category.id))
      pdfBody.append('price', '50000')
      pdfBody.append('stock', '5')
      pdfBody.append('description', 'Deskripsi produk valid lebih dari 10 karakter.')
      pdfBody.append('image', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'file.pdf')

      const pdfRes = await fetch(`${getServerUrl()}/seller/products`, {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: jar.header(), accept: 'application/json' },
        body: pdfBody,
      })
      assert.equal(pdfRes.status, 422)

      const count = await Product.query().count('* as total').firstOrFail()
      assert.equal(Number(count.$extras.total), 0)
    } finally {
      drive.restore()
    }
  })

  test('filters by ?q= and ?status=, isolates other store products, and paginates 20 per page', async ({
    assert,
  }) => {
    const { category, storeA, storeB } = await seedTwoSellers()

    // 21 active products + 1 inactive product for storeA
    for (let i = 1; i <= 21; i++) {
      await Product.create({
        storeId: storeA.id,
        categoryId: category.id,
        name: i === 21 ? 'Matcha Latte Special' : `Kopi Blend ${String(i).padStart(2, '0')}`,
        slug: `kopi-a-${i}`,
        description: 'Produk aktif milik Toko A.',
        price: 50000 + i * 1000,
        stock: 10,
        status: 'active',
      })
    }

    await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Kopi Arsip Nonaktif',
      slug: 'kopi-arsip-nonaktif',
      description: 'Produk nonaktif milik Toko A.',
      price: 45000,
      stock: 0,
      status: 'inactive',
    })

    // Product belonging to storeB
    await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Matcha Rahasia Toko B',
      slug: 'matcha-rahasia-toko-b',
      description: 'Produk milik Toko B.',
      price: 90000,
      stock: 7,
      status: 'active',
    })

    const jar = await loginAs('seller-a-crud@example.com', 'password123')

    // Page 1 shows 20 items and excludes storeB
    const page1Res = await getWithJar(jar, '/seller/products')
    const page1Html = await page1Res.text()
    assert.include(page1Html, 'Daftar Produk Toko (22)')
    assert.include(page1Html, 'Halaman 1 dari 2')
    assert.notInclude(page1Html, 'Matcha Rahasia Toko B')

    // Search ?q=Matcha returns only storeA's product
    const searchRes = await getWithJar(jar, '/seller/products?q=Matcha')
    const searchHtml = await searchRes.text()
    assert.include(searchHtml, 'Matcha Latte Special')
    assert.notInclude(searchHtml, 'Matcha Rahasia Toko B')

    // Status filter ?status=inactive returns only inactive item
    const inactiveRes = await getWithJar(jar, '/seller/products?status=inactive')
    const inactiveHtml = await inactiveRes.text()
    assert.include(inactiveHtml, 'Kopi Arsip Nonaktif')
    assert.notInclude(inactiveHtml, 'Matcha Latte Special')
  })

  test('edits product replacing old image, toggles status, and soft deletes', async ({
    assert,
  }) => {
    const fakeDisk = drive.fake()
    try {
      const { category, storeA } = await seedTwoSellers()
      const oldKey = 'products/11111111-1111-4111-8111-111111111111.png'
      await drive.use().put(oldKey, TINY_PNG)

      const product = await Product.create({
        storeId: storeA.id,
        categoryId: category.id,
        name: 'Produk Awal',
        slug: 'produk-awal-abc123',
        description: 'Deskripsi awal lebih dari sepuluh karakter.',
        price: 50000,
        stock: 8,
        status: 'active',
        imagePath: oldKey,
      })

      const jar = await loginAs('seller-a-crud@example.com', 'password123')
      const csrf = await getCsrfFrom(jar, `/seller/products/${product.id}/edit`)

      // Update with new image
      const updateBody = new FormData()
      updateBody.append('_csrf', csrf)
      updateBody.append('name', 'Produk Diperbarui')
      updateBody.append('category_id', String(category.id))
      updateBody.append('price', '65000')
      updateBody.append('stock', '4')
      updateBody.append('description', 'Deskripsi diperbarui lebih dari sepuluh karakter.')
      updateBody.append('status', 'active')
      updateBody.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'baru.png')

      const updateRes = await fetch(
        `${getServerUrl()}/seller/products/${product.id}?_method=PATCH`,
        {
          method: 'POST',
          redirect: 'manual',
          headers: { cookie: jar.header() },
          body: updateBody,
        }
      )
      assert.equal(updateRes.status, 302)

      await product.refresh()
      assert.equal(product.name, 'Produk Diperbarui')
      assert.equal(product.price, 65000)
      assert.equal(product.stock, 4)
      assert.notEqual(product.imagePath, oldKey)
      await fakeDisk.assertMissing(oldKey)
      await fakeDisk.assertExists(product.imagePath!)

      // Toggle active -> inactive
      const toggleRes = await fetch(
        `${getServerUrl()}/seller/products/${product.id}/toggle?_method=PATCH`,
        {
          method: 'POST',
          redirect: 'manual',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'cookie': jar.header(),
          },
          body: new URLSearchParams({ _csrf: csrf }).toString(),
        }
      )
      assert.equal(toggleRes.status, 302)
      await product.refresh()
      assert.equal(product.status, 'inactive')

      // Soft delete
      const deleteRes = await fetch(
        `${getServerUrl()}/seller/products/${product.id}?_method=DELETE`,
        {
          method: 'POST',
          redirect: 'manual',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'cookie': jar.header(),
          },
          body: new URLSearchParams({ _csrf: csrf }).toString(),
        }
      )
      assert.equal(deleteRes.status, 302)
      await product.refresh()
      assert.isNotNull(product.deletedAt)
      assert.equal(product.status, 'inactive')

      // No longer appears in /seller/products table (only flash notification mentions deletion)
      const listRes = await getWithJar(jar, '/seller/products')
      const listHtml = await listRes.text()
      assert.include(listHtml, 'berhasil dihapus')
      assert.include(listHtml, 'Belum ada produk di toko Anda')
    } finally {
      drive.restore()
    }
  })

  test('blocks Seller A from editing, toggling, or deleting Seller B product with HTTP 403', async ({
    assert,
  }) => {
    const { category, storeB } = await seedTwoSellers()
    const productB = await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Produk Toko B',
      slug: 'produk-toko-b-sec',
      description: 'Produk milik Seller B yang terlindungi.',
      price: 120000,
      stock: 5,
      status: 'active',
    })

    const jarA = await loginAs('seller-a-crud@example.com', 'password123')
    const csrf = await getCsrfFrom(jarA, '/seller/products')

    // GET edit (HTML)
    const editHtmlRes = await getWithJar(jarA, `/seller/products/${productB.id}/edit`)
    assert.equal(editHtmlRes.status, 403)
    assert.include(await editHtmlRes.text(), 'toko lain')

    // DELETE (JSON)
    const deleteJsonRes = await fetch(
      `${getServerUrl()}/seller/products/${productB.id}?_method=DELETE`,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'cookie': jarA.header(),
          'accept': 'application/json',
        },
        body: new URLSearchParams({ _csrf: csrf }).toString(),
      }
    )
    assert.equal(deleteJsonRes.status, 403)
    const deletePayload = (await deleteJsonRes.json()) as { error: { code: string } }
    assert.equal(deletePayload.error.code, 'E_FORBIDDEN_OWNER')

    // PATCH toggle (JSON)
    const toggleJsonRes = await fetch(
      `${getServerUrl()}/seller/products/${productB.id}/toggle?_method=PATCH`,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'cookie': jarA.header(),
          'accept': 'application/json',
        },
        body: new URLSearchParams({ _csrf: csrf }).toString(),
      }
    )
    assert.equal(toggleJsonRes.status, 403)

    // Ensure productB remains untouched
    await productB.refresh()
    assert.isNull(productB.deletedAt)
    assert.equal(productB.status, 'active')
  })
})
