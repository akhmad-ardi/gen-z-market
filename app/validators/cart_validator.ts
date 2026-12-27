import vine, { SimpleMessagesProvider } from '@vinejs/vine'

const cartMessagesProvider = new SimpleMessagesProvider(
  {
    required: '{{ field }} wajib diisi.',
    number: '{{ field }} harus berupa angka.',
    withoutDecimals: '{{ field }} harus berupa bilangan bulat.',
    positive: '{{ field }} tidak valid.',
    min: '{{ field }} minimal {{ min }}.',
  },
  {
    product_id: 'Produk',
    quantity: 'Jumlah pembelian',
  }
)

/**
 * Validator for adding a product into the authenticated buyer's cart.
 */
export const addCartItemValidator = vine.create({
  product_id: vine.number().withoutDecimals().positive(),
  quantity: vine.number().withoutDecimals().min(1),
})
addCartItemValidator.messagesProvider = cartMessagesProvider

/**
 * Validator for updating a cart item's quantity.
 */
export const updateCartItemValidator = vine.create({
  quantity: vine.number().withoutDecimals().min(1),
})
updateCartItemValidator.messagesProvider = cartMessagesProvider
