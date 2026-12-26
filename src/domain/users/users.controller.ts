import {
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Logger,
  HttpCode,
  Controller,
  ParseUUIDPipe,
  ValidationPipe,
  NotFoundException,
  BadRequestException,
  Req,
} from '@nestjs/common';
import {
  RequestEmailChangeDto,
  UpdateUsernameDto,
  ActivateUserDto,
  UpdateUserDto,
} from './dto/update-user.dto';
import { Request } from 'express';
import { assertSelf } from 'src/shared/utils/ownership';
import { QueryUserDto } from './dto/query-user.dto';
import { UsersServiceInterface, UserFilters } from './interfaces/user.service.interface';
import { Authorized } from 'src/shared/decorators/authorization.decorator';
import { StrictRateLimit } from 'src/shared/throttling/rate-limit.guard';

const assertOwnAccount = (userId: string, req: Request) =>
  assertSelf(userId, req.auth?.sub, 'A user can only act on their own account');

const withoutPassword = <T>(user: T): Omit<T, 'password'> => {
  if (!user) return user;
  const plain = typeof (user as any).toJSON === 'function' ? (user as any).toJSON() : user;
  const { password: _password, ...rest } = plain;
  return rest;
};

@Controller('/users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(private readonly service: UsersServiceInterface) {}

  @Get()
  @HttpCode(200)
  @Authorized()
  async index(@Query(ValidationPipe) queryDto: QueryUserDto, @Req() req: Request) {
    this.logger.debug('Index: Called');
    try {
      const filters: UserFilters = {
        id: req.auth?.sub,
        email: queryDto.email,
        username: queryDto.username,
        status: queryDto.status,
        type: queryDto.type,
        companyId: queryDto.companyId,
        isVerified: queryDto.isVerified,
        page: queryDto.page ? Number.parseInt(queryDto.page, 10) : 1,
        limit: queryDto.limit ? Number.parseInt(queryDto.limit, 10) : 10,
      };
      const { users, total } = await this.service.findAll(filters);
      return { users: users.map(withoutPassword), total };
    } catch (error) {
      this.logger.error(error.message);
      throw new BadRequestException('Failed to list users');
    }
  }

  @Get(':id')
  @HttpCode(200)
  async show(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request) {
    this.logger.debug('Show: Called');
    assertOwnAccount(id, req);
    try {
      return withoutPassword(await this.service.findById(id));
    } catch (error) {
      this.logger.error(error.message);
      throw error instanceof NotFoundException ? error : new NotFoundException('User not found');
    }
  }

  @Post()
  @HttpCode(201)
  @Authorized()
  async activate(@Body() activateUserDto: ActivateUserDto, @Req() req: Request) {
    this.logger.debug('Activate: Called');
    // Malformed ids fall through to the service error so the answer stays 400.
    assertOwnAccount(activateUserDto.id, req);
    try {
      await this.service.activate(activateUserDto);
      return { message: 'User activated successfully' };
    } catch (error) {
      this.logger.error(error.message);
      throw new BadRequestException('Failed to activate user');
    }
  }

  @Post('/:id/email')
  @StrictRateLimit()
  @HttpCode(204)
  async requestEmailChange(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(ValidationPipe) { email, password }: RequestEmailChangeDto,
    @Req() req: Request,
  ) {
    this.logger.debug('RequestEmailChange: Called');
    assertOwnAccount(id, req);
    await this.service.requestEmailChange({ id, email, password });
  }

  @Put('/:id/username')
  @HttpCode(204)
  async updateUsername(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() { username }: UpdateUsernameDto,
    @Req() req: Request,
  ) {
    this.logger.debug('UpdateUsername: Called');
    assertOwnAccount(id, req);
    try {
      return await this.service.updateUsername({ id, username });
    } catch (error) {
      this.logger.error(error.message);
      throw new NotFoundException();
    }
  }

  @Put('/:id')
  @HttpCode(200)
  @Authorized()
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(ValidationPipe) updateUserDto: UpdateUserDto,
    @Req() req: Request,
  ) {
    this.logger.debug('Update: Called');
    assertOwnAccount(id, req);
    try {
      return withoutPassword(await this.service.update(id, updateUserDto));
    } catch (error) {
      this.logger.error(error.message);
      throw error instanceof NotFoundException
        ? error
        : new BadRequestException('Failed to update user');
    }
  }

  @Delete('/:id')
  @HttpCode(204)
  async delete(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request) {
    this.logger.debug('Delete: Called');
    assertOwnAccount(id, req);
    try {
      await this.service.delete(id);
    } catch (error) {
      this.logger.error(error.message);
      throw new NotFoundException();
    }
  }
}
