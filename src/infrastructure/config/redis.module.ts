import Redis from 'ioredis';
import { Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { ConfigProperties } from './config.module';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: 'REDIS',
      useFactory: (configService: ConfigService<ConfigProperties>) => {
        return new Redis({
          host: configService.get('REDIS_HOST'),
          port: configService.get('REDIS_PORT'),
        });
      },
      inject: [ConfigService],
    },
  ],
  exports: ['REDIS'],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject('REDIS') private readonly redis: Redis) {}

  // Without this the reconnect timer keeps a closed application alive.
  onModuleDestroy() {
    this.redis.disconnect();
  }
}
