import { CartSchema } from '#database/schema'
import CartItem from '#models/cart_item'
import User from '#models/user'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'

/**
 * Cart model represents a buyer's persistent shopping cart (1:1 with buyer User).
 */
export default class Cart extends CartSchema {
  @belongsTo(() => User, { foreignKey: 'buyerId' })
  declare buyer: BelongsTo<typeof User>

  @hasMany(() => CartItem, { foreignKey: 'cartId' })
  declare items: HasMany<typeof CartItem>
}
