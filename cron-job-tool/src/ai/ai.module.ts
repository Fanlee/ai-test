import { Module } from '@nestjs/common';
import { AiService } from './ai.service.js';
import { AiController } from './ai.controller.js';
import { ToolModule } from '../tool/tool.module.js';

@Module({
  imports: [ToolModule],
  controllers: [AiController],
  providers: [AiService],
})
export class AiModule { }
