import CartItem from '#models/cart_item'
import Category from '#models/category'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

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
    headers: { cookie: jar.header(), ...headers },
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

async function sendForm(
  jar: CookieJar,
  path: string,
  method: string,
  fields: Record<string, string>,
  accept = 'text/html'
) {
  const cartPage = await getWithJar(jar, '/cart')
  const html = await cartPage.text()
  let csrf: string
  if (html.includes('_csrf')) {
    csrf = extractCsrf(html)
  } else {
    const loginPage = await getWithJar(jar, '/login')
    csrf = extractCsrf(await loginPage.text())
  }

  const res = await fetch(`${getServerUrl()}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'accept': accept,
      'cookie': jar.header(),
      'referer': `${getServerUrl()}/cart`,
    },
    body: new URLSearchParams({ _csrf: csrf, ...fields }).toString(),
  })
  jar.capture(res)
  return res
}

test.group('Buyer multi-store cart HTTP (T3.4)', (group) => {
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
      email: 'hendra-cart-http@example.com',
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
      email: 'dina-cart-http@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Kulit Garut Jaya',
      slug: 'kulit-garut-jaya',
      city: 'Garut',
    })

    await User.create({
      name: 'Rina Kusuma',
      email: 'rina-cart-http@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const coffee = await Product.create({
      storeId: storeA.id,
      categoryId: kopi.id,
      name: 'Arabika Gayo Washed 250g',
      slug: 'arabika-gayo-washed-250g',
      description: 'Kopi Gayo segar.',
      price: 78000,
      stock: 3,
      status: 'active',
    })

    const bag = await Product.create({
      storeId: storeB.id,
      categoryId: kulit.id,
      name: 'Tas Selempang Kulit',
      slug: 'tas-selempang-kulit',
      description: 'Tas kulit asli.',
      price: 345000,
      stock: 5,
      status: 'active',
    })

    return { coffee, bag, storeA, storeB }
  }

  test('protects all /cart* endpoints against guests and sellers', async ({ assert }) => {
    const { coffee } = await seedFixture()

    const guestGet = await fetch(`${getServerUrl()}/cart`, { redirect: 'manual' })
    assert.equal(guestGet.status, 302)
    assert.equal(guestGet.headers.get('location'), '/login')

    const sellerJar = await loginAs('hendra-cart-http@example.com', 'password123')
    const csrfPage = await getWithJar(sellerJar, `/products/${coffee.slug}`)
    const csrfHtml = await csrfPage.text()
    // Seller page hides cart form, so grab CSRF from /seller/store
    const sellerStoreRes = await getWithJar(sellerJar, '/seller/store')
    const csrf = extractCsrf(await sellerStoreRes.text())
    assert.notInclude(csrfHtml, 'action="/cart/items"')

    const getRes = await getWithJar(sellerJar, '/cart', { accept: 'application/json' })
    assert.equal(getRes.status, 403)

    const postRes = await fetch(`${getServerUrl()}/cart/items`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': sellerJar.header(),
      },
      body: new URLSearchParams({
        _csrf: csrf,
        product_id: String(coffee.id),
        quantity: '1',
      }).toString(),
    })
    assert.equal(postRes.status, 403)
  })

  test('groups items across 2 stores, updates quantity, and enables checkout link', async ({
    assert,
  }) => {
    const { coffee, bag } = await seedFixture()
    const buyerJar = await loginAs('rina-cart-http@example.com', 'password123')

    const add1 = await sendForm(buyerJar, '/cart/items', 'POST', {
      product_id: String(coffee.id),
      quantity: '2',
    })
    assert.equal(add1.status, 302)
    assert.equal(add1.headers.get('location'), '/cart')

    const add2 = await sendForm(buyerJar, '/cart/items', 'POST', {
      product_id: String(bag.id),
      quantity: '1',
    })
    assert.equal(add2.status, 302)

    const coffeeItem = await CartItem.query().where('product_id', String(coffee.id)).firstOrFail()

    const cartRes = await getWithJar(buyerJar, '/cart')
    const html = await cartRes.text()
    assert.equal(cartRes.status, 200)
    assert.include(html, 'Kopi Kebun Gayo')
    assert.include(html, 'Kulit Garut Jaya')
    assert.include(html, 'Subtotal Kopi Kebun Gayo')
    assert.include(html, 'Rp 156.000')
    assert.include(html, 'Subtotal Kulit Garut Jaya')
    assert.include(html, 'Rp 345.000')
    assert.include(html, 'Rp 501.000')
    assert.include(html, 'href="/checkout"')
    assert.include(html, '2 transaksi terpisah')

    const patchRes = await sendForm(
      buyerJar,
      `/cart/items/${coffeeItem.id}?_method=PATCH`,
      'POST',
      {
        quantity: '3',
      }
    )
    assert.equal(patchRes.status, 302)

    const updatedCartRes = await getWithJar(buyerJar, '/cart')
    const updatedHtml = await updatedCartRes.text()
    assert.include(updatedHtml, 'Rp 234.000')
    assert.include(updatedHtml, 'Rp 579.000')
  })

  test('returns clear 422 validation error when quantity exceeds stock without mutating cart', async ({
    assert,
  }) => {
    const { coffee } = await seedFixture()
    const buyerJar = await loginAs('rina-cart-http@example.com', 'password123')

    const overAdd = await sendForm(
      buyerJar,
      '/cart/items',
      'POST',
      { product_id: String(coffee.id), quantity: '10' },
      'application/json'
    )
    assert.equal(overAdd.status, 422)
    const addBody = (await overAdd.json()) as { error: { code: string; message: string } }
    assert.equal(addBody.error.code, 'E_INSUFFICIENT_STOCK')
    assert.include(addBody.error.message, 'tidak mencukupi')

    await sendForm(buyerJar, '/cart/items', 'POST', {
      product_id: String(coffee.id),
      quantity: '2',
    })
    const item = await CartItem.query().where('product_id', String(coffee.id)).firstOrFail()

    const overPatchHtml = await sendForm(buyerJar, `/cart/items/${item.id}?_method=PATCH`, 'POST', {
      quantity: '9',
    })
    assert.equal(overPatchHtml.status, 302)
    assert.equal(overPatchHtml.headers.get('location'), '/cart')

    const cartAfterRes = await getWithJar(buyerJar, '/cart')
    const cartAfter = await cartAfterRes.text()
    assert.include(cartAfter, 'tidak mencukupi')
    const refreshedItem = await item.refresh()
    assert.equal(refreshedItem.quantity, 2)
  })

  test('locks checkout when seller deactivates item and unlocks after buyer removes it', async ({
    assert,
  }) => {
    const { coffee, bag } = await seedFixture()
    const buyerJar = await loginAs('rina-cart-http@example.com', 'password123')

    await sendForm(buyerJar, '/cart/items', 'POST', {
      product_id: String(coffee.id),
      quantity: '1',
    })
    await sendForm(buyerJar, '/cart/items', 'POST', {
      product_id: String(bag.id),
      quantity: '1',
    })

    const coffeeItem = await CartItem.query().where('product_id', String(coffee.id)).firstOrFail()

    // Seller deactivates coffee
    coffee.status = 'inactive'
    await coffee.save()

    const lockedRes = await getWithJar(buyerJar, '/cart')
    const lockedHtml = await lockedRes.text()
    assert.include(lockedHtml, 'Ada produk di keranjang yang tidak tersedia')
    assert.include(lockedHtml, 'Produk dinonaktifkan oleh penjual')
    assert.include(lockedHtml, 'Hapus Item')
    assert.include(lockedHtml, 'disabled')
    assert.notInclude(lockedHtml, 'href="/checkout"')

    // Buyer removes the unavailable item
    const delRes = await sendForm(
      buyerJar,
      `/cart/items/${coffeeItem.id}?_method=DELETE`,
      'POST',
      {}
    )
    assert.equal(delRes.status, 302)

    const unlockedRes = await getWithJar(buyerJar, '/cart')
    const unlockedHtml = await unlockedRes.text()
    assert.notInclude(unlockedHtml, 'Ada produk di keranjang yang tidak tersedia')
    assert.include(unlockedHtml, 'href="/checkout"')
    assert.include(unlockedHtml, 'Tas Selempang Kulit')
  })
})
