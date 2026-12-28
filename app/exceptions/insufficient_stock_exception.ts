import { Exception } from '@adonisjs/core/exceptions'

/**
 * Raised during checkout when a product's locked stock is less than the requested quantity.
 */
export default class InsufficientStockException extends Exception {
  static status = 409
  static code = 'E_INSUFFICIENT_STOCK'

  constructor(
    readonly productId: bigint | number,
    readonly productName: string,
    readonly availableStock: number,
    readonly requestedQuantity: number
  ) {
    super(`Stok tidak mencukupi untuk '${productName}' (tersisa ${availableStock})`, {
      status: 409,
      code: 'E_INSUFFICIENT_STOCK',
    })
  }
}
