import "dotenv/config";
import { MilvusClient, MetricType } from '@zilliz/milvus2-sdk-node';
import { OpenAIEmbeddings } from "@langchain/openai";

const COLLECTION_NAME = 'ai_diary';
const VECTOR_DIM = 1024;

const embeddings = new OpenAIEmbeddings({
  apiKey: process.env.EMBEDDING_MODEL_API_KEY,
  model: process.env.EMBEDDING_MODEL_NAME,
  configuration: {
    baseURL: process.env.EMBEDDING_MODEL_BASE_URL,
  },
  dimensions: VECTOR_DIM,
});

const client = new MilvusClient({
  address: 'localhost:19530',
});

async function getEmbedding(text) {
  const result = await embeddings.embedQuery(text);
  return result;
}

const main = async () => {
  await client.connectPromise;
  const updateId = 'diary_001';

  const updatedContent = {
    id: updateId,
    content: '今天下了一整天的雨，心情很糟糕。工作上遇到了很多困难，感觉压力很大。一个人在家，感觉特别孤独。',
    date: '2026-01-10',
    mood: 'sad',
    tags: ['生活', '散步', '朋友']
  };

  const vector = await getEmbedding(updatedContent.content);
  const result = await client.upsert({
    collection_name: COLLECTION_NAME,
    data: [{...updatedContent, vector}]
  })

  console.log("result ->>>", result)

};

main();
