import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'products'

  async up() {
    const isPostgres = this.db.dialect.name === 'postgres'

    if (isPostgres) {
      this.schema.raw('CREATE EXTENSION IF NOT EXISTS pg_trgm')
    }

    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table
        .bigInteger('store_id')
        .notNullable()
        .references('id')
        .inTable('stores')
        .onDelete('RESTRICT')
      table
        .integer('category_id')
        .notNullable()
        .references('id')
        .inTable('categories')
        .onDelete('RESTRICT')
      table.string('name', 160).notNullable()
      table.string('slug', 200).notNullable().unique()
      table.text('description').notNullable()
      table.bigInteger('price').notNullable()
      table.integer('stock').notNullable().defaultTo(0)
      table
        .string('status', 16)
        .notNullable()
        .defaultTo('active')
        .checkIn(['active', 'inactive'], 'products_status_check')
      table.string('image_path', 255).nullable()
      table.timestamp('deleted_at', { useTz: true }).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
      table.timestamp('updated_at', { useTz: true }).nullable()

      table.check('price > 0', {}, 'products_price_check')
      table.check('stock >= 0', {}, 'products_stock_check')
    })

    this.schema.raw(
      'CREATE INDEX idx_products_catalog_active ON products (status, category_id, price, created_at DESC)'
    )
    this.schema.raw(
      'CREATE INDEX idx_products_store_status ON products (store_id, status, created_at DESC)'
    )

    if (isPostgres) {
      this.schema.raw(
        'CREATE INDEX idx_products_name_trgm ON products USING GIN (name gin_trgm_ops)'
      )
    }
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
