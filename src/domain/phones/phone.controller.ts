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
  Patch,
  Req,
} from '@nestjs/common';
import { PhoneServiceInterface } from './interfaces/phone.service.interface';
import { CreatePhoneDto, UpdatePhoneDto } from './dto/phone.dto';
import { PhoneType } from './phone.model';
import { Request } from 'express';
import { assertOwner, assertSelf, withoutOwnerFields } from 'src/shared/utils/ownership';

@Controller('phones')
export class PhoneController {
  private readonly logger = new Logger(PhoneController.name);

  constructor(private readonly service: PhoneServiceInterface) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async store(@Body() createPhoneDto: CreatePhoneDto, @Req() req: Request) {
    this.logger.debug('Store: Called');
    assertSelf(createPhoneDto.userId, req.auth?.sub, 'A user can only add their own phones');
    return this.service.create(createPhoneDto);
  }

  @Get()
  async index(
    @Req() req: Request,
    @Query('type') type?: PhoneType,
    @Query('isPrimary') isPrimary?: boolean,
  ) {
    this.logger.debug('Index: Called');
    return this.service.findAll({ userId: req.auth?.sub, type, isPrimary });
  }

  @Get(':id')
  async show(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Show: Called');
    return this.findOwned(id, req);
  }

  @Get('person/:personId')
  async showByPerson(@Param('personId') personId: string, @Req() req: Request) {
    this.logger.debug('ShowByPerson: Called');
    assertSelf(personId, req.auth?.sub, 'A user can only read their own phones');
    return this.service.findByPerson(personId);
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() updatePhoneDto: UpdatePhoneDto,
    @Req() req: Request,
  ) {
    this.logger.debug('Update: Called');
    await this.findOwned(id, req);
    return this.service.update(id, withoutOwnerFields(updatePhoneDto));
  }

  @Patch(':id/set-primary')
  async setPrimary(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('SetPrimary: Called');
    const phone = await this.findOwned(id, req);
    return this.service.setPrimary(id, phone.userId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Remove: Called');
    await this.findOwned(id, req);
    await this.service.remove(id);
  }

  private async findOwned(id: string, req: Request) {
    const phone = await this.service.findOne(id);
    assertOwner(phone?.userId, req.auth?.sub, 'Phone');
    return phone!;
  }
}
