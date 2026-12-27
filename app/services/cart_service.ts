import Cart from '#models/cart'
import CartItem from '#models/cart_item'
import Product from '#models/product'
import type Store from '#models/store'
import { Exception } from '@adonisjs/core/exceptions'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

/**
 * Raised when requested cart quantity exceeds the product's current stock.
 */
export class InsufficientStockError extends Exception {
  static status = 422
  static code = 'E_INSUFFICIENT_STOCK'

  constructor(
    readonly productName: string,
    readonly availableStock: number,
    readonly requestedQuantity: number
  ) {
    super(
      `Stok produk "${productName}" tidak mencukupi. Tersedia ${availableStock} unit (diminta: ${requestedQuantity}).`,
      { status: 422, code: 'E_INSUFFICIENT_STOCK' }
    )
  }
}

/**
 * Raised when a product cannot be added or updated in the cart (inactive, deleted, or out of stock).
 */
export class ProductUnavailableError extends Exception {
  static status = 422
  static code = 'E_PRODUCT_UNAVAILABLE'

  constructor(
    readonly productName: string,
    message?: string
  ) {
    super(message ?? `Produk "${productName}" sedang tidak tersedia untuk dibeli.`, {
      status: 422,
      code: 'E_PRODUCT_UNAVAILABLE',
    })
  }
}

export interface GroupedCartItem {
  cartItem: CartItem
  product: Product
  quantity: number
  unitPrice: number
  lineTotal: number
  isUnavailable: boolean
  unavailableReason: string | null
}

export interface GroupedCartStore {
  store: Store
  items: GroupedCartItem[]
  subtotal: number
  hasUnavailableItems: boolean
}

export interface GroupedCart {
  groups: GroupedCartStore[]
  totalStores: number
  totalItems: number
  grandTotal: number
  hasUnavailableItems: boolean
}

function assertPositiveIntegerQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new Exception('Jumlah pembelian harus bilangan bulat minimal 1.', {
      status: 422,
      code: 'E_INVALID_QUANTITY',
    })
  }
}

function resolveUnavailableReason(product: Product, quantity: number): string | null {
  if (product.deletedAt !== null) {
    return 'Produk sudah dihapus oleh penjual'
  }
  if (product.status !== 'active') {
    return 'Produk dinonaktifkan oleh penjual'
  }
  if (product.stock <= 0) {
    return 'Stok produk habis'
  }
  if (product.stock < quantity) {
    return `Stok tersisa ${product.stock} unit (di keranjang: ${quantity})`
  }
  return null
}

/**
 * CartService handles buyer cart mutations and multi-store grouping for checkout.
 */
export default class CartService {
  static async addItem(
    buyerId: bigint | number,
    productId: bigint | number,
    quantity: number
  ): Promise<CartItem> {
    assertPositiveIntegerQuantity(quantity)

    const product = await Product.query().where('id', String(productId)).firstOrFail()

    if (product.status !== 'active' || product.deletedAt !== null || product.stock <= 0) {
      throw new ProductUnavailableError(product.name)
    }

    return db.transaction(async (trx) => {
      const cart = await Cart.firstOrCreate({ buyerId }, { buyerId }, { client: trx })

      const existing = await CartItem.query({ client: trx })
        .where('cart_id', String(cart.id))
        .where('product_id', String(product.id))
        .first()

      const nextQuantity = (existing?.quantity ?? 0) + quantity
      if (nextQuantity > product.stock) {
        throw new InsufficientStockError(product.name, product.stock, nextQuantity)
      }

      let cartItem: CartItem
      if (existing) {
        existing.quantity = nextQuantity
        cartItem = await existing.useTransaction(trx).save()
      } else {
        cartItem = await CartItem.create(
          {
            cartId: cart.id,
            productId: product.id,
            quantity: nextQuantity,
          },
          { client: trx }
        )
      }

      cart.updatedAt = DateTime.now()
      await cart.useTransaction(trx).save()

      return cartItem
    })
  }

  static async updateQuantity(
    buyerId: bigint | number,
    cartItemId: bigint | number,
    quantity: number
  ): Promise<CartItem> {
    assertPositiveIntegerQuantity(quantity)

    const cart = await Cart.query().where('buyer_id', String(buyerId)).firstOrFail()
    const cartItem = await CartItem.query()
      .where('cart_id', String(cart.id))
      .where('id', String(cartItemId))
      .preload('product')
      .firstOrFail()

    const { product } = cartItem
    if (product.status !== 'active' || product.deletedAt !== null || product.stock <= 0) {
      throw new ProductUnavailableError(product.name)
    }
    if (quantity > product.stock) {
      throw new InsufficientStockError(product.name, product.stock, quantity)
    }

    cartItem.quantity = quantity
    await cartItem.save()

    cart.updatedAt = DateTime.now()
    await cart.save()

    return cartItem
  }

  static async removeItem(buyerId: bigint | number, cartItemId: bigint | number): Promise<void> {
    const cart = await Cart.query().where('buyer_id', String(buyerId)).firstOrFail()
    const cartItem = await CartItem.query()
      .where('cart_id', String(cart.id))
      .where('id', String(cartItemId))
      .firstOrFail()

    await cartItem.delete()

    cart.updatedAt = DateTime.now()
    await cart.save()
  }

  static async getGroupedCart(buyerId: bigint | number): Promise<GroupedCart> {
    const cart = await Cart.query().where('buyer_id', String(buyerId)).first()
    if (!cart) {
      return {
        groups: [],
        totalStores: 0,
        totalItems: 0,
        grandTotal: 0,
        hasUnavailableItems: false,
      }
    }

    const cartItems = await CartItem.query()
      .where('cart_id', String(cart.id))
      .preload('product', (productQuery) => productQuery.preload('store'))
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')

    const groupsMap = new Map<string, GroupedCartStore>()
    let totalItems = 0
    let grandTotal = 0
    let hasUnavailableItems = false

    for (const cartItem of cartItems) {
      const { product } = cartItem
      const { store } = product
      const storeKey = String(store.id)

      const unitPrice = Number(product.price)
      const lineTotal = unitPrice * cartItem.quantity
      const unavailableReason = resolveUnavailableReason(product, cartItem.quantity)
      const isUnavailable = unavailableReason !== null

      let group = groupsMap.get(storeKey)
      if (!group) {
        group = {
          store,
          items: [],
          subtotal: 0,
          hasUnavailableItems: false,
        }
        groupsMap.set(storeKey, group)
      }

      group.items.push({
        cartItem,
        product,
        quantity: cartItem.quantity,
        unitPrice,
        lineTotal,
        isUnavailable,
        unavailableReason,
      })
      group.subtotal += lineTotal
      if (isUnavailable) {
        group.hasUnavailableItems = true
        hasUnavailableItems = true
      }

      totalItems += cartItem.quantity
      grandTotal += lineTotal
    }

    return {
      groups: Array.from(groupsMap.values()),
      totalStores: groupsMap.size,
      totalItems,
      grandTotal,
      hasUnavailableItems,
    }
  }
}
