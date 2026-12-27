import Product from '#models/product'
import Store from '#models/store'
import MediaService from '#services/media_service'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

const PER_PAGE = 20

const joinedDateFormatter = new Intl.DateTimeFormat('id-ID', {
  month: 'long',
  year: 'numeric',
})

function buildStoreInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'TK'
  )
}

/**
 * Public StoresController serves individual storefront profiles and their active products.
 */
export default class StoresController {
  async show({ params, request, view }: HttpContext) {
    const store = await Store.query()
      .where('slug', String(params.slug ?? ''))
      .firstOrFail()

    const rawPage = Number(request.input('page', 1))
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
    const q = String(request.input('q', '') ?? '').trim()

    const query = Product.query()
      .where('store_id', String(store.id))
      .where('status', 'active')
      .whereNull('deleted_at')
      .where('stock', '>', 0)
      .preload('store')
      .preload('category')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')

    if (q) {
      const pattern = `%${q.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
      query
        .ifDialect('postgres', (qb) => {
          qb.whereILike('name', pattern)
        })
        .unlessDialect('postgres', (qb) => {
          qb.whereRaw("LOWER(name) LIKE LOWER(?) ESCAPE '\\'", [pattern])
        })
    }

    const [products, storeLogoUrl, activeCountRow] = await Promise.all([
      query.paginate(page, PER_PAGE),
      store.logoPath ? MediaService.getUrl(store.logoPath) : Promise.resolve(null),
      db
        .from('products')
        .where('store_id', String(store.id))
        .where('status', 'active')
        .whereNull('deleted_at')
        .where('stock', '>', 0)
        .count('* as total')
        .first(),
    ])

    products.baseUrl(`/stores/${store.slug}`)
    if (q) {
      products.queryString({ q })
    }

    const imageUrls: Record<string, string> = {}
    await Promise.all(
      products.all().map(async (product) => {
        if (product.imagePath) {
          imageUrls[String(product.id)] = await MediaService.getUrl(product.imagePath)
        }
      })
    )

    const totalActiveProducts =
      Number((activeCountRow as { total?: number | string } | null)?.total) || 0
    const rangeStart =
      products.total > 0 && products.length > 0
        ? (products.currentPage - 1) * products.perPage + 1
        : 0
    const rangeEnd = rangeStart > 0 ? rangeStart + products.length - 1 : 0

    return view.render('pages/stores/show', {
      store,
      storeLogoUrl,
      storeInitials: buildStoreInitials(store.name),
      joinedLabel: joinedDateFormatter.format(store.createdAt.toJSDate()),
      totalActiveProducts,
      products,
      imageUrls,
      rangeStart,
      rangeEnd,
      filters: { q },
    })
  }
}
