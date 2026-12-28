import Category from '#models/category'
import Order, { type OrderStatus } from '#models/order'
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

test.group('Buyer orders history & confirm receipt HTTP (T5.2)', (group) => {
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
    const category = await Category.create({ name: 'Kopi Buyer Orders', slug: 'kopi-buyer-orders' })
    const seller = await User.create({
      name: 'Hendra Seller',
      email: 'hendra-orders@example.com',
      password: 'password123',
      role: 'seller',
    })
    const store = await seller.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo-orders',
      city: 'Takengon',
    })
    const product = await Product.create({
      storeId: store.id,
      categoryId: category.id,
      name: 'Arabika Gayo Washed 250g',
      slug: 'arabika-gayo-washed-orders',
      description: 'Kopi segar.',
      price: 124000,
      stock: 10,
      status: 'active',
    })
    const buyerA = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-orders@example.com',
      password: 'password123',
      role: 'buyer',
    })
    const buyerB = await User.create({
      name: 'Budi Santoso',
      email: 'budi-orders@example.com',
      password: 'password123',
      role: 'buyer',
    })

    return { store, product, buyerA, buyerB }
  }

  async function createOrder(params: {
    buyerId: bigint | number
    storeId: bigint | number
    product: Product
    status: OrderStatus
    orderCode: string
    trackingNumber?: string | null
    cancelReason?: string | null
  }) {
    const order = await Order.create({
      orderCode: params.orderCode,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: params.buyerId,
      storeId: params.storeId,
      status: params.status,
      totalAmount: Number(params.product.price),
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Cisitu Lama No. 42',
      shippingCity: 'Bandung',
      shippingPostalCode: '40135',
      trackingNumber: params.trackingNumber ?? null,
      cancelReason: params.cancelReason ?? null,
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
      shippedAt: params.status === 'shipped' ? DateTime.now() : null,
      completedAt: params.status === 'completed' ? DateTime.now() : null,
    })

    await OrderItem.create({
      orderId: order.id,
      productId: params.product.id,
      productNameSnapshot: params.product.name,
      unitPriceSnapshot: params.product.price,
      quantity: 1,
      subtotal: params.product.price,
    })

    return order
  }

  test('lists only own orders, shows accurate status tab counts, and filters by ?status=', async ({
    assert,
  }) => {
    const { store, product, buyerA, buyerB } = await seedFixture()

    await createOrder({
      buyerId: buyerA.id,
      storeId: store.id,
      product,
      status: 'pending_payment',
      orderCode: 'ORD-20261228-A001',
    })
    await createOrder({
      buyerId: buyerA.id,
      storeId: store.id,
      product,
      status: 'processing',
      orderCode: 'ORD-20261228-A002',
    })
    await createOrder({
      buyerId: buyerA.id,
      storeId: store.id,
      product,
      status: 'shipped',
      orderCode: 'ORD-20261228-A003',
      trackingNumber: 'JNE-BDG88392014',
    })
    await createOrder({
      buyerId: buyerA.id,
      storeId: store.id,
      product,
      status: 'cancelled',
      orderCode: 'ORD-20261228-A004',
      cancelReason: 'payment_expired',
    })
    await createOrder({
      buyerId: buyerB.id,
      storeId: store.id,
      product,
      status: 'shipped',
      orderCode: 'ORD-20261228-B999',
      trackingNumber: 'JNE-OTHER999',
    })

    const buyerJar = await loginAs('rina-orders@example.com', 'password123')
    const allRes = await getWithJar(buyerJar, '/orders')
    assert.equal(allRes.status, 200)
    const allHtml = await allRes.text()

    assert.include(allHtml, 'Semua (4)')
    assert.include(allHtml, 'Menunggu Pembayaran (1)')
    assert.include(allHtml, 'Diproses (1)')
    assert.include(allHtml, 'Dikirim (1)')
    assert.include(allHtml, 'Selesai (0)')
    assert.include(allHtml, 'Dibatalkan (1)')

    assert.include(allHtml, 'ORD-20261228-A001')
    assert.include(allHtml, 'ORD-20261228-A002')
    assert.include(allHtml, 'ORD-20261228-A003')
    assert.include(allHtml, 'ORD-20261228-A004')
    assert.notInclude(allHtml, 'ORD-20261228-B999')

    assert.include(allHtml, 'JNE-BDG88392014')
    assert.include(allHtml, 'Salin Resi')
    assert.include(allHtml, 'melewati batas waktu bayar 24 jam')

    // Exactly one confirm action rendered (for the single shipped order).
    const confirmMatches = allHtml.match(/action="\/orders\/\d+\/confirm"/g) ?? []
    assert.lengthOf(confirmMatches, 1)

    const shippedRes = await getWithJar(buyerJar, '/orders?status=shipped')
    assert.equal(shippedRes.status, 200)
    const shippedHtml = await shippedRes.text()
    assert.include(shippedHtml, 'ORD-20261228-A003')
    assert.notInclude(shippedHtml, 'ORD-20261228-A001')
    assert.notInclude(shippedHtml, 'ORD-20261228-A002')
  })

  test('paginates buyer orders at 20 per page while preserving ?status= filter', async ({
    assert,
  }) => {
    const { store, product, buyerA } = await seedFixture()

    for (let i = 1; i <= 21; i++) {
      await createOrder({
        buyerId: buyerA.id,
        storeId: store.id,
        product,
        status: 'processing',
        orderCode: `ORD-20261228-P${String(i).padStart(3, '0')}`,
      })
    }

    const buyerJar = await loginAs('rina-orders@example.com', 'password123')
    const page1Res = await getWithJar(buyerJar, '/orders?status=processing')
    assert.equal(page1Res.status, 200)
    const page1Html = await page1Res.text()
    assert.include(page1Html, 'Halaman 1 dari 2')
    assert.include(page1Html, 'status=processing&amp;page=2')

    const page2Res = await getWithJar(buyerJar, '/orders?status=processing&page=2')
    assert.equal(page2Res.status, 200)
    const page2Html = await page2Res.text()
    assert.include(page2Html, 'Halaman 2 dari 2')
  })

  test('confirms shipped order, rejects non-shipped status with 409, and enforces RBAC & anti-IDOR 403', async ({
    assert,
  }) => {
    const { store, product, buyerA } = await seedFixture()

    const shippedOrder = await createOrder({
      buyerId: buyerA.id,
      storeId: store.id,
      product,
      status: 'shipped',
      orderCode: 'ORD-20261228-CFM001',
      trackingNumber: 'JNE-CFM12345',
    })
    const processingOrder = await createOrder({
      buyerId: buyerA.id,
      storeId: store.id,
      product,
      status: 'processing',
      orderCode: 'ORD-20261228-CFM002',
    })

    // Guest redirected to /login
    const guestRes = await getWithJar(new CookieJar(), '/orders')
    assert.equal(guestRes.status, 302)
    assert.equal(guestRes.headers.get('location'), '/login')

    // Seller blocked with 403
    const sellerJar = await loginAs('hendra-orders@example.com', 'password123')
    const sellerGetRes = await getWithJar(sellerJar, '/orders', { accept: 'application/json' })
    assert.equal(sellerGetRes.status, 403)

    // Buyer B blocked with 403 (anti-IDOR)
    const buyerBJar = await loginAs('budi-orders@example.com', 'password123')
    const buyerBOrdersRes = await getWithJar(buyerBJar, '/orders')
    const buyerBCsrf = extractCsrf(await buyerBOrdersRes.text())
    const idorRes = await fetch(`${getServerUrl()}/orders/${shippedOrder.id}/confirm`, {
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

    // Buyer A cannot confirm processing order (409)
    const buyerAJar = await loginAs('rina-orders@example.com', 'password123')
    const buyerAOrdersRes = await getWithJar(buyerAJar, '/orders')
    const buyerACsrf = extractCsrf(await buyerAOrdersRes.text())

    const invalidConfirmRes = await fetch(
      `${getServerUrl()}/orders/${processingOrder.id}/confirm`,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'accept': 'application/json',
          'cookie': buyerAJar.header(),
        },
        body: new URLSearchParams({ _csrf: buyerACsrf }).toString(),
      }
    )
    assert.equal(invalidConfirmRes.status, 409)

    // Buyer A confirms shipped order -> completed (200 JSON)
    const confirmRes = await fetch(`${getServerUrl()}/orders/${shippedOrder.id}/confirm`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': buyerAJar.header(),
      },
      body: new URLSearchParams({ _csrf: buyerACsrf }).toString(),
    })
    assert.equal(confirmRes.status, 200)
    const body = (await confirmRes.json()) as { status: string; completed_at: string | null }
    assert.equal(body.status, 'completed')
    assert.exists(body.completed_at)

    const refreshed = await shippedOrder.refresh()
    assert.equal(refreshed.status, 'completed')
    assert.exists(refreshed.completedAt)
  })
})
