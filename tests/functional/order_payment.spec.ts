import Category from '#models/category'
import Order from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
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

async function getCsrfForBuyer(jar: CookieJar): Promise<string> {
  const pageRes = await getWithJar(jar, '/orders')
  const html = await pageRes.text()
  if (html.includes('_csrf')) {
    return extractCsrf(html)
  }
  const loginPage = await getWithJar(jar, '/login')
  return extractCsrf(await loginPage.text())
}

test.group('Buyer sandbox payment & lazy expiry check HTTP (T4.4)', (group) => {
  group.each.setup(async () => {
    await limiter.clear(['memory'])
    await db.from('order_items').delete()
    await db.from('orders').delete()
    await db.from('cart_items').delete()
    await db.from('carts').delete()
    await db.from('products').delete()
    await db.from('categories').delete()
    await db.from('stores').delete()
    await db.from('users').delete()

    return async () => {
      await limiter.clear(['memory'])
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

  async function seedFixture() {
    const kopi = await Category.create({ name: 'Kopi & Kuliner', slug: 'kopi-kuliner' })

    const seller = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra-pay@example.com',
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Takengon',
    })

    const buyerA = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-pay@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const buyerB = await User.create({
      name: 'Budi Santoso',
      email: 'budi-pay@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const coffee = await Product.create({
      storeId: store.id,
      categoryId: kopi.id,
      name: 'Arabika Gayo 250g',
      slug: 'arabika-gayo-250g',
      description: 'Kopi Gayo segar.',
      price: 75000,
      stock: 4,
      status: 'active',
    })

    return { store, buyerA, buyerB, coffee }
  }

  async function createOrder(
    buyerId: bigint | number,
    storeId: bigint | number,
    product: Product,
    quantity: number,
    paymentExpiresAt: DateTime,
    orderCode: string
  ) {
    const order = await Order.create({
      orderCode,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId,
      storeId,
      status: 'pending_payment',
      totalAmount: Number(product.price) * quantity,
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Cisitu Lama No. 42',
      shippingCity: 'Bandung',
      shippingPostalCode: '40135',
      paymentExpiresAt,
    })

    await OrderItem.create({
      orderId: order.id,
      productId: product.id,
      productNameSnapshot: product.name,
      unitPriceSnapshot: product.price,
      quantity,
      subtotal: Number(product.price) * quantity,
    })

    return order
  }

  test('confirms sandbox payment for valid pending_payment order (HTML & JSON)', async ({
    assert,
  }) => {
    const { store, buyerA, coffee } = await seedFixture()
    const htmlOrder = await createOrder(
      buyerA.id,
      store.id,
      coffee,
      1,
      DateTime.now().plus({ hours: 24 }),
      'ORD-20261228-PAY001'
    )
    const jsonOrder = await createOrder(
      buyerA.id,
      store.id,
      coffee,
      1,
      DateTime.now().plus({ hours: 24 }),
      'ORD-20261228-PAY002'
    )

    const buyerJar = await loginAs('rina-pay@example.com', 'password123')
    const csrf = await getCsrfForBuyer(buyerJar)

    const htmlRes = await fetch(`${getServerUrl()}/orders/${htmlOrder.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'text/html',
        'cookie': buyerJar.header(),
      },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    })
    assert.equal(htmlRes.status, 302)
    assert.equal(htmlRes.headers.get('location'), '/orders')

    const refreshedHtmlOrder = await htmlOrder.refresh()
    assert.equal(refreshedHtmlOrder.status, 'processing')
    assert.exists(refreshedHtmlOrder.paidAt)

    const jsonRes = await fetch(`${getServerUrl()}/orders/${jsonOrder.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': buyerJar.header(),
      },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    })
    assert.equal(jsonRes.status, 200)
    const body = (await jsonRes.json()) as {
      status: string
      paid_at: string | null
      payment_reference: string
    }
    assert.equal(body.status, 'processing')
    assert.exists(body.paid_at)
    assert.equal(body.payment_reference, 'SBX-ORD-20261228-PAY002')
  })

  test('rejects expired order via lazy expiry check, cancels it, and restores stock', async ({
    assert,
  }) => {
    const { store, buyerA, coffee } = await seedFixture()
    const expiredOrder = await createOrder(
      buyerA.id,
      store.id,
      coffee,
      3,
      DateTime.now().minus({ minutes: 5 }),
      'ORD-20261227-LZY001'
    )

    const buyerJar = await loginAs('rina-pay@example.com', 'password123')
    const csrf = await getCsrfForBuyer(buyerJar)

    const res = await fetch(`${getServerUrl()}/orders/${expiredOrder.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': buyerJar.header(),
      },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    })
    assert.equal(res.status, 409)
    const body = (await res.json()) as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'E_ORDER_EXPIRED')
    assert.equal(body.error.message, 'Pesanan telah melewati batas waktu pembayaran 24 jam')

    const refreshedOrder = await expiredOrder.refresh()
    const refreshedCoffee = await coffee.refresh()
    assert.equal(refreshedOrder.status, 'cancelled')
    assert.equal(refreshedOrder.cancelReason, 'payment_expired')
    assert.isNull(refreshedOrder.paidAt)
    assert.equal(refreshedCoffee.stock, 7)
  })

  test('blocks guests, sellers, and other buyers (anti-IDOR 403) from paying an order', async ({
    assert,
  }) => {
    const { store, buyerA, coffee } = await seedFixture()
    const order = await createOrder(
      buyerA.id,
      store.id,
      coffee,
      1,
      DateTime.now().plus({ hours: 24 }),
      'ORD-20261228-SEC001'
    )

    // Guest (with valid CSRF so request reaches auth middleware)
    const guestJar = new CookieJar()
    const guestLoginPage = await getWithJar(guestJar, '/login')
    const guestCsrf = extractCsrf(await guestLoginPage.text())
    const guestRes = await fetch(`${getServerUrl()}/orders/${order.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'cookie': guestJar.header(),
      },
      body: new URLSearchParams({ _csrf: guestCsrf }).toString(),
    })
    assert.equal(guestRes.status, 302)
    assert.equal(guestRes.headers.get('location'), '/login')

    // Seller
    const sellerJar = await loginAs('hendra-pay@example.com', 'password123')
    const sellerStoreRes = await getWithJar(sellerJar, '/seller/store')
    const sellerCsrf = extractCsrf(await sellerStoreRes.text())
    const sellerRes = await fetch(`${getServerUrl()}/orders/${order.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': sellerJar.header(),
      },
      body: new URLSearchParams({ _csrf: sellerCsrf }).toString(),
    })
    assert.equal(sellerRes.status, 403)

    // Buyer B tries to pay Buyer A's order (IDOR)
    const buyerBJar = await loginAs('budi-pay@example.com', 'password123')
    const buyerBCsrf = await getCsrfForBuyer(buyerBJar)
    const idorRes = await fetch(`${getServerUrl()}/orders/${order.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': buyerBJar.header(),
      },
      body: new URLSearchParams({ _csrf: buyerBCsrf }).toString(),
    })
    assert.equal(idorRes.status, 403)

    const refreshedOrder = await order.refresh()
    assert.equal(refreshedOrder.status, 'pending_payment')
  })
})
