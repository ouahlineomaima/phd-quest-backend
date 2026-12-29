import { remapBackup } from './backup-remapping';
import {
  freezeRestoredCompetitionWork,
  competitionRestoreContext,
  restoreScoringDigest,
} from '../../../social/business/services/social-evidence';
import { upgradeRoadmapBackup } from './roadmap-backup-upgrade';
import { ResearchInitializationRepository } from '../../../research-initialization/persistence/repositories/research-initialization.repository';
import { ResearchPreviewService } from '../../../../database/research-preview.service';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';

import { BackupRepository } from '../../persistence/repositories/backup.repository';
import {
  BACKUP_SECTIONS,
  BackupFile,
  RESTORE_CONFIRMATION,
} from '../../persistence/interfaces/backup.interface';
import { backupDigest, validateBackup } from './backup-validation';
import { RestoreBackupDto } from '../../api/dtos/backup.dto';
import { migrateObjectives } from '../../../goals/business/services/goal-migration';
@Injectable()
export class BackupService {
  constructor(
    private readonly repository: BackupRepository,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
    private readonly previews: ResearchPreviewService,
    private readonly initialization: ResearchInitializationRepository,
  ) {}
  private validate(
    input: unknown,
    migrate = true,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const original = validateBackup(input, this.clock.timezone);
    const projection = migrate ? migrateObjectives(original.data) : null;
    if (projection?.report.conflicts.length)
      throw new ConflictException({
        code: 'MIGRATION_CONFLICT',
        message: 'Legacy objectives in this backup need explicit resolution.',
        details: projection.report.conflicts,
      });
    const file = projection
      ? {
          ...original,
          counts: { ...original.counts, goals: projection.goals.length },
          data: { ...original.data, weeklyPlans: projection.weeklyPlans, goals: projection.goals },
        }
      : original;
    if (projection) validateBackup(file, this.clock.timezone);
    const normalized = migrate ? upgradeRoadmapBackup(file) : file;
    if (migrate) validateBackup(normalized, this.clock.timezone);
    const prepared = this.repository.prepare(remapBackup(normalized), research);
    return { file, prepared, digest: backupDigest(original), goalMigration: projection?.report };
  }
  async export(research: ResearchContext = missingResearchScope()): Promise<BackupFile> {
    requireResearchScope(research);

    const file = await this.connection.transaction(
      async (session) => {
        const data = await this.repository.data(session, research);
        return {
          application: 'phd-quest',
          schemaVersion: data.roadmapState.length ? 2 : 1,
          exportedAt: this.clock.now().toISOString(),
          settings: { timezone: this.clock.timezone, weeklyBaselineMinutes: 360 },
          counts: Object.fromEntries(
            BACKUP_SECTIONS.map((section) => [section, data[section].length]),
          ),
          data,
        } as BackupFile;
      },
      { readConcern: { level: 'snapshot' }, readPreference: 'primary' },
    );
    this.validate(file, false, research); // Exports preserve the actual dataset; restore discloses and applies legacy conversion.
    return file;
  }
  async preview(input: unknown, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const { file, digest, goalMigration } = this.validate(input, undefined, research);
    const social = await competitionRestoreContext(this.connection, research, this.clock.now());
    const revision = await this.connection.transaction(
      (session) => this.repository.revision(session, research),
      { readConcern: { level: 'snapshot' } },
    );
    return {
      application: file.application,
      schemaVersion: file.schemaVersion,
      exportedAt: file.exportedAt,
      settings: file.settings,
      counts: file.counts,
      goalMigration,
      preparationCampAdded:
        file.data.roadmapLevels.length > 0 &&
        !file.data.roadmapLevels.some((level) => level.levelNumber === 0),
      digest: this.previews.proof(
        'backup-restore',
        research,
        restoreScoringDigest(digest, social.fingerprint),
        revision,
      ),
      socialImpact: {
        policy: 'withdraw-unfinished-competitions',
        competitions: social.count,
        message:
          'Restoring this workspace forfeits its unfinished competition participation. Final results and social history remain intact.',
      },
      revision,
      policy: 'replace-all' as const,
    };
  }
  async restore(input: RestoreBackupDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    if (input.confirmation !== RESTORE_CONFIRMATION)
      throw new BadRequestException('Explicit replacement confirmation is required.');
    const { prepared, digest } = this.validate(input.backup, undefined, research);
    const social = await competitionRestoreContext(this.connection, research, this.clock.now());
    if (
      !this.previews.verify(
        'backup-restore',
        research,
        restoreScoringDigest(digest, social.fingerprint),
        input.revision,
        input.digest,
      )
    )
      throw new ConflictException(
        'The file changed after preview. Validate it again before restoring.',
      );
    if (!(await this.repository.transactionReady(research)))
      throw new ServiceUnavailableException({
        code: 'DATABASE_UNAVAILABLE',
        message: 'Restore requires a writable MongoDB replica set. No data was replaced.',
      });
    return this.writes.run(
      research,
      [WorkspacePermission.BACKUP_RESTORE],
      async (session) => {
        // applicationWrite increments the revision before reading any application data.
        if ((await this.repository.revision(session, research)) !== input.revision + 1)
          throw new ConflictException(
            'Application data changed after preview, or this restore already ran. Reload and preview again before replacing data.',
          );
        const currentSocial = await competitionRestoreContext(
          this.connection,
          research,
          this.clock.now(),
          session,
        );
        if (
          !this.previews.verify(
            'backup-restore',
            research,
            restoreScoringDigest(digest, currentSocial.fingerprint),
            input.revision,
            input.digest,
          )
        )
          throw new ConflictException(
            'Competition participation changed. Preview restoration again.',
          );
        await freezeRestoredCompetitionWork(this.connection, session, research, this.clock.now());
        await this.repository.replace(prepared, session, research);
        // Never replay pre-restore prompts against replacement research data.
        await this.connection
          .collection('notification_reminders')
          .updateMany(
            { workspaceId: research.workspaceId, state: { $in: ['pending', 'processing'] } },
            { $set: { state: 'obsolete', leaseToken: null, leaseUntil: null } },
            { session },
          );
        await this.connection
          .collection('notification_outbox')
          .updateMany(
            { workspaceId: research.workspaceId, state: { $in: ['pending', 'processing'] } },
            { $set: { state: 'obsolete', leaseToken: null, leaseUntil: null } },
            { session },
          );
        await this.connection.collection('notifications').updateMany(
          {
            workspaceId: research.workspaceId,
            type: { $in: ['research-ready', 'research-reminder'] },
          },
          { $set: { obsoleteAt: this.clock.now() } },
          { session },
        );
        await this.initialization.mark(this.clock.now(), 'restore', session, research);
        return {
          restored: true,
          restoredAt: this.clock.now().toISOString(),
          counts: Object.fromEntries(
            BACKUP_SECTIONS.map((section) => [section, prepared[section].length]),
          ),
          digest: input.digest,
        };
      },
      { maxCommitTimeMS: 10000 },
    );
  }
}
