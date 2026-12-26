import Store from '#models/store'
import User from '#models/user'
import {
  loginValidator,
  registerBuyerValidator,
  registerSellerValidator,
} from '#validators/auth_validator'
import { errors as authErrors } from '@adonisjs/auth'
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { randomBytes } from 'node:crypto'

/**
 * AuthController handles dual-role login, buyer/seller registration,
 * and session logout.
 */
export default class AuthController {
  showLogin({ view }: HttpContext) {
    return view.render('pages/auth/login')
  }

  showRegisterBuyer({ view }: HttpContext) {
    return view.render('pages/auth/register_buyer')
  }

  showRegisterSeller({ view }: HttpContext) {
    return view.render('pages/auth/register_seller')
  }

  async login({ request, auth, response }: HttpContext) {
    const { email, password } = await request.validateUsing(loginValidator)

    let user: User
    try {
      user = await User.verifyCredentials(email, password)
    } catch (error) {
      if (error instanceof authErrors.E_INVALID_CREDENTIALS) {
        error.message = 'Email atau kata sandi tidak sesuai.'
      }
      throw error
    }

    await auth.use('web').login(user)

    return response.redirect(user.role === 'seller' ? '/seller/dashboard' : '/')
  }

  async registerBuyer({ request, auth, response }: HttpContext) {
    const payload = await request.validateUsing(registerBuyerValidator)

    // Role is hardcoded on the server; never accept role from request body.
    const user = await User.create({
      name: payload.name,
      email: payload.email,
      password: payload.password,
      role: 'buyer',
    })

    await auth.use('web').login(user)

    return response.redirect('/')
  }

  async registerSeller({ request, auth, response }: HttpContext) {
    const payload = await request.validateUsing(registerSellerValidator)

    const user = await db.transaction(async (trx) => {
      const createdUser = await User.create(
        {
          name: payload.name,
          email: payload.email,
          password: payload.password,
          role: 'seller',
        },
        { client: trx }
      )

      const slug = await this.generateUniqueStoreSlug(payload.store_name, trx)

      await Store.create(
        {
          ownerId: createdUser.id,
          name: payload.store_name,
          slug,
          city: payload.city,
        },
        { client: trx }
      )

      return createdUser
    })

    await auth.use('web').login(user)

    return response.redirect('/seller/dashboard')
  }

  async logout({ auth, session, response }: HttpContext) {
    await auth.use('web').logout()
    session.regenerate()

    return response.redirect('/login')
  }

  private async generateUniqueStoreSlug(
    storeName: string,
    trx: TransactionClientContract
  ): Promise<string> {
    const rawSlug = string.slug(storeName, { lower: true, strict: true })
    const baseSlug = (rawSlug || 'toko').slice(0, 140)

    let candidate = baseSlug
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await Store.query({ client: trx }).where('slug', candidate).first()
      if (!existing) {
        return candidate
      }
      candidate = `${baseSlug}-${randomBytes(3).toString('hex')}`
    }

    return `${baseSlug}-${randomBytes(6).toString('hex')}`
  }
}
