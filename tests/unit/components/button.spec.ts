import { test } from '@japa/runner'
import { Edge } from 'edge.js'
import app from '@adonisjs/core/services/app'

function createEdge() {
  const edge = Edge.create()
  edge.mount(app.viewsPath())
  return edge
}

test.group('UI Button component', () => {
  test('renders default primary medium button with type="button" and rounded-md', async ({
    assert,
  }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(
      `@component('components/ui/button')
        Simpan
      @end`
    )

    assert.include(html, '<button')
    assert.include(html, 'type="button"')
    assert.include(html, 'rounded-md')
    assert.include(html, 'px-4 py-2.5')
    assert.include(html, 'bg-brand-primary')
    assert.include(html, 'text-text-inverse')
    assert.include(html, 'focus-visible:outline-2')
    assert.include(html, 'Simpan')
    assert.notInclude(html, 'disabled')
  })

  test('renders seller, secondary, destructive, disabled variants, size sm, and fullWidth', async ({
    assert,
  }) => {
    const edge = createEdge()

    const sellerHtml = await edge.renderRaw(
      `@component('components/ui/button', { variant: 'seller', size: 'sm', fullWidth: true, type: 'submit' })
        Tambah Produk
      @end`
    )
    assert.include(sellerHtml, 'type="submit"')
    assert.include(sellerHtml, 'bg-surface-seller-sidebar')
    assert.include(sellerHtml, 'px-3 py-1.5')
    assert.include(sellerHtml, 'w-full')

    const secondaryHtml = await edge.renderRaw(
      `@component('components/ui/button', { variant: 'secondary' })
        Batal
      @end`
    )
    assert.include(secondaryHtml, 'bg-surface-card')
    assert.include(secondaryHtml, 'border-border-strong')

    const destructiveHtml = await edge.renderRaw(
      `@component('components/ui/button', { variant: 'destructive' })
        Hapus
      @end`
    )
    assert.include(destructiveHtml, 'bg-status-danger-bg')
    assert.include(destructiveHtml, 'text-status-danger-text')
    assert.include(destructiveHtml, 'border-status-danger-text')

    const disabledVariantHtml = await edge.renderRaw(
      `@component('components/ui/button', { variant: 'disabled' })
        Stok Habis
      @end`
    )
    assert.include(disabledVariantHtml, 'bg-surface-subtle')
    assert.include(disabledVariantHtml, 'cursor-not-allowed')
    assert.include(disabledVariantHtml, 'disabled')
    assert.include(disabledVariantHtml, 'aria-disabled="true"')
  })

  test('handles loading state with spinner, disabled, and aria-busy', async ({ assert }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(
      `@component('components/ui/button', { loading: true })
        Memproses...
      @end`
    )

    assert.include(html, 'disabled')
    assert.include(html, 'aria-disabled="true"')
    assert.include(html, 'aria-busy="true"')
    assert.include(html, 'animate-spin')
    assert.include(html, 'Memproses...')
  })

  test('merges custom classes and forwards HTML attributes without leaking internal props', async ({
    assert,
  }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(
      `@component('components/ui/button', {
        variant: 'primary',
        size: 'sm',
        fullWidth: false,
        loading: false,
        class: 'mt-4 tracking-wide',
        id: 'checkout-btn',
        'data-testid': 'cta-checkout',
      })
        Checkout
      @end`
    )

    assert.include(html, 'mt-4')
    assert.include(html, 'tracking-wide')
    assert.include(html, 'bg-brand-primary')
    assert.include(html, 'id="checkout-btn"')
    assert.include(html, 'data-testid="cta-checkout"')
    assert.notInclude(html, 'variant=')
    assert.notInclude(html, 'size=')
    assert.notInclude(html, 'fullWidth=')
    assert.notInclude(html, 'loading=')
  })
})
