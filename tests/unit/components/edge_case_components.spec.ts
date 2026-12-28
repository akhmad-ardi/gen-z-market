import app from '@adonisjs/core/services/app'
import lucideIcons from '@iconify-json/lucide/icons.json' with { type: 'json' }
import { test } from '@japa/runner'
import { addCollection, edgeIconify } from 'edge-iconify'
import { Edge } from 'edge.js'

function createEdge() {
  const edge = Edge.create()
  edge.mount(app.viewsPath())
  edge.use(edgeIconify)
  addCollection(lucideIcons)
  return edge
}

test.group('UI Edge Cases components (T5.4)', () => {
  test('empty_state renders title, description, icon, primary/secondary CTA, custom slot, and escapes XSS', async ({
    assert,
  }) => {
    const edge = createEdge()

    const primaryHtml = await edge.renderRaw(
      `@!component('components/empty_state', {
        icon: 'lucide:search-x',
        title: 'Produk tidak ditemukan untuk "sepatu lari"',
        description: 'Ubah kata kunci atau reset filter.',
        actionLabel: 'Reset Filter',
        actionHref: '/',
        headingTag: 'h1',
      })`
    )

    assert.include(primaryHtml, '<h1')
    assert.include(primaryHtml, 'Produk tidak ditemukan untuk &quot;sepatu lari&quot;')
    assert.include(primaryHtml, 'Ubah kata kunci atau reset filter.')
    assert.include(primaryHtml, 'href="/"')
    assert.include(primaryHtml, 'bg-brand-primary')
    assert.include(primaryHtml, 'Reset Filter')

    const xssHtml = await edge.renderRaw(
      `@!component('components/empty_state', {
        title: '<script>alert(1)</script>',
        actionLabel: 'Lihat Semua',
        actionHref: '/orders',
        actionVariant: 'secondary',
      })`
    )

    assert.notInclude(xssHtml, '<script>alert(1)</script>')
    assert.include(xssHtml, '&lt;script&gt;alert(1)&lt;/script&gt;')
    assert.include(xssHtml, 'border-border-strong')

    const slotHtml = await edge.renderRaw(
      `@component('components/empty_state', { title: 'Kosong' })
        <button type="button">Aksi Kustom</button>
      @end`
    )
    assert.include(slotHtml, 'Aksi Kustom')
  })

  test('skeleton_catalog renders requested card count with animate-pulse placeholders', async ({
    assert,
  }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(`@!component('components/skeleton_catalog', { count: 4 })`)

    const cardAspectMatches = html.match(/aspect-\[4\/3\]/g) ?? []
    assert.lengthOf(cardAspectMatches, 4)
    assert.include(html, 'animate-pulse')
    assert.include(html, 'bg-surface-subtle')
    assert.include(html, 'rounded-md')
    assert.include(html, 'aria-hidden="true"')
  })
})
