import { OpenAIEmbeddings } from "@langchain/openai";
import { MilvusClient, MetricType, DataType, IndexType } from "@zilliz/milvus2-sdk-node";


import dotenv from "dotenv";
dotenv.config();

const COLLECTION_NAME = "ebook_collection";
const VECTOR_DIM = 1024

const embeddings = new OpenAIEmbeddings({
  apiKey: process.env.EMBEDDING_MODEL_API_KEY,
  model: process.env.EMBEDDING_MODEL_NAME,
  configuration: {
    baseURL: process.env.EMBEDDING_MODEL_BASE_URL,
  },
  dimensions: VECTOR_DIM,
});

// 初始化客户端
const client = new MilvusClient({
  address: "localhost:19530",
});

// 获取文本向量的嵌入
async function getEmbedding(text) {
  return await embeddings.embedQuery(text);
}

async function main() {
  try {
    await client.connectPromise;

    try {
      await client.loadCollection({
        collection_name: COLLECTION_NAME,
      });

    } catch (error) {
      if (!error.message.includes('already loaded')) {
        throw error;
      }
      console.log('✓ 集合已处于加载状态\n');
    }

    const query = "段誉会什么武功";
    console.log(`Query: "${query}"\n`);

    const queryVector = await getEmbedding(query);

    const searchResult = await client.search({
      collection_name: COLLECTION_NAME,
      vector: queryVector,
      limit: 3,
      metric_type: MetricType.COSINE,
      output_fields: ['id', 'book_id', 'chapter_num', 'index', 'content']
    })

    console.log(`Found ${searchResult.results.length} results:\n`, searchResult);
  } catch (error) {
    console.error(error);
  }
}

main();