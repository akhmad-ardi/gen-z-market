import { OrderSchema } from '#database/schema'
import OrderItem from '#models/order_item'
import Store from '#models/store'
import User from '#models/user'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'

export type OrderStatus = OrderSchema['status']

/**
 * Order model represents a single per-store order created from a checkout session.
 */
export default class Order extends OrderSchema {
  @belongsTo(() => User, { foreignKey: 'buyerId' })
  declare buyer: BelongsTo<typeof User>

  @belongsTo(() => Store, { foreignKey: 'storeId' })
  declare store: BelongsTo<typeof Store>

  @hasMany(() => OrderItem, { foreignKey: 'orderId' })
  declare items: HasMany<typeof OrderItem>
}
