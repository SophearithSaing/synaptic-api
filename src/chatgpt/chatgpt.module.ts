import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ChatGptConnection,
  ChatGptConnectionSchema,
} from './chatgpt-connection.schema';
import { ChatGptLinkService } from './chatgpt-link.service';
import { ChatGptController } from './chatgpt.controller';
import { ChatGptVault } from './chatgpt-vault';
import { LocalLinkGuard } from './local-link.guard';

@Module({
  imports: [
    JwtModule.register({}),
    MongooseModule.forFeature([
      { name: ChatGptConnection.name, schema: ChatGptConnectionSchema },
    ]),
  ],
  controllers: [ChatGptController],
  providers: [ChatGptLinkService, ChatGptVault, LocalLinkGuard],
})
export class ChatGptModule {}
