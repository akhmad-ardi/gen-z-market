import vine, { SimpleMessagesProvider } from '@vinejs/vine'

const authMessagesProvider = new SimpleMessagesProvider(
  {
    'required': '{{ field }} wajib diisi.',
    'string': '{{ field }} harus berupa teks.',
    'email': 'Format email tidak valid.',
    'minLength': '{{ field }} minimal {{ min }} karakter.',
    'maxLength': '{{ field }} maksimal {{ max }} karakter.',
    'confirmed': 'Konfirmasi kata sandi tidak cocok.',
    'database.unique': '{{ field }} sudah terdaftar.',
  },
  {
    name: 'Nama lengkap',
    store_name: 'Nama toko',
    city: 'Kota asal pengiriman',
    email: 'Email',
    password: 'Kata sandi',
    password_confirmation: 'Konfirmasi kata sandi',
  }
)

const normalizedEmail = () => vine.string().trim().toLowerCase().email().maxLength(255)

/**
 * Validator for user login credentials.
 */
export const loginValidator = vine.create({
  email: normalizedEmail(),
  password: vine.string().minLength(8).maxLength(255),
})
loginValidator.messagesProvider = authMessagesProvider

/**
 * Validator for buyer registration.
 * Role is intentionally omitted and hardcoded server-side.
 */
export const registerBuyerValidator = vine.create({
  name: vine.string().trim().minLength(2).maxLength(120),
  email: normalizedEmail().unique({ table: 'users', column: 'email' }),
  password: vine.string().minLength(8).maxLength(255).confirmed(),
})
registerBuyerValidator.messagesProvider = authMessagesProvider

/**
 * Validator for seller registration and initial store setup.
 * Role is intentionally omitted and hardcoded server-side.
 */
export const registerSellerValidator = vine.create({
  name: vine.string().trim().minLength(2).maxLength(120),
  store_name: vine.string().trim().minLength(2).maxLength(120),
  city: vine.string().trim().minLength(2).maxLength(100),
  email: normalizedEmail().unique({ table: 'users', column: 'email' }),
  password: vine.string().minLength(8).maxLength(255),
})
registerSellerValidator.messagesProvider = authMessagesProvider
