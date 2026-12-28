import { OrderItemSchema } from '#database/schema'
import Order from '#models/order'
import Product from '#models/product'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

/**
 * OrderItem model represents an immutable product snapshot inside an order.
 */
export default class OrderItem extends OrderItemSchema {
  @belongsTo(() => Order, { foreignKey: 'orderId' })
  declare order: BelongsTo<typeof Order>

  @belongsTo(() => Product, { foreignKey: 'productId' })
  declare product: BelongsTo<typeof Product>
}
