import 'dotenv/config';
import { ChatOpenAI } from "@langchain/openai";
import { StructuredOutputParser } from '@langchain/core/output_parsers';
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
  nationality: z.string().describe("国籍"),
  fields: z.array(z.string()).describe("研究领域列表"),
})

const modelWithTool = model.bindTools([{
  name: "extract_scientist_info",
  description: "提取和结构化科学家的详细信息",
  schema: scientistSchema,
}])

const response = await modelWithTool.invoke("介绍一下爱因斯坦");

console.log('response.tool_calls:', response.tool_calls)

const result = response.tool_calls[0].args;