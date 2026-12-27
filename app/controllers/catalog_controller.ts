import Category from '#models/category'
import Product from '#models/product'
import MediaService from '#services/media_service'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

const CATEGORY_CACHE_TTL_MS = 10 * 60 * 1000
const PER_PAGE = 20

type SortOption = 'newest' | 'price_asc' | 'price_desc'

interface CategoriesCache {
  data: Category[]
  expiresAt: number
}

let categoriesCache: CategoriesCache | null = null

/**
 * Clears the in-memory category cache (intended for automated tests).
 */
export function clearCategoriesCache() {
  categoriesCache = null
}

async function getCachedCategories(): Promise<Category[]> {
  const now = Date.now()
  if (categoriesCache && categoriesCache.expiresAt > now) {
    return categoriesCache.data
  }

  const data = await Category.query().orderBy('name', 'asc')
  categoriesCache = {
    data,
    expiresAt: now + CATEGORY_CACHE_TTL_MS,
  }
  return data
}

function parseNonNegativeInt(raw: unknown): number | null {
  const cleaned = String(raw ?? '').trim()
  if (!/^\d+$/.test(cleaned)) {
    return null
  }
  const value = Number(cleaned)
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function parseSortOption(raw: unknown): SortOption {
  const value = String(raw ?? '').trim()
  if (value === 'price_asc' || value === 'price_desc') {
    return value
  }
  return 'newest'
}

function buildCatalogUrl(params: {
  q?: string
  category?: string
  minPrice?: number | null
  maxPrice?: number | null
  sort?: SortOption
}): string {
  const search = new URLSearchParams()
  if (params.q) search.set('q', params.q)
  if (params.category) search.set('category', params.category)
  if (params.minPrice !== null && params.minPrice !== undefined) {
    search.set('min_price', String(params.minPrice))
  }
  if (params.maxPrice !== null && params.maxPrice !== undefined) {
    search.set('max_price', String(params.maxPrice))
  }
  if (params.sort && params.sort !== 'newest') {
    search.set('sort', params.sort)
  }
  const qs = search.toString()
  return qs ? `/?${qs}` : '/'
}

/**
 * Public CatalogController serves cross-store active, in-stock product listings.
 */
export default class CatalogController {
  async index({ request, view }: HttpContext) {
    const rawPage = Number(request.input('page', 1))
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
    const q = String(request.input('q', '') ?? '').trim()
    const categorySlug = String(request.input('category', '') ?? '').trim()
    const minPrice = parseNonNegativeInt(request.input('min_price'))
    const maxPrice = parseNonNegativeInt(request.input('max_price'))
    const sort = parseSortOption(request.input('sort'))

    const [categories, countRows] = await Promise.all([
      getCachedCategories(),
      db
        .from('products')
        .where('status', 'active')
        .whereNull('deleted_at')
        .where('stock', '>', 0)
        .select('category_id')
        .count('* as total')
        .groupBy('category_id'),
    ])

    const countsByCategory = new Map<string, number>()
    let totalActiveProducts = 0
    for (const row of countRows as Array<{
      category_id: number | string
      total: number | string
    }>) {
      const count = Number(row.total) || 0
      countsByCategory.set(String(row.category_id), count)
      totalActiveProducts += count
    }

    const matchedCategory = categorySlug
      ? (categories.find((cat) => cat.slug === categorySlug) ?? null)
      : null

    const query = Product.query()
      .where('status', 'active')
      .whereNull('deleted_at')
      .where('stock', '>', 0)
      .preload('store')
      .preload('category')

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

    if (categorySlug) {
      if (matchedCategory) {
        query.where('category_id', String(matchedCategory.id))
      } else {
        query.whereRaw('1 = 0')
      }
    }

    if (minPrice !== null) {
      query.where('price', '>=', minPrice)
    }

    if (maxPrice !== null) {
      query.where('price', '<=', maxPrice)
    }

    if (sort === 'price_asc') {
      query.orderBy('price', 'asc').orderBy('id', 'desc')
    } else if (sort === 'price_desc') {
      query.orderBy('price', 'desc').orderBy('id', 'desc')
    } else {
      query.orderBy('created_at', 'desc').orderBy('id', 'desc')
    }

    const products = await query.paginate(page, PER_PAGE)
    products.baseUrl('/')

    const activeQs: Record<string, string> = {}
    if (q) activeQs.q = q
    if (categorySlug) activeQs.category = categorySlug
    if (minPrice !== null) activeQs.min_price = String(minPrice)
    if (maxPrice !== null) activeQs.max_price = String(maxPrice)
    if (sort !== 'newest') activeQs.sort = sort
    if (Object.keys(activeQs).length > 0) {
      products.queryString(activeQs)
    }

    const imageUrls: Record<string, string> = {}
    await Promise.all(
      products.all().map(async (product) => {
        if (product.imagePath) {
          imageUrls[String(product.id)] = await MediaService.getUrl(product.imagePath)
        }
      })
    )

    const rangeStart =
      products.total > 0 && products.length > 0
        ? (products.currentPage - 1) * products.perPage + 1
        : 0
    const rangeEnd = rangeStart > 0 ? rangeStart + products.length - 1 : 0

    const categoryLinks = categories.map((category) => ({
      name: category.name,
      slug: category.slug,
      count: countsByCategory.get(String(category.id)) ?? 0,
      isActive: categorySlug === category.slug,
      url: buildCatalogUrl({ q, category: category.slug, minPrice, maxPrice, sort }),
    }))

    const allCategoriesUrl = buildCatalogUrl({ q, minPrice, maxPrice, sort })

    const activeFilterCount =
      (categorySlug ? 1 : 0) + (minPrice !== null ? 1 : 0) + (maxPrice !== null ? 1 : 0)

    const hasAnyFilter = Boolean(q || categorySlug || minPrice !== null || maxPrice !== null)

    return view.render('pages/catalog/index', {
      products,
      imageUrls,
      categoryLinks,
      allCategoriesUrl,
      totalActiveProducts,
      matchedCategory,
      rangeStart,
      rangeEnd,
      activeFilterCount,
      hasAnyFilter,
      filters: {
        q,
        category: categorySlug,
        minPrice: minPrice !== null ? String(minPrice) : '',
        maxPrice: maxPrice !== null ? String(maxPrice) : '',
        sort,
      },
    })
  }

  async show({ auth, params, view }: HttpContext) {
    const product = await Product.query()
      .where('slug', String(params.slug ?? ''))
      .whereNull('deleted_at')
      .preload('store')
      .preload('category')
      .firstOrFail()

    const [imageUrl, storeLogoUrl, activeCountRow] = await Promise.all([
      product.imagePath ? MediaService.getUrl(product.imagePath) : Promise.resolve(null),
      product.store.logoPath ? MediaService.getUrl(product.store.logoPath) : Promise.resolve(null),
      db
        .from('products')
        .where('store_id', String(product.storeId))
        .where('status', 'active')
        .whereNull('deleted_at')
        .where('stock', '>', 0)
        .count('* as total')
        .first(),
    ])

    const storeActiveProductsCount =
      Number((activeCountRow as { total?: number | string } | null)?.total) || 0
    const storeInitials =
      product.store.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 3)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('') || 'TK'

    const isSeller = auth.user?.role === 'seller'
    const isPurchasable = product.status === 'active' && product.stock > 0

    return view.render('pages/catalog/show', {
      product,
      imageUrl,
      storeLogoUrl,
      storeInitials,
      storeActiveProductsCount,
      isSeller,
      isPurchasable,
      unitPrice: Number(product.price),
    })
  }
}
