import { test } from '@japa/runner'
import { Edge } from 'edge.js'
import app from '@adonisjs/core/services/app'

function createEdge() {
  const edge = Edge.create()
  edge.mount(app.viewsPath())
  return edge
}

test.group('UI StatusBadge component', () => {
  test('maps all 5 order statuses to Indonesian labels and semantic token classes', async ({
    assert,
  }) => {
    const edge = createEdge()
    const cases = [
      {
        status: 'pending_payment',
        label: 'Menunggu Pembayaran',
        bg: 'bg-status-warning-bg',
        text: 'text-status-warning-text',
      },
      {
        status: 'processing',
        label: 'Diproses Penjual',
        bg: 'bg-surface-subtle',
        text: 'text-text-primary',
      },
      {
        status: 'shipped',
        label: 'Dikirim',
        bg: 'bg-status-info-bg',
        text: 'text-status-info-text',
      },
      {
        status: 'completed',
        label: 'Selesai',
        bg: 'bg-status-success-bg',
        text: 'text-status-success-text',
      },
      {
        status: 'cancelled',
        label: 'Dibatalkan',
        bg: 'bg-status-danger-bg',
        text: 'text-status-danger-text',
      },
    ]

    for (const item of cases) {
      const html = await edge.renderRaw(
        `@!component('components/ui/status_badge', { status: '${item.status}' })`
      )

      assert.include(html, '<span')
      assert.include(html, 'rounded-sm')
      assert.include(html, 'px-2.5 py-1')
      assert.include(html, 'text-xs font-semibold')
      assert.include(html, item.bg)
      assert.include(html, item.text)
      assert.include(html, item.label)
    }
  })

  test('renders neutral fallback for unknown or empty status', async ({ assert }) => {
    const edge = createEdge()

    const unknownHtml = await edge.renderRaw(
      `@!component('components/ui/status_badge', { status: 'archived' })`
    )
    assert.include(unknownHtml, 'bg-surface-subtle')
    assert.include(unknownHtml, 'text-text-secondary')
    assert.include(unknownHtml, 'archived')

    const emptyHtml = await edge.renderRaw(`@!component('components/ui/status_badge')`)
    assert.include(emptyHtml, '-')
  })

  test('supports label override prop and main slot content', async ({ assert }) => {
    const edge = createEdge()

    const labelHtml = await edge.renderRaw(
      `@!component('components/ui/status_badge', { status: 'completed', label: 'Lunas' })`
    )
    assert.include(labelHtml, 'bg-status-success-bg')
    assert.include(labelHtml, 'Lunas')
    assert.notInclude(labelHtml, 'Selesai')

    const slotHtml = await edge.renderRaw(
      `@component('components/ui/status_badge', { status: 'shipped' })
        Dalam Pengiriman
      @end`
    )
    assert.include(slotHtml, 'bg-status-info-bg')
    assert.include(slotHtml, 'Dalam Pengiriman')
    assert.notInclude(slotHtml, 'Dikirim')
  })

  test('merges custom classes and forwards HTML attributes without leaking internal props', async ({
    assert,
  }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(
      `@!component('components/ui/status_badge', {
        status: 'cancelled',
        label: 'Dibatalkan Otomatis',
        class: 'ml-2 uppercase',
        role: 'status',
        'data-testid': 'order-status',
      })`
    )

    assert.include(html, 'bg-status-danger-bg')
    assert.include(html, 'ml-2')
    assert.include(html, 'uppercase')
    assert.include(html, 'role="status"')
    assert.include(html, 'data-testid="order-status"')
    assert.notInclude(html, 'status=')
    assert.notInclude(html, 'label=')
  })
})
