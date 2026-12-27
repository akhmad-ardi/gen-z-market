import vine, { SimpleMessagesProvider } from '@vinejs/vine'

const storeMessagesProvider = new SimpleMessagesProvider(
  {
    required: '{{ field }} wajib diisi.',
    string: '{{ field }} harus berupa teks.',
    minLength: '{{ field }} minimal {{ min }} karakter.',
    maxLength: '{{ field }} maksimal {{ max }} karakter.',
  },
  {
    name: 'Nama toko',
    city: 'Kota asal pengiriman',
    description: 'Deskripsi toko',
  }
)

/**
 * Validator for updating seller store profile.
 * slug and owner_id are intentionally omitted so public storefront URLs stay stable.
 */
export const updateStoreValidator = vine.create({
  name: vine.string().trim().minLength(2).maxLength(120),
  city: vine.string().trim().minLength(2).maxLength(100),
  description: vine.string().trim().maxLength(1000).nullable().optional(),
})
updateStoreValidator.messagesProvider = storeMessagesProvider
