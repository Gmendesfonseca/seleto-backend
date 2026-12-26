import {
  Controller,
  Get,
  Param,
  Query,
  Logger,
  HttpCode,
  HttpStatus,
  ParseIntPipe,
  DefaultValuePipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { RecruitmentServiceInterface } from './interfaces/recruitment.service.interface';
import { Authorized } from 'src/shared/decorators/authorization.decorator';

import { Request } from 'express';
import { CompanyAccountGuard } from 'src/shared/guards/company-account.guard';

@Controller('recruitment-processes')
@UseGuards(CompanyAccountGuard)
export class RecruitmentController {
  private readonly logger = new Logger(RecruitmentController.name);

  constructor(private readonly service: RecruitmentServiceInterface) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @Authorized()
  public async getProcesses(
    @Req() req: Request,
    @Query('status') status?: string,
    @Query('recruiterId') recruiterId?: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    const companyId = req.auth!.companyId!;
    this.logger.debug('GetProcesses: called', { status, companyId, recruiterId, limit, offset });
    return this.service.findAll({ status, companyId, recruiterId, limit, offset });
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @Authorized()
  public async getProcess(@Param('id') id: string) {
    this.logger.debug('GetProcess: called', { id });
    return this.service.findOne(id);
  }
}

@Controller('activities')
@UseGuards(CompanyAccountGuard)
export class ActivitiesController {
  private readonly logger = new Logger(ActivitiesController.name);

  constructor(private readonly service: RecruitmentServiceInterface) {}

  @Get('recent')
  @HttpCode(HttpStatus.OK)
  @Authorized()
  public async getRecentActivities(
    @Req() req: Request,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit?: number,
  ) {
    const companyId = req.auth!.companyId!;
    this.logger.debug('GetRecentActivities: called', { limit, companyId });
    return this.service.getRecentActivities(limit, companyId);
  }
}
