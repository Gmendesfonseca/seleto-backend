import { ApiPagination, Page, RequestedPage } from 'src/shared/middleware/pagination/pagination';
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Logger,
  HttpCode,
  HttpStatus,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { VacancyServiceInterface } from './interfaces/vacancy.service.interface';
import { CreateVacancyDto, UpdateVacancyDto, VacancyQueryDto } from './dto/vacancy.dto';
import { Request } from 'express';
import { RankedCandidateMatchDto } from '../matching/dto/candidate-vacancy-match.dto';
import { VacancyStatus } from './interfaces/vacancy.interface';
import { CompanyAccountGuard } from '../../shared/guards/company-account.guard';

@Controller('vacancies')
export class VacancyController {
  private readonly logger = new Logger(VacancyController.name);

  constructor(private readonly service: VacancyServiceInterface) {}

  @Get()
  @ApiPagination()
  async index(@Query() dto: VacancyQueryDto, @Req() req: Request, @RequestedPage() page: Page) {
    this.logger.debug('Index: Called', { dto });
    if (req.auth?.companyId) {
      return this.service.findAll({ ...dto, companyId: req.auth.companyId }, page);
    }
    // The repository adds applications and scores when a company is named, so drop a queried one.
    return this.service.findAll(
      { ...dto, companyId: undefined, status: VacancyStatus.PUBLISHED },
      page,
    );
  }

  @Get('published')
  @ApiPagination()
  async findPublished(@RequestedPage() page: Page) {
    this.logger.debug('FindPublished: Called');
    return this.service.findPublished(page);
  }

  // Companies read only their own vacancies; persons read published ones so they can apply.
  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    this.logger.debug('FindOne: Called', { id });
    if (req.auth?.companyId) {
      return this.service.findOne(id, req.auth.companyId);
    }
    return this.service.findPublishedOne(id);
  }

  @Post()
  @UseGuards(CompanyAccountGuard)
  async store(@Body() dto: CreateVacancyDto, @Req() req: Request) {
    this.logger.debug('Create: Called', { dto });
    return this.service.create({ ...dto, companyId: req.auth!.companyId! });
  }

  @Put('reorder')
  @UseGuards(CompanyAccountGuard)
  async reorderSteps(
    @Body() { vacancyId, stepIds }: { vacancyId: string; stepIds: string[] },
    @Req() req: Request,
  ) {
    this.logger.debug('ReorderSteps: Called', { vacancyId, stepIds });
    return this.service.reorderSteps(vacancyId, req.auth!.companyId, stepIds);
  }

  @Put(':id')
  @UseGuards(CompanyAccountGuard)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVacancyDto,
    @Req() req: Request,
  ) {
    this.logger.debug('Update: Called', { id, dto });
    return this.service.update(id, req.auth!.companyId, dto);
  }

  @Delete(':id')
  @UseGuards(CompanyAccountGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    this.logger.debug('Remove: Called', { id });
    await this.service.remove(id, req.auth!.companyId);
  }

  @Post(':id/publish')
  @UseGuards(CompanyAccountGuard)
  async publish(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    this.logger.debug('Publish: Called', { id });
    return this.service.publishVacancy(id, req.auth!.companyId);
  }

  @Post(':id/close')
  @UseGuards(CompanyAccountGuard)
  async close(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    this.logger.debug('Close: Called', { id });
    return this.service.closeVacancy(id, req.auth!.companyId);
  }

  @Get(':id/best-candidates')
  async findBestCandidates(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Query('minScore') minScore?: number,
    @Query('limit') limit?: number,
  ): Promise<RankedCandidateMatchDto[]> {
    this.logger.debug('FindBestCandidates: Called', { id });
    return this.service.findBestCandidates(id, req.auth?.companyId ?? null, minScore, limit);
  }

  @Get(':id/best-candidate')
  async findBestCandidate(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    this.logger.debug('FindBestCandidate: Called', { id });
    return this.service.findBestCandidate(id, req.auth?.companyId ?? null);
  }

  // @Get(':vacancyId/applications')
  // async getVacancyApplications(@Param('vacancyId') vacancyId: string) {
  //   this.logger.debug('GetVacancyApplications: Called', { vacancyId });
  //   return this.service.getApplications(vacancyId);
  // }

  // @Post(':vacancyId/apply')
  // async applyToVacancy(@Param('vacancyId') vacancyId: string, @Body() applicationData: any) {
  //   this.logger.debug('ApplyToVacancy: Called', { vacancyId });
  //   return this.service.createApplication(vacancyId, applicationData);
  // }

  // @Get(':id/stats')
  // async getVacancyStats(@Param('id') id: string) {
  //   this.logger.debug('GetVacancyStats: Called', { id });
  //   return this.service.getStats(id);
  // }
}
