import CategorySeeder from '#database/seeders/category_seeder'
import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Category from '#models/category'
import Order, { type OrderStatus } from '#models/order'
import OrderItem from '#models/order_item'
import Product from '#models/product'
import Store from '#models/store'
import User from '#models/user'
import app from '@adonisjs/core/services/app'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { DateTime } from 'luxon'

const DEMO_PASSWORD = 'password123'

interface DemoProductInput {
  storeSlug: string
  categorySlug: string
  name: string
  slug: string
  description: string
  price: number
  stock: number
  status: 'active' | 'inactive'
}

interface DemoOrderInput {
  orderCode: string
  checkoutGroupId: string
  idempotencyKey: string
  buyerEmail: string
  storeSlug: string
  status: OrderStatus
  paymentExpiresAt: DateTime
  paidAt?: DateTime | null
  shippedAt?: DateTime | null
  completedAt?: DateTime | null
  trackingNumber?: string | null
  cancelReason?: string | null
  items: Array<{ productSlug: string; quantity: number }>
}

const DEMO_PRODUCTS: DemoProductInput[] = [
  // Kopi Kebun Gayo (hendra@seller.local)
  {
    storeSlug: 'kopi-kebun-gayo',
    categorySlug: 'kopi-kuliner',
    name: 'Arabika Gayo Specialty 250g',
    slug: 'arabika-gayo-250g',
    description: 'Biji kopi Arabika Gayo sangrai medium dengan aroma cokelat dan karamel ringan.',
    price: 75000,
    stock: 18,
    status: 'active',
  },
  {
    storeSlug: 'kopi-kebun-gayo',
    categorySlug: 'kopi-kuliner',
    name: 'Robusta Aceh Fine Roast 500g',
    slug: 'robusta-aceh-500g',
    description: 'Robusta pilihan dari dataran tinggi Aceh, cocok untuk kopi susu rumahan.',
    price: 62000,
    stock: 3,
    status: 'active',
  },
  {
    storeSlug: 'kopi-kebun-gayo',
    categorySlug: 'kopi-kuliner',
    name: 'Madu Hutan Sumbawa 350ml',
    slug: 'madu-hutan-sumbawa',
    description: 'Madu murni tanpa campuran langsung dari panen hutan liar Sumbawa.',
    price: 95000,
    stock: 12,
    status: 'active',
  },
  {
    storeSlug: 'kopi-kebun-gayo',
    categorySlug: 'fashion-linen',
    name: 'Kemeja Linen Sand Unisex',
    slug: 'kemeja-linen-sand',
    description: 'Kemeja linen katun bernapas dengan potongan santai untuk aktivitas harian.',
    price: 189000,
    stock: 4,
    status: 'active',
  },
  {
    storeSlug: 'kopi-kebun-gayo',
    categorySlug: 'elektronik-ringan',
    name: 'Lampu Meja LED Warm USB',
    slug: 'lampu-meja-led-usb',
    description: 'Lampu belajar minimalis dengan 3 tingkat kecerahan dan kabel USB-C.',
    price: 145000,
    stock: 15,
    status: 'active',
  },
  // Kulit Garut Jaya (dina@seller.local)
  {
    storeSlug: 'kulit-garut-jaya',
    categorySlug: 'tas-kulit',
    name: 'Tas Kulit Pull-Up Mini',
    slug: 'tas-kulit-pull-up-mini',
    description: 'Tas selempang kulit sapi asli Garut dengan jahitan tangan rapi.',
    price: 320000,
    stock: 9,
    status: 'active',
  },
  {
    storeSlug: 'kulit-garut-jaya',
    categorySlug: 'tas-kulit',
    name: 'Dompet Kulit Lipat Klasik',
    slug: 'dompet-kulit-lipat-klasik',
    description: 'Dompet tipis kulit nabati dengan 6 slot kartu dan kompartemen uang kertas.',
    price: 135000,
    stock: 20,
    status: 'active',
  },
  {
    storeSlug: 'kulit-garut-jaya',
    categorySlug: 'tas-kulit',
    name: 'Ikat Pinggang Kulit Hitam',
    slug: 'ikat-pinggang-kulit-hitam',
    description: 'Sabuk kulit sapi satu lapis lebar 3,5 cm dengan gesper baja brushed.',
    price: 110000,
    stock: 2,
    status: 'active',
  },
  {
    storeSlug: 'kulit-garut-jaya',
    categorySlug: 'fashion-linen',
    name: 'Tote Bag Linen Natural',
    slug: 'tote-bag-linen-natural',
    description: 'Tas kanvas linen tebal muat laptop 14 inci dengan saku dalam berresleting.',
    price: 98000,
    stock: 14,
    status: 'active',
  },
  {
    storeSlug: 'kulit-garut-jaya',
    categorySlug: 'elektronik-ringan',
    name: 'Kabel Charger Braided USB-C 2m',
    slug: 'charger-kabel-braided-2m',
    description: 'Kabel fast-charging tahan tekuk berbalut nilon sepanjang 2 meter.',
    price: 55000,
    stock: 25,
    status: 'active',
  },
  // Keramik Kasongan Studio (sari@seller.local)
  {
    storeSlug: 'keramik-kasongan-studio',
    categorySlug: 'kerajinan-keramik',
    name: 'Cangkir Keramik Glasir Sage',
    slug: 'cangkir-keramik-glasir-sage',
    description: 'Cangkir keramik bakar tinggi warna sage matte kapasitas 240 ml. Stok terbatas.',
    price: 68000,
    stock: 1,
    status: 'active',
  },
  {
    storeSlug: 'keramik-kasongan-studio',
    categorySlug: 'kebutuhan-rumah',
    name: 'Vas Bunga Terakota Minimalis',
    slug: 'vas-bunga-terakota-minimalis',
    description: 'Vas tanah liat Kasongan bertekstur pasir natural untuk bunga kering.',
    price: 125000,
    stock: 10,
    status: 'active',
  },
  {
    storeSlug: 'keramik-kasongan-studio',
    categorySlug: 'kerajinan-keramik',
    name: 'Set Teko dan Dua Cangkir Keramik Tradisional Yogyakarta Edisi Khusus Buatan Tangan Pengrajin Lokal',
    slug: 'set-teko-keramik-yogyakarta-edisi-panjang',
    description:
      'Produk uji tampilan teks panjang (line-clamp-2 & truncate) pada katalog dan tabel.',
    price: 240000,
    stock: 7,
    status: 'active',
  },
  {
    storeSlug: 'keramik-kasongan-studio',
    categorySlug: 'kerajinan-keramik',
    name: 'Piring Keramik Arsip Nonaktif',
    slug: 'piring-keramik-arsip-nonaktif',
    description: 'Produk nonaktif untuk memverifikasi penyaringan katalog publik.',
    price: 85000,
    stock: 5,
    status: 'inactive',
  },
]

/**
 * Seeds deterministic, idempotent development fixtures covering all dual-role flows and edge cases.
 */
export async function seedDemoData(client: BaseSeeder['client']): Promise<void> {
  await new CategorySeeder(client).run()

  const categories = await Category.all({ client })
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c]))

  const buyerRina = await User.firstOrCreate(
    { email: 'rina@buyer.local' },
    {
      name: 'Rina Kusuma',
      email: 'rina@buyer.local',
      password: DEMO_PASSWORD,
      role: 'buyer',
    },
    { client }
  )
  const buyerBudi = await User.firstOrCreate(
    { email: 'budi@buyer.local' },
    {
      name: 'Budi Santoso',
      email: 'budi@buyer.local',
      password: DEMO_PASSWORD,
      role: 'buyer',
    },
    { client }
  )

  const sellerDefs = [
    {
      name: 'Hendra Wijaya',
      email: 'hendra@seller.local',
      storeName: 'Kopi Kebun Gayo',
      storeSlug: 'kopi-kebun-gayo',
      city: 'Takengon',
      description: 'Roastery lokal dari Aceh Tengah dengan sangrai segar tiap pekan.',
    },
    {
      name: 'Dina Putri',
      email: 'dina@seller.local',
      storeName: 'Kulit Garut Jaya',
      storeSlug: 'kulit-garut-jaya',
      city: 'Garut',
      description: 'Pengrajin tas, dompet, dan sabuk kulit sapi asli Garut.',
    },
    {
      name: 'Sari Wulandari',
      email: 'sari@seller.local',
      storeName: 'Keramik Kasongan Studio',
      storeSlug: 'keramik-kasongan-studio',
      city: 'Bantul',
      description: 'Studio gerabah dan keramik glasir buatan tangan dari Kasongan.',
    },
  ]

  const storeBySlug = new Map<string, Store>()
  for (const def of sellerDefs) {
    const seller = await User.firstOrCreate(
      { email: def.email },
      {
        name: def.name,
        email: def.email,
        password: DEMO_PASSWORD,
        role: 'seller',
      },
      { client }
    )
    const store = await Store.firstOrCreate(
      { slug: def.storeSlug },
      {
        ownerId: seller.id,
        name: def.storeName,
        slug: def.storeSlug,
        city: def.city,
        description: def.description,
      },
      { client }
    )
    storeBySlug.set(def.storeSlug, store)
  }

  const productBySlug = new Map<string, Product>()
  for (const def of DEMO_PRODUCTS) {
    const store = storeBySlug.get(def.storeSlug)!
    const category = categoryBySlug.get(def.categorySlug)!
    const product = await Product.firstOrCreate(
      { slug: def.slug },
      {
        storeId: store.id,
        categoryId: category.id,
        name: def.name,
        slug: def.slug,
        description: def.description,
        price: def.price,
        stock: def.stock,
        status: def.status,
      },
      { client }
    )
    productBySlug.set(def.slug, product)
  }

  // Pre-filled multi-store cart for Rina (ready to test /cart -> split-order /checkout)
  const rinaCart = await Cart.firstOrCreate(
    { buyerId: buyerRina.id },
    { buyerId: buyerRina.id },
    { client }
  )
  const rinaCartItems = [
    { slug: 'arabika-gayo-250g', quantity: 2 },
    { slug: 'lampu-meja-led-usb', quantity: 1 },
    { slug: 'tas-kulit-pull-up-mini', quantity: 1 },
  ]
  for (const item of rinaCartItems) {
    const product = productBySlug.get(item.slug)!
    await CartItem.firstOrCreate(
      { cartId: rinaCart.id, productId: product.id },
      { cartId: rinaCart.id, productId: product.id, quantity: item.quantity },
      { client }
    )
  }

  // Pre-filled cart with last-unit stock=1 item for Budi
  const budiCart = await Cart.firstOrCreate(
    { buyerId: buyerBudi.id },
    { buyerId: buyerBudi.id },
    { client }
  )
  const lastStockProduct = productBySlug.get('cangkir-keramik-glasir-sage')!
  await CartItem.firstOrCreate(
    { cartId: budiCart.id, productId: lastStockProduct.id },
    { cartId: budiCart.id, productId: lastStockProduct.id, quantity: 1 },
    { client }
  )

  const now = DateTime.now()
  const buyerByEmail = new Map([
    [buyerRina.email, buyerRina],
    [buyerBudi.email, buyerBudi],
  ])

  const demoOrders: DemoOrderInput[] = [
    {
      orderCode: 'ORD-DEMO-PENDING1',
      checkoutGroupId: '00000000-0000-4000-8000-000000000001',
      idempotencyKey: 'demo-order-pending-1',
      buyerEmail: 'rina@buyer.local',
      storeSlug: 'kopi-kebun-gayo',
      status: 'pending_payment',
      paymentExpiresAt: now.plus({ hours: 20 }),
      items: [{ productSlug: 'arabika-gayo-250g', quantity: 1 }],
    },
    {
      orderCode: 'ORD-DEMO-EXPIRED1',
      checkoutGroupId: '00000000-0000-4000-8000-000000000002',
      idempotencyKey: 'demo-order-expired-1',
      buyerEmail: 'rina@buyer.local',
      storeSlug: 'kulit-garut-jaya',
      status: 'pending_payment',
      paymentExpiresAt: now.minus({ hours: 2 }),
      items: [{ productSlug: 'dompet-kulit-lipat-klasik', quantity: 1 }],
    },
    {
      orderCode: 'ORD-DEMO-PROCESS1',
      checkoutGroupId: '00000000-0000-4000-8000-000000000003',
      idempotencyKey: 'demo-order-process-1',
      buyerEmail: 'rina@buyer.local',
      storeSlug: 'kopi-kebun-gayo',
      status: 'processing',
      paymentExpiresAt: now.plus({ hours: 21 }),
      paidAt: now.minus({ hours: 3 }),
      items: [
        { productSlug: 'madu-hutan-sumbawa', quantity: 1 },
        { productSlug: 'robusta-aceh-500g', quantity: 2 },
      ],
    },
    {
      orderCode: 'ORD-DEMO-SHIPPED1',
      checkoutGroupId: '00000000-0000-4000-8000-000000000004',
      idempotencyKey: 'demo-order-shipped-1',
      buyerEmail: 'rina@buyer.local',
      storeSlug: 'kopi-kebun-gayo',
      status: 'shipped',
      paymentExpiresAt: now.minus({ hours: 20 }),
      paidAt: now.minus({ days: 2 }),
      shippedAt: now.minus({ days: 1 }),
      trackingNumber: 'JNE-BDG8829103',
      items: [{ productSlug: 'kemeja-linen-sand', quantity: 1 }],
    },
    {
      orderCode: 'ORD-DEMO-DONE0001',
      checkoutGroupId: '00000000-0000-4000-8000-000000000005',
      idempotencyKey: 'demo-order-done-1',
      buyerEmail: 'rina@buyer.local',
      storeSlug: 'kopi-kebun-gayo',
      status: 'completed',
      paymentExpiresAt: now.minus({ days: 3 }),
      paidAt: now.minus({ days: 4 }),
      shippedAt: now.minus({ days: 3 }),
      completedAt: now.minus({ days: 2 }),
      trackingNumber: 'SICEPAT-9912041',
      items: [{ productSlug: 'lampu-meja-led-usb', quantity: 2 }],
    },
    {
      orderCode: 'ORD-DEMO-CANCEL01',
      checkoutGroupId: '00000000-0000-4000-8000-000000000006',
      idempotencyKey: 'demo-order-cancel-1',
      buyerEmail: 'rina@buyer.local',
      storeSlug: 'kopi-kebun-gayo',
      status: 'cancelled',
      paymentExpiresAt: now.minus({ days: 1 }),
      cancelReason: 'cancelled_by_seller',
      items: [{ productSlug: 'arabika-gayo-250g', quantity: 1 }],
    },
  ]

  for (const def of demoOrders) {
    const existing = await Order.query({ client }).where('order_code', def.orderCode).first()
    if (existing) {
      continue
    }

    const buyer = buyerByEmail.get(def.buyerEmail)!
    const store = storeBySlug.get(def.storeSlug)!
    const lines = def.items.map((item) => {
      const product = productBySlug.get(item.productSlug)!
      const unitPrice = Number(product.price)
      return {
        productId: product.id,
        productNameSnapshot: product.name,
        unitPriceSnapshot: unitPrice,
        quantity: item.quantity,
        subtotal: unitPrice * item.quantity,
      }
    })
    const totalAmount = lines.reduce((sum, line) => sum + line.subtotal, 0)

    const order = await Order.create(
      {
        orderCode: def.orderCode,
        checkoutGroupId: def.checkoutGroupId,
        idempotencyKey: def.idempotencyKey,
        buyerId: buyer.id,
        storeId: store.id,
        status: def.status,
        totalAmount,
        recipientName: buyer.name,
        recipientPhone: '081234567890',
        shippingAddress: 'Jl. Cisitu Lama No. 42, Kel. Dago, Kec. Coblong',
        shippingCity: 'Kota Bandung',
        shippingPostalCode: '40135',
        trackingNumber: def.trackingNumber ?? null,
        cancelReason: def.cancelReason ?? null,
        paidAt: def.paidAt ?? null,
        shippedAt: def.shippedAt ?? null,
        completedAt: def.completedAt ?? null,
        paymentExpiresAt: def.paymentExpiresAt,
      },
      { client }
    )

    await OrderItem.createMany(
      lines.map((line) => ({
        orderId: order.id,
        ...line,
      })),
      { client }
    )
  }
}

export default class DevDemoSeeder extends BaseSeeder {
  static environment = ['development']

  async run() {
    if (app.nodeEnvironment !== 'development') {
      return
    }

    await seedDemoData(this.client)
  }
}
