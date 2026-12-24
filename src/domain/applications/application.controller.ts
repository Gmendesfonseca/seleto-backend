import { ApiPagination, Page, RequestedPage } from 'src/shared/middleware/pagination/pagination';
import {
  Controller,
  Delete,
  Get,
  Logger,
  Post,
  Put,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  ValidationPipe,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { ApplicationServiceInterface } from './interfaces/application.service.interface';
import { ApplicationFilters } from './interfaces/application.interface';
import { CreateApplicationDto } from './dto/create.dto';
import { UpdateApplicationDto } from './dto/update.dto';
import { ApplicationQueryDto } from './dto/query.dto';
import { Request } from 'express';
import { Authorized } from 'src/shared/decorators/authorization.decorator';

@Controller('applications')
export class ApplicationController {
  private readonly logger = new Logger(ApplicationController.name);

  constructor(private readonly service: ApplicationServiceInterface) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @Authorized()
  @ApiPagination()
  public async index(@Query(ValidationPipe) dto: ApplicationQueryDto, @RequestedPage() page: Page) {
    this.logger.debug('Index: called', { dto });
    const filters: ApplicationFilters = {
      applicantId: dto.applicantId,
      vacancyId: dto.vacancyId,
      status: dto.status,
      dateFrom: dto.dateFrom,
      dateTo: dto.dateTo,
    };
    return this.service.findAll(filters, page);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @Authorized()
  public async show(@Param('id') id: string) {
    this.logger.debug('Show: called', { id });
    return this.service.findOne(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Authorized()
  public async store(@Body(ValidationPipe) dto: CreateApplicationDto, @Req() req: Request) {
    this.logger.debug('Store: called', dto);
    if (req.auth?.companyId || req.auth?.profileId !== dto.applicantId) {
      throw new ForbiddenException(
        'An application can only be created by the applicant themselves',
      );
    }
    return this.service.create(dto);
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  @Authorized()
  public async update(@Param('id') id: string, @Body(ValidationPipe) dto: UpdateApplicationDto) {
    this.logger.debug('Update: called', { id, dto });
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authorized()
  public async destroy(@Param('id') id: string) {
    this.logger.debug('Destroy: called', { id });
    return this.service.remove(id);
  }
}

@Controller('applicants')
export class ApplicantController {
  private readonly logger = new Logger(ApplicantController.name);

  constructor(private readonly service: ApplicationServiceInterface) {}

  @Get(':applicantId/applications')
  @HttpCode(HttpStatus.OK)
  @Authorized()
  @ApiPagination()
  public async indexByApplicant(
    @Param('applicantId') applicantId: string,
    @RequestedPage() page: Page,
  ) {
    this.logger.debug('IndexByApplicant: called', { applicantId });
    const filters: ApplicationFilters = { applicantId };
    return this.service.findAll(filters, page);
  }
}
