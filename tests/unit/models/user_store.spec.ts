import Store from '#models/store'
import User from '#models/user'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

test.group('User and Store schema & models (T1.3)', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
    return () => db.rollbackGlobalTransaction()
  })

  test('hashes password with scrypt, verifies credentials, hides password on serialize, and computes initials', async ({
    assert,
  }) => {
    const user = await User.create({
      name: 'Rina Kusuma',
      email: 'rina@example.com',
      password: 'password123',
      role: 'buyer',
    })

    assert.equal(user.role, 'buyer')
    assert.isTrue(user.password.startsWith('$scrypt$'))
    assert.equal(user.initials, 'RK')

    const verified = await User.verifyCredentials('rina@example.com', 'password123')
    assert.equal(verified.id, user.id)

    const serialized = user.serialize()
    assert.notProperty(serialized, 'password')
  })

  test('rejects invalid user role via CHECK constraint', async ({ assert }) => {
    await assert.rejects(async () => {
      await db.table('users').insert({
        name: 'Invalid Admin',
        email: 'admin@example.com',
        password: 'dummy-password-hash',
        role: 'admin',
      })
    })
  })

  test('enforces unique email on users table', async ({ assert }) => {
    await User.create({
      name: 'Budi Santoso',
      email: 'budi@example.com',
      password: 'password123',
      role: 'buyer',
    })

    await assert.rejects(async () => {
      await User.create({
        name: 'Budi Lain',
        email: 'budi@example.com',
        password: 'password123',
        role: 'seller',
      })
    })
  })

  test('resolves 1:1 User hasOne Store and Store belongsTo User via ownerId', async ({
    assert,
  }) => {
    const seller = await User.create({
      name: 'Andi Wijaya',
      email: 'andi@example.com',
      password: 'password123',
      role: 'seller',
    })

    const createdStore = await seller.related('store').create({
      name: 'Kopi Kebun Gayo',
      slug: 'kopi-kebun-gayo',
      city: 'Takengon',
      description: 'Biji kopi Arabika Gayo pilihan langsung dari petani.',
      logoPath: null,
    })

    await seller.load('store')
    assert.isNotNull(seller.store)
    assert.equal(seller.store.id, createdStore.id)
    assert.equal(seller.store.ownerId, seller.id)
    assert.equal(seller.store.slug, 'kopi-kebun-gayo')

    const fetchedStore = await Store.query()
      .where('id', String(createdStore.id))
      .preload('owner')
      .firstOrFail()

    assert.equal(fetchedStore.owner.id, seller.id)
    assert.equal(fetchedStore.owner.email, 'andi@example.com')
  })

  test('enforces unique owner_id and unique slug on stores table', async ({ assert }) => {
    const sellerA = await User.create({
      name: 'Seller A',
      email: 'seller-a@example.com',
      password: 'password123',
      role: 'seller',
    })
    const sellerB = await User.create({
      name: 'Seller B',
      email: 'seller-b@example.com',
      password: 'password123',
      role: 'seller',
    })

    await sellerA.related('store').create({
      name: 'Toko Pertama',
      slug: 'toko-pertama',
      city: 'Bandung',
    })

    // 1 seller cannot own more than 1 store (owner_id UNIQUE)
    await assert.rejects(async () => {
      await Store.create({
        ownerId: sellerA.id,
        name: 'Toko Kedua Milik A',
        slug: 'toko-kedua-a',
        city: 'Bandung',
      })
    })

    // 2 stores cannot share the same slug (slug UNIQUE)
    await assert.rejects(async () => {
      await Store.create({
        ownerId: sellerB.id,
        name: 'Toko Duplikat Slug',
        slug: 'toko-pertama',
        city: 'Jakarta',
      })
    })
  })
})
