import { Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ChatOpenAI } from '@langchain/openai';
import { PromptTemplate } from '@langchain/core/prompts';
import type { Runnable } from '@langchain/core/runnables';
import { StringOutputParser } from '@langchain/core/output_parsers';
import { AI_TTS_STREAM_EVENT, type AiTtsStreamEvent } from '../common/stream-events.js';

@Injectable()
export class AiService {
  private readonly chain: Runnable;

  constructor(
    @Inject('CHAT_MODEL') model: ChatOpenAI,
    private readonly eventEmitter: EventEmitter2
  ) {
    const prompt = PromptTemplate.fromTemplate(
      '请回答以下问题：\n\n{query}',
    );
    this.chain = prompt.pipe(model).pipe(new StringOutputParser());
  }

  async *streamChain(query: string, ttsSessionId?: string): AsyncGenerator<string> {
    if (ttsSessionId) {
      // 通知 TTS 中继服务开始一轮合成
      this.eventEmitter.emit(AI_TTS_STREAM_EVENT, {
        type: 'start',
        sessionId: ttsSessionId,
        query,
      } satisfies AiTtsStreamEvent);
    }

    try {
      const stream = await this.chain.stream({ query });
      for await (const chunk of stream) {
        if (ttsSessionId) {
          this.eventEmitter.emit(AI_TTS_STREAM_EVENT, {
            chunk,
            type: 'chunk',
            sessionId: ttsSessionId,
          } satisfies AiTtsStreamEvent);
        }
        yield chunk;
      }
      if (ttsSessionId) {
        // 模型输出完毕，通知 TTS 发送 ACTION_COMPLETE
        this.eventEmitter.emit(AI_TTS_STREAM_EVENT, {
          type: 'end',
          sessionId: ttsSessionId,
        } satisfies AiTtsStreamEvent);
      }
    } catch (error) {
      if (ttsSessionId) {
        this.eventEmitter.emit(AI_TTS_STREAM_EVENT, {
          type: 'error',
          sessionId: ttsSessionId,
          error: error instanceof Error ? error.message : String(error),
        } satisfies AiTtsStreamEvent);
      }
      throw error;
    }
  }
}
