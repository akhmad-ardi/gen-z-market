import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'products.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'stores.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'auth.login.show': { paramsTuple?: []; params?: {} }
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.register.buyer.show': { paramsTuple?: []; params?: {} }
    'auth.register.buyer': { paramsTuple?: []; params?: {} }
    'auth.register.seller.show': { paramsTuple?: []; params?: {} }
    'auth.register.seller': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'cart.index': { paramsTuple?: []; params?: {} }
    'cart.items.store': { paramsTuple?: []; params?: {} }
    'cart.items.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cart.items.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'checkout.index': { paramsTuple?: []; params?: {} }
    'checkout.store': { paramsTuple?: []; params?: {} }
    'orders.index': { paramsTuple?: []; params?: {} }
    'orders.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'orders.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.dashboard': { paramsTuple?: []; params?: {} }
    'seller.store.edit': { paramsTuple?: []; params?: {} }
    'seller.store.update': { paramsTuple?: []; params?: {} }
    'seller.products.index': { paramsTuple?: []; params?: {} }
    'seller.products.create': { paramsTuple?: []; params?: {} }
    'seller.products.store': { paramsTuple?: []; params?: {} }
    'seller.products.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.products.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.products.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.products.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.orders.index': { paramsTuple?: []; params?: {} }
    'seller.orders.ship': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.orders.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  GET: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'products.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'stores.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'auth.login.show': { paramsTuple?: []; params?: {} }
    'auth.register.buyer.show': { paramsTuple?: []; params?: {} }
    'auth.register.seller.show': { paramsTuple?: []; params?: {} }
    'cart.index': { paramsTuple?: []; params?: {} }
    'checkout.index': { paramsTuple?: []; params?: {} }
    'orders.index': { paramsTuple?: []; params?: {} }
    'seller.dashboard': { paramsTuple?: []; params?: {} }
    'seller.store.edit': { paramsTuple?: []; params?: {} }
    'seller.products.index': { paramsTuple?: []; params?: {} }
    'seller.products.create': { paramsTuple?: []; params?: {} }
    'seller.products.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.orders.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'products.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'stores.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'auth.login.show': { paramsTuple?: []; params?: {} }
    'auth.register.buyer.show': { paramsTuple?: []; params?: {} }
    'auth.register.seller.show': { paramsTuple?: []; params?: {} }
    'cart.index': { paramsTuple?: []; params?: {} }
    'checkout.index': { paramsTuple?: []; params?: {} }
    'orders.index': { paramsTuple?: []; params?: {} }
    'seller.dashboard': { paramsTuple?: []; params?: {} }
    'seller.store.edit': { paramsTuple?: []; params?: {} }
    'seller.products.index': { paramsTuple?: []; params?: {} }
    'seller.products.create': { paramsTuple?: []; params?: {} }
    'seller.products.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.orders.index': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.register.buyer': { paramsTuple?: []; params?: {} }
    'auth.register.seller': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'cart.items.store': { paramsTuple?: []; params?: {} }
    'checkout.store': { paramsTuple?: []; params?: {} }
    'orders.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'orders.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.products.store': { paramsTuple?: []; params?: {} }
    'seller.orders.ship': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.orders.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  PATCH: {
    'cart.items.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.store.update': { paramsTuple?: []; params?: {} }
    'seller.products.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.products.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  DELETE: {
    'cart.items.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seller.products.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}