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
const SellerProductsController = () => import('#controllers/seller/products_controller')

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

    // shortcut: placeholder route until T3.4 implements full multi-store cart
    router
      .get('/cart', ({ view }) => view.render('pages/buyer/cart_placeholder'))
      .use(middleware.role({ role: 'buyer' }))
      .as('cart.index')

    // shortcut: placeholder route until T2.5 replaces with full dashboard
    router
      .group(() => {
        router
          .get('/dashboard', async ({ auth, view }) => {
            const user = auth.getUserOrFail()
            await user.load('store')
            return view.render('pages/seller/dashboard', { store: user.store })
          })
          .as('seller.dashboard')

        router.get('/products', [SellerProductsController, 'index']).as('seller.products.index')
        router
          .get('/products/create', [SellerProductsController, 'create'])
          .as('seller.products.create')
        router.post('/products', [SellerProductsController, 'store']).as('seller.products.store')
        router
          .get('/products/:id/edit', [SellerProductsController, 'edit'])
          .as('seller.products.edit')
        router
          .patch('/products/:id', [SellerProductsController, 'update'])
          .as('seller.products.update')
        router
          .patch('/products/:id/toggle', [SellerProductsController, 'toggleStatus'])
          .as('seller.products.toggle')
        router
          .delete('/products/:id', [SellerProductsController, 'destroy'])
          .as('seller.products.destroy')
      })
      .prefix('/seller')
      .use(middleware.role({ role: 'seller' }))
  })
  .use(middleware.auth())
