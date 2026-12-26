import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

type AllowedRole = 'buyer' | 'seller'

/**
 * RoleMiddleware enforces strict dual-role RBAC isolation between
 * buyer and seller routes.
 */
export default class RoleMiddleware {
  async handle(
    { auth, logger, request, response, view }: HttpContext,
    next: NextFn,
    options: { role: AllowedRole }
  ) {
    const user = auth.getUserOrFail()

    if (user.role !== options.role) {
      logger.warn(
        {
          event: 'auth.rbac_denied',
          userId: user.id,
          role: user.role,
          requiredRole: options.role,
          url: request.url(),
        },
        'RBAC role access denied'
      )

      const message =
        options.role === 'seller'
          ? 'Halaman ini khusus untuk akun Penjual'
          : 'Halaman ini khusus untuk akun Pembeli'

      if (request.accepts(['html', 'json']) === 'json') {
        return response.forbidden({
          error: {
            code: 'E_FORBIDDEN_ROLE',
            message,
          },
        })
      }

      if (user.role === 'seller') {
        await user.load('store')
      }

      const html = await view.render('pages/errors/403', {
        currentRole: user.role,
        requiredRole: options.role,
        heading: message,
        userEmail: user.email,
        requestedPath: request.url(),
        store: user.role === 'seller' ? user.store : null,
      })

      return response.status(403).send(html)
    }

    return next()
  }
}
