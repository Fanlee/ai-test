import { Controller, Query, Sse } from '@nestjs/common';
import { Observable, from, map } from 'rxjs';
import { AiService } from './ai.service.js';

@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) { }

  @Sse('chat/stream')
  chatStream(
    @Query('query') query: string,
    @Query('ttsSessionId') ttsSessionId?: string,
  ): Observable<{ data: string }> {
    return from(this.aiService.streamChain(query, ttsSessionId)).pipe(
      map((chunk) => ({ data: chunk }))
    );
  }
}
