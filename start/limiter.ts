/*
|--------------------------------------------------------------------------
| Define HTTP limiters
|--------------------------------------------------------------------------
|
| The "limiter.define" method creates an HTTP middleware to apply rate
| limits on a route or a group of routes. Feel free to define as many
| throttle middleware as needed.
|
*/

import limiter from '@adonisjs/limiter/services/main'

export const throttle = limiter.define('global', () => {
  return limiter.allowRequests(10).every('1 minute')
})

export const authThrottle = limiter.define('auth', (ctx) => {
  return limiter
    .allowRequests(10)
    .every('1 minute')
    .usingKey(`auth_ip_${ctx.request.ip()}`)
    .limitExceeded((error) => {
      error.setMessage('Terlalu banyak percobaan. Coba lagi dalam 60 detik.')
    })
})

export const checkoutThrottle = limiter.define('checkout', (ctx) => {
  const userId = ctx.auth.user?.id
  const key = userId ? `checkout_user_${userId}` : `checkout_ip_${ctx.request.ip()}`
  return limiter
    .allowRequests(5)
    .every('1 minute')
    .usingKey(key)
    .limitExceeded((error) => {
      error.setMessage('Terlalu banyak percobaan checkout. Coba lagi dalam 60 detik.')
    })
})
