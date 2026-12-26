import { getConnectionToken } from '@nestjs/sequelize';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { MailerService } from '@nestjs-modules/mailer';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AuthController } from '../../../src/domain/auth/auth.controller';
import { AuthService } from '../../../src/domain/auth/auth.service';
import { AuthServiceInterface } from '../../../src/domain/auth/interfaces/auth-service.interface';
import { UsersController } from '../../../src/domain/users/users.controller';
import { UsersServiceInterface } from '../../../src/domain/users/interfaces';
import { SecretServiceInterface } from '../../../src/domain/secret/interface/secret.service.interface';
import { CompanyServiceInterface } from '../../../src/domain/companies/interfaces/company.service.interface';
import { PersonServiceInterface } from '../../../src/domain/persons/interfaces/person.service.interface';
import { PhoneServiceInterface } from '../../../src/domain/phones';
import { SessionService } from '../../../src/domain/auth/sessions/session.service';
import { authGuardProvider } from '../../helpers/auth-guard.provider';
import { expectUnauthorizedResponse } from '../../helpers/auth-helper';

describe('Access and refresh tokens are not interchangeable (e2e)', () => {
  const password = 'S3cret!pass';
  const user = {
    id: '6f1f6c9e-3f0b-4a0e-9d0e-2a3d8f0c1b11',
    email: 'jane@example.com',
    username: 'jane',
    password: bcrypt.hashSync(password, 4),
    type: 'PERSON',
    status: 'ACTIVE',
  };

  let app: INestApplication;
  let accessToken: string;
  let refreshToken: string;

  beforeAll(async () => {
    const usersService = {
      findByEmail: jest.fn().mockResolvedValue(user),
      findById: jest.fn().mockResolvedValue(user),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [AuthController, UsersController],
      providers: [
        authGuardProvider,
        { provide: AuthServiceInterface, useClass: AuthService },
        { provide: UsersServiceInterface, useValue: usersService },
        { provide: SecretServiceInterface, useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: MailerService, useValue: {} },
        { provide: CompanyServiceInterface, useValue: {} },
        {
          provide: PersonServiceInterface,
          useValue: { findByUserId: jest.fn().mockResolvedValue({ id: 'person-1', cpf: '1' }) },
        },
        { provide: PhoneServiceInterface, useValue: {} },
        { provide: getConnectionToken(), useValue: {} },
        {
          provide: SessionService,
          useValue: { open: jest.fn(async () => true), rotate: jest.fn(async () => true) },
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    const signIn = await request(app.getHttpServer())
      .post('/auth/signin')
      .send({ email: user.email, password });
    expect(signIn.status).toBe(200);
    ({ accessToken, refreshToken } = signIn.body);
  });

  afterAll(async () => {
    await app.close();
  });

  it('accepts the access token on a protected endpoint', async () => {
    const response = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(response.status).not.toBe(401);
  });

  it('rejects a refresh token on a protected endpoint', async () => {
    const response = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${refreshToken}`);

    expectUnauthorizedResponse(response);
  });

  it('rejects an access token at the refresh endpoint', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: accessToken });

    expect(response.status).toBe(401);
    expect(response.body).not.toHaveProperty('accessToken');
  });

  it('accepts the refresh token at the refresh endpoint and issues typed tokens', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken });

    expect(response.status).toBe(200);
    const jwt = app.get(JwtService);
    expect(jwt.decode(response.body.accessToken)).toMatchObject({
      typ: 'access',
      sub: user.id,
      profileId: 'person-1',
      companyId: null,
    });
    expect(jwt.decode(response.body.refreshToken)).toMatchObject({ typ: 'refresh' });
  });

  it('rejects a token that carries no type claim', async () => {
    const legacy = app.get(JwtService).sign({ sub: user.id }, { expiresIn: '1h' });

    const response = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${legacy}`);

    expectUnauthorizedResponse(response);
  });
});
