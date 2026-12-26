import User from '#models/user'
import server from '@adonisjs/core/services/server'
import limiter from '@adonisjs/limiter/services/main'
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

function extractCsrfToken(html: string): string {
  const match = html.match(/name=['"]_csrf['"]\s+value=['"]([^'"]+)['"]/)
  if (!match) {
    throw new Error('CSRF hidden input not found in HTML response')
  }
  return match[1]
}

async function loginAs(baseUrl: string, email: string, password: string): Promise<CookieJar> {
  const jar = new CookieJar()
  const pageRes = await fetch(`${baseUrl}/login`, {
    redirect: 'manual',
    headers: { accept: 'text/html' },
  })
  jar.capture(pageRes)
  const csrf = extractCsrfToken(await pageRes.text())

  const res = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'accept': 'text/html',
      'cookie': jar.header(),
      'referer': `${baseUrl}/login`,
    },
    body: new URLSearchParams({ _csrf: csrf, email, password }),
  })
  jar.capture(res)
  return jar
}

test.group('RBAC RoleMiddleware & 403 page (T1.5)', (group) => {
  group.each.setup(async () => {
    await db.from('stores').delete()
    await db.from('users').delete()
    await limiter.clear(['memory'])

    return async () => {
      await limiter.clear(['memory'])
      await db.from('stores').delete()
      await db.from('users').delete()
    }
  })

  test('redirects guest users accessing /seller/dashboard or /cart to /login', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()

    const sellerRes = await fetch(`${baseUrl}/seller/dashboard`, {
      redirect: 'manual',
      headers: { accept: 'text/html' },
    })
    assert.equal(sellerRes.status, 302)
    assert.equal(sellerRes.headers.get('location'), '/login')

    const cartRes = await fetch(`${baseUrl}/cart`, {
      redirect: 'manual',
      headers: { accept: 'text/html' },
    })
    assert.equal(cartRes.status, 302)
    assert.equal(cartRes.headers.get('location'), '/login')
  })

  test('returns HTTP 403 HTML & JSON when buyer accesses /seller/dashboard', async ({ assert }) => {
    const baseUrl = getServerUrl()
    await User.create({
      name: 'Rina Kusuma',
      email: 'rina@example.id',
      password: 'password123',
      role: 'buyer',
    })
    const jar = await loginAs(baseUrl, 'rina@example.id', 'password123')

    const htmlRes = await fetch(`${baseUrl}/seller/dashboard`, {
      redirect: 'manual',
      headers: { accept: 'text/html', cookie: jar.header() },
    })
    const html = await htmlRes.text()
    assert.equal(htmlRes.status, 403)
    assert.include(html, 'HTTP 403 · AKSES DITOLAK')
    assert.include(html, 'Halaman ini khusus untuk akun Penjual')
    assert.include(html, 'rina@example.id')
    assert.include(html, '/seller/dashboard')
    assert.include(html, 'Kembali ke Katalog Produk')
    assert.include(html, 'Keluar &amp; Masuk Akun Penjual')

    const jsonRes = await fetch(`${baseUrl}/seller/dashboard`, {
      redirect: 'manual',
      headers: { accept: 'application/json', cookie: jar.header() },
    })
    assert.equal(jsonRes.status, 403)
    assert.deepEqual(await jsonRes.json(), {
      error: {
        code: 'E_FORBIDDEN_ROLE',
        message: 'Halaman ini khusus untuk akun Penjual',
      },
    })
  })

  test('returns HTTP 403 HTML & JSON when seller accesses /cart', async ({ assert }) => {
    const baseUrl = getServerUrl()
    const seller = await User.create({
      name: 'Hendra Wijaya',
      email: 'hendra@example.id',
      password: 'password123',
      role: 'seller',
    })
    await seller.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Yogyakarta',
    })
    const jar = await loginAs(baseUrl, 'hendra@example.id', 'password123')

    const htmlRes = await fetch(`${baseUrl}/cart`, {
      redirect: 'manual',
      headers: { accept: 'text/html', cookie: jar.header() },
    })
    const html = await htmlRes.text()
    assert.equal(htmlRes.status, 403)
    assert.include(html, 'HTTP 403 · AKSES DITOLAK')
    assert.include(html, 'Halaman ini khusus untuk akun Pembeli')
    assert.include(html, 'hendra@example.id')
    assert.include(html, '/cart')
    assert.include(html, 'Kopi Kebun Gayo')
    assert.include(html, 'Kembali ke Dashboard Toko')
    assert.include(html, 'Keluar &amp; Masuk Akun Pembeli')

    const jsonRes = await fetch(`${baseUrl}/cart`, {
      redirect: 'manual',
      headers: { accept: 'application/json', cookie: jar.header() },
    })
    assert.equal(jsonRes.status, 403)
    assert.deepEqual(await jsonRes.json(), {
      error: {
        code: 'E_FORBIDDEN_ROLE',
        message: 'Halaman ini khusus untuk akun Pembeli',
      },
    })
  })

  test('allows buyer on /cart and seller on /seller/dashboard', async ({ assert }) => {
    const baseUrl = getServerUrl()
    await User.create({
      name: 'Buyer Ok',
      email: 'buyer-ok@example.id',
      password: 'password123',
      role: 'buyer',
    })
    const seller = await User.create({
      name: 'Seller Ok',
      email: 'seller-ok@example.id',
      password: 'password123',
      role: 'seller',
    })
    await seller.related('store').create({
      name: 'Toko Aman',
      slug: 'toko-aman',
      city: 'Bandung',
    })

    const buyerJar = await loginAs(baseUrl, 'buyer-ok@example.id', 'password123')
    const cartRes = await fetch(`${baseUrl}/cart`, {
      redirect: 'manual',
      headers: { accept: 'text/html', cookie: buyerJar.header() },
    })
    assert.equal(cartRes.status, 200)
    assert.include(await cartRes.text(), 'Keranjang Belanja')

    const sellerJar = await loginAs(baseUrl, 'seller-ok@example.id', 'password123')
    const dashRes = await fetch(`${baseUrl}/seller/dashboard`, {
      redirect: 'manual',
      headers: { accept: 'text/html', cookie: sellerJar.header() },
    })
    assert.equal(dashRes.status, 200)
    assert.include(await dashRes.text(), 'Toko Aman')
  })
})
