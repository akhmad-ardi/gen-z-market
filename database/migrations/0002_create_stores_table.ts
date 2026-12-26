import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'stores'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.bigIncrements('id')
      table
        .bigInteger('owner_id')
        .notNullable()
        .unique()
        .references('id')
        .inTable('users')
        .onDelete('RESTRICT')
      table.string('name', 120).notNullable()
      table.string('slug', 160).notNullable().unique()
      table.string('city', 100).notNullable()
      table.text('description').nullable()
      table.string('logo_path', 255).nullable()

      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
      table.timestamp('updated_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
