import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { TransactionRepository } from './transaction.repository';
import {
  Transaction,
  TransactionType,
  TransactionStatus,
} from '../entities/transaction.entity';
import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('TransactionRepository', () => {
  let repository: TransactionRepository;

  // chainable query helper
  const withChain = (value: any) => ({
    populate: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue(value),
  });

  let mockSave: any;
  let MockModel: any;

  const makeId = () => new Types.ObjectId();

  const makeTx = (overrides: any = {}) => ({
    _id: makeId(),
    description: 'Aluguel',
    amount: 150000,
    date: new Date(2026, 4, 15, 12, 0, 0), // local noon — timezone-safe
    type: TransactionType.EXPENSE,
    status: TransactionStatus.PAID,
    account: makeId(),
    category: makeId(),
    ...overrides,
  });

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
    MockModel.bulkWrite = vi.fn().mockResolvedValue({});

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionRepository,
        { provide: getModelToken(Transaction.name), useValue: MockModel },
      ],
    }).compile();

    repository = module.get<TransactionRepository>(TransactionRepository);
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
        description: 'Salário',
        amount: 500000,
        date: new Date(),
        type: TransactionType.INCOME,
        status: TransactionStatus.PAID,
      };
      const saved = makeTx(data);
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
    it('should call find with no filter by default and populate category', async () => {
      const txs = [makeTx()];
      MockModel.find.mockReturnValue(withChain(txs));

      const result = await repository.findAll();

      expect(MockModel.find).toHaveBeenCalledWith({});
      expect(result).toEqual(txs);
    });

    it('should pass additional filter to find', async () => {
      const txs = [makeTx({ type: TransactionType.INCOME })];
      MockModel.find.mockReturnValue(withChain(txs));

      await repository.findAll({ type: TransactionType.INCOME });

      expect(MockModel.find).toHaveBeenCalledWith({
        type: TransactionType.INCOME,
      });
    });
  });

  // ---------------------------------------------------------------------------
  // findById
  // ---------------------------------------------------------------------------
  describe('findById', () => {
    it('should call findById and return the transaction', async () => {
      const tx = makeTx();
      MockModel.findById.mockReturnValue(withChain(tx));

      const result = await repository.findById(tx._id.toString());

      expect(MockModel.findById).toHaveBeenCalledWith(tx._id.toString());
      expect(result).toEqual(tx);
    });

    it('should return null when not found', async () => {
      MockModel.findById.mockReturnValue(withChain(null));

      const result = await repository.findById('nonexistent');

      expect(result).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // update
  // ---------------------------------------------------------------------------
  describe('update', () => {
    it('persists the destination invoice link', async () => {
      const invoice = new Types.ObjectId('000000000000000000000002');
      const updated = { invoice, amount: 10000 };
      MockModel.findByIdAndUpdate.mockReturnValue(withChain(updated));

      expect(await repository.update('000000000000000000000001', updated)).toEqual(updated);
      expect(MockModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '000000000000000000000001', updated, { new: true }
      );
    });

    it('explicitly removes the invoice link when moving to a non-card account', async () => {
      MockModel.findByIdAndUpdate.mockReturnValue(withChain({ invoice: undefined }));

      await repository.update('000000000000000000000001', { invoice: null, amount: 10000 });

      expect(MockModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '000000000000000000000001',
        { $set: { amount: 10000 }, $unset: { invoice: 1 } },
        { new: true }
      );
    });

    it('should call findByIdAndUpdate with {new: true}', async () => {
      const id = makeId().toString();
      const updated = makeTx({ description: 'Updated' });
      MockModel.findByIdAndUpdate.mockReturnValue(withChain(updated));

      const result = await repository.update(id, { description: 'Updated' });

      expect(MockModel.findByIdAndUpdate).toHaveBeenCalledWith(
        id,
        { description: 'Updated' },
        { new: true }
      );
      expect(result).toEqual(updated);
    });
  });

  // ---------------------------------------------------------------------------
  // delete
  // ---------------------------------------------------------------------------
  describe('delete', () => {
    it('should call findByIdAndDelete and return the deleted transaction', async () => {
      const id = makeId().toString();
      const deleted = makeTx();
      MockModel.findByIdAndDelete.mockReturnValue(withChain(deleted));

      const result = await repository.delete(id);

      expect(MockModel.findByIdAndDelete).toHaveBeenCalledWith(id);
      expect(result).toEqual(deleted);
    });
  });

  // ---------------------------------------------------------------------------
  // findWithFilters
  // ---------------------------------------------------------------------------
  describe('findWithFilters', () => {
    it('should build an empty query when no filters are provided', async () => {
      const txs = [makeTx()];
      MockModel.find.mockReturnValue(withChain(txs));

      await repository.findWithFilters({});

      const queryCalled = MockModel.find.mock.calls[0][0];
      expect(queryCalled).toEqual({});
    });

    it('should add type filter when provided', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findWithFilters({ type: TransactionType.INCOME });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.type).toBe(TransactionType.INCOME);
    });

    it('should add account filter when provided', async () => {
      const accId = makeId().toString();
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findWithFilters({ account: accId });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.account).toBe(accId);
    });

    it('should add status filter when provided', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findWithFilters({ status: TransactionStatus.UNPAID });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.status).toBe(TransactionStatus.UNPAID);
    });

    it('should add description regex filter when provided', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findWithFilters({ description: 'alug' });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.description).toEqual({ $regex: 'alug', $options: 'i' });
    });

    it('should add date range when year and month are provided', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findWithFilters({ year: 2026, month: 5 });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.date.$gte).toEqual(new Date(Date.UTC(2026, 4, 1, 0, 0, 0, 0)));
      expect(q.date.$lte).toEqual(
        new Date(Date.UTC(2026, 5, 0, 23, 59, 59, 999))
      );
    });

    it('should add startDate/endDate range filter when provided', async () => {
      MockModel.find.mockReturnValue(withChain([]));
      const start = '2026-05-01';
      const end = '2026-05-31';

      await repository.findWithFilters({ startDate: start, endDate: end });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.date.$gte).toEqual(new Date(start));
      expect(q.date.$lte).toEqual(new Date(end));
    });

    it('should add valid ObjectId category filter', async () => {
      const catId = makeId().toString();
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findWithFilters({ category: catId });

      const q = MockModel.find.mock.calls[0][0];
      expect(q.category).toBeInstanceOf(Types.ObjectId);
      expect(q.category.toString()).toBe(catId);
    });
  });

  describe('transaction lookups', () => {
    it.each([
      ['findByAccount', 'account', '000000000000000000000001'],
      ['findByCategory', 'category', '000000000000000000000002'],
      ['findByStatus', 'status', TransactionStatus.PAID],
      ['findByType', 'type', TransactionType.EXPENSE],
    ] as const)('filters %s by the requested field', async (method, field, value) => {
      const result = [{ amount: 10000 }];
      MockModel.find.mockReturnValue(withChain(result));

      expect(await repository[method](value)).toEqual(result);
      expect(MockModel.find).toHaveBeenCalledWith({ [field]: value });
    });

    it('finds transactions within the invoice date range', async () => {
      const start = new Date('2026-05-01T00:00:00Z');
      const end = new Date('2026-05-31T23:59:59Z');
      MockModel.find.mockReturnValue(withChain([]));

      expect(await repository.findByDateRange(start, end)).toEqual([]);
      expect(MockModel.find).toHaveBeenCalledWith({
        date: { $gte: start, $lte: end },
      });
    });

    it('finds descriptions with a case-insensitive partial match', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      expect(await repository.findByDescription('Compra')).toEqual([]);
      expect(MockModel.find).toHaveBeenCalledWith({
        description: { $regex: 'Compra', $options: 'i' },
      });
    });
  });

  // ---------------------------------------------------------------------------
  // getAvailableMonths
  // ---------------------------------------------------------------------------
  describe('getAvailableMonths', () => {
    it('should return unique year-month pairs sorted descending', async () => {
      // Use local noon dates to avoid UTC midnight timezone shifting the month
      const txs = [
        { date: new Date(2026, 2, 15, 12, 0, 0) }, // local March 15
        { date: new Date(2026, 4, 1, 12, 0, 0) }, // local May 1
        { date: new Date(2026, 2, 20, 12, 0, 0) }, // local March 20 (duplicate month)
      ];
      MockModel.find.mockReturnValue(withChain(txs));

      const result = await repository.getAvailableMonths();

      expect(result).toHaveLength(2);
      // descending: May before March
      expect(result[0]).toEqual({ year: 2026, month: 5 });
      expect(result[1]).toEqual({ year: 2026, month: 3 });
    });

    it('should return empty array when there are no transactions', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      const result = await repository.getAvailableMonths();

      expect(result).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // invoice reconciliation
  // ---------------------------------------------------------------------------
  describe('findExpensesForInvoiceReconciliation', () => {
    it('should query card expenses excluding payments, reversals and protected invoices', async () => {
      MockModel.find.mockReturnValue(withChain([]));
      const protectedId = makeId().toString();

      await repository.findExpensesForInvoiceReconciliation('acc-1', [
        protectedId,
      ]);

      const query = MockModel.find.mock.calls[0][0];
      expect(query.account).toBe('acc-1');
      expect(query.type).toBe(TransactionType.EXPENSE);
      expect(query.isPayment).toEqual({ $ne: true });
      expect(query.isReversal).toEqual({ $ne: true });
      expect(query.invoice.$nin).toHaveLength(1);
      expect(query.invoice.$nin[0].toString()).toBe(protectedId);
    });

    it('should not filter by invoice when there are no protected invoices', async () => {
      MockModel.find.mockReturnValue(withChain([]));

      await repository.findExpensesForInvoiceReconciliation('acc-1', []);

      const query = MockModel.find.mock.calls[0][0];
      expect(query.invoice).toBeUndefined();
    });
  });

  describe('setInvoicesForTransactions', () => {
    it('should bulk update the invoice link of each transaction', async () => {
      const firstTransaction = makeId().toString();
      const firstInvoice = makeId().toString();
      const secondTransaction = makeId().toString();
      const secondInvoice = makeId().toString();

      await repository.setInvoicesForTransactions([
        { transactionId: firstTransaction, invoiceId: firstInvoice },
        { transactionId: secondTransaction, invoiceId: secondInvoice },
      ]);

      const [operations] = MockModel.bulkWrite.mock.calls[0] as [any[]];
      expect(operations).toHaveLength(2);
      expect(operations[0].updateOne.filter._id.toString()).toBe(
        firstTransaction
      );
      expect(operations[0].updateOne.update.$set.invoice.toString()).toBe(
        firstInvoice
      );
      expect(operations[1].updateOne.filter._id.toString()).toBe(
        secondTransaction
      );
      expect(operations[1].updateOne.update.$set.invoice.toString()).toBe(
        secondInvoice
      );
    });

    it('should not call bulkWrite when there are no assignments', async () => {
      await repository.setInvoicesForTransactions([]);

      expect(MockModel.bulkWrite).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // reorder
  // ---------------------------------------------------------------------------
  describe('reorder', () => {
    it('should call bulkWrite with updateOne ops assigning sortOrder = ids.length - index', async () => {
      const ids = [
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
      ];

      await repository.reorder(ids);

      expect(MockModel.bulkWrite).toHaveBeenCalledOnce();
      const [ops] = MockModel.bulkWrite.mock.calls[0] as [any[]];

      expect(ops).toHaveLength(3);

      // first id gets highest sortOrder (ids.length - 1 - 0 = 2)
      expect(ops[0].updateOne.update.$set.sortOrder).toBe(2);
      expect(ops[0].updateOne.filter._id.toString()).toBe(ids[0]);

      // second id gets sortOrder 1
      expect(ops[1].updateOne.update.$set.sortOrder).toBe(1);
      expect(ops[1].updateOne.filter._id.toString()).toBe(ids[1]);

      // third id gets lowest sortOrder (0)
      expect(ops[2].updateOne.update.$set.sortOrder).toBe(0);
      expect(ops[2].updateOne.filter._id.toString()).toBe(ids[2]);
    });

    it('should call bulkWrite with an empty array when ids is empty', async () => {
      await repository.reorder([]);

      expect(MockModel.bulkWrite).toHaveBeenCalledWith([]);
    });

    it('should assign sortOrder 0 to a single id', async () => {
      const id = new Types.ObjectId().toString();

      await repository.reorder([id]);

      const [ops] = MockModel.bulkWrite.mock.calls[0] as [any[]];
      expect(ops[0].updateOne.update.$set.sortOrder).toBe(0);
      expect(ops[0].updateOne.filter._id.toString()).toBe(id);
    });
  });
});
