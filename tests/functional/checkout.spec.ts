import CartItem from '#models/cart_item'
import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'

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

async function postForm(
  jar: CookieJar,
  path: string,
  csrf: string,
  fields: Record<string, string>,
  accept = 'text/html'
) {
  const res = await fetch(`${getServerUrl()}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'accept': accept,
      'cookie': jar.header(),
      'referer': `${getServerUrl()}/checkout`,
    },
    body: new URLSearchParams({ _csrf: csrf, ...fields }).toString(),
  })
  jar.capture(res)
  return res
}

function validCheckoutFields(idempotencyKey: string = randomUUID()): Record<string, string> {
  return {
    idempotency_key: idempotencyKey,
    recipient_name: 'Rina Kusuma',
    recipient_phone: '081234567890',
    shipping_address: 'Jl. Cisitu Lama No. 42, Kel. Dago, Kec. Coblong',
    shipping_city: 'Kota Bandung',
    shipping_postal_code: '40135',
    payment_method: 'sandbox_va',
  }
}

test.group('Buyer checkout HTTP & 409 handling (T4.3)', (group) => {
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

  async function seedFixture(buyerEmail = 'rina-checkout-http@example.com') {
    const kopi = await Category.create({ name: 'Kopi & Kuliner', slug: 'kopi-kuliner' })
    const kulit = await Category.create({ name: 'Tas & Kulit', slug: 'tas-kulit' })

    const sellerA = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra-checkout-http@example.com',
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
      email: 'dina-checkout-http@example.com',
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
      email: buyerEmail,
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
      stock: 5,
      status: 'active',
    })

    const bag = await Product.create({
      storeId: storeB.id,
      categoryId: kulit.id,
      name: 'Tas Selempang Kulit',
      slug: 'tas-selempang-kulit',
      description: 'Tas kulit asli.',
      price: 345000,
      stock: 3,
      status: 'active',
    })

    return { buyer, coffee, bag, storeA, storeB }
  }

  async function addToCart(jar: CookieJar, productId: bigint | number, quantity: number) {
    const cartPage = await getWithJar(jar, '/cart')
    const html = await cartPage.text()
    let csrf: string
    if (html.includes('_csrf')) {
      csrf = extractCsrf(html)
    } else {
      const loginPage = await getWithJar(jar, '/login')
      csrf = extractCsrf(await loginPage.text())
    }
    const res = await postForm(jar, '/cart/items', csrf, {
      product_id: String(productId),
      quantity: String(quantity),
    })
    return res
  }

  test('protects /checkout and /orders against guests and sellers', async ({ assert }) => {
    await seedFixture()

    const guestCheckout = await fetch(`${getServerUrl()}/checkout`, { redirect: 'manual' })
    assert.equal(guestCheckout.status, 302)
    assert.equal(guestCheckout.headers.get('location'), '/login')

    const sellerJar = await loginAs('hendra-checkout-http@example.com', 'password123')
    const sellerStorePage = await getWithJar(sellerJar, '/seller/store')
    const csrf = extractCsrf(await sellerStorePage.text())

    const sellerGet = await getWithJar(sellerJar, '/checkout', { accept: 'application/json' })
    assert.equal(sellerGet.status, 403)

    const sellerPost = await postForm(
      sellerJar,
      '/checkout',
      csrf,
      validCheckoutFields(),
      'application/json'
    )
    assert.equal(sellerPost.status, 403)

    const sellerOrders = await getWithJar(sellerJar, '/orders', { accept: 'application/json' })
    assert.equal(sellerOrders.status, 403)
  })

  test('redirects GET /checkout to /cart when cart is empty or contains unavailable item', async ({
    assert,
  }) => {
    const { coffee } = await seedFixture()
    const buyerJar = await loginAs('rina-checkout-http@example.com', 'password123')

    const emptyRes = await getWithJar(buyerJar, '/checkout')
    assert.equal(emptyRes.status, 302)
    assert.equal(emptyRes.headers.get('location'), '/cart')

    await addToCart(buyerJar, coffee.id, 1)
    coffee.status = 'inactive'
    await coffee.save()

    const unavailableRes = await getWithJar(buyerJar, '/checkout')
    assert.equal(unavailableRes.status, 302)
    assert.equal(unavailableRes.headers.get('location'), '/cart')

    const cartAfterRes = await getWithJar(buyerJar, '/cart')
    const cartAfter = await cartAfterRes.text()
    assert.include(cartAfter, 'bg-status-warning-bg')
  })

  test('renders split-order preview on GET /checkout and redirects to /orders on successful POST', async ({
    assert,
  }) => {
    const { buyer, coffee, bag } = await seedFixture('rina-checkout-html@example.com')
    const buyerJar = await loginAs('rina-checkout-html@example.com', 'password123')

    await addToCart(buyerJar, coffee.id, 2)
    await addToCart(buyerJar, bag.id, 1)

    const checkoutPage = await getWithJar(buyerJar, '/checkout')
    assert.equal(checkoutPage.status, 200)
    const html = await checkoutPage.text()
    assert.include(html, '1. Alamat Pengiriman')
    assert.include(html, '2. Rincian Split Order (2 Pesanan Terpisah)')
    assert.include(html, 'PESANAN #1')
    assert.include(html, 'PESANAN #2')
    assert.include(html, 'Kopi Kebun Gayo')
    assert.include(html, 'Kulit Garut Jaya')
    assert.include(html, 'Rp 501.000')
    assert.include(html, 'Buat 2 Pesanan &amp; Bayar')
    assert.include(html, 'name="idempotency_key"')

    const csrf = extractCsrf(html)
    const keyMatch = html.match(/name=['"]idempotency_key['"]\s+value=['"]([^'"]+)['"]/)
    assert.exists(keyMatch)

    const submitRes = await postForm(buyerJar, '/checkout', csrf, validCheckoutFields(keyMatch![1]))
    assert.equal(submitRes.status, 302)
    assert.equal(submitRes.headers.get('location'), '/orders')

    const orders = await Order.query().where('buyer_id', String(buyer.id))
    assert.lengthOf(orders, 2)
    const cartItems = await CartItem.query()
    assert.lengthOf(cartItems, 0)

    const ordersPage = await getWithJar(buyerJar, '/orders')
    assert.equal(ordersPage.status, 200)
    const ordersHtml = await ordersPage.text()
    assert.include(ordersHtml, '2 pesanan berhasil dibuat')
    assert.include(ordersHtml, orders[0].orderCode)
    assert.include(ordersHtml, orders[1].orderCode)
    assert.include(ordersHtml, 'Keranjang (0)')
  })

  test('returns 201 JSON on checkout and 409 Conflict JSON/warning flash on stock race', async ({
    assert,
  }) => {
    const { coffee, bag } = await seedFixture('rina-checkout-409@example.com')
    const buyerJar = await loginAs('rina-checkout-409@example.com', 'password123')

    await addToCart(buyerJar, coffee.id, 2)
    await addToCart(buyerJar, bag.id, 1)

    const checkoutRes = await getWithJar(buyerJar, '/checkout')
    const checkoutHtml = await checkoutRes.text()
    const csrf = extractCsrf(checkoutHtml)

    // Seller drops stock below cart qty right before buyer submits.
    coffee.stock = 1
    await coffee.save()

    const conflictJson = await postForm(
      buyerJar,
      '/checkout',
      csrf,
      validCheckoutFields(),
      'application/json'
    )
    assert.equal(conflictJson.status, 409)
    const body = (await conflictJson.json()) as {
      error: { code: string; details: { product_id: number; available_stock: number } }
    }
    assert.equal(body.error.code, 'E_INSUFFICIENT_STOCK')
    assert.equal(body.error.details.available_stock, 1)

    const conflictHtml = await postForm(buyerJar, '/checkout', csrf, validCheckoutFields())
    assert.equal(conflictHtml.status, 302)
    assert.equal(conflictHtml.headers.get('location'), '/cart')

    const cartRes = await getWithJar(buyerJar, '/cart')
    const cartHtml = await cartRes.text()
    assert.include(cartHtml, 'bg-status-warning-bg')
    assert.include(cartHtml, 'text-status-warning-text')
    assert.include(cartHtml, 'Stok tidak mencukupi')

    // Restore stock and verify JSON 201 split-order payload.
    coffee.stock = 5
    await coffee.save()

    const okJson = await postForm(
      buyerJar,
      '/checkout',
      csrf,
      validCheckoutFields(),
      'application/json'
    )
    assert.equal(okJson.status, 201)
    const okBody = (await okJson.json()) as {
      checkout_group_id: string
      orders: Array<{ order_code: string; status: string; total_amount: number }>
    }
    assert.exists(okBody.checkout_group_id)
    assert.lengthOf(okBody.orders, 2)
    assert.equal(okBody.orders[0].status, 'pending_payment')
  })

  test('rate limits POST /checkout to 5 requests per minute per buyer', async ({ assert }) => {
    const { coffee } = await seedFixture('rina-checkout-limit@example.com')
    const buyerJar = await loginAs('rina-checkout-limit@example.com', 'password123')

    await addToCart(buyerJar, coffee.id, 1)
    const checkoutRes = await getWithJar(buyerJar, '/checkout')
    const checkoutHtml = await checkoutRes.text()
    const csrf = extractCsrf(checkoutHtml)

    // 5 invalid requests hit the controller and consume the 5/min quota; 6th returns 429.
    for (let i = 0; i < 5; i++) {
      const res = await postForm(
        buyerJar,
        '/checkout',
        csrf,
        { idempotency_key: randomUUID() },
        'application/json'
      )
      assert.equal(res.status, 422)
    }

    const limitedRes = await postForm(
      buyerJar,
      '/checkout',
      csrf,
      { idempotency_key: randomUUID() },
      'application/json'
    )
    assert.equal(limitedRes.status, 429)
  })
})
