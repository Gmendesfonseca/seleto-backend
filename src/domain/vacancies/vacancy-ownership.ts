import { NotFoundException } from '@nestjs/common';
import { VacancyRepository } from './interfaces/vacancy.repository.interface';

// A vacancy of another company answers 404 so its existence is not disclosed.
export async function assertVacancyBelongsTo(
  vacancies: Pick<VacancyRepository, 'findCompanyId'>,
  vacancyId: string,
  companyId: string | null,
): Promise<void> {
  const ownerCompanyId = await vacancies.findCompanyId(vacancyId);
  if (!ownerCompanyId || !companyId || ownerCompanyId !== companyId) {
    throw new NotFoundException('Vacancy not found');
  }
}
