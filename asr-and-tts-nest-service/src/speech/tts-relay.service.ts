import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID } from 'node:crypto';
import { OnEvent } from '@nestjs/event-emitter';
import { AI_TTS_STREAM_EVENT, type AiTtsStreamEvent } from '../common/stream-events.js';
import WebSocket from 'ws';

type ClientSession = {
  sessionId: string;
  clientWs: WebSocket;
  tencentWs?: WebSocket;
  // 腾讯云连接是否已返回 ready，可以接收文本
  ready: boolean;
  // 腾讯云连接就绪前暂存的文本块
  pendingChunks: string[];
  // 已收到 end 事件但连接尚未就绪，就绪后需要补发 ACTION_COMPLETE
  completePending: boolean;
  closed: boolean;
};

// 限制 sessionId 字符集与长度，避免非法字符影响腾讯云 URL 签名
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

@Injectable()
export class TtsRelayService implements OnModuleDestroy {
  private readonly logger = new Logger(TtsRelayService.name);
  private readonly sessions = new Map<string, ClientSession>();
  private readonly secretId: string;
  private readonly secretKey: string;
  private readonly appId: number;
  private readonly voiceType: number;

  constructor(@Inject(ConfigService) configService: ConfigService) {
    this.secretId = configService.get<string>('SECRET_ID') ?? '';
    this.secretKey = configService.get<string>('SECRET_KEY') ?? '';
    this.appId = Number(configService.get<string>('APP_ID') ?? 0);
    this.voiceType = Number(configService.get<string>('TTS_VOICE_TYPE') ?? 101001);
  }

  onModuleDestroy() {
    // Map 允许在遍历过程中删除当前元素，closeSession 会逐个移除会话
    for (const session of this.sessions.values()) {
      this.closeSession(session.sessionId, 'module destroy');
    }
  }

  registerClient(clientWs: WebSocket, wantedSessionId?: string) {
    const trimmed = wantedSessionId?.trim();
    // 客户端传入的 sessionId 不合法时回退到随机 UUID
    const sessionId =
      trimmed && SESSION_ID_PATTERN.test(trimmed) ? trimmed : randomUUID();
    const existing = this.sessions.get(sessionId);

    if (existing) {
      this.closeSession(sessionId, 'client reconnected');
    }

    this.sessions.set(sessionId, {
      sessionId,
      clientWs,
      ready: false,
      pendingChunks: [],
      completePending: false,
      closed: false,
    });

    this.sendClientJson(clientWs, { type: 'session', sessionId });
    this.logger.log(`TTS client connected: ${sessionId}`);
    return sessionId;
  }

  unregisterClient(sessionId: string, clientWs?: WebSocket): void {
    const session = this.sessions.get(sessionId);
    // 传入 clientWs 时校验归属：同名重连关闭旧连接后，旧连接延迟触发的 close 不应关闭新会话
    if (clientWs && session && session.clientWs !== clientWs) return;
    this.closeSession(sessionId, 'client disconnected');
  }

  @OnEvent(AI_TTS_STREAM_EVENT)
  handleAiStreamEvent(event: AiTtsStreamEvent): void {
    const session = this.sessions.get(event.sessionId);
    if (!session || session.closed) return;

    switch (event.type) {
      case 'start': {
        // 新一轮合成开始，清理上一轮可能残留的状态
        session.pendingChunks.length = 0;
        session.completePending = false;
        // 凭证缺失等导致连接失败时，ensureTencentConnection 已通知客户端并关闭会话
        if (!this.ensureTencentConnection(session)) return;
        this.sendClientJson(session.clientWs, {
          type: 'tts_started',
          sessionId: session.sessionId,
          query: event.query,
        });
        break;
      }
      case 'chunk': {
        // 只丢弃空串和纯空白块，非空白块保留原文（避免英文词间空格被 trim 掉）
        if (!event.chunk || !event.chunk.trim()) return;
        if (!session.ready || !session.tencentWs || session.tencentWs.readyState !== WebSocket.OPEN) {
          session.pendingChunks.push(event.chunk);
          return;
        }
        this.sendTencentChunk(session, event.chunk);
        break;
      }
      case 'end': {
        // 标记输入结束；若腾讯连接尚未 ready，则由 flushPendingChunks 在 ready 后补发 ACTION_COMPLETE
        session.completePending = true;
        this.flushPendingChunks(session);
        break;
      }
      case 'error': {
        this.sendClientJson(session.clientWs, {
          type: 'tts_error',
          message: event.error,
        });
        this.closeSession(session.sessionId, 'ai stream error');
        break;
      }
    }
  }

  private ensureTencentConnection(session: ClientSession): boolean {
    if (session.tencentWs && session.tencentWs.readyState <= WebSocket.OPEN) {
      return true;
    }
    if (!this.secretId || !this.secretKey || !this.appId) {
      this.sendClientJson(session.clientWs, {
        type: 'tts_error',
        message: 'TTS 凭证缺失，请检查 SECRET_ID/SECRET_KEY/APP_ID',
      });
      this.closeSession(session.sessionId, 'missing tts credentials');
      return false;
    }
    const url = this.buildTencentTtsWsUrl(session.sessionId);
    const tencentWs = new WebSocket(url);
    session.tencentWs = tencentWs;
    session.ready = false;

    tencentWs.on('open', () => {
      if (session.closed || session.tencentWs !== tencentWs) return;
      this.logger.log(`Tencent TTS ws opened: ${session.sessionId}`);
    });

    tencentWs.on('message', (data, isBinary) => {
      // 忽略已关闭会话或被新连接替换的旧连接发来的消息
      if (session.closed || session.tencentWs !== tencentWs) return;
      if (isBinary) {
        if (session.clientWs.readyState === WebSocket.OPEN) {
          session.clientWs.send(data, { binary: true });
        }
        return;
      }

      const raw = Array.isArray(data)
        ? Buffer.concat(data).toString('utf8')
        : data instanceof ArrayBuffer
          ? Buffer.from(data).toString('utf8')
          : data.toString('utf8');
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }

      const code = Number(msg.code);
      if (code && code !== 0) {
        this.sendClientJson(session.clientWs, {
          type: 'tts_error',
          message: typeof msg.message === 'string' ? msg.message : 'Tencent TTS error',
          code,
        });
        this.closeSession(session.sessionId, 'tencent error');
        return;
      }

      if (Number(msg.ready) === 1) {
        session.ready = true;
        this.flushPendingChunks(session);
      }

      if (Number(msg.final) === 1) {
        this.sendClientJson(session.clientWs, { type: 'tts_final' });
        // 单次合成结束，关闭本次腾讯云连接；下一轮 start 会重新建立连接
        this.closeTencentConnection(session, tencentWs);
      }
    });

    tencentWs.on('error', (error) => {
      if (session.closed || session.tencentWs !== tencentWs) return;
      this.sendClientJson(session.clientWs, {
        type: 'tts_error',
        message: `Tencent ws error: ${error.message}`,
      });
      this.closeSession(session.sessionId, 'tencent ws error');
    });

    tencentWs.on('close', () => {
      // 只清理当前连接；主动关闭（final/错误/会话关闭）时 tencentWs 已提前置空
      if (session.closed || session.tencentWs !== tencentWs) return;
      session.tencentWs = undefined;
      session.ready = false;
      this.logger.warn(`Tencent TTS ws closed unexpectedly: ${session.sessionId}`);
      this.sendClientJson(session.clientWs, {
        type: 'tts_error',
        message: 'Tencent TTS 连接已意外关闭',
      });
      this.closeSession(session.sessionId, 'tencent ws closed');
    });

    return true;
  }

  private closeTencentConnection(session: ClientSession, tencentWs: WebSocket): void {
    if (session.tencentWs === tencentWs) {
      session.tencentWs = undefined;
      session.ready = false;
    }
    if (tencentWs.readyState < WebSocket.CLOSING) {
      tencentWs.close();
    }
  }

  private flushPendingChunks(session: ClientSession): void {
    if (!session.ready) return;
    const tencentWs = session.tencentWs;
    if (!tencentWs || tencentWs.readyState !== WebSocket.OPEN) return;

    while (session.pendingChunks.length > 0) {
      const chunk = session.pendingChunks.shift();
      if (!chunk) continue;
      this.sendTencentChunk(session, chunk);
    }

    if (session.completePending) {
      session.completePending = false;
      tencentWs.send(
        JSON.stringify({
          session_id: session.sessionId,
          action: 'ACTION_COMPLETE',
        }),
      );
    }
  }

  private sendTencentChunk(session: ClientSession, text: string): void {
    if (!session.tencentWs || session.tencentWs.readyState !== WebSocket.OPEN) {
      session.pendingChunks.push(text);
      return;
    }

    session.tencentWs.send(
      JSON.stringify({
        session_id: session.sessionId,
        message_id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        action: 'ACTION_SYNTHESIS',
        data: text,
      }),
    );
  }

  private closeSession(sessionId: string, reason: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    // 先标记 closed 并移除，保证残留的异步回调不会再次操作会话
    session.closed = true;
    this.sessions.delete(sessionId);

    const tencentWs = session.tencentWs;
    session.tencentWs = undefined;
    session.ready = false;
    session.pendingChunks.length = 0;
    session.completePending = false;
    if (tencentWs && tencentWs.readyState < WebSocket.CLOSING) {
      tencentWs.close();
    }

    if (session.clientWs.readyState === WebSocket.OPEN) {
      this.sendClientJson(session.clientWs, { type: 'tts_closed', reason });
      session.clientWs.close();
    } else if (session.clientWs.readyState === WebSocket.CONNECTING) {
      session.clientWs.terminate();
    }
    this.logger.log(`TTS session closed: ${sessionId}, reason: ${reason}`);
  }

  private sendClientJson(clientWs: WebSocket, payload: Record<string, unknown>): void {
    if (clientWs.readyState !== WebSocket.OPEN) return;
    clientWs.send(JSON.stringify(payload));
  }

  private buildTencentTtsWsUrl(sessionId: string): string {
    const now = Math.floor(Date.now() / 1000);
    const params: Record<string, string | number> = {
      Action: 'TextToStreamAudioWSv2',
      AppId: this.appId,
      Codec: 'mp3',
      Expired: now + 3600,
      SampleRate: 16000,
      SecretId: this.secretId,
      SessionId: sessionId,
      Speed: 0,
      Timestamp: now,
      VoiceType: this.voiceType,
      Volume: 5,
    };

    const signStr = Object.keys(params)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join('&');
    const rawStr = `GETtts.cloud.tencent.com/stream_wsv2?${signStr}`;
    const signature = createHmac('sha1', this.secretKey).update(rawStr).digest('base64');
    const searchParams = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
      Signature: signature,
    });

    return `wss://tts.cloud.tencent.com/stream_wsv2?${searchParams.toString()}`;
  }
}
