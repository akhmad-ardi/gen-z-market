import vine, { SimpleMessagesProvider } from '@vinejs/vine'

const checkoutMessagesProvider = new SimpleMessagesProvider(
  {
    required: '{{ field }} wajib diisi.',
    string: '{{ field }} harus berupa teks.',
    minLength: '{{ field }} minimal {{ min }} karakter.',
    maxLength: '{{ field }} maksimal {{ max }} karakter.',
    regex: 'Format {{ field }} tidak valid.',
    enum: '{{ field }} tidak valid.',
  },
  {
    idempotency_key: 'Kunci checkout',
    recipient_name: 'Nama penerima',
    recipient_phone: 'Nomor HP aktif',
    shipping_address: 'Alamat lengkap',
    shipping_city: 'Kota/Kabupaten',
    shipping_postal_code: 'Kode pos',
    payment_method: 'Metode pembayaran',
  }
)

/**
 * Validator for buyer split-order checkout submission.
 */
export const checkoutValidator = vine.create({
  idempotency_key: vine.string().trim().minLength(1).maxLength(64),
  recipient_name: vine.string().trim().minLength(2).maxLength(120),
  recipient_phone: vine.string().trim().minLength(8).maxLength(24),
  shipping_address: vine.string().trim().minLength(5).maxLength(500),
  shipping_city: vine.string().trim().minLength(2).maxLength(100),
  shipping_postal_code: vine
    .string()
    .trim()
    .regex(/^\d{5}$/),
  payment_method: vine.enum(['sandbox_va', 'sandbox_qris'] as const).optional(),
})
checkoutValidator.messagesProvider = checkoutMessagesProvider
