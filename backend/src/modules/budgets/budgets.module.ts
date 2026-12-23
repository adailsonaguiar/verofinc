import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BudgetsService } from './budgets.service';
import { BudgetsController } from './budgets.controller';
import { Budget, BudgetSchema } from '../../entities/budget.entity';
import { BudgetRepository } from '../../repositories/budget.repository';
import { CategoriesModule } from '../categories/categories.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { IncomePlan, IncomePlanSchema } from '../../entities/income-plan.entity';
import { IncomePlanRepository } from '../../repositories/income-plan.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Budget.name, schema: BudgetSchema },
      { name: IncomePlan.name, schema: IncomePlanSchema },
    ]),
    CategoriesModule,
    TransactionsModule,
  ],
  controllers: [BudgetsController],
  providers: [BudgetsService, BudgetRepository, IncomePlanRepository],
})
export class BudgetsModule {}
