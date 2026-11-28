import { Body, Controller, Get, Post } from '@nestjs/common';
import { GoalMigrationService } from '../../business/services/goal-migration.service';
import { ConfirmGoalMigrationDto } from '../dtos/goal-migration.dto';
@Controller('goals/migration')
export class GoalMigrationController {
  constructor(private readonly migration: GoalMigrationService) {}
  @Get('preview') preview() {
    return this.migration.preview();
  }
  @Post('confirm') confirm(@Body() body: ConfirmGoalMigrationDto) {
    return this.migration.confirm(body);
  }
}
