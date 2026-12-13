import { Injectable } from '@nestjs/common';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { UsersService } from '../users/users.service.js';

const queryUserArgsSchema = z.object({
  userId: z.string().describe('用户 ID，例如: 001, 002, 003'),
});

@Injectable()
export class QueryUserToolService {
  readonly tool = tool(
    async ({ userId }: { userId: string }) => {
      // 数据库主键为数字类型，工具入参是字符串，需要转换
      const user = await this.usersService.findOne(Number(userId));

      if (!user) {
        const availableIds = (await this.usersService.findAll())
          .map((u) => u.id)
          .join(', ');

        return `用户 ID ${userId} 不存在。可用的 ID: ${availableIds}`;
      }
      return `用户信息：\n- ID: ${user.id}\n- 姓名: ${user.name}\n- 邮箱: ${user.email}\n- 角色: ${user.role}`;
    },
    {
      name: 'query_user',
      description: '查询数据库中的用户信息。输入用户 ID，返回该用户的详细信息（姓名、邮箱、角色）。',
      schema: queryUserArgsSchema,
    },
  );

  constructor(private readonly usersService: UsersService) { }
}
