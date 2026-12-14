import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { AppModule } from './app.module.js';
import { TtsRelayService } from './speech/tts-relay.service.js';

const logger = new Logger('Bootstrap');

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // 监听进程退出信号，触发 TtsRelayService.onModuleDestroy 关闭所有 TTS 会话
  app.enableShutdownHooks();

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  const ttsRelayService = app.get(TtsRelayService);
  const httpServer = app.getHttpServer() as Server;
  const wss = new WebSocketServer({ noServer: true });

  // 只接管 /tts 路径的 WebSocket 升级请求，其余路径直接拒绝
  httpServer.on('upgrade', (req, socket, head) => {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname !== '/tts') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (clientWs) => {
      const sessionId = ttsRelayService.registerClient(
        clientWs,
        searchParams.get('sessionId') ?? undefined,
      );

      clientWs.on('close', () => {
        // 携带 clientWs，避免同名重连时旧连接的 close 事件误关新会话
        ttsRelayService.unregisterClient(sessionId, clientWs);
      });
      clientWs.on('error', (error) => {
        logger.warn(`TTS WebSocket error (${sessionId}): ${error.message}`);
      });
    });
  });

  httpServer.on('close', () => {
    wss.close();
  });

  logger.log(`TTS WebSocket 入口已就绪: ws://localhost:${port}/tts`);
}

await bootstrap();
