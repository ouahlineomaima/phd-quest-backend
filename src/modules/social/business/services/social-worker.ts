import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { SocialRepository } from '../../persistence/repositories/social.repository';
import { CompetitionsService } from '../../../competitions/business/services/competitions.service';
import { NotificationDeliveryService } from '../../../notifications/business/services/notification-delivery.service';
import { AuthSettings } from '../../../../auth/auth-settings';
import { PendingAccountCleanup } from '../../../auth/business/services/pending-account-cleanup.service';
import { RemindersService } from '../../../notifications/business/services/reminders.service';
@Injectable()
export class SocialWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | undefined;
  private busy = false;
  private readonly logger = new Logger('SocialWorker');
  constructor(
    private readonly repo: SocialRepository,
    private readonly competitions: CompetitionsService,
    private readonly delivery: NotificationDeliveryService,
    private readonly settings: AuthSettings,
    private readonly cleanup: PendingAccountCleanup,
    private readonly reminders: RemindersService,
  ) {}
  onApplicationBootstrap() {
    if (this.settings.value.mode === 'auth-test') return;
    this.timer = setInterval(() => void this.tick(), 30000);
    this.timer.unref();
    void this.tick();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = this.repo.clock.now();
      const due = await this.repo
        .collection('competitions')
        .find({
          $and: [
            {
              $or: [
                { state: { $in: ['scheduled', 'active'] } },
                { 'rewardSettlement.phase': { $in: ['scores', 'payouts'] } },
              ],
            },
          ],
          startsAt: { $lte: now },
          $or: [{ reconcileAfter: { $lte: now } }, { reconcileAfter: { $exists: false } }],
        })
        .sort({ reconcileAfter: 1, endsAt: 1, _id: 1 })
        .limit(20)
        .toArray();
      for (const c of due) {
        try {
          await this.competitions.process(c._id);
        } catch {
          this.logger.warn('Competition settlement deferred.');
        }
        await this.repo
          .collection('competitions')
          .updateOne({ _id: c._id }, { $set: { reconcileAfter: new Date(now.getTime() + 30000) } });
      }
      try {
        await this.reminders.discover();
        await this.reminders.drain();
      } catch {
        this.logger.warn('Reminder reconciliation deferred; durable work remains pending.');
      }
      await this.delivery.drain();
      await this.cleanup.tick();
    } catch {
      this.logger.warn('Social reconciliation deferred; durable work remains pending.');
    } finally {
      this.busy = false;
    }
  }
}
