import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { WeeklyPlanningService } from '../../business/services/weekly-planning.service';
import { ConfirmPlanningDto, PlanningCommandDto } from '../dtos/planning.dto';
@Controller('weekly-plans/planning')
export class WeeklyPlanningController {
  constructor(private readonly planning: WeeklyPlanningService) {}
  @Get('context') context(@Query('date') date: string) {
    return this.planning.context(date);
  }
  @Post('preview') @HttpCode(200) preview(@Body() command: PlanningCommandDto) {
    return this.planning.preview(command);
  }
  @Post('confirm') confirm(@Body() input: ConfirmPlanningDto) {
    return this.planning.confirm(input);
  }
}
