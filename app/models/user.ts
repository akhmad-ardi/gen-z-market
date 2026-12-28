import { UserSchema } from '#database/schema'
import Cart from '#models/cart'
import Order from '#models/order'
import Store from '#models/store'
import { withAuthFinder } from '@adonisjs/auth/mixins/lucid'
import { compose } from '@adonisjs/core/helpers'
import hash from '@adonisjs/core/services/hash'
import { hasMany, hasOne } from '@adonisjs/lucid/orm'
import type { HasMany, HasOne } from '@adonisjs/lucid/types/relations'

const AuthFinder = withAuthFinder(() => hash.use('scrypt'), {
  uids: ['email'],
  passwordColumnName: 'password',
})

/**
 * User model represents a buyer or seller account in the application.
 * It extends UserSchema and includes scrypt authentication capabilities
 * through the withAuthFinder mixin.
 */
export default class User extends compose(UserSchema, AuthFinder) {
  @hasOne(() => Store, { foreignKey: 'ownerId' })
  declare store: HasOne<typeof Store>

  @hasOne(() => Cart, { foreignKey: 'buyerId' })
  declare cart: HasOne<typeof Cart>

  @hasMany(() => Order, { foreignKey: 'buyerId' })
  declare orders: HasMany<typeof Order>

  /**
   * Get the user's initials from their name or email.
   * Returns the first letter of first and last name if available,
   * otherwise returns the first two characters of the name or email username.
   */
  get initials() {
    const [first, last] = this.name ? this.name.trim().split(/\s+/) : this.email.split('@')
    if (first && last) {
      return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
    }
    return `${first.slice(0, 2)}`.toUpperCase()
  }
}
