import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'orders'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table.string('order_code', 32).notNullable().unique()
      table.uuid('checkout_group_id').notNullable()
      table.string('idempotency_key', 64).notNullable()
      table
        .bigInteger('buyer_id')
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('RESTRICT')
      table
        .bigInteger('store_id')
        .notNullable()
        .references('id')
        .inTable('stores')
        .onDelete('RESTRICT')
      table
        .string('status', 24)
        .notNullable()
        .defaultTo('pending_payment')
        .checkIn(
          ['pending_payment', 'processing', 'shipped', 'completed', 'cancelled'],
          'orders_status_check'
        )
      table.bigInteger('total_amount').notNullable()

      table.string('recipient_name', 120).notNullable()
      table.string('recipient_phone', 24).notNullable()
      table.text('shipping_address').notNullable()
      table.string('shipping_city', 100).notNullable()
      table.string('shipping_postal_code', 16).notNullable()

      table.string('tracking_number', 64).nullable()
      table.string('cancel_reason', 120).nullable()

      table.timestamp('payment_expires_at', { useTz: true }).notNullable()
      table.timestamp('paid_at', { useTz: true }).nullable()
      table.timestamp('shipped_at', { useTz: true }).nullable()
      table.timestamp('completed_at', { useTz: true }).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.unique(['buyer_id', 'store_id', 'idempotency_key'], {
        indexName: 'orders_buyer_store_idempotency_unique',
      })
      table.check('total_amount > 0', {}, 'orders_total_amount_check')
    })

    this.schema.raw(
      'CREATE INDEX idx_orders_buyer_status ON orders (buyer_id, status, created_at DESC)'
    )
    this.schema.raw(
      'CREATE INDEX idx_orders_store_status ON orders (store_id, status, created_at DESC)'
    )
    this.schema.raw(
      "CREATE INDEX idx_orders_pending_expiry ON orders (payment_expires_at) WHERE status = 'pending_payment'"
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
