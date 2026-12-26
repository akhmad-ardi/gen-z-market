import Store from '#models/store'
import User from '#models/user'
import server from '@adonisjs/core/services/server'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

function getServerUrl(): string {
  const address = server.getNodeServer()?.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test HTTP server is not listening on a TCP port')
  }
  const host =
    address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.address
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
}

class CookieJar {
  #cookies = new Map<string, string>()

  capture(response: Response) {
    const setCookies = response.headers.getSetCookie()
    for (const raw of setCookies) {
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

function extractCsrfToken(html: string): string {
  const match = html.match(/name=['"]_csrf['"]\s+value=['"]([^'"]+)['"]/)
  if (!match) {
    throw new Error('CSRF hidden input not found in HTML response')
  }
  return match[1]
}

async function getWithJar(baseUrl: string, path: string, jar: CookieJar) {
  const response = await fetch(`${baseUrl}${path}`, {
    redirect: 'manual',
    headers: {
      accept: 'text/html',
      ...(jar.header() ? { cookie: jar.header() } : {}),
    },
  })
  jar.capture(response)
  return response
}

async function postFormWithCsrf(
  baseUrl: string,
  formPath: string,
  postPath: string,
  payload: Record<string, string>,
  jar: CookieJar
) {
  const pageRes = await getWithJar(baseUrl, formPath, jar)
  const html = await pageRes.text()
  const csrf = extractCsrfToken(html)

  const body = new URLSearchParams({ _csrf: csrf, ...payload })
  const res = await fetch(`${baseUrl}${postPath}`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'accept': 'text/html',
      'cookie': jar.header(),
      'referer': `${baseUrl}${formPath}`,
    },
    body,
  })
  jar.capture(res)
  return res
}

test.group('Dual-role authentication (T1.4)', (group) => {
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

  test('renders login, register buyer, and register seller pages with CSRF and no role input', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()
    const jar = new CookieJar()

    const loginRes = await getWithJar(baseUrl, '/login', jar)
    const loginHtml = await loginRes.text()
    assert.equal(loginRes.status, 200)
    assert.include(loginHtml, 'Masuk ke GenZMarket')
    assert.include(loginHtml, 'href="/register/buyer"')
    assert.include(loginHtml, 'href="/register/seller"')
    assert.match(loginHtml, /name=['"]_csrf['"]/)
    assert.notInclude(loginHtml, 'name="role"')

    const buyerRes = await getWithJar(baseUrl, '/register/buyer', jar)
    const buyerHtml = await buyerRes.text()
    assert.equal(buyerRes.status, 200)
    assert.include(buyerHtml, 'Buat Akun Pembeli GenZMarket')
    assert.include(buyerHtml, 'name="password_confirmation"')
    assert.match(buyerHtml, /name=['"]_csrf['"]/)
    assert.notInclude(buyerHtml, 'name="role"')

    const sellerRes = await getWithJar(baseUrl, '/register/seller', jar)
    const sellerHtml = await sellerRes.text()
    assert.equal(sellerRes.status, 200)
    assert.include(sellerHtml, 'Buka Toko di GenZMarket')
    assert.include(sellerHtml, 'name="store_name"')
    assert.include(sellerHtml, 'name="city"')
    assert.match(sellerHtml, /name=['"]_csrf['"]/)
    assert.notInclude(sellerHtml, 'name="role"')
  })

  test('registers buyer with server-hardcoded role, ignores role tampering, authenticates, and redirects to /', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()
    const jar = new CookieJar()

    const res = await postFormWithCsrf(
      baseUrl,
      '/register/buyer',
      '/register/buyer',
      {
        name: 'Rina Kusuma',
        email: '  RINA@Example.ID ',
        password: 'password123',
        password_confirmation: 'password123',
        role: 'seller',
      },
      jar
    )

    assert.equal(res.status, 302)
    assert.equal(res.headers.get('location'), '/')

    const user = await User.findByOrFail('email', 'rina@example.id')
    assert.equal(user.name, 'Rina Kusuma')
    assert.equal(user.role, 'buyer')
    assert.isTrue(user.password.startsWith('$scrypt$'))

    // Guest middleware redirects authenticated buyer to /
    const guestRes = await getWithJar(baseUrl, '/login', jar)
    assert.equal(guestRes.status, 302)
    assert.equal(guestRes.headers.get('location'), '/')
  })

  test('rejects invalid buyer registration inputs (short password, mismatch confirmation, duplicate email)', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()
    await User.create({
      name: 'Existing Buyer',
      email: 'dup@example.id',
      password: 'password123',
      role: 'buyer',
    })

    const jar = new CookieJar()
    const res = await postFormWithCsrf(
      baseUrl,
      '/register/buyer',
      '/register/buyer',
      {
        name: 'Tester',
        email: 'DUP@Example.ID',
        password: 'short',
        password_confirmation: 'different',
      },
      jar
    )

    assert.equal(res.status, 302)
    assert.equal(new URL(res.headers.get('location')!).pathname, '/register/buyer')

    const formRes = await getWithJar(baseUrl, '/register/buyer', jar)
    const formHtml = await formRes.text()
    assert.include(formHtml, 'Email sudah terdaftar.')
    assert.include(formHtml, 'Kata sandi minimal 8 karakter.')

    // Verify password confirmation mismatch separately (VineJS stops rules on password after minLength fails)
    const mismatchJar = new CookieJar()
    const mismatchRes = await postFormWithCsrf(
      baseUrl,
      '/register/buyer',
      '/register/buyer',
      {
        name: 'Tester',
        email: 'fresh@example.id',
        password: 'password123',
        password_confirmation: 'password999',
      },
      mismatchJar
    )
    assert.equal(mismatchRes.status, 302)
    const mismatchForm = await getWithJar(baseUrl, '/register/buyer', mismatchJar)
    assert.include(await mismatchForm.text(), 'Konfirmasi kata sandi tidak cocok.')
  })

  test('registers seller atomically with unique store slug, ignores role tampering, and redirects to /seller/dashboard', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()
    const jarA = new CookieJar()

    const resA = await postFormWithCsrf(
      baseUrl,
      '/register/seller',
      '/register/seller',
      {
        name: 'Hendra Wijaya',
        store_name: 'Kopi Kebun Gayo',
        city: 'Yogyakarta',
        email: 'halo@kopikebungayo.id',
        password: 'password123',
        role: 'buyer',
      },
      jarA
    )

    assert.equal(resA.status, 302)
    assert.equal(resA.headers.get('location'), '/seller/dashboard')

    const sellerA = await User.findByOrFail('email', 'halo@kopikebungayo.id')
    assert.equal(sellerA.role, 'seller')
    await sellerA.load('store')
    assert.isNotNull(sellerA.store)
    assert.equal(sellerA.store.name, 'Kopi Kebun Gayo')
    assert.equal(sellerA.store.slug, 'kopi-kebun-gayo')
    assert.equal(sellerA.store.city, 'Yogyakarta')

    // Authenticated seller can render /seller/dashboard placeholder
    const dashRes = await getWithJar(baseUrl, '/seller/dashboard', jarA)
    const dashHtml = await dashRes.text()
    assert.equal(dashRes.status, 200)
    assert.include(dashHtml, 'Kopi Kebun Gayo')
    assert.include(dashHtml, 'Yogyakarta')

    // Register second store with identical name -> unique slug suffix
    const jarB = new CookieJar()
    const resB = await postFormWithCsrf(
      baseUrl,
      '/register/seller',
      '/register/seller',
      {
        name: 'Sari Dewi',
        store_name: 'Kopi Kebun Gayo',
        city: 'Bandung',
        email: 'sari@kopikebungayo.id',
        password: 'password123',
      },
      jarB
    )
    assert.equal(resB.status, 302)

    const stores = await Store.query().orderBy('id', 'asc')
    assert.lengthOf(stores, 2)
    assert.notEqual(stores[0].slug, stores[1].slug)
    assert.isTrue(stores[1].slug.startsWith('kopi-kebun-gayo-'))
  })

  test('redirects login by role, shows Indonesian error for invalid credentials, and supports logout', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()
    await User.create({
      name: 'Buyer User',
      email: 'buyer@example.id',
      password: 'password123',
      role: 'buyer',
    })
    const seller = await User.create({
      name: 'Seller User',
      email: 'seller@example.id',
      password: 'password123',
      role: 'seller',
    })
    await seller.related('store').create({
      name: 'Keramik Kasongan',
      slug: 'keramik-kasongan',
      city: 'Bantul',
    })

    // Wrong password
    const badJar = new CookieJar()
    const badRes = await postFormWithCsrf(
      baseUrl,
      '/login',
      '/login',
      { email: 'buyer@example.id', password: 'wrongpassword' },
      badJar
    )
    assert.equal(badRes.status, 302)
    const badPage = await getWithJar(baseUrl, '/login', badJar)
    assert.include(await badPage.text(), 'Email atau kata sandi tidak sesuai.')

    // Buyer login -> /
    const buyerJar = new CookieJar()
    const buyerLogin = await postFormWithCsrf(
      baseUrl,
      '/login',
      '/login',
      { email: 'BUYER@example.id', password: 'password123' },
      buyerJar
    )
    assert.equal(buyerLogin.status, 302)
    assert.equal(buyerLogin.headers.get('location'), '/')

    // Seller login -> /seller/dashboard
    const sellerJar = new CookieJar()
    const sellerLogin = await postFormWithCsrf(
      baseUrl,
      '/login',
      '/login',
      { email: 'seller@example.id', password: 'password123' },
      sellerJar
    )
    assert.equal(sellerLogin.status, 302)
    assert.equal(sellerLogin.headers.get('location'), '/seller/dashboard')

    // Logout -> /login and guest access restored
    const dashRes = await getWithJar(baseUrl, '/seller/dashboard', sellerJar)
    const dashHtml = await dashRes.text()
    const logoutCsrf = extractCsrfToken(dashHtml)
    const logoutRes = await fetch(`${baseUrl}/logout`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'text/html',
        'cookie': sellerJar.header(),
      },
      body: new URLSearchParams({ _csrf: logoutCsrf }),
    })
    sellerJar.capture(logoutRes)
    assert.equal(logoutRes.status, 302)
    assert.equal(logoutRes.headers.get('location'), '/login')

    const afterLogout = await getWithJar(baseUrl, '/login', sellerJar)
    assert.equal(afterLogout.status, 200)
  })

  test('returns 429 Too Many Requests after more than 10 failed login attempts in 1 minute', async ({
    assert,
  }) => {
    const baseUrl = getServerUrl()
    const jar = new CookieJar()
    const pageRes = await getWithJar(baseUrl, '/login', jar)
    const csrf = extractCsrfToken(await pageRes.text())

    for (let attempt = 1; attempt <= 10; attempt++) {
      const res = await fetch(`${baseUrl}/login`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'accept': 'text/html',
          'cookie': jar.header(),
          'referer': `${baseUrl}/login`,
        },
        body: new URLSearchParams({
          _csrf: csrf,
          email: 'brute@example.id',
          password: 'wrongpassword',
        }),
      })
      jar.capture(res)
      assert.equal(res.status, 302, `attempt ${attempt} should not be rate limited`)
    }

    const eleventh = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'accept': 'text/html',
        'cookie': jar.header(),
        'referer': `${baseUrl}/login`,
      },
      body: new URLSearchParams({
        _csrf: csrf,
        email: 'brute@example.id',
        password: 'wrongpassword',
      }),
    })
    assert.equal(eleventh.status, 429)
    assert.isNotNull(eleventh.headers.get('retry-after'))
    assert.include(await eleventh.text(), 'Terlalu banyak percobaan')
  })
})
