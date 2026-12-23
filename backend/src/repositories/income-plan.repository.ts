import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { IncomePlan, IncomePlanDocument } from '../entities/income-plan.entity';

@Injectable()
export class IncomePlanRepository {
  constructor(
    @InjectModel(IncomePlan.name)
    private readonly model: Model<IncomePlanDocument>
  ) {}

  findByMonth(month: string): Promise<IncomePlanDocument | null> {
    return this.model.findOne({ month }).exec();
  }

  upsert(month: string, amount: number): Promise<IncomePlanDocument> {
    return this.model.findOneAndUpdate(
      { month },
      { $set: { amount }, $setOnInsert: { month } },
      { new: true, upsert: true }
    ).exec();
  }
}
