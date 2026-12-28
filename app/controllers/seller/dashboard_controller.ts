import Product from '#models/product'
import MediaService from '#services/media_service'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * Seller DashboardController serves store-scoped operational metrics and low-stock alerts.
 */
export default class DashboardController {
  async index({ auth, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const store = await user.related('store').query().firstOrFail()
    const storeId = String(store.id)

    const [activeResult, inactiveResult, lowStockCountResult, lowStockProducts, storeLogoUrl] =
      await Promise.all([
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
        store.logoPath ? MediaService.getUrl(store.logoPath) : Promise.resolve(null),
      ])

    const metrics = {
      activeProductsCount: Number(activeResult.$extras.total ?? 0),
      inactiveProductsCount: Number(inactiveResult.$extras.total ?? 0),
      // shortcut: orders table does not exist until Sprint 4 (T4.1); replace with real queries there
      pendingOrdersCount: 0,
      sales30dAmount: 0,
      completedOrders30dCount: 0,
      lowStockCount: Number(lowStockCountResult.$extras.total ?? 0),
    }

    return view.render('pages/seller/dashboard', {
      store,
      storeLogoUrl,
      metrics,
      lowStockProducts,
      pendingOrdersCount: metrics.pendingOrdersCount,
    })
  }
}
