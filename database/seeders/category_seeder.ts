import Category from '#models/category'
import { BaseSeeder } from '@adonisjs/lucid/seeders'

export default class CategorySeeder extends BaseSeeder {
  async run() {
    await Category.updateOrCreateMany('slug', [
      { name: 'Kopi & Kuliner', slug: 'kopi-kuliner' },
      { name: 'Fashion & Linen', slug: 'fashion-linen' },
      { name: 'Kerajinan & Keramik', slug: 'kerajinan-keramik' },
      { name: 'Tas & Kulit', slug: 'tas-kulit' },
      { name: 'Elektronik Ringan', slug: 'elektronik-ringan' },
      { name: 'Kebutuhan Rumah', slug: 'kebutuhan-rumah' },
    ])
  }
}
