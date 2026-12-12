import 'dotenv/config';
import { StructuredOutputParser } from "@langchain/core/output_parsers";
import { PromptTemplate } from "@langchain/core/prompts";
import { ChatOpenAI } from "@langchain/openai";
import { RunnableSequence } from "@langchain/core/runnables";
import { z } from "zod";

const model = new ChatOpenAI({
  modelName: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  temperature: 0,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  },
});

// const embeddings = new OpenAIEmbeddings({
//   apiKey: process.env.EMBEDDING_MODEL_API_KEY,
//   model: process.env.EMBEDDING_MODEL_NAME,
//   configuration: {
//     baseURL: process.env.EMBEDDING_MODEL_BASE_URL,
//   },
//   dimensions: VECTOR_DIM,
// });

const schema = z.object({
  translation: z.string().describe("翻译后的英文文本"),
  keywords: z.array(z.string()).length(3).describe("3个关键词"),
});

const outputParser = StructuredOutputParser.fromZodSchema(schema);

const promptTemplate = PromptTemplate.fromTemplate(
  '将以下文本翻译成英文，然后总结为3个关键词。\n\n文本：{text}\n\n{format_instructions}'
);

// const chain = RunnableSequence.from([
//   promptTemplate,
//   model,
//   outputParser
// ]);

const chain = promptTemplate.pipe(model).pipe(outputParser);

const input = {
  text: 'LangChain 是一个强大的 AI 应用开发框架',
  format_instructions: outputParser.getFormatInstructions()
};

const result = await chain.invoke(input);

console.log('✅ 最终结果:');
console.log(result);
