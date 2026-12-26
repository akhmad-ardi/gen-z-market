import type Product from '#models/product'
import type User from '#models/user'
import { AuthorizationResponse, BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'

/**
 * ProductPolicy enforces store-level ownership (anti-IDOR) on seller product mutations.
 */
export default class ProductPolicy extends BasePolicy {
  async manage(user: User, product: Product): Promise<AuthorizerResponse> {
    if (user.role !== 'seller') {
      return AuthorizationResponse.deny('Halaman ini khusus untuk akun Penjual.', 403)
    }

    const store = user.store ?? (await user.related('store').query().first())
    if (!store) {
      return AuthorizationResponse.deny('Anda tidak memiliki akses ke produk ini.', 403)
    }

    if (String(product.storeId) !== String(store.id)) {
      return AuthorizationResponse.deny('Anda tidak memiliki akses ke produk milik toko lain.', 403)
    }

    return true
  }
}
