import './tracing';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { NestExpressApplication } from '@nestjs/platform-express';
import { applyTrustProxy } from './infrastructure/config/trust-proxy';
import { LogLevel, ConsoleLogger } from '@nestjs/common';
import { createValidationPipe } from './infrastructure/config/validation-pipe';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { toLogLevels } from './infrastructure/config/log-levels';
import { applyGlobalPrefix, DEFAULT_API_PREFIX } from './infrastructure/config/global-prefix';
import { createOpenApiDocument } from './infrastructure/config/swagger';
import { SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const configService = app.get(ConfigService);
  const logLevels = toLogLevels(configService.get<string | LogLevel[]>('LOG_LEVEL'));
  const corsOriginsString = configService.get<string>('CORS_ORIGINS') ?? '*';

  const corsOrigins =
    corsOriginsString === '*' ? ['*'] : corsOriginsString.split(',').map((origin) => origin.trim());

  applyTrustProxy(app, configService.get('TRUST_PROXY_HOPS'));

  app.useLogger(new ConsoleLogger('Seleto Backend', { logLevels }));

  applyGlobalPrefix(app, configService.get<string>('API_PREFIX') ?? DEFAULT_API_PREFIX);

  app.useGlobalPipes(createValidationPipe());

  SwaggerModule.setup('docs', app, await createOpenApiDocument(app));

  app.use(helmet());
  interface CorsOptions {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => void;
    optionsSuccessStatus: number;
    credentials: boolean;
  }

  const corsOptions: CorsOptions = {
    origin: function (origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      if (corsOrigins.includes('*')) {
        return callback(null, true);
      }

      if (corsOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    optionsSuccessStatus: 204,
    credentials: true,
  };

  app.enableCors(corsOptions);

  const port = configService.get<number>('PORT') ?? 5000;

  await app.listen(port, '0.0.0.0');
}

bootstrap();
