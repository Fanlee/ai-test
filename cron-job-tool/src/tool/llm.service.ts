import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatOpenAI } from '@langchain/openai';

@Injectable()
export class LlmService {
  constructor(private readonly configService: ConfigService) { }

  // 统一创建供 AI 模块使用的对话模型实例
  getModel() {
    return new ChatOpenAI({
      model: this.configService.get('MODEL_NAME'),
      apiKey: this.configService.get('OPENAI_API_KEY'),
      temperature: 0.9,
      configuration: {
        baseURL: this.configService.get('MODEL_BASE_URL'),
      },
    });
  }
}
