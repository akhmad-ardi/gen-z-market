import { Exception } from '@adonisjs/core/exceptions'

/**
 * Raised during checkout when a cart product is missing, inactive, or soft-deleted.
 */
export default class ProductUnavailableException extends Exception {
  static status = 409
  static code = 'E_PRODUCT_UNAVAILABLE'

  constructor(
    readonly productId: bigint | number,
    readonly productName: string,
    message?: string
  ) {
    super(message ?? `Produk '${productName}' sedang tidak tersedia untuk dibeli.`, {
      status: 409,
      code: 'E_PRODUCT_UNAVAILABLE',
    })
  }
}
