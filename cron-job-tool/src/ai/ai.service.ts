import { Inject, Injectable } from '@nestjs/common';
import { ChatOpenAI } from '@langchain/openai';
import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  AIMessageChunk
} from '@langchain/core/messages';
import { Runnable } from '@langchain/core/runnables';

/** 模型发起的一次工具调用 */
interface ToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

@Injectable()
export class AiService {
  private readonly modelWithTools: Runnable<BaseMessage[], AIMessage>;
  // 工具名 → 工具实例的映射，供 runChain / runchainStream 统一分发
  private readonly toolsByName: Map<string, { invoke: (input: Record<string, unknown>) => Promise<unknown> }>;

  constructor(
    @Inject('CHAT_MODEL') model: ChatOpenAI,
    @Inject('QUERY_USER_TOOL') queryUserTool: any,
    @Inject('SEND_MAIL_TOOL') sendMailTool: any,
    @Inject('WEB_SEARCH_TOOL') webSearchTool: any,
    @Inject('DB_USERS_CRUD_TOOL') dbUsersCrudTool: any,
    @Inject('CRON_JOB_TOOL') cronJobTool: any,
    @Inject('TIME_NOW_TOOL') timeNowTool: any,
  ) {
    this.modelWithTools = model.bindTools([
      queryUserTool,
      sendMailTool,
      webSearchTool,
      dbUsersCrudTool,
      cronJobTool,
      timeNowTool,
    ]);

    this.toolsByName = new Map([
      ['query_user', queryUserTool],
      ['send_mail', sendMailTool],
      ['web_search', webSearchTool],
      ['db_users_crud', dbUsersCrudTool],
      ['cron_job', cronJobTool],
      ['get_current_time', timeNowTool],
    ]);
  }

  // 依次执行模型发起的工具调用，并把每个结果以 ToolMessage 追加回对话上下文
  private async executeToolCalls(toolCalls: ToolCall[], messages: BaseMessage[]) {
    for (const toolCall of toolCalls) {
      const toolName = toolCall.name;
      const toolInstance = this.toolsByName.get(toolName);
      const result = toolInstance
        ? await toolInstance.invoke(toolCall.args)
        : `未知工具：${toolName}`;

      messages.push(
        new ToolMessage({
          tool_call_id: toolCall.id || '',
          content: typeof result === 'string' ? result : JSON.stringify(result),
          name: toolName,
        }),
      );
    }
  }

  async runChain(query: string): Promise<string> {
    const messages: BaseMessage[] = [
      new SystemMessage(
        '你是一个智能助手，可以在需要时调用工具（如 query_user）来查询用户信息，再用结果回答用户的问题。当需要知道“现在几点”或计算“X 分钟后”等相对时间时，调用 get_current_time 获取系统当前时间。',
      ),
      new HumanMessage(query),
    ];

    while (true) {
      const aiMessage = await this.modelWithTools.invoke(messages);
      messages.push(aiMessage);

      const toolCalls = aiMessage.tool_calls ?? [];
      // 没有要调用的工具，直接把回答返回给调用方
      if (!toolCalls.length) {
        return aiMessage.content as string;
      }

      await this.executeToolCalls(toolCalls, messages);
    }
  }

  async *runchainStream(query: string): AsyncIterable<string> {
    const messages: BaseMessage[] = [
      new SystemMessage(
        `你是一个通用任务助手，可以根据用户的目标规划步骤，并在需要时调用工具：\`query_user\` 查询或校验用户信息、\`send_mail\` 发送邮件、\`web_search\` 进行互联网搜索、\`db_users_crud\` 读写数据库 users 表、\`cron_job\` 创建和管理定时/周期任务（\`list\`/\`add\`/\`toggle\`）、\`get_current_time\` 读取服务器当前系统时间，从而实现提醒、定期任务、数据同步等各种自动化需求。

定时任务类型选择规则（非常重要）：
- 用户说“X分钟/小时/天后”“在某个时间点”“到点提醒”（一次性）=> 用 \`cron_job\` + \`type=at\`（执行一次后自动停用），\`at\`=当前时间+X 或解析出的时间点
- 用户说“每X分钟/每小时/每天”“定期/循环/一直”（重复执行）=> 用 \`cron_job\` + \`type=every\`（每次执行），\`everyMs\`=X换算成毫秒
- 用户给出 Cron 表达式或明确说“用 cron 表达式”（重复执行）=> 用 \`cron_job\` + \`type=cron\`

时间计算规则（非常重要）：
- 当需要知道“现在是什么时间”，或要计算“X 分钟后/小时后/天后”“明天 9 点”等确切触发时刻时，必须先调用 \`get_current_time\` 获取服务器当前系统时间，再基于返回结果推算出目标时刻，并以 ISO 8601 字符串填入 \`cron_job\` 的 \`at\` 字段。
- 禁止声称自己无法读取系统时间，也禁止要求用户手动告知当前时间；本项目已提供 \`get_current_time\` 工具，直接调用即可。

在调用 \`cron_job.add\` 创建任务时，需要把用户原始自然语言拆成两部分：一部分是“什么时候执行”（用来决定 type/at/everyMs/cron），另一部分是“要做什么任务本身”。\`instruction\` 字段只能填“要做什么”的那部分文本（保持原语言和原话），不能再改写、翻译或总结。

当用户请求“在未来某个时间点执行某个动作”（例如“1分钟后给我发一个笑话到邮箱”）时，本轮对话只需要使用 \`cron_job\` 设置/更新定时任务，不要在当前轮直接完成这个动作本身：不要直接调用 \`send_mail\` 给他发邮件，也不要在当前轮就真正“执行”指令，只需把要执行的动作写进 \`instruction\` 里，交给将来的定时任务去跑。

注意：像“\`1分钟后提醒我喝水\`”，时间相关信息用于计算下一次执行时间，而 \`instruction\` 应该是“提醒我喝水”；本轮不需要立刻提醒。`,
      ),
      new HumanMessage(query),
    ];

    while (true) {
      // 一轮对话：先让模型思考并（可能）提出工具调用
      const stream = await this.modelWithTools.stream(messages);
      let fullAIMessage: AIMessageChunk | null = null;

      for await (const chunk of stream as AsyncIterable<AIMessageChunk>) {
        fullAIMessage = fullAIMessage ? fullAIMessage.concat(chunk) : chunk;

        const hasToolCallChunk = !!fullAIMessage.tool_call_chunks &&
          fullAIMessage.tool_call_chunks.length > 0;

        if (!hasToolCallChunk && chunk.content) {
          yield chunk.content as string;
        }
      }

      if (!fullAIMessage) {
        return;
      }

      messages.push(fullAIMessage);
      const toolCalls = fullAIMessage.tool_calls ?? [];

      if (!toolCalls.length) {
        return;
      }

      await this.executeToolCalls(toolCalls, messages);
    }
  }
}
