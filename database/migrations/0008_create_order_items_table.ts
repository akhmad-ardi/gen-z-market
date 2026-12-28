import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'order_items'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table
        .bigInteger('order_id')
        .notNullable()
        .references('id')
        .inTable('orders')
        .onDelete('CASCADE')
      table
        .bigInteger('product_id')
        .notNullable()
        .references('id')
        .inTable('products')
        .onDelete('RESTRICT')
      table.string('product_name_snapshot', 160).notNullable()
      table.bigInteger('unit_price_snapshot').notNullable()
      table.integer('quantity').notNullable()
      table.bigInteger('subtotal').notNullable()

      table.check('quantity > 0', {}, 'order_items_quantity_check')
      table.check('unit_price_snapshot > 0', {}, 'order_items_unit_price_check')
      table.check('subtotal > 0', {}, 'order_items_subtotal_check')
    })

    this.schema.raw('CREATE INDEX idx_order_items_order_id ON order_items (order_id)')
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
