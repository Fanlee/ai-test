import { AIMessage, BaseMessage, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { Runnable } from "@langchain/core/runnables";
import { ChatOpenAI } from "@langchain/openai";
import { Inject, Injectable, Logger } from "@nestjs/common";

@Injectable()
export class JobAgentService {
  private readonly logger = new Logger(JobAgentService.name);
  private readonly modelWithTools: Runnable<BaseMessage[], AIMessage>;
  // 工具名 → 工具实例的映射，key 必须与工具定义里的真实 name 保持一致
  private readonly toolsByName: Map<string, { invoke: (input: Record<string, unknown>) => Promise<unknown> }>;

  constructor(
    @Inject('CHAT_MODEL') model: ChatOpenAI,
    @Inject('SEND_MAIL_TOOL') private readonly sendMailTool: any,
    @Inject('WEB_SEARCH_TOOL') private readonly webSearchTool: any,
    @Inject('DB_USERS_CRUD_TOOL') private readonly dbUsersCrudTool: any,
    @Inject('TIME_NOW_TOOL') private readonly timeNowTool: any,
  ) {
    this.modelWithTools = model.bindTools([
      this.sendMailTool,
      this.webSearchTool,
      this.dbUsersCrudTool,
      this.timeNowTool,
    ]);

    this.toolsByName = new Map([
      ['send_mail', this.sendMailTool],
      ['web_search', this.webSearchTool],
      ['db_users_crud', this.dbUsersCrudTool],
      ['get_current_time', this.timeNowTool],
    ]);
  }

  // 依次执行模型发起的工具调用；无论成功、未知工具还是执行异常，都必须为每个 tool_call
  // 追加一条 ToolMessage，否则下一轮请求会因 tool_calls 缺少对应响应而报 400
  private async executeToolCalls(
    toolCalls: { id?: string; name: string; args: Record<string, unknown> }[],
    messages: BaseMessage[],
  ) {
    for (const toolCall of toolCalls) {
      const toolName = toolCall.name;
      const toolInstance = this.toolsByName.get(toolName);
      let content: string;

      try {
        if (!toolInstance) {
          this.logger.warn(`未知工具调用: ${toolName}`);
          content = `未知工具：${toolName}，请从已提供的工具中选择后重试。`;
        } else {
          const result = await toolInstance.invoke(toolCall.args);
          content = typeof result === 'string' ? result : JSON.stringify(result);
        }
      } catch (error) {
        this.logger.error(`工具 ${toolName} 执行失败: ${error}`);
        content = `工具 ${toolName} 执行失败：${error instanceof Error ? error.message : String(error)}`;
      }

      messages.push(
        new ToolMessage({
          tool_call_id: toolCall.id || '',
          name: toolName,
          content,
        }),
      );
    }
  }

  async runJob(instruction: string): Promise<string> {
    const messages: BaseMessage[] = [
      new SystemMessage(
        '你是一个用于执行后台任务的智能代理。你会根据给定的任务指令，必要时调用工具（如 db_users_crud、send_mail、web_search、get_current_time 等）来查询或改写数据，然后给出清晰的步骤和结果说明。',
      ),
      new HumanMessage(instruction),
    ];

    while (true) {
      const aiMessage = await this.modelWithTools.invoke(messages);
      messages.push(aiMessage);

      const toolCalls = aiMessage.tool_calls ?? [];

      if (!toolCalls.length) {
        return String(aiMessage.content)
      }

      await this.executeToolCalls(toolCalls, messages);
    }
  }
}
