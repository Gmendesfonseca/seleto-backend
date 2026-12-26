import { Request } from 'express';
import { PhoneController } from './phone.controller';
import { PhoneServiceInterface } from './interfaces/phone.service.interface';
import { PhoneType } from './phone.model';

describe('PhoneController', () => {
  it('filters the list by the signed-in user', async () => {
    const service = { findAll: jest.fn().mockResolvedValue([]) };
    const controller = new PhoneController(service as unknown as PhoneServiceInterface);

    const request = { auth: { sub: 'user-1' } } as Request;

    await controller.index(request, PhoneType.MOBILE, true);

    expect(service.findAll).toHaveBeenCalledWith({
      userId: 'user-1',
      type: PhoneType.MOBILE,
      isPrimary: true,
    });
  });
});
