import MediaService from '#services/media_service'
import { MultipartFile } from '@adonisjs/core/bodyparser'
import drive from '@adonisjs/drive/services/main'
import { test } from '@japa/runner'
import { errors } from '@vinejs/vine'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

interface MockFileOptions {
  clientName: string
  extname: string
  type: string
  subtype: string
  size: number
  isValid?: boolean
  writeTempFile?: boolean
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

async function createMockFile(opts: MockFileOptions): Promise<{
  file: MultipartFile
  cleanup: () => Promise<void>
}> {
  const file = new MultipartFile(
    {
      fieldName: 'image',
      clientName: opts.clientName,
      headers: { 'content-type': `${opts.type}/${opts.subtype}` },
    },
    {}
  )

  file.size = opts.size
  file.extname = opts.extname
  file.type = opts.type
  file.subtype = opts.subtype
  file.state = 'consumed'
  file.validate()

  let tmpPath: string | undefined
  if (opts.writeTempFile) {
    tmpPath = path.join(os.tmpdir(), `genzmarket-test-${crypto.randomUUID()}.${opts.extname}`)
    await fs.writeFile(tmpPath, TINY_PNG)
    file.tmpPath = tmpPath
  }

  if (opts.isValid === false) {
    file.errors.push({
      fieldName: 'image',
      clientName: opts.clientName,
      type: 'extname',
      message: 'Invalid extension',
    })
  }

  return {
    file,
    cleanup: async () => {
      if (tmpPath) {
        await fs.rm(tmpPath, { force: true })
      }
    },
  }
}

test.group('MediaService (T2.2)', () => {
  test('uploads valid jpg, png, and webp images <= 2 MB with UUID keys', async ({ assert }) => {
    using fakeDisk = drive.fake()

    const cases = [
      { clientName: '../../evil.jpeg', extname: 'jpeg', subtype: 'jpeg', expectedExt: 'jpg' },
      { clientName: 'produk.png', extname: 'png', subtype: 'png', expectedExt: 'png' },
      { clientName: 'banner.webp', extname: 'webp', subtype: 'webp', expectedExt: 'webp' },
    ]

    for (const c of cases) {
      const { file, cleanup } = await createMockFile({
        clientName: c.clientName,
        extname: c.extname,
        type: 'image',
        subtype: c.subtype,
        size: 1024,
        writeTempFile: true,
      })

      try {
        const result = await MediaService.uploadProductImage(file)
        assert.match(result.key, new RegExp(`^products/[0-9a-f-]{36}\\.${c.expectedExt}$`))
        assert.equal(result.url, await drive.use().getUrl(result.key))
        await fakeDisk.assertExists(result.key)
      } finally {
        await cleanup()
      }
    }
  })

  test('uploads store logo under stores/ prefix', async ({ assert }) => {
    using fakeDisk = drive.fake()
    const { file, cleanup } = await createMockFile({
      clientName: 'logo.png',
      extname: 'png',
      type: 'image',
      subtype: 'png',
      size: 512,
      writeTempFile: true,
    })

    try {
      const result = await MediaService.uploadStoreLogo(file)
      assert.match(result.key, /^stores\/[0-9a-f-]{36}\.png$/)
      await fakeDisk.assertExists(result.key)
    } finally {
      await cleanup()
    }
  })

  test('rejects pdf, svg, exe, spoofed jpg, and oversized > 2 MB files with HTTP 422', async ({
    assert,
  }) => {
    drive.fake()

    try {
      const invalidCases: MockFileOptions[] = [
        { clientName: 'doc.pdf', extname: 'pdf', type: 'application', subtype: 'pdf', size: 1024 },
        { clientName: 'xss.svg', extname: 'svg', type: 'image', subtype: 'svg+xml', size: 1024 },
        {
          clientName: 'malware.exe',
          extname: 'exe',
          type: 'application',
          subtype: 'x-msdownload',
          size: 1024,
        },
        {
          clientName: 'spoof.jpg',
          extname: 'jpg',
          type: 'application',
          subtype: 'pdf',
          size: 1024,
        },
        {
          clientName: 'big.png',
          extname: 'png',
          type: 'image',
          subtype: 'png',
          size: 2 * 1024 * 1024 + 1,
        },
        {
          clientName: 'zero.png',
          extname: 'png',
          type: 'image',
          subtype: 'png',
          size: 0,
        },
      ]

      for (const opts of invalidCases) {
        const { file, cleanup } = await createMockFile(opts)
        try {
          let caught: unknown
          try {
            await MediaService.uploadProductImage(file)
          } catch (err) {
            caught = err
          }
          assert.instanceOf(caught, errors.E_VALIDATION_ERROR)
          assert.equal((caught as { status?: number }).status, 422)
        } finally {
          await cleanup()
        }
      }
    } finally {
      drive.restore()
    }
  })

  test('deletes uploaded media and ignores unsafe/unknown keys', async ({ assert }) => {
    using fakeDisk = drive.fake()
    const { file, cleanup } = await createMockFile({
      clientName: 'temp.png',
      extname: 'png',
      type: 'image',
      subtype: 'png',
      size: 256,
      writeTempFile: true,
    })

    try {
      const { key } = await MediaService.uploadProductImage(file)
      await fakeDisk.assertExists(key)

      await MediaService.delete(key)
      await fakeDisk.assertMissing(key)

      // Should silently ignore empty, traversal, absolute, and unexpected prefix keys
      await MediaService.delete(null)
      await MediaService.delete(undefined)
      await MediaService.delete('../secret.env')
      await MediaService.delete('/etc/passwd')
      await MediaService.delete('other/file.png')
      assert.isTrue(true)
    } finally {
      await cleanup()
    }
  })
})
