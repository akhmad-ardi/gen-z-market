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

test.group('Seller incoming orders, ship, cancel & dashboard wiring (T5.3)', (group) => {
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
    const category = await Category.create({
      name: 'Kopi Seller Orders',
      slug: 'kopi-seller-orders',
    })
    const sellerA = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra-sord@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo-sord',
      city: 'Takengon',
    })
    const productA = await Product.create({
      storeId: storeA.id,
      categoryId: category.id,
      name: 'Arabika Gayo Washed 250g',
      slug: 'arabika-gayo-washed-sord',
      description: 'Kopi gayo segar.',
      price: 78000,
      stock: 5,
      status: 'active',
    })

    const sellerB = await User.create({
      name: 'Dewi Seller',
      email: 'dewi-sord@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeB = await sellerB.related('store').create({
      name: 'Toko Sebelah',
      slug: 'toko-sebelah-sord',
      city: 'Surabaya',
    })
    const productB = await Product.create({
      storeId: storeB.id,
      categoryId: category.id,
      name: 'Robusta Temanggung',
      slug: 'robusta-temanggung-sord',
      description: 'Kopi robusta.',
      price: 90000,
      stock: 10,
      status: 'active',
    })

    const buyer = await User.create({
      name: 'Rina Kusuma',
      email: 'rina-sord@example.com',
      password: 'password123',
      role: 'buyer',
    })

    return { storeA, productA, storeB, productB, buyer }
  }

  async function createOrder(params: {
    buyerId: bigint | number
    storeId: bigint | number
    product: Product
    quantity?: number
    status: OrderStatus
    orderCode: string
    trackingNumber?: string | null
    completedAt?: DateTime | null
  }) {
    const qty = params.quantity ?? 1
    const total = Number(params.product.price) * qty
    const order = await Order.create({
      orderCode: params.orderCode,
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: params.buyerId,
      storeId: params.storeId,
      status: params.status,
      totalAmount: total,
      recipientName: 'Rina Kusuma',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Cisitu Lama No. 42',
      shippingCity: 'Bandung',
      shippingPostalCode: '40135',
      trackingNumber: params.trackingNumber ?? null,
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
      shippedAt: params.status === 'shipped' ? DateTime.now() : null,
      completedAt: params.completedAt ?? (params.status === 'completed' ? DateTime.now() : null),
    })

    await OrderItem.create({
      orderId: order.id,
      productId: params.product.id,
      productNameSnapshot: params.product.name,
      unitPriceSnapshot: params.product.price,
      quantity: qty,
      subtotal: total,
    })

    return order
  }

  test('lists only own store orders with accurate tab counts, selection, and pagination', async ({
    assert,
  }) => {
    const { storeA, productA, storeB, productB, buyer } = await seedFixture()

    await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 2,
      status: 'processing',
      orderCode: 'ORD-20261228-SA01',
    })
    const secondProcessing = await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 1,
      status: 'processing',
      orderCode: 'ORD-20261228-SA02',
    })
    await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      status: 'shipped',
      orderCode: 'ORD-20261228-SA03',
      trackingNumber: 'JNE-SHIP01',
    })
    await createOrder({
      buyerId: buyer.id,
      storeId: storeB.id,
      product: productB,
      status: 'processing',
      orderCode: 'ORD-20261228-SB99',
    })

    const jar = await loginAs('hendra-sord@example.com', 'password123')
    const res = await getWithJar(jar, `/seller/orders?selected=${secondProcessing.id}`)
    assert.equal(res.status, 200)
    const html = await res.text()

    assert.include(html, 'Perlu Diproses (2)')
    assert.include(html, 'Dikirim (1)')
    assert.include(html, 'Selesai (0)')
    assert.include(html, 'Dibatalkan (0)')
    assert.include(html, 'ORD-20261228-SA01')
    assert.include(html, 'ORD-20261228-SA02')
    assert.include(html, 'Proses Pesanan: ORD-20261228-SA02')
    assert.notInclude(html, 'ORD-20261228-SB99')
    assert.notInclude(html, 'ORD-20261228-SA03')

    for (let i = 1; i <= 19; i++) {
      await createOrder({
        buyerId: buyer.id,
        storeId: storeA.id,
        product: productA,
        status: 'processing',
        orderCode: `ORD-20261228-PG${String(i).padStart(2, '0')}`,
      })
    }

    const page1Res = await getWithJar(jar, '/seller/orders?status=processing')
    const page1Html = await page1Res.text()
    assert.include(page1Html, 'Halaman 1 dari 2')
    assert.include(page1Html, 'status=processing&amp;page=2')
  })

  test('validates empty tracking number with 422 and ships processing order', async ({
    assert,
  }) => {
    const { storeA, productA, buyer } = await seedFixture()
    const order = await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      status: 'processing',
      orderCode: 'ORD-20261228-SHP01',
    })

    const jar = await loginAs('hendra-sord@example.com', 'password123')
    const ordersRes = await getWithJar(jar, '/seller/orders')
    const csrf = extractCsrf(await ordersRes.text())

    const invalidRes = await fetch(`${getServerUrl()}/seller/orders/${order.id}/ship`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': jar.header(),
      },
      body: new URLSearchParams({ _csrf: csrf, tracking_number: '   ' }).toString(),
    })
    assert.equal(invalidRes.status, 422)

    const validRes = await fetch(`${getServerUrl()}/seller/orders/${order.id}/ship`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': jar.header(),
      },
      body: new URLSearchParams({ _csrf: csrf, tracking_number: 'JNE-YOG99281723' }).toString(),
    })
    assert.equal(validRes.status, 200)
    const body = (await validRes.json()) as {
      status: string
      tracking_number: string
      shipped_at: string | null
    }
    assert.equal(body.status, 'shipped')
    assert.equal(body.tracking_number, 'JNE-YOG99281723')
    assert.exists(body.shipped_at)
  })

  test('cancels processing order restoring stock and rejects cancelling shipped order with 409', async ({
    assert,
  }) => {
    const { storeA, productA, buyer } = await seedFixture()
    const processingOrder = await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 3,
      status: 'processing',
      orderCode: 'ORD-20261228-CNL01',
    })
    const shippedOrder = await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 1,
      status: 'shipped',
      orderCode: 'ORD-20261228-CNL02',
      trackingNumber: 'JNE-SENT01',
    })

    const jar = await loginAs('hendra-sord@example.com', 'password123')
    const ordersRes = await getWithJar(jar, '/seller/orders')
    const csrf = extractCsrf(await ordersRes.text())

    const cancelRes = await fetch(`${getServerUrl()}/seller/orders/${processingOrder.id}/cancel`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': jar.header(),
      },
      body: new URLSearchParams({ _csrf: csrf, reason: 'Stok rusak' }).toString(),
    })
    assert.equal(cancelRes.status, 200)

    await processingOrder.refresh()
    await productA.refresh()
    assert.equal(processingOrder.status, 'cancelled')
    assert.equal(processingOrder.cancelReason, 'Stok rusak')
    assert.equal(productA.stock, 8)

    const forbiddenCancelRes = await fetch(
      `${getServerUrl()}/seller/orders/${shippedOrder.id}/cancel`,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'accept': 'application/json',
          'cookie': jar.header(),
        },
        body: new URLSearchParams({ _csrf: csrf, reason: 'Telat' }).toString(),
      }
    )
    assert.equal(forbiddenCancelRes.status, 409)
    await productA.refresh()
    assert.equal(productA.stock, 8)
  })

  test('enforces RBAC, anti-IDOR 403 across sellers, and wires real orders to /seller/dashboard', async ({
    assert,
  }) => {
    const { storeA, productA, storeB, productB, buyer } = await seedFixture()

    await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 2,
      status: 'processing',
      orderCode: 'ORD-20261228-DSH01',
    })
    await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 1,
      status: 'completed',
      orderCode: 'ORD-20261228-DSH02',
      completedAt: DateTime.now().minus({ days: 2 }),
    })
    // Completed 45 days ago -> must be excluded from 30d sales metric
    await createOrder({
      buyerId: buyer.id,
      storeId: storeA.id,
      product: productA,
      quantity: 5,
      status: 'completed',
      orderCode: 'ORD-20261228-OLD01',
      completedAt: DateTime.now().minus({ days: 45 }),
    })
    const otherStoreOrder = await createOrder({
      buyerId: buyer.id,
      storeId: storeB.id,
      product: productB,
      status: 'processing',
      orderCode: 'ORD-20261228-IDOR1',
    })

    // Guest redirected to /login
    const guestRes = await getWithJar(new CookieJar(), '/seller/orders')
    assert.equal(guestRes.status, 302)
    assert.equal(guestRes.headers.get('location'), '/login')

    // Buyer blocked with 403
    const buyerJar = await loginAs('rina-sord@example.com', 'password123')
    const buyerRes = await getWithJar(buyerJar, '/seller/orders', { accept: 'application/json' })
    assert.equal(buyerRes.status, 403)

    // Seller A blocked from shipping/cancelling Seller B order (anti-IDOR 403)
    const sellerAJar = await loginAs('hendra-sord@example.com', 'password123')
    const sellerAOrdersRes = await getWithJar(sellerAJar, '/seller/orders')
    const sellerACsrf = extractCsrf(await sellerAOrdersRes.text())

    const idorShipRes = await fetch(`${getServerUrl()}/seller/orders/${otherStoreOrder.id}/ship`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'application/json',
        'cookie': sellerAJar.header(),
      },
      body: new URLSearchParams({ _csrf: sellerACsrf, tracking_number: 'JNE-HACK999' }).toString(),
    })
    assert.equal(idorShipRes.status, 403)

    const idorCancelRes = await fetch(
      `${getServerUrl()}/seller/orders/${otherStoreOrder.id}/cancel`,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'accept': 'application/json',
          'cookie': sellerAJar.header(),
        },
        body: new URLSearchParams({ _csrf: sellerACsrf }).toString(),
      }
    )
    assert.equal(idorCancelRes.status, 403)

    // Dashboard reflects real orders (1 processing, 1 completed within 30d = Rp 78.000)
    const dashRes = await getWithJar(sellerAJar, '/seller/dashboard')
    assert.equal(dashRes.status, 200)
    const dashHtml = await dashRes.text()
    assert.include(dashHtml, 'ORD-20261228-DSH01')
    assert.include(dashHtml, 'Rp 78.000')
    assert.include(dashHtml, '1 pesanan selesai')
    assert.notInclude(dashHtml, 'ORD-20261228-IDOR1')
  })
})
