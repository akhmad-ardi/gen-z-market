import { ProductSchema } from '#database/schema'
import Category from '#models/category'
import Store from '#models/store'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

/**
 * Product model represents a seller's product listing in GenZMarket.
 */
export default class Product extends ProductSchema {
  @belongsTo(() => Store, { foreignKey: 'storeId' })
  declare store: BelongsTo<typeof Store>

  @belongsTo(() => Category, { foreignKey: 'categoryId' })
  declare category: BelongsTo<typeof Category>
}
