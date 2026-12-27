import { CartItemSchema } from '#database/schema'
import Cart from '#models/cart'
import Product from '#models/product'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

/**
 * CartItem model represents a single product line inside a buyer's cart.
 */
export default class CartItem extends CartItemSchema {
  @belongsTo(() => Cart, { foreignKey: 'cartId' })
  declare cart: BelongsTo<typeof Cart>

  @belongsTo(() => Product, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof Product>
}
