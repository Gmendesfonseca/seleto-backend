import { MailerModule as NestMailer } from '@nestjs-modules/mailer';
import { Module } from '@nestjs/common';
import { ReactAdapter } from '@webtre/nestjs-mailer-react-adapter';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { join } from 'node:path';

@Module({
  imports: [
    ConfigModule,
    NestMailer.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        transport: {
          host: configService.get<string>('SMTP_HOST'),
          port: configService.get<number>('SMTP_PORT'),
          secure: configService.get<string>('SMTP_SECURE') === 'true',
          ignoreTLS: configService.get<string>('SMTP_SECURE') !== 'false',
          // Local catchers such as Mailpit accept unauthenticated SMTP.
          auth: configService.get<string>('SMTP_USERNAME')
            ? {
                user: configService.get<string>('SMTP_USERNAME'),
                pass: configService.get<string>('SMTP_PASSWORD'),
              }
            : undefined,
        },
        template: {
          // Next to the compiled module, wherever the process was started.
          dir: join(__dirname, 'templates'),
          adapter: new ReactAdapter(),
          options: {
            strict: true,
          },
        },
      }),
      inject: [ConfigService],
    }),
  ],
})
export class MailerModule {}
