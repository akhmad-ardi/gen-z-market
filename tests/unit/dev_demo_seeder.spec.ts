import DevDemoSeeder, { seedDemoData } from '#database/seeders/dev_demo_seeder'
import Category from '#models/category'
import Order from '#models/order'
import Product from '#models/product'
import Store from '#models/store'
import User from '#models/user'
import { resetTestDbAndLimiter } from '#tests/helpers/http'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

test.group('DevDemoSeeder safety & idempotency', (group) => {
  group.each.setup(async () => {
    await resetTestDbAndLimiter()
    return async () => {
      await resetTestDbAndLimiter()
    }
  })

  test('restricts execution strictly to development environment', async ({ assert }) => {
    assert.deepEqual(DevDemoSeeder.environment, ['development'])

    await new DevDemoSeeder(db.connection()).run()

    assert.lengthOf(await User.all(), 0)
    assert.lengthOf(await Store.all(), 0)
    assert.lengthOf(await Product.all(), 0)
    assert.lengthOf(await Order.all(), 0)
  })

  test('seedDemoData is idempotent across repeated runs with expected demo counts', async ({
    assert,
  }) => {
    const client = db.connection()

    await seedDemoData(client)
    await seedDemoData(client)

    assert.lengthOf(await Category.all(), 6)
    assert.lengthOf(await User.all(), 5)
    assert.lengthOf(await Store.all(), 3)
    assert.lengthOf(await Product.all(), 14)
    assert.lengthOf(await Order.all(), 6)
  })
})
