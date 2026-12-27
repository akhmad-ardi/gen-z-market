import type Store from '#models/store'
import MediaService from '#services/media_service'
import { updateStoreValidator } from '#validators/store_validator'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * Seller StoreController manages store profile updates (name, city, description, and logo).
 */
export default class StoreController {
  async edit({ auth, view }: HttpContext) {
    const store = await this.getAuthenticatedStore(auth)
    const storeLogoUrl = store.logoPath ? await MediaService.getUrl(store.logoPath) : null

    return view.render('pages/seller/store/edit', {
      store,
      storeLogoUrl,
    })
  }

  async update({ auth, request, session, response }: HttpContext) {
    const store = await this.getAuthenticatedStore(auth)
    const payload = await request.validateUsing(updateStoreValidator)

    const logoFile = request.file('logo')
    const previousLogoPath = store.logoPath
    let newLogoKey: string | null = null

    if (logoFile && (logoFile.size > 0 || Boolean(logoFile.clientName))) {
      const uploaded = await MediaService.uploadStoreLogo(logoFile, 'logo')
      newLogoKey = uploaded.key
    }

    try {
      store.name = payload.name
      store.city = payload.city
      store.description = payload.description ?? null
      if (newLogoKey) {
        store.logoPath = newLogoKey
      }
      await store.save()
    } catch (error) {
      if (newLogoKey) {
        await MediaService.delete(newLogoKey)
      }
      throw error
    }

    if (newLogoKey && previousLogoPath && previousLogoPath !== newLogoKey) {
      await MediaService.delete(previousLogoPath)
    }

    session.flash('notification', {
      type: 'success',
      message: 'Profil toko berhasil diperbarui.',
    })

    return response.redirect('/seller/store')
  }

  private async getAuthenticatedStore(auth: HttpContext['auth']): Promise<Store> {
    const user = auth.getUserOrFail()
    return user.related('store').query().firstOrFail()
  }
}
