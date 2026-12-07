import { ChatOpenAI } from "@langchain/openai";
import { MCPAdapter } from "@langchain/mcp-adapters"
import { SystemMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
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

const mcpClient = new MCPAdapter({
  servers: {
    "my-mcp-server": {
      command: "node",
      args: ["d:/code/ai-test/tool-test/src/my-mcp-server.mjs"],
    },
    "amap-maps-streamableHTTP": {
      url: "https://mcp.amap.com/mcp?key=" + process.env.AMAP_API_KEY
    },
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "d:/code/ai-test/tool-test"]
    },
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp@latest"]
    },
  }
});

const tools = await mcpClient.listTools();
const modelWithTools = model.bindTools(tools)

async function runAgentWithTools(query, maxIterations = 30) {
  const messages = [new SystemMessage(resourceContent), new HumanMessage(query)];

  for (let i = 0; i < maxIterations; i++) {
    console.log(chalk.green(`⏳ 正在等待 AI 思考...`));
    const response = await modelWithTools.invoke(messages);
    messages.push(response);
    if (!response.tool_calls || response.tool_calls.length === 0) {
      console.log(chalk.green(`\n✨ AI 最终回复:\n${response.content}\n`));
      return response.content;
    }

    console.log(chalk.bgBlue(`🔍 检测到 ${response.tool_calls.length} 个工具调用`));
    console.log(chalk.bgBlue(`🔍 工具调用: ${response.tool_calls.map(t => t.name).join(', ')}`));

    for (const toolCall of response.tool_calls) {
      const tool = tools.find(t => t.name === toolCall.name);
      if (tool) {
        const toolResponse = await tool.invoke(toolCall.args)

        let contentStr = ''
        if(typeof toolResponse === 'string') {
          contentStr = toolResponse
        } else if(toolResponse?.text) {
          contentStr = toolResponse.text
        }

        messages.push(new ToolMessage({
          content: contentStr,
          tool_call_id: toolCall.id
        }))
      }
    }
  }

  return messages[messages.length - 1].content;
}

const res = await mcpClient.listResources();

let resourceContent = '';

for (const [servername, resources] of Object.entries(res)) {
  for (const resource of resources) {
    const content = await mcpClient.readResource(servername, resource.uri)
    resourceContent += content[0].text;
    console.log("---------->", content)
  }
}

await runAgentWithTools(`北京南站附近的酒店，最近的 1 个酒店，拿到酒店图片，打开浏览器，展示每个酒店的图片，每个 tab 一个 url 展示，并且在把那个页面标题改为酒店名`);

await mcpClient.close();
