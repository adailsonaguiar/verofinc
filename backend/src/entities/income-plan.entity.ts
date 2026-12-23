import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type IncomePlanDocument = IncomePlan & Document;

@Schema({ timestamps: true })
export class IncomePlan {
  @Prop({ required: true, unique: true })
  month: string;

  @Prop({ required: true, min: 0 })
  amount: number;
}

export const IncomePlanSchema = SchemaFactory.createForClass(IncomePlan);
