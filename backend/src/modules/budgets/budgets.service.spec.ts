import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import { BudgetsService } from './budgets.service';
import { BudgetRepository } from '../../repositories/budget.repository';
import { CategoriesService } from '../categories/categories.service';
import { TransactionsService } from '../transactions/transactions.service';
import { CategoryType } from '../../entities/category.entity';
import { TransactionType } from '../../entities/transaction.entity';
import { IncomePlanRepository } from '../../repositories/income-plan.repository';

describe('BudgetsService', () => {
  let service: BudgetsService;
  let budgetRepo: {
    upsert: Mock;
    findByMonth: Mock;
    remove: Mock;
  };
  let categoriesService: { findByType: Mock; findOne: Mock };
  let transactionsService: { findByMonth: Mock };
  let incomePlanRepo: { findByMonth: Mock; upsert: Mock };

  beforeEach(async () => {
    budgetRepo = {
      upsert: vi.fn(),
      findByMonth: vi.fn(),
      remove: vi.fn(),
    };
    categoriesService = {
      findByType: vi.fn(),
      findOne: vi.fn(),
    };
    transactionsService = {
      findByMonth: vi.fn(),
    };
    incomePlanRepo = { findByMonth: vi.fn().mockResolvedValue(null), upsert: vi.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BudgetsService,
        { provide: BudgetRepository, useValue: budgetRepo },
        { provide: CategoriesService, useValue: categoriesService },
        { provide: TransactionsService, useValue: transactionsService },
        { provide: IncomePlanRepository, useValue: incomePlanRepo },
      ],
    }).compile();

    service = module.get<BudgetsService>(BudgetsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getOverview', () => {
    const catA = { _id: new Types.ObjectId(), name: 'Alimentação' };
    const catB = { _id: new Types.ObjectId(), name: 'Transporte' };

    it('should aggregate spent per category and expose the total limit', async () => {
      budgetRepo.findByMonth.mockResolvedValue([
        { category: null, limit: 500000 },
        { category: catA._id, limit: 200000 },
      ]);
      categoriesService.findByType.mockResolvedValue([catA, catB]);
      transactionsService.findByMonth.mockResolvedValue([
        {
          type: TransactionType.EXPENSE,
          amount: 150000,
          category: catA,
          isReversal: false,
          isPayment: false,
        },
        {
          type: TransactionType.EXPENSE,
          amount: 80000,
          category: catB,
          isReversal: false,
          isPayment: false,
        },
        {
          type: TransactionType.INCOME,
          amount: 100000,
          category: catA,
          isReversal: false,
          isPayment: false,
        },
        {
          type: TransactionType.EXPENSE,
          amount: 999999,
          category: catA,
          isReversal: true,
          isPayment: false,
        },
        {
          type: TransactionType.EXPENSE,
          amount: 50000,
          category: catA,
          isReversal: false,
          isPayment: true,
        },
      ]);

      const result = await service.getOverview('2026-09');

      expect(result.totalLimit).toBe(500000);
      expect(result.totalSpent).toBe(230000);
      expect(result.items).toEqual([
        { category: catA, limit: 200000, spent: 150000 },
        { category: catB, limit: null, spent: 80000 },
      ]);
      expect(transactionsService.findByMonth).toHaveBeenCalledWith(2026, 9);
      expect(categoriesService.findByType).toHaveBeenCalledWith(
        CategoryType.EXPENSE
      );
    });

    it('should default to the current month when none is provided', async () => {
      budgetRepo.findByMonth.mockResolvedValue([]);
      categoriesService.findByType.mockResolvedValue([]);
      transactionsService.findByMonth.mockResolvedValue([]);

      const result = await service.getOverview();

      const now = new Date();
      const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      expect(result.month).toBe(expected);
    });

    it('should throw BadRequestException on an invalid month', async () => {
      await expect(service.getOverview('2026-13')).rejects.toThrow(
        BadRequestException
      );
    });

    it('projects the greater of planned income and paid income, excluding reversals and unpaid income', async () => {
      budgetRepo.findByMonth.mockResolvedValue([]);
      categoriesService.findByType.mockResolvedValue([]);
      incomePlanRepo.findByMonth.mockResolvedValue({ amount: 10000 });
      transactionsService.findByMonth.mockResolvedValue([
        { type: 'income', status: 'paid', amount: 12000 },
        { type: 'income', status: 'unpaid', amount: 30000 },
        { type: 'income', status: 'paid', amount: 40000, isReversal: true },
        { type: 'expense', status: 'paid', amount: 50000 },
      ]);
      expect(await service.getOverview('2026-09')).toMatchObject({
        incomePlan: 10000, incomeReceived: 12000, incomeProjection: 12000,
      });
      incomePlanRepo.findByMonth.mockResolvedValue({ amount: 15000 });
      expect((await service.getOverview('2026-09')).incomeProjection).toBe(15000);
      incomePlanRepo.findByMonth.mockResolvedValue(null);
      expect(await service.getOverview('2026-09')).toMatchObject({
        incomePlan: null, incomeReceived: 12000, incomeProjection: 12000,
      });
    });
  });

  describe('upsertIncomePlan', () => {
    it('stores reais as cents and accepts zero', async () => {
      await service.upsertIncomePlan({ month: '2026-09', amount: 123.45 });
      expect(incomePlanRepo.upsert).toHaveBeenCalledWith('2026-09', 12345);
      await service.upsertIncomePlan({ month: '2026-09', amount: 0 });
      expect(incomePlanRepo.upsert).toHaveBeenCalledWith('2026-09', 0);
    });

    it('rejects invalid months and amounts', async () => {
      for (const amount of [-1, NaN, Infinity, 1.234, 10000000000]) {
        await expect(service.upsertIncomePlan({ month: '2026-09', amount })).rejects.toThrow(BadRequestException);
      }
      await expect(service.upsertIncomePlan({ month: '2026-13', amount: 1 })).rejects.toThrow(BadRequestException);
      expect(incomePlanRepo.upsert).not.toHaveBeenCalled();
    });
  });

  describe('upsert', () => {
    it('should convert reais to cents and upsert a category budget', async () => {
      const cat = { _id: new Types.ObjectId(), type: CategoryType.EXPENSE };
      categoriesService.findOne.mockResolvedValue(cat);
      budgetRepo.upsert.mockResolvedValue({ limit: 12345 });

      await service.upsert({
        month: '2026-09',
        categoryId: cat._id.toString(),
        limit: 123.45,
      });

      expect(budgetRepo.upsert).toHaveBeenCalledWith(
        '2026-09',
        expect.any(Types.ObjectId),
        12345
      );
    });

    it('should upsert a total budget when no category is provided', async () => {
      budgetRepo.upsert.mockResolvedValue({ limit: 100000 });

      await service.upsert({ month: '2026-09', limit: 1000 });

      expect(budgetRepo.upsert).toHaveBeenCalledWith('2026-09', null, 100000);
    });

    it('should reject a non-expense category', async () => {
      const cat = { _id: new Types.ObjectId(), type: CategoryType.INCOME };
      categoriesService.findOne.mockResolvedValue(cat);

      await expect(
        service.upsert({
          month: '2026-09',
          categoryId: cat._id.toString(),
          limit: 100,
        })
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('remove', () => {
    it('should throw when the limit does not exist', async () => {
      budgetRepo.remove.mockResolvedValue(null);

      await expect(service.remove('2026-09')).rejects.toThrow(
        BadRequestException
      );
    });

    it('should remove a category limit', async () => {
      const catId = new Types.ObjectId();
      budgetRepo.remove.mockResolvedValue({ category: catId });

      await service.remove('2026-09', catId.toString());

      expect(budgetRepo.remove).toHaveBeenCalledWith(
        '2026-09',
        expect.any(Types.ObjectId)
      );
    });
  });
});
