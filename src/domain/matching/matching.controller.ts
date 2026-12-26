import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Param,
  Query,
  Logger,
  ParseUUIDPipe,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { MatchingService } from './matching.service';
import { CandidateVacancyMatch } from './interfaces/candidate-vacancy-match.interface';

@Controller('matching')
export class MatchingController {
  private readonly logger = new Logger(MatchingController.name);

  constructor(private readonly matchingService: MatchingService) {}

  @Post('calculate/:personId/:vacancyId')
  async calculateMatch(
    @Param('personId', ParseUUIDPipe) personId: string,
    @Param('vacancyId', ParseUUIDPipe) vacancyId: string,
    @Req() req: Request,
  ): Promise<CandidateVacancyMatch> {
    this.logger.debug('MatchingController.calculateMatch: Called');
    await this.matchingService.assertCanCalculate(personId, vacancyId, {
      profileId: req.auth?.profileId,
      companyId: req.auth?.companyId ?? null,
    });
    return this.matchingService.calculateMatch(personId, vacancyId);
  }

  @Post('recalculate/:matchId')
  async recalculateMatch(
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Req() req: Request,
  ): Promise<CandidateVacancyMatch> {
    this.logger.debug('MatchingController.recalculateMatch: Called');
    await this.matchingService.assertMatchAccessible(matchId, {
      profileId: req.auth?.profileId,
      companyId: req.auth?.companyId ?? null,
    });
    return this.matchingService.recalculateMatch(matchId);
  }

  @Get('vacancy/:vacancyId')
  async findMatchesForVacancy(
    @Param('vacancyId', ParseUUIDPipe) vacancyId: string,
    @Req() req: Request,
    @Query('minScore') minScore?: number,
    @Query('limit') limit?: number,
  ): Promise<CandidateVacancyMatch[]> {
    this.logger.debug('MatchingController.findMatchesForVacancy: Called');
    await this.matchingService.assertVacancyOwnedBy(vacancyId, req.auth?.companyId ?? null);
    return this.matchingService.findMatchesForVacancy(vacancyId, minScore, limit);
  }

  @Get('person/:personId')
  async findMatchesForPerson(
    @Param('personId', ParseUUIDPipe) personId: string,
    @Req() req: Request,
    @Query('minScore') minScore?: number,
    @Query('limit') limit?: number,
  ): Promise<CandidateVacancyMatch[]> {
    this.logger.debug('MatchingController.findMatchesForPerson: Called');
    if (req.auth?.profileId !== personId) {
      throw new ForbiddenException('A person can only read their own matches');
    }
    return this.matchingService.findMatchesForPerson(personId, minScore, limit);
  }

  @Get('vacancy/:vacancyId/best')
  async getBestMatchForVacancy(
    @Param('vacancyId', ParseUUIDPipe) vacancyId: string,
    @Req() req: Request,
  ): Promise<CandidateVacancyMatch | null> {
    this.logger.debug('MatchingController.getBestMatchForVacancy: Called');
    await this.matchingService.assertVacancyOwnedBy(vacancyId, req.auth?.companyId ?? null);
    return this.matchingService.getBestMatchForVacancy(vacancyId);
  }
}
