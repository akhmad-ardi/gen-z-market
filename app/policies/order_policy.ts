import type Order from '#models/order'
import type User from '#models/user'
import { AuthorizationResponse, BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'

/**
 * OrderPolicy enforces role and ownership checks (anti-IDOR) for buyer and seller order actions.
 */
export default class OrderPolicy extends BasePolicy {
  private assertBuyerOwner(user: User, order: Order, denyMessage: string): AuthorizerResponse {
    if (user.role !== 'buyer') {
      return AuthorizationResponse.deny('Halaman ini khusus untuk akun Pembeli.', 403)
    }

    if (String(order.buyerId) !== String(user.id)) {
      return AuthorizationResponse.deny(denyMessage, 403)
    }

    return true
  }

  private async assertSellerOwner(
    user: User,
    order: Order,
    denyMessage: string
  ): Promise<AuthorizerResponse> {
    if (user.role !== 'seller') {
      return AuthorizationResponse.deny('Halaman ini khusus untuk akun Penjual.', 403)
    }

    const store = user.store ?? (await user.related('store').query().first())
    if (!store) {
      return AuthorizationResponse.deny('Anda tidak memiliki akses ke pesanan ini.', 403)
    }

    if (String(order.storeId) !== String(store.id)) {
      return AuthorizationResponse.deny(denyMessage, 403)
    }

    return true
  }

  viewAsBuyer(user: User, order: Order): AuthorizerResponse {
    return this.assertBuyerOwner(
      user,
      order,
      'Anda tidak memiliki akses ke pesanan milik akun lain.'
    )
  }

  pay(user: User, order: Order): AuthorizerResponse {
    return this.assertBuyerOwner(
      user,
      order,
      'Anda tidak memiliki izin untuk membayar pesanan ini.'
    )
  }

  confirmReceived(user: User, order: Order): AuthorizerResponse {
    return this.assertBuyerOwner(
      user,
      order,
      'Anda tidak memiliki izin untuk mengonfirmasi pesanan ini.'
    )
  }

  async viewAsSeller(user: User, order: Order): Promise<AuthorizerResponse> {
    return this.assertSellerOwner(
      user,
      order,
      'Anda tidak memiliki akses ke pesanan milik toko lain.'
    )
  }

  async ship(user: User, order: Order): Promise<AuthorizerResponse> {
    return this.assertSellerOwner(
      user,
      order,
      'Anda tidak memiliki izin untuk mengirim pesanan milik toko lain.'
    )
  }

  async cancelAsSeller(user: User, order: Order): Promise<AuthorizerResponse> {
    return this.assertSellerOwner(
      user,
      order,
      'Anda tidak memiliki izin untuk membatalkan pesanan milik toko lain.'
    )
  }
}
