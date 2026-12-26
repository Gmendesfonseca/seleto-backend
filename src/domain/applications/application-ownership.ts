import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Request } from 'express';
import { UpdateApplicationDto } from './dto/update.dto';
import { ApplicationStatus } from './interfaces/application.interface';

type Party = 'applicant' | 'company';

export function applicationScope(req: Request, applicantId?: string) {
  if (req.auth?.companyId) {
    return { applicantId, companyId: req.auth.companyId };
  }
  if (!req.auth?.profileId) {
    throw new ForbiddenException('This account has no profile');
  }
  return { applicantId: req.auth.profileId };
}

// Anyone else gets 404 so the existence of the application is not disclosed.
export function assertApplicationParty(application: unknown, req: Request): Party {
  const found = application as {
    applicantId?: string;
    vacancy?: { company_id?: string } | null;
  } | null;
  const { companyId, profileId } = req.auth ?? {};
  if (found && companyId && found.vacancy?.company_id === companyId) return 'company';
  if (found && !companyId && profileId && found.applicantId === profileId) return 'applicant';
  throw new NotFoundException('Application not found');
}

// The company decides the status; the applicant owns their documents and may withdraw.
export function assertMayChange(party: Party, dto: UpdateApplicationDto): void {
  const documents = dto.resume !== undefined || dto.coverLetter !== undefined;
  const decides = dto.status !== undefined && dto.status !== ApplicationStatus.WITHDRAWN;
  if (party === 'company' ? documents : decides) {
    throw new ForbiddenException('This change belongs to the other party of the application');
  }
}
