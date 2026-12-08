import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { MilvusClient, MetricType, DataType, IndexType } from "@zilliz/milvus2-sdk-node";
import { EPubLoader } from "@langchain/community/document_loaders/fs/epub";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { parse } from "node:path"
import dotenv from "dotenv";
dotenv.config();

const COLLECTION_NAME = "ebook_collection";
const VECTOR_DIM = 1024
const CHUNK_SIZE = 500;
const EPUB_FILE = "./天龙八部.epub"

const BOOK_NAME = parse(EPUB_FILE).name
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

async function ensureCollection() {
  try {
    const hasCollection = await client.hasCollection({
      collection_name: COLLECTION_NAME,
    });

    console.log("hasCollection", hasCollection)

    if (!hasCollection.value) {
      await client.createCollection({
        collection_name: COLLECTION_NAME,
        fields: [
          { name: "id", data_type: DataType.VarChar, max_length: 100, is_primary_key: true },
          { name: 'book_id', data_type: DataType.VarChar, max_length: 100 },
          { name: 'book_name', data_type: DataType.VarChar, max_length: 200 },
          { name: 'chapter_num', data_type: DataType.Int32 },
          { name: 'index', data_type: DataType.Int32 },
          { name: 'content', data_type: DataType.VarChar, max_length: 10000 },
          { name: "vector", data_type: DataType.FloatVector, dim: VECTOR_DIM },
        ],
      })
      console.log("集合创建成功!");
      await client.createIndex({
        collection_name: COLLECTION_NAME,
        field_name: "vector",
        index_type: IndexType.IVF_FLAT,
        metric_type: MetricType.COSINE,
        params: { nlist: VECTOR_DIM },
      })
      console.log('索引创建成功！')
    }

    try {
      await client.loadCollection({ collection_name: COLLECTION_NAME });
      console.log("集合加载成功!");
    } catch (error) {
      console.log('✓ 集合已处于加载状态');
    }
  } catch (error) {
    console.error('创建集合时出错:', error.message);
    throw error;
  }
}

async function insertChunksBatch(chunks, bookId, chapterNum) {
  try {
    if (!chunks.length) {
      return 0
    }
    const insertData = await Promise.all(
      chunks.map(async (chunk, chunkIndex) => {
        const vector = await getEmbedding(chunk);
        return {
          id: `${bookId}_${chapterNum}_${chunkIndex}`,
          book_id: bookId,
          book_name: BOOK_NAME,
          chapter_num: chapterNum,
          index: chunkIndex,
          content: chunk,
          vector: vector
        }
      })
    )

    const insertResult = await client.insert({
      collection_name: COLLECTION_NAME,
      data: insertData,
    });

    return Number(insertResult.insert_cnt) || 0;
  } catch (error) {
    console.error(`插入章节 ${chapterNum} 的数据时出错:`, error.message);
    console.error('错误详情:', error);
    throw error;
  }
}

async function loadAndProcessEPubStreaming(bookId) {
  try {
    console.log(`\n开始加载 EPUB 文件: ${EPUB_FILE}`);
    const loader = new EPubLoader(EPUB_FILE, {
      splitChapters: true,
    });
    const documents = await loader.load();
    console.log(`\nEPUB 文件加载完成，共 ${documents.length} 章节`);
    const textSplitter = new RecursiveCharacterTextSplitter({
      chunkSize: CHUNK_SIZE,
      chunkOverlap: 50,
    });

    let totalInserted = 0;
    for (let chapterIndex = 0; chapterIndex < documents.length; chapterIndex++) {
      const chapter = documents[chapterIndex];
      const chapterContent = chapter.pageContent;
      console.log(`处理第 ${chapterIndex + 1}/${documents.length} 章...`);
      const chunks = await textSplitter.splitText(chapterContent);
      console.log(`拆分为 ${chunks.length} 个片段`);

      if (chunks.length === 0) {
        console.log(`  跳过空章节\n`);
        continue;
      }
      console.log(`  生成向量并插入中...`);
      const insertedCount = await insertChunksBatch(chunks, bookId, chapterIndex)
      totalInserted += insertedCount;

      console.log(`  ✓ 已插入 ${insertedCount} 条记录（累计: ${totalInserted}）\n`);

    }

    console.log(`\n总共插入 ${totalInserted} 条记录\n`);
    return totalInserted;

  } catch (error) {
    console.error('加载 EPUB 文件时出错:', error.message);
    throw error;
  }
}

async function main() {
  try {
    console.log('='.repeat(80));
    console.log('电子书处理程序');
    console.log('='.repeat(80));
    // 连接数据库
    await client.connectPromise;

    const bookId = 1;
    // 创建集合
    await ensureCollection();
    // 加载文件
    await loadAndProcessEPubStreaming(bookId)

    console.log('='.repeat(80));
    console.log('处理完成！');
    console.log('='.repeat(80));
  } catch (error) {
    console.error('\n错误:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

main();