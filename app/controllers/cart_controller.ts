import CartService, {
  InsufficientStockError,
  ProductUnavailableError,
} from '#services/cart_service'
import MediaService from '#services/media_service'
import { addCartItemValidator, updateCartItemValidator } from '#validators/cart_validator'
import { errors as httpErrors, type HttpContext } from '@adonisjs/core/http'

function parseNumericId(rawId: unknown, request: HttpContext['request']): string {
  const id = String(rawId ?? '')
  if (!/^\d+$/.test(id)) {
    throw new httpErrors.E_ROUTE_NOT_FOUND([request.method(), request.url()])
  }
  return id
}

function wantsJson(request: HttpContext['request']): boolean {
  return request.accepts(['html', 'json']) === 'json'
}

/**
 * CartController handles buyer-scoped multi-store cart operations.
 * All routes are protected by auth + role:buyer middleware.
 */
export default class CartController {
  async index({ auth, view }: HttpContext) {
    const user = auth.getUserOrFail()
    const cart = await CartService.getGroupedCart(user.id)

    const imageUrls: Record<string, string> = {}
    await Promise.all(
      cart.groups.flatMap((group) =>
        group.items.map(async (item) => {
          if (item.product.imagePath) {
            imageUrls[String(item.product.id)] = await MediaService.getUrl(item.product.imagePath)
          }
        })
      )
    )

    return view.render('pages/cart/index', {
      cart,
      imageUrls,
    })
  }

  async store({ auth, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const payload = await request.validateUsing(addCartItemValidator)

    try {
      const item = await CartService.addItem(user.id, payload.product_id, payload.quantity)

      if (wantsJson(request)) {
        const cart = await CartService.getGroupedCart(user.id)
        return response.status(201).send({ item, cart })
      }

      session.flash('notification', {
        type: 'success',
        message: 'Produk berhasil ditambahkan ke keranjang.',
      })
      return response.redirect().withQs(false).toPath('/cart')
    } catch (error) {
      if (error instanceof InsufficientStockError || error instanceof ProductUnavailableError) {
        if (wantsJson(request)) {
          return response.status(422).send({
            error: {
              code: error.code,
              message: error.message,
            },
          })
        }

        session.flash('notification', {
          type: 'error',
          message: error.message,
        })
        return response.redirect().back()
      }
      throw error
    }
  }

  async update({ auth, params, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const cartItemId = parseNumericId(params.id, request)
    const payload = await request.validateUsing(updateCartItemValidator)

    try {
      const item = await CartService.updateQuantity(user.id, Number(cartItemId), payload.quantity)

      if (wantsJson(request)) {
        const cart = await CartService.getGroupedCart(user.id)
        return response.send({ item, cart })
      }

      session.flash('notification', {
        type: 'success',
        message: 'Jumlah produk diperbarui.',
      })
      return response.redirect().withQs(false).toPath('/cart')
    } catch (error) {
      if (error instanceof InsufficientStockError || error instanceof ProductUnavailableError) {
        if (wantsJson(request)) {
          return response.status(422).send({
            error: {
              code: error.code,
              message: error.message,
            },
          })
        }

        session.flash('notification', {
          type: 'error',
          message: error.message,
        })
        return response.redirect().withQs(false).toPath('/cart')
      }
      throw error
    }
  }

  async destroy({ auth, params, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const cartItemId = parseNumericId(params.id, request)

    await CartService.removeItem(user.id, Number(cartItemId))

    if (wantsJson(request)) {
      const cart = await CartService.getGroupedCart(user.id)
      return response.send({ cart })
    }

    session.flash('notification', {
      type: 'success',
      message: 'Produk berhasil dihapus dari keranjang.',
    })
    return response.redirect().withQs(false).toPath('/cart')
  }
}
