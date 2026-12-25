import { test } from '@japa/runner'
import { Edge } from 'edge.js'
import app from '@adonisjs/core/services/app'

function createEdge() {
  const edge = Edge.create()
  edge.mount(app.viewsPath())
  return edge
}

function createFlashMessages(bag: Record<string, unknown>) {
  return {
    get(key: string, defaultValue?: unknown) {
      return bag[key] ?? defaultValue
    },
  }
}

test.group('UI InputField component', () => {
  test('renders default label, input, and helper with accessible linking', async ({ assert }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(
      `@!component('components/ui/input_field', {
        name: 'email',
        label: 'Email',
        helper: 'Gunakan email aktif.',
        placeholder: 'nama@contoh.com',
      })`
    )

    assert.include(html, '<label')
    assert.include(html, 'for="email"')
    assert.include(html, 'Email')
    assert.include(html, 'id="email"')
    assert.include(html, 'name="email"')
    assert.include(html, 'type="text"')
    assert.include(html, 'rounded-md')
    assert.include(html, 'border-border-strong')
    assert.include(html, 'placeholder="nama@contoh.com"')
    assert.include(html, 'aria-describedby="email-helper"')
    assert.include(html, 'id="email-helper"')
    assert.include(html, 'Gunakan email aktif.')
    assert.notInclude(html, 'aria-invalid')
  })

  test('renders error state from inputErrorsBag, errors fallback, and explicit error prop', async ({
    assert,
  }) => {
    const bagEdge = createEdge().share({
      flashMessages: createFlashMessages({
        inputErrorsBag: { email: ['Format email tidak valid'] },
      }),
    })
    const bagHtml = await bagEdge.renderRaw(
      `@!component('components/ui/input_field', { name: 'email', label: 'Email', helper: 'Info' })`
    )
    assert.include(bagHtml, 'border-status-danger-text')
    assert.include(bagHtml, 'text-status-danger-text')
    assert.include(bagHtml, 'aria-invalid="true"')
    assert.include(bagHtml, 'aria-describedby="email-error email-helper"')
    assert.include(bagHtml, 'role="alert"')
    assert.include(bagHtml, 'id="email-error"')
    assert.include(bagHtml, 'Format email tidak valid')

    const fallbackEdge = createEdge().share({
      flashMessages: createFlashMessages({
        'errors.username': 'Username sudah dipakai',
      }),
    })
    const fallbackHtml = await fallbackEdge.renderRaw(
      `@!component('components/ui/input_field', { name: 'username', label: 'Username' })`
    )
    assert.include(fallbackHtml, 'aria-invalid="true"')
    assert.include(fallbackHtml, 'Username sudah dipakai')

    const explicitEdge = createEdge().share({
      flashMessages: createFlashMessages({
        inputErrorsBag: { email: ['Error flash'] },
      }),
    })
    const explicitHtml = await explicitEdge.renderRaw(
      `@!component('components/ui/input_field', { name: 'email', error: 'Error manual' })`
    )
    assert.include(explicitHtml, 'Error manual')
    assert.notInclude(explicitHtml, 'Error flash')
  })

  test('prefills old value for text inputs and never prefills password inputs', async ({
    assert,
  }) => {
    const edge = createEdge().share({
      flashMessages: createFlashMessages({ name: 'Budi', password: 'secret123' }),
      old(this: { flashMessages: { get: (k: string) => unknown } }, key: string) {
        return this.flashMessages.get(key)
      },
    })

    const textHtml = await edge.renderRaw(
      `@!component('components/ui/input_field', { name: 'name', label: 'Nama' })`
    )
    assert.include(textHtml, 'value="Budi"')

    const passwordHtml = await edge.renderRaw(
      `@!component('components/ui/input_field', { name: 'password', type: 'password', label: 'Kata Sandi' })`
    )
    assert.notInclude(passwordHtml, 'secret123')
    assert.notInclude(passwordHtml, 'value=')
  })

  test('handles disabled, required, class merging, and attribute passthrough without leaking props', async ({
    assert,
  }) => {
    const edge = createEdge()
    const html = await edge.renderRaw(
      `@!component('components/ui/input_field', {
        name: 'store_name',
        id: 'custom-store-id',
        label: 'Nama Toko',
        helper: 'Min. 3 karakter',
        required: true,
        disabled: true,
        wrapperClass: 'mt-4',
        class: 'tracking-wide',
        autocomplete: 'organization',
        'data-testid': 'store-input',
      })`
    )

    assert.include(html, 'space-y-1.5 mt-4')
    assert.include(html, 'for="custom-store-id"')
    assert.include(html, 'id="custom-store-id"')
    assert.include(html, 'required')
    assert.include(html, 'disabled')
    assert.include(html, 'aria-hidden="true"')
    assert.include(html, 'border-border-strong')
    assert.include(html, 'tracking-wide')
    assert.include(html, 'autocomplete="organization"')
    assert.include(html, 'data-testid="store-input"')
    assert.notInclude(html, 'helper=')
    assert.notInclude(html, 'error=')
    assert.notInclude(html, 'wrapperClass=')
  })
})
