import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { CheerioWebBaseLoader } from "@langchain/community/document_loaders/web/cheerio";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import dotenv from "dotenv";
dotenv.config();

const model = new ChatOpenAI({
  model: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  },
  temperature: 0
});

const embeddings = new OpenAIEmbeddings({
  model: process.env.EMBEDDING_MODEL_NAME,
  apiKey: process.env.EMBEDDING_MODEL_API_KEY,
  configuration: {
    baseURL: process.env.EMBEDDING_MODEL_BASE_URL,
  },
})

const cheerioLoader = new CheerioWebBaseLoader(
  "https://juejin.cn/post/7233327509919547452",
  {
    selector: '.main-area p'
  }
);

const docs = await cheerioLoader.load()

const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: 400,
  chunkOverlap: 50,
  separators: ["。", "！", "？"],
});

const splitDocs = await splitter.splitDocuments(docs);

console.log(splitDocs)

const vectorStore = await MemoryVectorStore.fromDocuments(splitDocs, embeddings);

const questions = [
  "父亲的去世对作者的人生态度产生了怎样的根本性逆转？"
]

for (const question of questions) {
  console.log("=".repeat(80));
  console.log(`问题: ${question}`);
  console.log("=".repeat(80));

  const scoredResults = await vectorStore.similaritySearchWithScore(question, 2);
  const retrievedDocs = scoredResults.map(([doc]) => doc);

  console.log("\n【检索到的文档】", retrievedDocs);

  console.log("\n【检索到的文档及相似度评分】");

  scoredResults.forEach(([doc, score], i) => {

    console.log(`\n[文档 ${i + 1}] 相似度: ${score.toFixed(4)}`);
    console.log(`内容: ${doc.pageContent}`);
    if (doc.metadata && Object.keys(doc.metadata).length > 0) {
      console.log(`元数据:`, doc.metadata);
    }
  })

  const context = retrievedDocs
    .map((doc, i) => `[片段${i + 1}]\n${doc.pageContent}`)
    .join("\n\n━━━━━\n\n");

  const prompt = `你是一个文章辅助阅读助手，根据文章内容来解答：

文章内容：
${context}

问题: ${question}

你的回答:`;

  console.log("\n【AI 回答】");
  const response = await model.invoke(prompt);
  console.log(response.content);
  console.log("\n");

}

