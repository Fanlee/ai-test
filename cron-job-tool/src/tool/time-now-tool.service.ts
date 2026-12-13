import { Injectable } from '@nestjs/common';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';

@Injectable()
export class TimeNowToolService {
  readonly tool = tool(
    async () => {
      const now = new Date();
      const offsetMinutes = -now.getTimezoneOffset();
      const sign = offsetMinutes >= 0 ? '+' : '-';
      const absMinutes = Math.abs(offsetMinutes);
      const offsetText = `UTC${sign}${String(Math.floor(absMinutes / 60)).padStart(2, '0')}:${String(absMinutes % 60).padStart(2, '0')}`;
      const localText = new Intl.DateTimeFormat('zh-CN', {
        dateStyle: 'full',
        timeStyle: 'medium',
      }).format(now);
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

      return [
        '当前系统时间信息：',
        `- ISO 8601：${now.toISOString()}`,
        `- 本地时间：${localText}（${offsetText}，时区 ${timeZone}）`,
        `- 时间戳（毫秒）：${now.getTime()}`,
        `提示：计算“X 分钟后”“明天 9 点”等目标时刻时，请基于上述时间推算，并以 ISO 8601 字符串（例如 ${now.toISOString()}）填入 cron_job 的 at 字段。`,
      ].join('\n');
    },
    {
      name: 'get_current_time',
      description:
        '获取服务器当前系统时间（ISO 字符串、本地时间、时区、时间戳）。在需要计算“X 分钟后”“明天 9 点”等确切触发时刻（cron_job 的 type=at）之前，必须先调用本工具获取当前时间，再据此推算目标时刻。',
      schema: z.object({}),
    },
  );
}
