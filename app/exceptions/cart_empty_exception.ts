import { Exception } from '@adonisjs/core/exceptions'

/**
 * Raised when a buyer attempts to execute checkout with no items in their cart.
 */
export default class CartEmptyException extends Exception {
  static status = 422
  static code = 'E_CART_EMPTY'

  constructor(message = 'Keranjang belanja Anda masih kosong.') {
    super(message, { status: 422, code: 'E_CART_EMPTY' })
  }
}
