import MediaService from '#services/media_service'
import server from '@adonisjs/core/services/server'
import drive from '@adonisjs/drive/services/main'
import { test } from '@japa/runner'
import crypto from 'node:crypto'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

function getServerUrl(): string {
  const address = server.getNodeServer()?.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test HTTP server is not listening on a TCP port')
  }
  const host =
    address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.address
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
}

test.group('Drive local uploads static route (T2.2)', () => {
  test('serves uploaded product image over HTTP /uploads/* with image content-type', async ({
    assert,
  }) => {
    const key = `products/${crypto.randomUUID()}.png`
    const disk = drive.use('fs')

    try {
      await disk.put(key, TINY_PNG)
      const url = await MediaService.getUrl(key)
      assert.equal(url, `/uploads/${key}`)

      const res = await fetch(`${getServerUrl()}${url}`)
      assert.equal(res.status, 200)
      assert.include(res.headers.get('content-type') ?? '', 'image/png')

      const body = Buffer.from(await res.arrayBuffer())
      assert.deepEqual(body, TINY_PNG)
    } finally {
      await MediaService.delete(key)
    }
  })
})
