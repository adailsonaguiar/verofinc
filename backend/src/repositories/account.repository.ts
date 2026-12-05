import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Account,
  AccountDocument,
  AccountType,
} from '../entities/account.entity';

@Injectable()
export class AccountRepository {
  constructor(
    @InjectModel(Account.name)
    private accountModel: Model<AccountDocument>
  ) {}

  async create(account: Partial<Account>): Promise<Account> {
    const createdAccount = new this.accountModel(account);
    return createdAccount.save();
  }

  async findAll(): Promise<Account[]> {
    return this.accountModel.find().exec();
  }

  async findActive(): Promise<Account[]> {
    return this.accountModel.find({ active: true }).exec();
  }

  async findById(id: string): Promise<Account> {
    return this.accountModel.findById(id).exec();
  }

  async update(id: string, account: Partial<Account>): Promise<Account> {
    return this.accountModel
      .findByIdAndUpdate(id, account, { new: true })
      .exec();
  }

  /**
   * Replaces the balance only if the persisted value still matches the one the
   * caller read. Legacy documents without `initialBalance` count as zero.
   * Only active checking accounts are eligible for a manual adjustment.
   */
  async setBalanceIfUnchanged(
    id: string,
    expectedCents: number,
    balanceCents: number
  ): Promise<Account | null> {
    const expectedFilter =
      expectedCents === 0 ? { $in: [0, null] } : { $eq: expectedCents };

    return this.accountModel
      .findOneAndUpdate(
        {
          _id: id,
          initialBalance: expectedFilter,
          type: AccountType.CHECKING,
          active: { $ne: false },
        },
        { $set: { initialBalance: balanceCents } },
        { new: true, runValidators: true }
      )
      .exec();
  }

  /**
   * Atomically applies a signed amount so concurrent balance changes are not
   * overwritten. The filter guarantees the persisted balance stays a
   * non-negative safe integer, accepting legacy documents without the field
   * (treated as zero). Returns null when the update was rejected.
   */
  async incrementBalance(
    id: string,
    amountCents: number
  ): Promise<Account | null> {
    if (!Number.isSafeInteger(amountCents)) return null;

    const resultingBalance = {
      $add: [{ $ifNull: ['$initialBalance', 0] }, amountCents],
    };

    return this.accountModel
      .findOneAndUpdate(
        {
          $and: [
            { _id: id },
            {
              $expr: {
                $and: [
                  { $gte: [resultingBalance, 0] },
                  { $lte: [resultingBalance, Number.MAX_SAFE_INTEGER] },
                ],
              },
            },
          ],
        },
        { $inc: { initialBalance: amountCents } },
        { new: true, runValidators: true }
      )
      .exec();
  }

  async delete(id: string): Promise<Account> {
    return this.accountModel.findByIdAndDelete(id).exec();
  }
}
