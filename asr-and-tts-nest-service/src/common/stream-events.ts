/** AI 流式输出与 TTS 中继服务之间的事件名 */
export const AI_TTS_STREAM_EVENT = 'ai.tts.stream';

/** AI 流式输出过程中发给 TTS 中继服务的事件 */
export type AiTtsStreamEvent =
  | { type: 'start'; sessionId: string; query: string }
  | { type: 'chunk'; sessionId: string; chunk: string }
  | { type: 'end'; sessionId: string }
  | { type: 'error'; sessionId: string; error: string };
