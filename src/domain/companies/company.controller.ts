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
} from '@nestjs/common';
import { CompanyServiceInterface } from './interfaces/company.service.interface';
import { CreateCompanyDto, UpdateCompanyDto } from './dto/company.dto';
import { PaginationParams, SearchParams } from '../../shared/interfaces/entities';
import { Authorized } from 'src/shared/decorators/authorization.decorator';
import { Request } from 'express';
import { CompanyAccountGuard } from 'src/shared/guards/company-account.guard';
import { assertOwner, assertSelf } from 'src/shared/utils/ownership';

const assertOwnCompany = (companyId: string, req: Request) =>
  assertOwner(companyId, req.auth?.companyId, 'Company');

@Controller('companies')
@UseGuards(CompanyAccountGuard)
export class CompanyController {
  private readonly logger = new Logger(CompanyController.name);

  constructor(private readonly service: CompanyServiceInterface) {}

  @Get()
  @Authorized()
  async index(
    @Req() req: Request,
    @Query() pagination: PaginationParams,
    @Query() search?: SearchParams,
  ) {
    this.logger.debug('Index: Called', { pagination, search });
    return this.service.findAll(pagination, search, req.auth!.companyId!);
  }

  @Get(':id')
  @Authorized()
  async show(@Param('id') id: string, @Req() req: Request) {
    assertOwnCompany(id, req);
    this.logger.debug('Show: Called', { id });
    return this.service.findById(id);
  }

  @Get(':id/vacancies')
  @Authorized()
  async indexVacancies(
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('area') area?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Req() req?: Request,
  ) {
    assertOwnCompany(id, req!);
    this.logger.debug('IndexVacancies: Called', { id, status, area });
    return this.service.findVacancies(id, { status, area, page, limit });
  }

  @Get(':id/statistics')
  @Authorized()
  async showStatistics(@Param('id') id: string, @Req() req: Request) {
    assertOwnCompany(id, req);
    this.logger.debug('ShowStatistics: Called', { id });
    return this.service.statistics(id);
  }

  @Get(':id/addresses')
  @Authorized()
  async indexAddresses(@Param('id') id: string, @Req() req: Request) {
    assertOwnCompany(id, req);
    this.logger.debug('IndexAddresses: Called', { id });
    return [];
  }

  @Post()
  @Authorized()
  async create(@Body() dto: CreateCompanyDto, @Req() req: Request) {
    assertSelf(dto.userId, req.auth?.sub, 'A company can only be created for its own user');
    this.logger.debug('Create: Called', { dto });
    return this.service.create(dto);
  }

  @Put(':id')
  @Authorized()
  async update(@Param('id') id: string, @Body() dto: UpdateCompanyDto, @Req() req: Request) {
    assertOwnCompany(id, req);
    this.logger.debug('Update: Called', { id, dto });
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authorized()
  async delete(@Param('id') id: string, @Req() req: Request) {
    assertOwnCompany(id, req);
    this.logger.debug('Delete: Called', { id });
    await this.service.delete(id);
  }

  @Put(':id/status')
  @Authorized()
  async updateStatus(
    @Param('id') id: string,
    @Body('isActive') isActive: boolean,
    @Req() req: Request,
  ) {
    assertOwnCompany(id, req);
    this.logger.debug('UpdateStatus: Called', { id, isActive });
    await this.service.setActiveStatus(id, isActive);
  }
}
