/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { authThrottle } from '#start/limiter'
import router from '@adonisjs/core/services/router'

const AuthController = () => import('#controllers/auth_controller')

router.on('/').render('pages/home').as('home')

router
  .group(() => {
    router.get('/login', [AuthController, 'showLogin']).as('auth.login.show')
    router.post('/login', [AuthController, 'login']).use(authThrottle).as('auth.login')

    router
      .get('/register/buyer', [AuthController, 'showRegisterBuyer'])
      .as('auth.register.buyer.show')
    router
      .post('/register/buyer', [AuthController, 'registerBuyer'])
      .use(authThrottle)
      .as('auth.register.buyer')

    router
      .get('/register/seller', [AuthController, 'showRegisterSeller'])
      .as('auth.register.seller.show')
    router
      .post('/register/seller', [AuthController, 'registerSeller'])
      .use(authThrottle)
      .as('auth.register.seller')
  })
  .use(middleware.guest())

router
  .group(() => {
    router.post('/logout', [AuthController, 'logout']).as('auth.logout')
    // shortcut: placeholder route until T1.5 adds RoleMiddleware and T2.5 replaces with full dashboard
    router
      .get('/seller/dashboard', async ({ auth, view }) => {
        const user = auth.getUserOrFail()
        await user.load('store')
        return view.render('pages/seller/dashboard', { store: user.store })
      })
      .as('seller.dashboard')
  })
  .use(middleware.auth())
