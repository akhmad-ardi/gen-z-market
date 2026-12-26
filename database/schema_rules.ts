import { type SchemaRules } from '@adonisjs/lucid/types/schema_generator'

export default {
  tables: {
    users: {
      columns: {
        role: {
          tsType: `'buyer' | 'seller'`,
          decorators: [{ name: '@column' }],
        },
      },
    },
    products: {
      columns: {
        status: {
          tsType: `'active' | 'inactive'`,
          decorators: [{ name: '@column' }],
        },
      },
    },
  },
} satisfies SchemaRules
