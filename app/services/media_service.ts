import crypto from 'node:crypto'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import drive from '@adonisjs/drive/services/main'
import { errors } from '@vinejs/vine'

export interface UploadedMedia {
  key: string
  url: string
}

const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024 // 2 MB
const ALLOWED_EXTNAMES = new Set(['jpg', 'jpeg', 'png', 'webp'])
const ALLOWED_SUBTYPES = new Set(['jpeg', 'png', 'webp'])
const ALLOWED_FOLDERS = new Set(['products', 'stores'])

export default class MediaService {
  static async uploadProductImage(
    file: MultipartFile,
    fieldName = 'image'
  ): Promise<UploadedMedia> {
    return this.uploadImage(file, 'products', fieldName)
  }

  static async uploadStoreLogo(file: MultipartFile, fieldName = 'logo'): Promise<UploadedMedia> {
    return this.uploadImage(file, 'stores', fieldName)
  }

  static async getUrl(key: string): Promise<string> {
    return drive.use().getUrl(key)
  }

  static async delete(key: string | null | undefined): Promise<void> {
    if (!key) return
    const normalized = key.trim()
    if (!normalized || normalized.startsWith('/') || normalized.includes('..')) {
      return
    }
    const [folder] = normalized.split('/')
    if (!ALLOWED_FOLDERS.has(folder)) {
      return
    }
    await drive.use().delete(normalized)
  }

  private static async uploadImage(
    file: MultipartFile,
    folder: 'products' | 'stores',
    fieldName: string
  ): Promise<UploadedMedia> {
    const ext = (file.extname ?? '').toLowerCase()

    if (!file.size || file.size > MAX_IMAGE_SIZE_BYTES) {
      throw new errors.E_VALIDATION_ERROR([
        {
          field: fieldName,
          rule: 'file.size',
          message: 'Ukuran gambar maksimal 2 MB.',
        },
      ])
    }

    const isValidExt = ALLOWED_EXTNAMES.has(ext)
    const isValidMime =
      file.type === 'image' && ALLOWED_SUBTYPES.has((file.subtype ?? '').toLowerCase())

    if (!isValidExt || !isValidMime || !file.isValid) {
      throw new errors.E_VALIDATION_ERROR([
        {
          field: fieldName,
          rule: 'file.extname',
          message: 'Format gambar harus JPG, JPEG, PNG, atau WEBP.',
        },
      ])
    }

    const normalizedExt = ext === 'jpeg' ? 'jpg' : ext
    const key = `${folder}/${crypto.randomUUID()}.${normalizedExt}`

    await file.moveToDisk(key)
    const url = await drive.use().getUrl(key)

    return { key, url }
  }
}
