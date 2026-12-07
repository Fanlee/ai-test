import { ChatOpenAI } from "@langchain/openai";
import { SystemMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { readFileTool, writeFileTool, executeCommandTool, listDirectoryTool } from './all-tools.mjs'
import dotenv from "dotenv";
import chalk from "chalk";

dotenv.config();

const model = new ChatOpenAI({
  model: process.env.MODEL_NAME || 'deepseek-flash',
  apiKey: process.env.OPENAI_API_KEY,
  temperature: 0,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  }
});

const tools = [readFileTool, writeFileTool, executeCommandTool, listDirectoryTool];

const modelWithTools = model.bindTools(tools);

async function runAgentWithTools(query, maxIterations = 30) {
  const messages = [
    new SystemMessage(`你是一个项目管理助手，使用工具完成任务。
      当前工作项目${process.cwd()}
      可用工具：
        - read_file: 读取文件内容
        - write_file: 写入文件内容
        - execute_command: 执行命令
        - list_directory: 列出目录内容
      重要规则 
        - execute_command：
        - workingDirectory 参数会自动切换到指定目录
        - 当使用 workingDirectory 时，绝对不要在 command 中使用 cd
        - 错误示例: { command: "cd react-todo-app && pnpm install", workingDirectory: "react-todo-app" }
        这是错误的！因为 workingDirectory 已经在 react-todo-app 目录了，再 cd react-todo-app 会找不到目录
        - 正确示例: { command: "pnpm install", workingDirectory: "react-todo-app" }
        - 当前环境是 Windows（cmd.exe），不支持 echo -e 和 \n 转义；预回答交互输入时用 (echo n & echo n) | 命令 的形式
      这样就对了！workingDirectory 已经切换到 react-todo-app，直接执行命令即可

      回复要简洁，只说做了什么`),
    new HumanMessage(query)
  ];

  for (let i = 0; i < maxIterations; i++) {
    console.log(chalk.green(`⏳ 正在等待 AI 思考...`));
    const response = await modelWithTools.invoke(messages);
    messages.push(response);
    if (!response.tool_calls || response.tool_calls.length === 0) {
      console.log(chalk.green(`\n✨ AI 最终回复:\n${response.content}\n`));
      return response.content;
    }

    for (const toolCall of response.tool_calls) {
      const tool = tools.find(t => t.name === toolCall.name);
      if (tool) {
        const toolResponse = await tool.invoke(toolCall.args)
        messages.push(new ToolMessage({
          content: toolResponse,
          tool_call_id: toolCall.id
        }))
      }
    }
  }

  return messages[messages.length - 1].content;
}

const case1 = `创建一个功能丰富的 React TodoList 应用：

1. 创建项目：(echo n & echo n) | pnpm create vite react-todo-app --template react-ts
2. 修改 src/App.tsx，实现完整功能的 TodoList：
 - 添加、删除、编辑、标记完成
 - 分类筛选（全部/进行中/已完成）
 - 统计信息显示
 - localStorage 数据持久化
3. 添加复杂样式：
 - 渐变背景（蓝到紫）
 - 卡片阴影、圆角
 - 悬停效果
4. 添加动画：
 - 添加/删除时的过渡动画
 - 使用 CSS transitions
5. 列出目录确认

注意：使用 pnpm，功能要完整，样式要美观，要有动画效果

之后在 react-todo-app 项目中：
1. 使用 pnpm install 安装依赖
2. 使用 pnpm run dev 启动服务器
`;

try {
  await runAgentWithTools(case1);
} catch (error) {
  console.error(`\n❌ 错误: ${error.message}\n`);
}