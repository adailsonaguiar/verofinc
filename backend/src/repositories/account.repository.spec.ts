import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { AccountRepository } from './account.repository';
import { Account, AccountType } from '../entities/account.entity';
import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('AccountRepository', () => {
  let repository: AccountRepository;

  // chainable exec helper
  const withExec = (value: any) => ({ exec: vi.fn().mockResolvedValue(value) });

  let mockSave: any;
  let MockModel: any;

  const makeId = () => new Types.ObjectId();

  beforeEach(async () => {
    mockSave = vi.fn();

    MockModel = vi.fn(function (this: any, data: any) {
      Object.assign(this, data);
      this.save = mockSave;
    });
    MockModel.find = vi.fn();
    MockModel.findById = vi.fn();
    MockModel.findByIdAndUpdate = vi.fn();
    MockModel.findByIdAndDelete = vi.fn();
    MockModel.findOneAndUpdate = vi.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccountRepository,
        { provide: getModelToken(Account.name), useValue: MockModel },
      ],
    }).compile();

    repository = module.get<AccountRepository>(AccountRepository);
  });

  it('should be defined', () => {
    expect(repository).toBeDefined();
  });

  // ---------------------------------------------------------------------------
  // create
  // ---------------------------------------------------------------------------
  describe('create', () => {
    it('should instantiate model with given data and call save()', async () => {
      const data = {
        name: 'Conta',
        type: AccountType.CHECKING,
        initialBalance: 10000,
      };
      const saved = { _id: makeId(), ...data };
      mockSave.mockResolvedValue(saved);

      const result = await repository.create(data);

      expect(MockModel).toHaveBeenCalledWith(data);
      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(result).toEqual(saved);
    });
  });

  // ---------------------------------------------------------------------------
  // findAll
  // ---------------------------------------------------------------------------
  describe('findAll', () => {
    it('should call model.find() and return the result', async () => {
      const accounts = [
        { _id: makeId(), name: 'A' },
        { _id: makeId(), name: 'B' },
      ];
      MockModel.find.mockReturnValue(withExec(accounts));

      const result = await repository.findAll();

      expect(MockModel.find).toHaveBeenCalledWith();
      expect(result).toEqual(accounts);
    });
  });

  // ---------------------------------------------------------------------------
  // findActive
  // ---------------------------------------------------------------------------
  describe('findActive', () => {
    it('should call model.find with active:true filter', async () => {
      const active = [{ _id: makeId(), name: 'Nubank', active: true }];
      MockModel.find.mockReturnValue(withExec(active));

      const result = await repository.findActive();

      expect(MockModel.find).toHaveBeenCalledWith({ active: true });
      expect(result).toEqual(active);
    });
  });

  // ---------------------------------------------------------------------------
  // findById
  // ---------------------------------------------------------------------------
  describe('findById', () => {
    it('should call model.findById and return the account', async () => {
      const id = makeId().toString();
      const account = { _id: id, name: 'Conta' };
      MockModel.findById.mockReturnValue(withExec(account));

      const result = await repository.findById(id);

      expect(MockModel.findById).toHaveBeenCalledWith(id);
      expect(result).toEqual(account);
    });

    it('should return null when account does not exist', async () => {
      MockModel.findById.mockReturnValue(withExec(null));

      const result = await repository.findById('nonexistent');

      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // update
  // ---------------------------------------------------------------------------
  describe('update', () => {
    it('should call findByIdAndUpdate with {new: true} and return the updated account', async () => {
      const id = makeId().toString();
      const updated = { _id: id, name: 'Novo Nome' };
      MockModel.findByIdAndUpdate.mockReturnValue(withExec(updated));

      const result = await repository.update(id, { name: 'Novo Nome' });

      expect(MockModel.findByIdAndUpdate).toHaveBeenCalledWith(
        id,
        { name: 'Novo Nome' },
        { new: true }
      );
      expect(result).toEqual(updated);
    });
  });

  // ---------------------------------------------------------------------------
  // delete
  // ---------------------------------------------------------------------------
  describe('delete', () => {
    it('should call findByIdAndDelete and return the deleted account', async () => {
      const id = makeId().toString();
      const deleted = { _id: id, name: 'Deletada' };
      MockModel.findByIdAndDelete.mockReturnValue(withExec(deleted));

      const result = await repository.delete(id);

      expect(MockModel.findByIdAndDelete).toHaveBeenCalledWith(id);
      expect(result).toEqual(deleted);
    });

    it('should return null when account does not exist', async () => {
      MockModel.findByIdAndDelete.mockReturnValue(withExec(null));

      const result = await repository.delete('nonexistent');

      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // setBalanceIfUnchanged
  // ---------------------------------------------------------------------------
  describe('setBalanceIfUnchanged', () => {
    const ACCOUNT_ID = '64b000000000000000000001';

    it('should conditionally set the balance for an active checking account', async () => {
      const updated = { _id: ACCOUNT_ID, initialBalance: 123456 };
      MockModel.findOneAndUpdate.mockReturnValue(withExec(updated));

      const result = await repository.setBalanceIfUnchanged(
        ACCOUNT_ID,
        100000,
        123456
      );

      expect(MockModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          _id: ACCOUNT_ID,
          initialBalance: { $eq: 100000 },
          type: AccountType.CHECKING,
          active: { $ne: false },
        },
        { $set: { initialBalance: 123456 } },
        { new: true, runValidators: true }
      );
      expect(result).toEqual(updated);
    });

    it('should treat an expected zero as zero or a missing legacy field', async () => {
      MockModel.findOneAndUpdate.mockReturnValue(withExec(null));

      await repository.setBalanceIfUnchanged(ACCOUNT_ID, 0, 50);

      const [filter] = MockModel.findOneAndUpdate.mock.calls[0];
      expect(filter.initialBalance).toEqual({ $in: [0, null] });
    });

    it('should only use $set and never upsert', async () => {
      MockModel.findOneAndUpdate.mockReturnValue(withExec({}));

      await repository.setBalanceIfUnchanged(ACCOUNT_ID, 100, 200);

      const [, update, options] = MockModel.findOneAndUpdate.mock.calls[0];
      expect(Object.keys(update)).toEqual(['$set']);
      expect(options.upsert).toBeUndefined();
    });

    it('should return null when the conditional write does not match', async () => {
      MockModel.findOneAndUpdate.mockReturnValue(withExec(null));

      const result = await repository.setBalanceIfUnchanged(
        ACCOUNT_ID,
        100,
        200
      );

      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // incrementBalance
  // ---------------------------------------------------------------------------
  describe('incrementBalance', () => {
    const ACCOUNT_ID = '64b000000000000000000002';

    it('should $inc the balance and guard the resulting safe non-negative range', async () => {
      const updated = { _id: ACCOUNT_ID, initialBalance: 15000 };
      MockModel.findOneAndUpdate.mockReturnValue(withExec(updated));

      const result = await repository.incrementBalance(ACCOUNT_ID, 5000);

      expect(MockModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          $and: [
            { _id: ACCOUNT_ID },
            {
              $expr: {
                $and: [
                  {
                    $gte: [
                      { $add: [{ $ifNull: ['$initialBalance', 0] }, 5000] },
                      0,
                    ],
                  },
                  {
                    $lte: [
                      { $add: [{ $ifNull: ['$initialBalance', 0] }, 5000] },
                      Number.MAX_SAFE_INTEGER,
                    ],
                  },
                ],
              },
            },
          ],
        },
        { $inc: { initialBalance: 5000 } },
        { new: true, runValidators: true }
      );
      expect(result).toEqual(updated);
    });

    it('should support negative amounts without an upsert', async () => {
      MockModel.findOneAndUpdate.mockReturnValue(withExec({}));

      await repository.incrementBalance(ACCOUNT_ID, -4000);

      const [, update, options] = MockModel.findOneAndUpdate.mock.calls[0];
      expect(update).toEqual({ $inc: { initialBalance: -4000 } });
      expect(options.upsert).toBeUndefined();
    });

    it('should reject non-integer amounts before touching the database', async () => {
      const result = await repository.incrementBalance(ACCOUNT_ID, 0.5);

      expect(result).toBeNull();
      expect(MockModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('should return null when the conditional write does not match', async () => {
      MockModel.findOneAndUpdate.mockReturnValue(withExec(null));

      const result = await repository.incrementBalance(ACCOUNT_ID, -1);

      expect(result).toBeNull();
    });
  });
});
