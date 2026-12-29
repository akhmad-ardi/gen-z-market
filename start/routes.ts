/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { authThrottle, checkoutThrottle } from '#start/limiter'
import router from '@adonisjs/core/services/router'

const AuthController = () => import('#controllers/auth_controller')
const CartController = () => import('#controllers/cart_controller')
const CatalogController = () => import('#controllers/catalog_controller')
const CheckoutController = () => import('#controllers/checkout_controller')
const HealthController = () => import('#controllers/health_controller')
const BuyerOrdersController = () => import('#controllers/buyer/orders_controller')
const StoresController = () => import('#controllers/stores_controller')
const SellerDashboardController = () => import('#controllers/seller/dashboard_controller')
const SellerOrdersController = () => import('#controllers/seller/orders_controller')
const SellerProductsController = () => import('#controllers/seller/products_controller')
const SellerStoreController = () => import('#controllers/seller/store_controller')

router.get('/health', [HealthController, 'index']).as('health')
router.get('/', [CatalogController, 'index']).as('home')
router.get('/products/:slug', [CatalogController, 'show']).as('products.show')
router.get('/stores/:slug', [StoresController, 'show']).as('stores.show')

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

    router
      .group(() => {
        router.get('/cart', [CartController, 'index']).as('cart.index')
        router.post('/cart/items', [CartController, 'store']).as('cart.items.store')
        router.patch('/cart/items/:id', [CartController, 'update']).as('cart.items.update')
        router.delete('/cart/items/:id', [CartController, 'destroy']).as('cart.items.destroy')

        router.get('/checkout', [CheckoutController, 'index']).as('checkout.index')
        router
          .post('/checkout', [CheckoutController, 'store'])
          .use(checkoutThrottle)
          .as('checkout.store')

        router.get('/orders', [BuyerOrdersController, 'index']).as('orders.index')
        router.post('/orders/:id/pay', [BuyerOrdersController, 'pay']).as('orders.pay')
        router.post('/orders/:id/confirm', [BuyerOrdersController, 'confirm']).as('orders.confirm')
      })
      .use(middleware.role({ role: 'buyer' }))

    router
      .group(() => {
        router.get('/dashboard', [SellerDashboardController, 'index']).as('seller.dashboard')

        router.get('/store', [SellerStoreController, 'edit']).as('seller.store.edit')
        router.patch('/store', [SellerStoreController, 'update']).as('seller.store.update')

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

        router.get('/orders', [SellerOrdersController, 'index']).as('seller.orders.index')
        router.post('/orders/:id/ship', [SellerOrdersController, 'ship']).as('seller.orders.ship')
        router
          .post('/orders/:id/cancel', [SellerOrdersController, 'cancel'])
          .as('seller.orders.cancel')
      })
      .prefix('/seller')
      .use(middleware.role({ role: 'seller' }))
  })
  .use(middleware.auth())
