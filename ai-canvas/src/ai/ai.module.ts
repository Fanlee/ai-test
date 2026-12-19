import { Module } from '@nestjs/common';
import { AiService } from './ai.service.js';
import { AiController } from './ai.controller.js';
import { ImageStoreService } from './image-store.service.js';
import { OssService } from './oss.service.js';

@Module({
  controllers: [AiController],
  providers: [AiService, OssService, ImageStoreService],
})
export class AiModule {}
