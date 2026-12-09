import 'dotenv/config';
import { ChatOpenAI } from "@langchain/openai";
import { JsonOutputParser } from '@langchain/core/output_parsers';

const model = new ChatOpenAI({
  model: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  temperature: 0,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  }
});

const parser = new JsonOutputParser();

const question = `请介绍一下爱因斯坦的信息。请以 JSON 格式返回，包含以下字段：name（姓名）、birth_year（出生年份）、nationality（国籍）、major_achievements（主要成就，数组）、famous_theory（著名理论）。

${parser.getFormatInstructions()}`;

console.log('question:', question)

const response = await model.invoke(question);

const result = await parser.parse(response.content);

console.log("✅ JsonOutputParser 自动解析的结果:\n");
console.log(result);
console.log(`姓名: ${result.name}`);
console.log(`出生年份: ${result.birth_year}`);
console.log(`国籍: ${result.nationality}`);
console.log(`著名理论: ${result.famous_theory}`);
console.log(`主要成就:`, result.major_achievements);