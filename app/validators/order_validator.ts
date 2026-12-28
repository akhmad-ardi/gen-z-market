import vine, { SimpleMessagesProvider } from '@vinejs/vine'

const orderMessagesProvider = new SimpleMessagesProvider(
  {
    required: '{{ field }} wajib diisi.',
    string: '{{ field }} harus berupa teks.',
    minLength: '{{ field }} minimal {{ min }} karakter.',
    maxLength: '{{ field }} maksimal {{ max }} karakter.',
  },
  {
    tracking_number: 'Nomor resi',
    reason: 'Alasan pembatalan',
  }
)

/**
 * Validator for seller shipping action (requires non-empty tracking number).
 */
export const shipOrderValidator = vine.create({
  tracking_number: vine.string().trim().minLength(5).maxLength(64),
})
shipOrderValidator.messagesProvider = orderMessagesProvider

/**
 * Validator for seller order cancellation action (optional reason).
 */
export const cancelOrderValidator = vine.create({
  reason: vine.string().trim().maxLength(120).optional(),
})
cancelOrderValidator.messagesProvider = orderMessagesProvider
