import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'home': { paramsTuple?: []; params?: {} }
    'auth.login.show': { paramsTuple?: []; params?: {} }
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.register.buyer.show': { paramsTuple?: []; params?: {} }
    'auth.register.buyer': { paramsTuple?: []; params?: {} }
    'auth.register.seller.show': { paramsTuple?: []; params?: {} }
    'auth.register.seller': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'cart.index': { paramsTuple?: []; params?: {} }
    'seller.dashboard': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'home': { paramsTuple?: []; params?: {} }
    'auth.login.show': { paramsTuple?: []; params?: {} }
    'auth.register.buyer.show': { paramsTuple?: []; params?: {} }
    'auth.register.seller.show': { paramsTuple?: []; params?: {} }
    'cart.index': { paramsTuple?: []; params?: {} }
    'seller.dashboard': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'home': { paramsTuple?: []; params?: {} }
    'auth.login.show': { paramsTuple?: []; params?: {} }
    'auth.register.buyer.show': { paramsTuple?: []; params?: {} }
    'auth.register.seller.show': { paramsTuple?: []; params?: {} }
    'cart.index': { paramsTuple?: []; params?: {} }
    'seller.dashboard': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.register.buyer': { paramsTuple?: []; params?: {} }
    'auth.register.seller': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}