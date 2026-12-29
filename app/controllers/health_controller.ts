import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

/**
 * HealthController exposes a lightweight readiness/liveness probe verifying database connectivity.
 */
export default class HealthController {
  async index({ logger, response }: HttpContext) {
    const timestamp = new Date().toISOString()

    try {
      await db.rawQuery('SELECT 1')
      return response.ok({
        status: 'ok',
        database: 'connected',
        timestamp,
      })
    } catch {
      logger.error({ event: 'healthcheck.db_failed' }, 'Database connectivity check failed')
      return response.status(503).send({
        status: 'error',
        database: 'disconnected',
        timestamp,
      })
    }
  }
}
