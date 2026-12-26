import { CategorySchema } from '#database/schema'
import Product from '#models/product'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'

/**
 * Category model represents a product category reference in GenZMarket.
 */
export default class Category extends CategorySchema {
  @hasMany(() => Product, { foreignKey: 'categoryId' })
  declare products: HasMany<typeof Product>
}
