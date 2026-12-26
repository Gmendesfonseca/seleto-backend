import {
  Injectable,
  UnauthorizedException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthServiceInterface, SignInResponse, SignUpDto } from './interfaces';
import { UserInterface, UsersServiceInterface } from '../users/interfaces';
import { SecretServiceInterface } from '../secret/interface/secret.service.interface';
import { MailerService } from '@nestjs-modules/mailer';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { CompanyServiceInterface } from '../companies/interfaces/company.service.interface';
import { PersonServiceInterface } from '../persons/interfaces/person.service.interface';
import { TokenType, UserType } from 'src/shared/utils/constants';
import { PhoneServiceInterface, PhoneType } from '../phones';
import { Jwt } from 'src/shared/interfaces';
import { InjectConnection } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { UniqueConstraintError } from 'sequelize';
import { IssuedToken, SessionService } from './sessions/session.service';

const ACCESS_TOKEN_SECONDS = 15 * 60;
const REFRESH_TOKEN_SECONDS = 7 * 24 * 60 * 60;

@Injectable()
export class AuthService implements AuthServiceInterface {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersServiceInterface,
    private readonly secretService: SecretServiceInterface,
    private readonly mailerService: MailerService,
    private readonly companyService: CompanyServiceInterface,
    private readonly personService: PersonServiceInterface,
    private readonly phoneService: PhoneServiceInterface,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly sessions: SessionService,
    private readonly config: ConfigService,
  ) {}

  async signIn(email: string, password: string): Promise<SignInResponse> {
    this.logger.debug('AuthService.signIn: Called');

    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await this.verifyPassword(password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const { response, issued } = await this.buildSession(user, randomUUID());
    const opened = await this.sessions.open(user.id, user.password, issued);
    // A change of address confirmed meanwhile has ended every session: do not hand out a new one.
    if (!opened || (await this.usersService.findByEmail(email))?.id !== user.id) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return response;
  }

  async signUp({
    username,
    password,
    email,
    type,
    name,
    cnpj,
    cpf,
    phone,
  }: SignUpDto): Promise<void> {
    this.logger.debug('AuthService.signUp: Called');

    const existingUser = await this.usersService.findByEmail(email);
    if (existingUser) {
      throw new ConflictException('User already exists');
    }

    const hashedPassword = await this.hashPassword(password);

    try {
      await this.createAccount({ username, email, type, name, cnpj, cpf, phone }, hashedPassword);
    } catch (error) {
      // The unique indexes decide: email, username, CNPJ and CPF, including between two requests.
      if (error instanceof UniqueConstraintError) {
        throw new ConflictException('User already exists');
      }
      throw error;
    }

    try {
      await this.mailerService.sendMail({
        to: email,
        subject: 'Bem vindo ao Seleto!',
        template: 'welcome',
        context: { name: username, link: this.config.get('FRONTEND_URL') },
      });
    } catch (error) {
      this.logger.warn('Failed to send welcome email', error);
    }
  }

  private async createAccount(
    { username, email, type, name, cnpj, cpf, phone }: Omit<SignUpDto, 'password'>,
    hashedPassword: string,
  ): Promise<void> {
    // A user without its profile cannot sign in yet blocks the email, so all rows commit or none.
    await this.sequelize.transaction(async (transaction) => {
      const user = await this.usersService.create(
        { type, name, email, username, password: hashedPassword },
        transaction,
      );

      if (type === UserType.COMPANY) {
        await this.companyService.create({ cnpj: cnpj!, userId: user.id }, transaction);
      } else if (type === UserType.PERSON) {
        await this.personService.create({ cpf: cpf!, userId: user.id }, transaction);
      }

      if (phone)
        await this.phoneService.create(
          { number: phone, userId: user.id, type: PhoneType.WORK, isPrimary: true },
          transaction,
        );
    });
  }

  // Answers the same way whether or not the email is registered.
  async forgotPassword(email: string): Promise<void> {
    this.logger.debug('AuthService.forgotPassword: Called');

    const user = await this.usersService.findByEmail(email);
    if (!user) return;

    const secretKey = this.secretService.generateSecret();

    await this.secretService.createSecret({
      secret: secretKey,
      type: 'PASSWORD',
      userId: user.id,
    });
    // A change of address confirmed meanwhile must not leave the old one with a working key.
    if ((await this.usersService.findByEmail(email))?.id !== user.id) return;

    // Not awaited: the SMTP round trip would tell a registered email apart by its timing.
    void this.sendPasswordReset(email, secretKey);
  }

  private async sendPasswordReset(email: string, secretKey: string) {
    try {
      await this.mailerService.sendMail({
        to: email,
        subject: 'Solicitação de Redefinição de Senha',
        template: 'password-reset',
        context: { link: `${this.config.get('FRONTEND_URL')}/reset-password/${secretKey}` },
      });
    } catch (error) {
      this.logger.warn('Failed to send password reset email', error);
    }
  }

  async confirmEmail(secretKey: string): Promise<void> {
    this.logger.debug('AuthService.confirmEmail: Called');
    await this.usersService.confirmEmailChange(secretKey);
  }

  async checkSecretKey(secretKey: string): Promise<boolean> {
    this.logger.debug('AuthService.checkSecretKey: Called');

    const isValid = await this.secretService.validateSecret({
      secret: secretKey,
      type: 'PASSWORD',
    });

    if (!isValid) {
      throw new UnauthorizedException('Invalid secret key');
    }

    return true;
  }

  async resetPassword(secretKey: string, newPassword: string): Promise<void> {
    this.logger.debug('AuthService.resetPassword: Called');

    const isValid = await this.secretService.validateSecret({
      secret: secretKey,
      type: 'PASSWORD',
    });

    if (!isValid) {
      throw new UnauthorizedException('Invalid secret key');
    }

    const hashedPassword = await this.hashPassword(newPassword);

    // The key is spent only if the password changes and the sessions end with it.
    await this.sequelize.transaction(async (transaction) => {
      const userId = await this.secretService.consumeSecret(
        { secret: secretKey, type: 'PASSWORD' },
        transaction,
      );
      if (!userId) {
        throw new UnauthorizedException('Invalid secret key');
      }
      await this.usersService.updatePassword(userId, hashedPassword, transaction);
    });
  }

  async refreshToken(inputRefreshToken: string): Promise<SignInResponse> {
    this.logger.debug('AuthService.refreshToken: Called');

    try {
      const decoded = this.jwtService.verify<Jwt>(inputRefreshToken);
      if (decoded.typ !== TokenType.REFRESH || !decoded.sid) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      const user = await this.usersService.findById(decoded.sub);
      if (!user) {
        throw new UnauthorizedException('Invalid refresh token');
      }
      const { response, issued } = await this.buildSession(user, decoded.sid);
      if (!(await this.sessions.rotate(user.id, inputRefreshToken, issued))) {
        throw new UnauthorizedException('Invalid refresh token');
      }
      return response;
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  private async buildSession(
    user: UserInterface,
    sessionId: string,
  ): Promise<{ response: SignInResponse; issued: IssuedToken }> {
    const payload = { sub: user.id, username: user.username, sid: sessionId } as Jwt;

    if (user.type === UserType.COMPANY) {
      const company = await this.companyService.findByUserId(user.id);
      if (!company) {
        throw new NotFoundException('Company not found');
      }
      payload.companyId = company.id;
      payload.profileId = company.id;
      payload.profile = company;
    } else if (user.type === UserType.PERSON) {
      const person = await this.personService.findByUserId(user.id);
      if (!person) {
        throw new NotFoundException('Person not found');
      }
      payload.companyId = null;
      payload.profileId = person.id;
      payload.profile = person;
    }

    payload.config = {
      auth2f: false,
      default_interface: 'LIGHT',
      default_language: 'pt',
      default_timezone: 'UTC',
      master: false,
    };

    const accessToken = this.jwtService.sign(
      { ...payload, typ: TokenType.ACCESS },
      { expiresIn: ACCESS_TOKEN_SECONDS },
    );
    const refreshToken = this.jwtService.sign(
      // jti keeps two tokens signed within the same second distinct.
      { ...payload, typ: TokenType.REFRESH, jti: randomUUID() },
      { expiresIn: REFRESH_TOKEN_SECONDS },
    );

    return {
      issued: {
        token: refreshToken,
        sessionId,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_SECONDS * 1000),
      },
      response: {
        accessToken,
        refreshToken,
        expiresIn: ACCESS_TOKEN_SECONDS,
        user: {
          id: user.id,
          username: user.username,
          profileId: payload.profileId,
          email: user.email,
          type: user.type,
          status: user.status || 'ACTIVE',
        },
      },
    };
  }

  /**
   * Hash password using bcrypt with salt rounds
   * @param password - Plain text password to hash
   * @returns Promise<string> - Hashed password
   */
  private async hashPassword(password: string): Promise<string> {
    const saltRounds = 12;
    return bcrypt.hash(password, saltRounds);
  }

  /**
   * Verify password against hash using bcrypt
   * @param password - Plain text password
   * @param hash - Hashed password to compare against
   * @returns Promise<boolean> - True if password matches
   */
  private async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  async logout(userId: string, sessionId?: string): Promise<void> {
    this.logger.debug('AuthService.logout: Called', { userId });
    if (sessionId) await this.sessions.revoke(userId, sessionId);
  }
}
