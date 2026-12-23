import 'reflect-metadata';
import { config } from 'dotenv';
import mongoose from 'mongoose';
import {
  Account,
  AccountSchema,
  AccountType,
} from '../entities/account.entity';
import { Budget, BudgetSchema } from '../entities/budget.entity';
import {
  Category,
  CategorySchema,
  CategoryType,
} from '../entities/category.entity';
import {
  ScheduledPayment,
  ScheduledPaymentSchema,
  ScheduledPaymentStatus,
} from '../entities/scheduled-payment.entity';
import {
  Transaction,
  TransactionSchema,
  TransactionStatus,
  TransactionType,
} from '../entities/transaction.entity';

export function validateSeedEnvironment(
  nodeEnv: string | undefined,
  uri: string | undefined
): string {
  if (nodeEnv !== 'development' || !uri) {
    throw new Error(
      'Defina NODE_ENV=development e MONGODB_URI para um banco local de desenvolvimento.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('MONGODB_URI inválida.');
  }
  if (
    parsed.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]', '100.78.171.102'].includes(
      parsed.hostname
    ) ||
    !/^\/[a-zA-Z0-9_-]+_dev$/.test(parsed.pathname) ||
    Array.from(parsed.searchParams.keys()).some(
      (key) => key.toLowerCase() !== 'authsource'
    )
  ) {
    throw new Error(
      'Use uma conexão MongoDB local direta com nome de banco terminado em _dev.'
    );
  }
  return uri;
}

export async function seedDevelopment(
  uri: string,
  now = new Date()
): Promise<void> {
  const connection = await mongoose
    .createConnection(uri, {
      serverSelectionTimeoutMS: 5000,
      directConnection: true,
    })
    .asPromise();
  try {
    const collections = [
      'accounts',
      'budgets',
      'categories',
      'invoices',
      'scheduledpayments',
      'transactions',
    ];
    for (const name of collections) {
      if (await connection.db.collection(name).findOne({})) {
        throw new Error(
          'O banco já contém dados financeiros; a carga foi cancelada sem alterações.'
        );
      }
    }

    const CategoryModel = connection.model(Category.name, CategorySchema);
    const AccountModel = connection.model(Account.name, AccountSchema);
    const TransactionModel = connection.model(
      Transaction.name,
      TransactionSchema
    );
    const BudgetModel = connection.model(Budget.name, BudgetSchema);
    const ScheduledModel = connection.model(
      ScheduledPayment.name,
      ScheduledPaymentSchema
    );
    const [salary, food, housing, transport] = await CategoryModel.create([
      { name: 'Salário', type: CategoryType.INCOME },
      { name: 'Alimentação', type: CategoryType.EXPENSE },
      { name: 'Moradia', type: CategoryType.EXPENSE },
      { name: 'Transporte', type: CategoryType.EXPENSE },
    ]);
    const account = await AccountModel.create({
      name: 'Conta fictícia',
      type: AccountType.CHECKING,
      initialBalance: 150000,
    });
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const date = (day: number) =>
      new Date(now.getFullYear(), now.getMonth(), day, 12);
    await TransactionModel.create([
      {
        description: 'Salário fictício',
        amount: 550000,
        date: date(5),
        type: TransactionType.INCOME,
        category: salary._id,
        account: account._id,
        status: TransactionStatus.PAID,
      },
      {
        description: 'Aluguel fictício',
        amount: 150000,
        date: date(8),
        type: TransactionType.EXPENSE,
        category: housing._id,
        account: account._id,
        status: TransactionStatus.PAID,
        isFixed: true,
      },
      {
        description: 'Supermercado fictício',
        amount: 38550,
        date: date(10),
        type: TransactionType.EXPENSE,
        category: food._id,
        account: account._id,
        status: TransactionStatus.PAID,
      },
      {
        description: 'Transporte fictício',
        amount: 12000,
        date: date(12),
        type: TransactionType.EXPENSE,
        category: transport._id,
        account: account._id,
        status: TransactionStatus.UNPAID,
      },
    ]);
    await BudgetModel.create([
      { month, category: null, limit: 350000 },
      { month, category: food._id, limit: 80000 },
      { month, category: housing._id, limit: 160000 },
      { month, category: transport._id, limit: 30000 },
    ]);
    await ScheduledModel.create({
      description: 'Compra planejada fictícia',
      amount: 20000,
      dueDate: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 7,
        12
      ),
      type: TransactionType.EXPENSE,
      category: food._id,
      account: account._id,
      status: ScheduledPaymentStatus.PENDING,
    });
  } finally {
    await connection.close();
  }
}

async function main(): Promise<void> {
  config();
  const uri = validateSeedEnvironment(
    process.env.NODE_ENV,
    process.env.MONGODB_URI
  );
  await seedDevelopment(uri);
  console.log('Dados fictícios inseridos com sucesso.');
}

if (require.main === module) {
  main().catch(() => {
    console.error(
      'Não foi possível popular o banco. Verifique a configuração, a conexão e se o banco está vazio.'
    );
    process.exitCode = 1;
  });
}
