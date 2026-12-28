import OrderExpiryService from '#services/order_expiry_service'
import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class OrdersAutoCancel extends BaseCommand {
  static commandName = 'orders:auto-cancel'
  static description = 'Cancel expired pending_payment orders and restore product stock'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const count = await OrderExpiryService.cancelExpiredOrders()
    this.logger.info(`Cancelled ${count} expired order(s).`)
  }
}
