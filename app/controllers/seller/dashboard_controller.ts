import Order from '#models/order'
import Product from '#models/product'
import MediaService from '#services/media_service'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

/**
 * Seller DashboardController serves store-scoped operational metrics, low-stock alerts,
 * and pending processing orders.
 */
export default class DashboardController {
  async index({ auth, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const store = await user.related('store').query().firstOrFail()
    const storeId = String(store.id)
    const cutoff30d = DateTime.now()
      .minus({ days: 30 })
      .toFormat(db.connection().dialect.dateTimeFormat)

    const [
      activeResult,
      inactiveResult,
      lowStockCountResult,
      lowStockProducts,
      pendingOrdersCountResult,
      sales30dResult,
      pendingOrders,
      storeLogoUrl,
    ] = await Promise.all([
      Product.query()
        .where('store_id', storeId)
        .whereNull('deleted_at')
        .where('status', 'active')
        .count('* as total')
        .firstOrFail(),
      Product.query()
        .where('store_id', storeId)
        .whereNull('deleted_at')
        .where('status', 'inactive')
        .count('* as total')
        .firstOrFail(),
      Product.query()
        .where('store_id', storeId)
        .whereNull('deleted_at')
        .where('status', 'active')
        .where('stock', '<=', 5)
        .count('* as total')
        .firstOrFail(),
      Product.query()
        .where('store_id', storeId)
        .whereNull('deleted_at')
        .where('status', 'active')
        .where('stock', '<=', 5)
        .preload('category')
        .orderBy('stock', 'asc')
        .orderBy('id', 'asc')
        .limit(10),
      Order.query()
        .where('store_id', storeId)
        .where('status', 'processing')
        .count('* as total')
        .firstOrFail(),
      db
        .from('orders')
        .where('store_id', storeId)
        .where('status', 'completed')
        .where('completed_at', '>=', cutoff30d)
        .count('* as count')
        .sum('total_amount as total')
        .first(),
      Order.query()
        .where('store_id', storeId)
        .where('status', 'processing')
        .preload('items', (itemsQuery) => itemsQuery.orderBy('id', 'asc'))
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .limit(10),
      store.logoPath ? MediaService.getUrl(store.logoPath) : Promise.resolve(null),
    ])

    const salesRow = sales30dResult as {
      count?: number | string | null
      total?: number | string | null
    } | null

    const metrics = {
      activeProductsCount: Number(activeResult.$extras.total ?? 0),
      inactiveProductsCount: Number(inactiveResult.$extras.total ?? 0),
      pendingOrdersCount: Number(pendingOrdersCountResult.$extras.total ?? 0),
      sales30dAmount: Number(salesRow?.total ?? 0) || 0,
      completedOrders30dCount: Number(salesRow?.count ?? 0) || 0,
      lowStockCount: Number(lowStockCountResult.$extras.total ?? 0),
    }

    return view.render('pages/seller/dashboard', {
      store,
      storeLogoUrl,
      metrics,
      lowStockProducts,
      pendingOrders,
      pendingOrdersCount: metrics.pendingOrdersCount,
    })
  }
}
