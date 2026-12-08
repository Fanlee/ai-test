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

async function main() {
  try {
    await client.connectPromise;

    // const deleteId = 'diary_005';

    // const result = await client.delete({
    //   collection_name: COLLECTION_NAME,
    //   filter: `id == "${deleteId}"`,
    // })

    const deleteIds = ["diary_004", "diary_003"];

    const idsString = deleteIds.map(id => `"${id}"`).join(', ')

    const result2 = await client.delete({
      collection_name: COLLECTION_NAME,
      filter: `id in [${idsString}]`,
    })

    console.log("result2 ->>>", result2);
  } catch (error) {
    console.error(error);
  }
}

main()