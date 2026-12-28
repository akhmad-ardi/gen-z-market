import { policies } from '#generated/policies'
import Order from '#models/order'
import User from '#models/user'
import { Bouncer, errors as bouncerErrors } from '@adonisjs/bouncer'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import { randomUUID } from 'node:crypto'

test.group('OrderPolicy anti-IDOR (T5.1)', (group) => {
  group.each.setup(async () => {
    await db.beginGlobalTransaction()
    return () => db.rollbackGlobalTransaction()
  })

  async function seedOrderActors() {
    const buyerA = await User.create({
      name: 'Buyer A',
      email: 'buyer-a-order-policy@example.com',
      password: 'password123',
      role: 'buyer',
    })
    const buyerB = await User.create({
      name: 'Buyer B',
      email: 'buyer-b-order-policy@example.com',
      password: 'password123',
      role: 'buyer',
    })
    const sellerA = await User.create({
      name: 'Seller A',
      email: 'seller-a-order-policy@example.com',
      password: 'password123',
      role: 'seller',
    })
    const storeA = await sellerA.related('store').create({
      name: 'Toko Order A',
      slug: 'toko-order-a-policy',
      city: 'Bandung',
    })
    const sellerB = await User.create({
      name: 'Seller B',
      email: 'seller-b-order-policy@example.com',
      password: 'password123',
      role: 'seller',
    })
    await sellerB.related('store').create({
      name: 'Toko Order B',
      slug: 'toko-order-b-policy',
      city: 'Jakarta',
    })
    const storelessSeller = await User.create({
      name: 'Seller Tanpa Toko',
      email: 'seller-no-store-order-policy@example.com',
      password: 'password123',
      role: 'seller',
    })

    const orderA = await Order.create({
      orderCode: 'ORD-20261228-POL001',
      checkoutGroupId: randomUUID(),
      idempotencyKey: randomUUID(),
      buyerId: buyerA.id,
      storeId: storeA.id,
      status: 'processing',
      totalAmount: 100000,
      recipientName: 'Buyer A',
      recipientPhone: '081234567890',
      shippingAddress: 'Jl. Dago No. 1',
      shippingCity: 'Bandung',
      shippingPostalCode: '40135',
      paymentExpiresAt: DateTime.now().plus({ hours: 24 }),
    })

    return { buyerA, buyerB, sellerA, sellerB, storelessSeller, orderA }
  }

  test('allows owning buyer and denies other buyer and seller on buyer actions', async ({
    assert,
  }) => {
    const { buyerA, buyerB, sellerA, orderA } = await seedOrderActors()

    const ownerBouncer = new Bouncer(() => buyerA, undefined, policies)
    assert.isTrue(await ownerBouncer.with('OrderPolicy').allows('viewAsBuyer', orderA))
    assert.isTrue(await ownerBouncer.with('OrderPolicy').allows('pay', orderA))
    assert.isTrue(await ownerBouncer.with('OrderPolicy').allows('confirmReceived', orderA))

    const otherBuyerBouncer = new Bouncer(() => buyerB, undefined, policies)
    for (const action of ['viewAsBuyer', 'pay', 'confirmReceived'] as const) {
      assert.isTrue(await otherBuyerBouncer.with('OrderPolicy').denies(action, orderA))
      let caught: unknown
      try {
        await otherBuyerBouncer.with('OrderPolicy').authorize(action, orderA)
      } catch (err) {
        caught = err
      }
      assert.instanceOf(caught, bouncerErrors.E_AUTHORIZATION_FAILURE)
      assert.equal((caught as { status?: number }).status, 403)
    }

    const sellerBouncer = new Bouncer(() => sellerA, undefined, policies)
    assert.isTrue(await sellerBouncer.with('OrderPolicy').denies('viewAsBuyer', orderA))
    assert.isTrue(await sellerBouncer.with('OrderPolicy').denies('pay', orderA))
    assert.isTrue(await sellerBouncer.with('OrderPolicy').denies('confirmReceived', orderA))
  })

  test('allows owning seller (lazy and preloaded store) and denies other seller, storeless seller, and buyer on seller actions', async ({
    assert,
  }) => {
    const { buyerA, sellerA, sellerB, storelessSeller, orderA } = await seedOrderActors()

    const lazyBouncer = new Bouncer(() => sellerA, undefined, policies)
    assert.isTrue(await lazyBouncer.with('OrderPolicy').allows('viewAsSeller', orderA))
    assert.isTrue(await lazyBouncer.with('OrderPolicy').allows('ship', orderA))
    assert.isTrue(await lazyBouncer.with('OrderPolicy').allows('cancelAsSeller', orderA))

    await sellerA.load('store')
    const preloadedBouncer = new Bouncer(() => sellerA, undefined, policies)
    assert.isTrue(await preloadedBouncer.with('OrderPolicy').allows('viewAsSeller', orderA))
    assert.isTrue(await preloadedBouncer.with('OrderPolicy').allows('ship', orderA))
    assert.isTrue(await preloadedBouncer.with('OrderPolicy').allows('cancelAsSeller', orderA))

    const otherSellerBouncer = new Bouncer(() => sellerB, undefined, policies)
    for (const action of ['viewAsSeller', 'ship', 'cancelAsSeller'] as const) {
      assert.isTrue(await otherSellerBouncer.with('OrderPolicy').denies(action, orderA))
      let caught: unknown
      try {
        await otherSellerBouncer.with('OrderPolicy').authorize(action, orderA)
      } catch (err) {
        caught = err
      }
      assert.instanceOf(caught, bouncerErrors.E_AUTHORIZATION_FAILURE)
      assert.equal((caught as { status?: number }).status, 403)
    }

    const storelessBouncer = new Bouncer(() => storelessSeller, undefined, policies)
    assert.isTrue(await storelessBouncer.with('OrderPolicy').denies('ship', orderA))

    const buyerBouncer = new Bouncer(() => buyerA, undefined, policies)
    assert.isTrue(await buyerBouncer.with('OrderPolicy').denies('viewAsSeller', orderA))
    assert.isTrue(await buyerBouncer.with('OrderPolicy').denies('ship', orderA))
    assert.isTrue(await buyerBouncer.with('OrderPolicy').denies('cancelAsSeller', orderA))
  })
})
