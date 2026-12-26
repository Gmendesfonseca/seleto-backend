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
  NotFoundException,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import { VacancyTemplateServiceInterface } from './interfaces/vacancy-template.service.interface';
import {
  CreateVacancyTemplateDto,
  UpdateVacancyTemplateDto,
  VacancyTemplateQueryDto,
} from './dto/vacancy-template.dto';
import { Request } from 'express';
import { CompanyAccountGuard } from 'src/shared/guards/company-account.guard';
import { withoutOwnerFields } from 'src/shared/utils/ownership';

@Controller('vacancy-templates')
export class VacancyTemplateController {
  private readonly logger = new Logger(VacancyTemplateController.name);

  constructor(private readonly service: VacancyTemplateServiceInterface) {}

  // A template of another company answers 404 so its existence is not disclosed.
  private async assertOwned(id: string, req: Request): Promise<void> {
    const template = await this.service.findOne(id);
    if (!template || !req.companyId || template.company_id !== req.companyId) {
      throw new NotFoundException('Vacancy template not found');
    }
  }

  private assertOwnCompany(companyId: string, req: Request): void {
    if (!req.companyId || companyId !== req.companyId) {
      throw new NotFoundException('Vacancy template not found');
    }
  }

  @Get()
  @UseGuards(CompanyAccountGuard)
  async index(@Query() filters: VacancyTemplateQueryDto, @Req() request: Request) {
    this.logger.debug('Index: Called', { filters });
    return this.service.findAll({ ...filters, companyId: request.companyId });
  }

  @Get(':id')
  async show(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Show: Called', { id });
    await this.assertOwned(id, req);
    return this.service.findOne(id);
  }

  @Post()
  async store(@Body() dto: CreateVacancyTemplateDto, @Req() req: Request) {
    this.logger.debug('Store: Called', { dto });
    if (!req.companyId) {
      throw new ForbiddenException('Only company accounts can create vacancy templates');
    }
    return this.service.create({ ...dto, companyId: req.companyId });
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() updateVacancyTemplateDto: UpdateVacancyTemplateDto,
    @Req() req: Request,
  ) {
    this.logger.debug('Update: Called', { id, updateVacancyTemplateDto });
    await this.assertOwned(id, req);
    return this.service.update(id, withoutOwnerFields(updateVacancyTemplateDto ?? {}));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async destroy(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Destroy: Called', { id });
    await this.assertOwned(id, req);
    await this.service.remove(id);
  }

  @Get('company/:companyId')
  async showByCompany(@Param('companyId') companyId: string, @Req() req: Request) {
    this.logger.debug('ShowByCompany: Called', { companyId });
    this.assertOwnCompany(companyId, req);
    return this.service.findByCompany(companyId);
  }

  @Get('company/:companyId/default')
  async showDefault(@Param('companyId') companyId: string, @Req() req: Request) {
    this.logger.debug('ShowDefault: Called', { companyId });
    this.assertOwnCompany(companyId, req);
    return this.service.findDefault(companyId);
  }

  @Put(':id/set-default')
  async setAsDefault(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('SetAsDefault: Called', { id });
    await this.assertOwned(id, req);
    return this.service.setAsDefault(id);
  }
}
