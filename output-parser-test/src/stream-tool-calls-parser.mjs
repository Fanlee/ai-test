import 'dotenv/config';
import { ChatOpenAI } from "@langchain/openai";
import { JsonOutputToolsParser } from '@langchain/core/output_parsers/openai_tools';
import z from 'zod'

const model = new ChatOpenAI({
  model: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  temperature: 0,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  }
});

const scientistSchema = z.object({
  name: z.string().describe("科学家的全名"),
  birth_year: z.number().describe("出生年份"),
  death_year: z.number().optional().describe("去世年份，如果还在世则不填"),
  nationality: z.string().describe("国籍"),
  fields: z.array(z.string()).describe("研究领域列表"),
  achievements: z.array(z.string()).describe("主要成就"),
  biography: z.string().describe("简短传记")
});

// 绑定工具到模型
const modelWithTool = model.bindTools([
  {
    name: "extract_scientist_info",
    description: "提取和结构化科学家的详细信息",
    schema: scientistSchema
  }
]);

const parser = new JsonOutputToolsParser();
const chain = modelWithTool.pipe(parser);

console.log("🌊 流式 Tool Calls 演示 - 直接打印原始 tool_calls_chunk\n");

const prompt = `详细介绍牛顿的生平和成就`;

try {
  const stream = await chain.stream(prompt);
  console.log("📡 实时输出流式 tool_calls_chunk:\n");

  let lastContent = ""; // 记录已打印的完整内容
  let finalResult = null; // 存储最终的完整结果
  console.log("📡 实时输出流式内容:\n");

  for await (const chunk of stream) {
    if (chunk.length > 0) {
      const toolCall = chunk[0];
      console.log(toolCall.args);
      // 获取当前工具调用的完整参数内容
      // const currentContent = JSON.stringify(toolCall.args || {}, null, 2);

      // if (currentContent.length > lastContent.length) {
      //   const newText = currentContent.slice(lastContent.length);
      //   process.stdout.write(newText); // 实时输出到控制台
      //   lastContent = currentContent; // 更新已读进度
      // }
    }
  }

  console.log("\n\n✅ 流式输出完成");

} catch (error) {

}

