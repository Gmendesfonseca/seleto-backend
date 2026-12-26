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
  Patch,
  Req,
} from '@nestjs/common';
import { AddressServiceInterface } from './interfaces/address.service.interface';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';
import { Request } from 'express';
import { assertOwner, assertSelf, withoutOwnerFields } from 'src/shared/utils/ownership';

@Controller('addresses')
export class AddressController {
  private readonly logger = new Logger(AddressController.name);

  constructor(private readonly service: AddressServiceInterface) {}

  @Get()
  @ApiPagination()
  async index(
    @Req() req: Request,
    @RequestedPage() page: Page,
    @Query('city') city?: string,
    @Query('state') state?: string,
    @Query('country') country?: string,
    @Query('isPrimary') isPrimary?: boolean,
  ) {
    this.logger.debug('Index: Called', {
      city,
      state,
      country,
      isPrimary,
    });
    return this.service.findAll({ userId: req.auth?.sub, city, state, country, isPrimary }, page);
  }

  @Get(':id')
  async show(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Show: Called');
    return this.findOwned(id, req);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async store(@Body() dto: CreateAddressDto, @Req() req: Request) {
    this.logger.debug('Store: Called');
    assertSelf(dto.userId, req.auth?.sub, 'A user can only add their own addresses');
    return this.service.create(dto);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateAddressDto, @Req() req: Request) {
    this.logger.debug('Update: Called');
    await this.findOwned(id, req);
    return this.service.update(id, withoutOwnerFields(dto));
  }

  @Patch(':id/set-primary')
  async setPrimary(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('SetPrimary: Called');
    await this.findOwned(id, req);
    return this.service.setPrimary(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @Req() req: Request) {
    this.logger.debug('Remove: Called');
    await this.findOwned(id, req);
    await this.service.remove(id);
  }

  private async findOwned(id: string, req: Request) {
    const address = await this.service.findOne(id);
    assertOwner(address?.userId, req.auth?.sub, 'Address');
    return address!;
  }
}
