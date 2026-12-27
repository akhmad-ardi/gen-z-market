import Category from '#models/category'
import Product from '#models/product'
import type Store from '#models/store'
import MediaService from '#services/media_service'
import { createProductValidator, updateProductValidator } from '#validators/product_validator'
import { errors as httpErrors, type HttpContext } from '@adonisjs/core/http'
import string from '@adonisjs/core/helpers/string'
import { DateTime } from 'luxon'
import { randomBytes } from 'node:crypto'

/**
 * Seller ProductsController handles store-scoped product CRUD,
 * image uploads via MediaService, soft deletes, and anti-IDOR checks via ProductPolicy.
 */
export default class ProductsController {
  async index({ auth, request, view }: HttpContext) {
    const store = await this.getAuthenticatedStore(auth)
    const rawPage = Number(request.input('page', 1))
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
    const q = String(request.input('q', '') ?? '').trim()
    const rawStatus = String(request.input('status', '') ?? '').trim()
    const status = rawStatus === 'active' || rawStatus === 'inactive' ? rawStatus : ''

    const query = Product.query()
      .where('store_id', String(store.id))
      .whereNull('deleted_at')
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

    if (status) {
      query.where('status', status)
    }

    const products = await query.paginate(page, 20)
    products.baseUrl('/seller/products')
    const qs: Record<string, string> = {}
    if (q) qs.q = q
    if (status) qs.status = status
    if (Object.keys(qs).length > 0) {
      products.queryString(qs)
    }

    const imageUrls: Record<string, string> = {}
    await Promise.all(
      products.all().map(async (product) => {
        if (product.imagePath) {
          imageUrls[String(product.id)] = await MediaService.getUrl(product.imagePath)
        }
      })
    )

    const storeLogoUrl = store.logoPath ? await MediaService.getUrl(store.logoPath) : null

    return view.render('pages/seller/products/index', {
      store,
      storeLogoUrl,
      products,
      imageUrls,
      filters: { q, status },
    })
  }

  async create({ auth, view }: HttpContext) {
    const store = await this.getAuthenticatedStore(auth)
    const [categories, storeLogoUrl] = await Promise.all([
      Category.query().orderBy('name', 'asc'),
      store.logoPath ? MediaService.getUrl(store.logoPath) : Promise.resolve(null),
    ])

    return view.render('pages/seller/products/form', {
      store,
      storeLogoUrl,
      categories,
      product: null,
      imageUrl: null,
      isEdit: false,
    })
  }

  async store({ auth, request, session, response }: HttpContext) {
    const store = await this.getAuthenticatedStore(auth)
    const payload = await request.validateUsing(createProductValidator)

    const uploadedFile = request.file('image')
    let uploadedKey: string | null = null

    if (uploadedFile && (uploadedFile.size > 0 || Boolean(uploadedFile.clientName))) {
      const uploaded = await MediaService.uploadProductImage(uploadedFile, 'image')
      uploadedKey = uploaded.key
    }

    try {
      const slug = await this.generateUniqueProductSlug(payload.name)

      await Product.create({
        storeId: store.id,
        categoryId: payload.category_id,
        name: payload.name,
        slug,
        description: payload.description,
        price: payload.price,
        stock: payload.stock,
        status: payload.status ?? 'active',
        imagePath: uploadedKey,
      })
    } catch (error) {
      if (uploadedKey) {
        await MediaService.delete(uploadedKey)
      }
      throw error
    }

    session.flash('notification', {
      type: 'success',
      message: 'Produk baru berhasil ditambahkan.',
    })

    return response.redirect('/seller/products')
  }

  async edit({ auth, bouncer, params, view }: HttpContext) {
    const store = await this.getAuthenticatedStore(auth)
    const product = await this.findActiveProductOrFail(params.id)

    await bouncer.with('ProductPolicy').authorize('manage', product)

    const [categories, imageUrl, storeLogoUrl] = await Promise.all([
      Category.query().orderBy('name', 'asc'),
      product.imagePath ? MediaService.getUrl(product.imagePath) : Promise.resolve(null),
      store.logoPath ? MediaService.getUrl(store.logoPath) : Promise.resolve(null),
    ])

    return view.render('pages/seller/products/form', {
      store,
      storeLogoUrl,
      categories,
      product,
      imageUrl,
      isEdit: true,
    })
  }

  async update({ bouncer, params, request, session, response }: HttpContext) {
    const product = await this.findActiveProductOrFail(params.id)

    await bouncer.with('ProductPolicy').authorize('manage', product)

    const payload = await request.validateUsing(updateProductValidator)

    const uploadedFile = request.file('image')
    const previousImagePath = product.imagePath
    let newUploadedKey: string | null = null

    if (uploadedFile && (uploadedFile.size > 0 || Boolean(uploadedFile.clientName))) {
      const uploaded = await MediaService.uploadProductImage(uploadedFile, 'image')
      newUploadedKey = uploaded.key
    }

    try {
      product.categoryId = payload.category_id
      product.name = payload.name
      product.description = payload.description
      product.price = payload.price
      product.stock = payload.stock
      if (payload.status) {
        product.status = payload.status
      }
      if (newUploadedKey) {
        product.imagePath = newUploadedKey
      }
      await product.save()
    } catch (error) {
      if (newUploadedKey) {
        await MediaService.delete(newUploadedKey)
      }
      throw error
    }

    if (newUploadedKey && previousImagePath && previousImagePath !== newUploadedKey) {
      await MediaService.delete(previousImagePath)
    }

    session.flash('notification', {
      type: 'success',
      message: 'Perubahan produk berhasil disimpan.',
    })

    return response.redirect('/seller/products')
  }

  async toggleStatus({ bouncer, params, session, response }: HttpContext) {
    const product = await this.findActiveProductOrFail(params.id)

    await bouncer.with('ProductPolicy').authorize('manage', product)

    product.status = product.status === 'active' ? 'inactive' : 'active'
    await product.save()

    session.flash('notification', {
      type: 'success',
      message:
        product.status === 'active'
          ? `Produk "${product.name}" telah diaktifkan.`
          : `Produk "${product.name}" telah dinonaktifkan.`,
    })

    return response.redirect('/seller/products')
  }

  async destroy({ bouncer, params, session, response }: HttpContext) {
    const product = await this.findActiveProductOrFail(params.id)

    await bouncer.with('ProductPolicy').authorize('manage', product)

    product.deletedAt = DateTime.now()
    product.status = 'inactive'
    await product.save()

    session.flash('notification', {
      type: 'success',
      message: `Produk "${product.name}" berhasil dihapus.`,
    })

    return response.redirect('/seller/products')
  }

  private async getAuthenticatedStore(auth: HttpContext['auth']): Promise<Store> {
    const user = auth.getUserOrFail()
    return user.related('store').query().firstOrFail()
  }

  private async findActiveProductOrFail(rawId: unknown): Promise<Product> {
    const id = String(rawId ?? '')
    if (!/^\d+$/.test(id)) {
      throw new httpErrors.E_ROUTE_NOT_FOUND(['GET', `/seller/products/${id}`])
    }

    return Product.query().where('id', id).whereNull('deleted_at').firstOrFail()
  }

  private async generateUniqueProductSlug(productName: string): Promise<string> {
    const rawSlug = string.slug(productName, { lower: true, strict: true })
    const baseSlug = (rawSlug || 'produk').slice(0, 175)

    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = `${baseSlug}-${randomBytes(3).toString('hex')}`
      const existing = await Product.query().where('slug', candidate).first()
      if (!existing) {
        return candidate
      }
    }

    return `${baseSlug}-${randomBytes(6).toString('hex')}`
  }
}
