import User from '#models/user'
import { test } from '@japa/runner'
import {
  CookieJar,
  getCsrfFrom,
  getWithJar,
  loginAs,
  resetTestDbAndLimiter,
  sendForm,
} from '#tests/helpers/http'

test.group('Auth registration & RBAC 403 enforcement (T6.2)', (group) => {
  group.each.setup(async () => {
    await resetTestDbAndLimiter()
    return async () => {
      await resetTestDbAndLimiter()
    }
  })

  test('registers buyer and seller with server-enforced roles ignoring payload tampering', async ({
    assert,
  }) => {
    const buyerJar = new CookieJar()
    const buyerCsrf = await getCsrfFrom(buyerJar, '/register/buyer')
    const buyerRes = await sendForm(
      buyerJar,
      'POST',
      '/register/buyer',
      buyerCsrf,
      {
        name: 'Rina Kusuma',
        email: 'rina-t62@example.com',
        password: 'password123',
        password_confirmation: 'password123',
        role: 'seller',
      },
      'text/html',
      '/register/buyer'
    )
    assert.equal(buyerRes.status, 302)

    const buyer = await User.query().where('email', 'rina-t62@example.com').firstOrFail()
    assert.equal(buyer.role, 'buyer')

    const sellerJar = new CookieJar()
    const sellerCsrf = await getCsrfFrom(sellerJar, '/register/seller')
    const sellerRes = await sendForm(
      sellerJar,
      'POST',
      '/register/seller',
      sellerCsrf,
      {
        name: 'Hendra Wijaya',
        store_name: 'Kopi Nusantara T62',
        city: 'Bandung',
        email: 'hendra-t62@example.com',
        password: 'password123',
        role: 'buyer',
      },
      'text/html',
      '/register/seller'
    )
    assert.equal(sellerRes.status, 302)

    const seller = await User.query()
      .where('email', 'hendra-t62@example.com')
      .preload('store')
      .firstOrFail()
    assert.equal(seller.role, 'seller')
    assert.exists(seller.store)
    assert.equal(seller.store.name, 'Kopi Nusantara T62')
  })

  test('blocks buyer from /seller/dashboard and /seller/products with HTTP 403', async ({
    assert,
  }) => {
    await User.create({
      name: 'Buyer RBAC',
      email: 'buyer-rbac-t62@example.com',
      password: 'password123',
      role: 'buyer',
    })

    const jar = await loginAs('buyer-rbac-t62@example.com', 'password123')

    for (const path of ['/seller/dashboard', '/seller/products']) {
      const htmlRes = await getWithJar(jar, path, { accept: 'text/html' })
      assert.equal(htmlRes.status, 403, `HTML ${path}`)

      const jsonRes = await getWithJar(jar, path, { accept: 'application/json' })
      assert.equal(jsonRes.status, 403, `JSON ${path}`)
    }
  })

  test('blocks seller from /cart and /checkout with HTTP 403', async ({ assert }) => {
    const seller = await User.create({
      name: 'Seller RBAC',
      email: 'seller-rbac-t62@example.com',
      password: 'password123',
      role: 'seller',
    })
    await seller.related('store').create({
      name: 'Toko RBAC T62',
      slug: 'toko-rbac-t62',
      city: 'Yogyakarta',
    })

    const jar = await loginAs('seller-rbac-t62@example.com', 'password123')

    for (const path of ['/cart', '/checkout']) {
      const htmlRes = await getWithJar(jar, path, { accept: 'text/html' })
      assert.equal(htmlRes.status, 403, `HTML ${path}`)

      const jsonRes = await getWithJar(jar, path, { accept: 'application/json' })
      assert.equal(jsonRes.status, 403, `JSON ${path}`)
    }
  })
})
