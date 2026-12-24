import { NotFoundException } from '@nestjs/common';
import { Sequelize } from 'sequelize-typescript';
import { ApplicationService } from './application.service';
import { ApplicationRepository } from './repositories/application.repository.interface';
import { MatchingService } from '../matching/matching.service';
import { OutboxService } from '../outbox/outbox.service';

describe('ApplicationService.update', () => {
  const transaction = { id: 'tx-1' };
  const contact = {
    email: 'ana@example.com',
    name: 'Ana',
    vacancyTitle: 'Backend Engineer',
    companyId: 'c-1',
    personId: 'p-1',
  };
  let repository: {
    findOne: jest.Mock;
    update: jest.Mock;
    findNotificationContact: jest.Mock;
  };
  let outbox: { add: jest.Mock };
  let sequelize: { transaction: jest.Mock };
  let service: ApplicationService;

  beforeEach(() => {
    repository = {
      findOne: jest.fn().mockResolvedValue({
        id: 'app-1',
        applicantId: 'p-1',
        vacancyId: 'v-1',
        status: 'pending',
      }),
      update: jest.fn().mockResolvedValue({ id: 'app-1', status: 'interview' }),
      findNotificationContact: jest.fn().mockResolvedValue(contact),
    };
    outbox = { add: jest.fn().mockResolvedValue(undefined) };
    sequelize = { transaction: jest.fn((work) => work(transaction)) };
    service = new ApplicationService(
      repository as unknown as ApplicationRepository,
      {} as MatchingService,
      outbox as unknown as OutboxService,
      sequelize as unknown as Sequelize,
    );
  });

  it('writes the outbox row in the same transaction as the status change', async () => {
    await service.update('app-1', { status: 'interview' });

    expect(repository.update).toHaveBeenCalledWith('app-1', { status: 'interview' }, transaction);
    expect(outbox.add).toHaveBeenCalledTimes(1);
    const [event, usedTransaction] = outbox.add.mock.calls[0];
    expect(usedTransaction).toBe(transaction);
    expect(event).toMatchObject({
      aggregateType: 'application',
      aggregateId: 'app-1',
      eventType: 'application.step_changed',
      payload: {
        applicationId: 'app-1',
        previousStatus: 'pending',
        status: 'interview',
        candidateEmail: 'ana@example.com',
        candidateName: 'Ana',
        vacancyTitle: 'Backend Engineer',
      },
    });
  });

  it('carries the vacancy company and the candidate person in the event payload', async () => {
    await service.update('app-1', { status: 'interview' });

    const [event] = outbox.add.mock.calls[0];
    expect(event.payload).toEqual({
      applicationId: 'app-1',
      vacancyId: 'v-1',
      previousStatus: 'pending',
      status: 'interview',
      candidateEmail: 'ana@example.com',
      candidateName: 'Ana',
      vacancyTitle: 'Backend Engineer',
      companyId: 'c-1',
      personId: 'p-1',
    });
  });

  it('leaves companyId and personId out of the payload when the contact lacks them', async () => {
    repository.findNotificationContact.mockResolvedValue({
      email: 'ana@example.com',
      name: 'Ana',
      vacancyTitle: 'Backend Engineer',
    });

    await service.update('app-1', { status: 'interview' });

    const [event] = outbox.add.mock.calls[0];
    expect(event.payload).not.toHaveProperty('companyId');
    expect(event.payload).not.toHaveProperty('personId');
  });

  it('fails the update when the outbox write fails, so the transaction rolls back', async () => {
    outbox.add.mockRejectedValue(new Error('outbox down'));

    await expect(service.update('app-1', { status: 'interview' })).rejects.toThrow('outbox down');
  });

  it('does not touch the outbox when the status does not change', async () => {
    await service.update('app-1', { status: 'pending' });
    await service.update('app-1', { resume: 'cv.pdf' });

    expect(outbox.add).not.toHaveBeenCalled();
    expect(sequelize.transaction).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledTimes(2);
  });

  it('skips the event when the candidate has no email on file', async () => {
    repository.findNotificationContact.mockResolvedValue(null);

    await service.update('app-1', { status: 'interview' });

    expect(repository.update).toHaveBeenCalled();
    expect(outbox.add).not.toHaveBeenCalled();
  });

  it('answers 404 for a missing application', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.update('nope', { status: 'interview' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('lists the first thirty applications by default, with the total of all matches', async () => {
    const items = [{ id: 'app-1' }];
    const findAll = jest.fn().mockResolvedValue(items);
    Object.assign(repository, { findAll, countByFilters: jest.fn().mockResolvedValue(40) });

    await expect(service.findAll({ vacancyId: 'v-1' })).resolves.toEqual({
      data: items,
      meta: { total: 40, currentPage: 1, lastPage: 2, perPage: 30 },
    });
    expect(findAll).toHaveBeenCalledWith({ vacancyId: 'v-1' }, { page: 1, limit: 30 });
  });
});
