import { StoreSchema } from '#database/schema'
import Product from '#models/product'
import User from '#models/user'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'

/**
 * Store model represents a seller's storefront in GenZMarket.
 */
export default class Store extends StoreSchema {
  @belongsTo(() => User, { foreignKey: 'ownerId' })
  declare owner: BelongsTo<typeof User>

  @hasMany(() => Product, { foreignKey: 'storeId' })
  declare products: HasMany<typeof Product>
}
