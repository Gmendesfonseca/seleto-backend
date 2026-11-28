import { MatchingService } from './matching.service';

describe('MatchingService.recalculateForVacancy', () => {
  const vacancyId = '7d0f3f5e-1a7b-4c4e-9a43-2a1f7a0f0001';
  const applicantIds = ['p1', 'p2', 'p3'];

  it('recomputes the match of every application of the vacancy', async () => {
    const applicationModel = {
      findAll: jest.fn().mockResolvedValue(applicantIds.map((applicantId) => ({ applicantId }))),
    };
    const service = new MatchingService(
      {} as never,
      {} as never,
      {} as never,
      applicationModel as never,
    );
    const calculate = jest.spyOn(service, 'calculateMatch').mockResolvedValue({} as never);

    await service.recalculateForVacancy(vacancyId);

    expect(applicationModel.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { vacancyId } }),
    );
    expect(calculate.mock.calls).toEqual(applicantIds.map((id) => [id, vacancyId]));
  });
});
