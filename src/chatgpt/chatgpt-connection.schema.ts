import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

@Schema({ collection: 'chatgpt_connections' })
export class ChatGptConnection {
  @Prop({ type: Types.ObjectId, required: true })
  _id: Types.ObjectId;

  @Prop({ required: true })
  credentials: string;

  @Prop({ type: String, default: null })
  model: string | null;

  @Prop({ type: Date })
  refreshingUntil?: Date;
}

export const ChatGptConnectionSchema =
  SchemaFactory.createForClass(ChatGptConnection);
