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
  ParseIntPipe,
  ParseBoolPipe,
  DefaultValuePipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ProcessTemplateServiceInterface } from './interfaces/process-template.service.interface';
import { CreateProcessTemplateDto, UpdateProcessTemplateDto } from './dto/process-template.dto';
import { Authorized } from 'src/shared/decorators/authorization.decorator';
import { Request } from 'express';
import { CompanyAccountGuard } from 'src/shared/guards/company-account.guard';
import { assertOwner, withoutOwnerFields } from 'src/shared/utils/ownership';

@Controller('process-templates')
@UseGuards(CompanyAccountGuard)
export class ProcessTemplateController {
  private readonly logger = new Logger(ProcessTemplateController.name);

  constructor(private readonly service: ProcessTemplateServiceInterface) {}

  @Get()
  @Authorized()
  async index(
    @Req() request: Request,
    @Query('category') category?: string,
    @Query('isDefault', new ParseBoolPipe({ optional: true })) isDefault?: boolean,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    this.logger.debug('Index: Called', {
      category,
      isDefault,
      search,
      limit,
      offset,
    });
    return this.service.findAll({
      companyId: request.companyId,
      category,
      isDefault,
      search,
      limit,
      offset,
    });
  }

  @Get('defaults')
  @Authorized()
  async getDefaults(@Req() request: Request) {
    this.logger.debug('GetDefaults: Called');
    return this.service.getDefaults(request.auth!.companyId!);
  }

  @Get(':id')
  @Authorized()
  async findOne(@Param('id') id: string, @Req() request: Request) {
    this.logger.debug('FindOne: Called', { id });
    return this.findOwned(id, request);
  }

  @Post()
  @Authorized()
  async store(@Body() createTemplateDto: CreateProcessTemplateDto, @Req() request: Request) {
    this.logger.debug('Store: Called', { createTemplateDto });
    return this.service.create({ ...createTemplateDto, companyId: request.companyId });
  }

  @Put(':id')
  @Authorized()
  async update(
    @Param('id') id: string,
    @Body() updateTemplateDto: UpdateProcessTemplateDto,
    @Req() request: Request,
  ) {
    this.logger.debug('Update: Called', { id, updateTemplateDto });
    await this.findOwned(id, request);
    return this.service.update(id, withoutOwnerFields(updateTemplateDto ?? {}));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Authorized()
  async remove(@Param('id') id: string, @Req() request: Request) {
    this.logger.debug('Remove: Called', { id });
    await this.findOwned(id, request);
    await this.service.remove(id);
  }

  @Post(':id/duplicate')
  @Authorized()
  async duplicate(@Param('id') id: string, @Req() request: Request, @Body('name') name?: string) {
    this.logger.debug('Duplicate: Called', { id, name });
    await this.findOwned(id, request);
    return this.service.duplicate(id, name);
  }

  private async findOwned(id: string, request: Request) {
    const template = await this.service.findOne(id);
    const owner = template as unknown as { company_id?: string } | null;
    assertOwner(owner?.company_id, request.auth?.companyId, 'Process template');
    return template;
  }
}
