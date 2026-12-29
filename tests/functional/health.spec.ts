import { getServerUrl } from '#tests/helpers/http'
import db from '@adonisjs/lucid/services/db'
import { test } from '@japa/runner'

test.group('Healthcheck endpoint GET /health (T6.4)', () => {
  test('returns 200 OK JSON when database responds to SELECT 1', async ({ assert }) => {
    const res = await fetch(`${getServerUrl()}/health`, {
      headers: { accept: 'application/json' },
    })

    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      status: string
      database: string
      timestamp: string
    }
    assert.equal(body.status, 'ok')
    assert.equal(body.database, 'connected')
    assert.isString(body.timestamp)
  })

  test('returns 503 JSON without leaking internal error details when database fails', async ({
    assert,
  }) => {
    const originalRawQuery = db.rawQuery.bind(db)
    const secretError = 'FATAL: password authentication failed for user "prod_secret"'

    db.rawQuery = (() => Promise.reject(new Error(secretError))) as unknown as typeof db.rawQuery

    try {
      const res = await fetch(`${getServerUrl()}/health`, {
        headers: { accept: 'application/json' },
      })

      assert.equal(res.status, 503)
      const rawText = await res.text()
      assert.notInclude(rawText, secretError)
      assert.notInclude(rawText, 'prod_secret')

      const body = JSON.parse(rawText) as {
        status: string
        database: string
        timestamp: string
      }
      assert.equal(body.status, 'error')
      assert.equal(body.database, 'disconnected')
      assert.isString(body.timestamp)
    } finally {
      db.rawQuery = originalRawQuery
    }
  })
})
