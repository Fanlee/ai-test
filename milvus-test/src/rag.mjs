import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { MilvusClient, MetricType } from "@zilliz/milvus2-sdk-node";
import dotenv from "dotenv";
dotenv.config();

const COLLECTION_NAME = "ai_diary";
const VECTOR_DIM = 1024;

// 创建语言模型实例
const model = new ChatOpenAI({
  model: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  temperature: 0.9,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  },
});

// 创建嵌入模型实例
const embeddings = new OpenAIEmbeddings({
  apiKey: process.env.EMBEDDING_MODEL_API_KEY,
  model: process.env.EMBEDDING_MODEL_NAME,
  configuration: {
    baseURL: process.env.EMBEDDING_MODEL_BASE_URL,
  },
  dimensions: VECTOR_DIM,
});

// 初始化Milvus客户端
const client = new MilvusClient({
  address: 'localhost:19530',
});
// 数据向量化
const getEmbeddings = async (text) => {
  return embeddings.embedQuery(text);
};

// 检索相关日记
const retrieveRelevantDiaries = async (question, k = 2) => {
  const queryVector = await getEmbeddings(question);
  console.log('检索相关日记...', queryVector);
  const searchResult = await client.search({
    collection_name: COLLECTION_NAME,
    vector: queryVector,
    limit: k,
    metric_type: MetricType.COSINE,
    output_fields: ["id", "content", "date", "mood", "tags"],
  })

  console.log('检索结果:', searchResult);
  return searchResult.results;
}

const answerQuestion = async (question) => {
  try {
    console.log('='.repeat(80));
    console.log(`问题: ${question}`);
    console.log('='.repeat(80));

    const retrievedDiaries = await retrieveRelevantDiaries(question);

    console.log(`检索到的日记: ${retrievedDiaries.length} 条`);

    if (retrievedDiaries.length === 0) {
      console.log('未找到相关日记');
      return '抱歉，我没有找到相关的日记内容。';
    }

    const context = retrievedDiaries
      .map((diary, i) => {
        return `[日记 ${i + 1}]
          日期: ${diary.date}
          心情: ${diary.mood}
          标签: ${diary.tags?.join(', ')}
          内容: ${diary.content}`;
      })
      .join('\n\n━━━━━\n\n');

    const prompt = `你是一个温暖贴心的 AI 日记助手。基于用户的日记内容回答问题，用亲切自然的语言。

        请根据以下日记内容回答问题：
        ${context}

        用户问题: ${question}

        回答要求：
        1. 如果日记中有相关信息，请结合日记内容给出详细、温暖的回答
        2. 可以总结多篇日记的内容，找出共同点或趋势
        3. 如果日记中没有相关信息，请温和地告知用户
        4. 用第一人称"你"来称呼日记的作者
        5. 回答要有同理心，让用户感到被理解和关心

        AI 助手的回答:`;

    // 5. 调用 LLM 生成回答
    console.log('\n【AI 回答】');
    const response = await model.invoke(prompt);
    console.log(response.content);
    console.log('\n');

    return response.content;
  } catch (error) {
    console.error("Error answering question:", error);
    throw error;
  }
};

const main = async () => {
  await client.connectPromise;
  await answerQuestion("我最近做了什么让我感到快乐的事情？", 2);
}

main();