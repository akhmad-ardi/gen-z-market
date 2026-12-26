import vine, { SimpleMessagesProvider } from '@vinejs/vine'

const productMessagesProvider = new SimpleMessagesProvider(
  {
    'required': '{{ field }} wajib diisi.',
    'string': '{{ field }} harus berupa teks.',
    'number': '{{ field }} harus berupa angka.',
    'withoutDecimals': '{{ field }} harus berupa bilangan bulat.',
    'positive': '{{ field }} tidak valid.',
    'min': '{{ field }} minimal {{ min }}.',
    'max': '{{ field }} maksimal {{ max }}.',
    'minLength': '{{ field }} minimal {{ min }} karakter.',
    'maxLength': '{{ field }} maksimal {{ max }} karakter.',
    'enum': '{{ field }} tidak valid.',
    'database.exists': '{{ field }} yang dipilih tidak ditemukan.',
  },
  {
    name: 'Nama produk',
    category_id: 'Kategori',
    price: 'Harga',
    stock: 'Stok',
    description: 'Deskripsi produk',
    status: 'Status produk',
  }
)

const productSchema = () => ({
  name: vine.string().trim().minLength(3).maxLength(160),
  category_id: vine
    .number()
    .withoutDecimals()
    .positive()
    .exists({ table: 'categories', column: 'id' }),
  price: vine.number().withoutDecimals().min(1),
  stock: vine.number().withoutDecimals().min(0),
  description: vine.string().trim().minLength(10).maxLength(5000),
  status: vine.enum(['active', 'inactive'] as const).optional(),
})

/**
 * Validator for creating a new seller product.
 * store_id is intentionally omitted and derived strictly from the authenticated seller.
 */
export const createProductValidator = vine.create(productSchema())
createProductValidator.messagesProvider = productMessagesProvider

/**
 * Validator for updating an existing seller product.
 * store_id is intentionally omitted and derived strictly from the authenticated seller.
 */
export const updateProductValidator = vine.create(productSchema())
updateProductValidator.messagesProvider = productMessagesProvider
