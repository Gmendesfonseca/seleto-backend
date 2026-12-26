import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { User } from '../../users/user.model';
import { RefreshToken } from '../models/refresh-token.model';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.interface';
import { RefreshTokenSequelizeRepository } from '../repositories/refresh-token.sequelize.repository';
import { SessionService } from './session.service';

@Module({
  imports: [SequelizeModule.forFeature([RefreshToken, User])],
  providers: [
    { provide: RefreshTokenRepository, useClass: RefreshTokenSequelizeRepository },
    SessionService,
  ],
  exports: [SessionService],
})
export class SessionModule {}
