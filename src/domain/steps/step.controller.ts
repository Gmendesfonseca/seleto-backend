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
} from '@nestjs/common';
import { StepService } from './interfaces/step.service.interface';
import { CreateStepDto, UpdateStepDto, StepQueryDto } from './dto/step.dto';
import { Request } from 'express';
import { CompanyAccountGuard } from 'src/shared/guards/company-account.guard';

@Controller('steps')
@UseGuards(CompanyAccountGuard)
export class StepController {
  private readonly logger = new Logger(StepController.name);

  constructor(private readonly service: StepService) {}

  @Get()
  @ApiPagination()
  async index(@Query() filters: StepQueryDto, @RequestedPage() page: Page, @Req() req: Request) {
    this.logger.debug('Index: Called', { filters });
    return this.service.findAll({ ...filters, companyId: req.auth!.companyId! }, page);
  }

  @Get(':id')
  async show(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Show: Called', { id });
    return this.service.findOne(id, req.auth!.companyId!);
  }

  @Post()
  async store(@Body() dto: Omit<CreateStepDto, 'companyId'>, @Req() req: Request) {
    this.logger.debug('Store: Called', { dto });
    return this.service.create({ ...dto, companyId: req.companyId ?? '' });
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() updateStepDto: UpdateStepDto, @Req() req: Request) {
    this.logger.debug('Update: Called', { id, updateStepDto });
    return this.service.update(id, req.auth!.companyId!, updateStepDto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Remove: Called', { id });
    await this.service.remove(id, req.auth!.companyId!);
  }

  @Get('template/:templateId')
  async findByTemplate(@Param('templateId') templateId: string, @Req() req: Request) {
    this.logger.debug('FindByTemplate: Called', { templateId });
    return this.service.findByTemplate(templateId, req.auth!.companyId!);
  }
}
