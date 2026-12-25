import { test } from '@japa/runner'
import { Edge } from 'edge.js'
import { addCollection, edgeIconify } from 'edge-iconify'
import lucideIcons from '@iconify-json/lucide/icons.json' with { type: 'json' }
import app from '@adonisjs/core/services/app'

function createLayoutEdge() {
  const edge = Edge.create()
  edge.mount(app.viewsPath())
  edge.use(edgeIconify)
  addCollection(lucideIcons)

  edge.registerTag({
    block: false,
    seekable: true,
    tagName: 'vite',
    compile(_parser, buffer) {
      buffer.outputRaw('<!-- vite-assets -->')
    },
  })

  return edge
}

test.group('Dual-role layouts (buyer.edge & seller.edge)', () => {
  test('buyer layout renders TopBar, search, Pesanan Saya, Keranjang pill, guest auth links, and mobile bottom nav', async ({
    assert,
  }) => {
    const edge = createLayoutEdge()
    const html = await edge.renderRaw(
      `@layouts.buyer({ title: 'Katalog Produk', searchQuery: 'kopi gayo', cartCount: 3 })
        <h1>Daftar Produk</h1>
      @end`
    )

    assert.include(html, '<title>Katalog Produk — GenZMarket</title>')
    assert.include(html, 'Plus+Jakarta+Sans:wght@400;500;600;700')
    assert.include(html, 'bg-surface-card')
    assert.include(html, 'GenZMarket')
    assert.include(html, 'value="kopi gayo"')
    assert.include(html, 'href="/orders"')
    assert.include(html, 'Pesanan Saya')
    assert.include(html, 'href="/cart"')
    assert.include(html, 'bg-brand-soft')
    assert.include(html, 'text-brand-primary')
    assert.include(html, 'Keranjang (3)')
    assert.include(html, 'tabular-nums')
    assert.include(html, 'href="/login"')
    assert.include(html, 'href="/register/buyer"')
    assert.include(html, 'Katalog')
    assert.include(html, 'Daftar Produk')
    assert.notInclude(html, 'rounded-2xl')
    assert.notInclude(html, 'shadow-lg')
  })

  test('buyer layout renders authenticated account dropdown and logout form with CSRF', async ({
    assert,
  }) => {
    const edge = createLayoutEdge().share({
      auth: {
        isAuthenticated: true,
        user: { name: 'Rina Kusuma', email: 'rina@example.com' },
      },
      csrfField: () => '<input type="hidden" name="_csrf" value="test-token" />',
    })
    const html = await edge.renderRaw(
      `@layouts.buyer({ title: 'Pesanan Saya', activeNav: 'orders', cartCount: 1 })
        <p>Riwayat</p>
      @end`
    )

    assert.include(html, 'Rina Kusuma')
    assert.include(html, 'action="/logout"')
    assert.include(html, 'Keluar Akun')
    assert.include(html, 'aria-current="page"')
    assert.notInclude(html, 'href="/register/buyer"')
  })

  test('seller layout renders fixed 248px Slate Charcoal sidebar, store card, 4 menus, and collapsible mobile top bar', async ({
    assert,
  }) => {
    const edge = createLayoutEdge().share({
      csrfField: () => '<input type="hidden" name="_csrf" value="test-token" />',
    })
    const html = await edge.renderRaw(
      `@layouts.seller({
        title: 'Pesanan Masuk',
        activeNav: 'orders',
        storeName: 'Kopi Kebun Gayo',
        storeCity: 'Takengon',
        pendingOrdersCount: 4,
      })
        <h1>Daftar Pesanan</h1>
      @end`
    )

    assert.include(html, '<title>Pesanan Masuk · Panel Toko — GenZMarket</title>')
    assert.include(html, 'w-[248px]')
    assert.include(html, 'bg-surface-seller-sidebar')
    assert.include(html, 'bg-surface-seller-active')
    assert.include(html, 'Kopi Kebun Gayo')
    assert.include(html, 'Takengon')
    assert.include(html, 'href="/seller/dashboard"')
    assert.include(html, 'Ringkasan')
    assert.include(html, 'href="/seller/products"')
    assert.include(html, 'Produk Toko')
    assert.include(html, 'href="/seller/orders"')
    assert.include(html, 'Pesanan Masuk')
    assert.include(html, 'href="/seller/store"')
    assert.include(html, 'Profil Toko')
    assert.include(html, 'bg-brand-primary font-semibold text-text-inverse')
    assert.include(html, 'aria-current="page"')
    assert.include(html, 'aria-controls="seller-sidebar"')
    assert.include(html, 'action="/logout"')
    assert.include(html, 'Keluar Akun')
    assert.include(html, 'Daftar Pesanan')
    assert.notInclude(html, 'rounded-2xl')
    assert.notInclude(html, 'shadow-lg')
  })
})
