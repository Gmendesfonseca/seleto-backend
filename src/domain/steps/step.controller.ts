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
} from '@nestjs/common';
import { StepService } from './interfaces/step.service.interface';
import { CreateStepDto, UpdateStepDto, StepQueryDto } from './dto/step.dto';
import { Request } from 'express';

@Controller('steps')
export class StepController {
  private readonly logger = new Logger(StepController.name);

  constructor(private readonly service: StepService) {}

  @Get()
  @ApiPagination()
  async index(@Query() filters: StepQueryDto, @RequestedPage() page: Page) {
    this.logger.debug('Index: Called', { filters });
    return this.service.findAll(filters, page);
  }

  @Get(':id')
  async show(@Param('id') id: string) {
    this.logger.debug('Show: Called', { id });
    return this.service.findOne(id);
  }

  @Post()
  async store(@Body() dto: Omit<CreateStepDto, 'companyId'>, @Req() req: Request) {
    this.logger.debug('Store: Called', { dto });
    return this.service.create({ ...dto, companyId: req.companyId ?? '' });
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() updateStepDto: UpdateStepDto) {
    this.logger.debug('Update: Called', { id, updateStepDto });
    return this.service.update(id, updateStepDto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    this.logger.debug('Remove: Called', { id });
    await this.service.remove(id);
  }

  @Get('template/:templateId')
  async findByTemplate(@Param('templateId') templateId: string) {
    this.logger.debug('FindByTemplate: Called', { templateId });
    return this.service.findByTemplate(templateId);
  }
}
