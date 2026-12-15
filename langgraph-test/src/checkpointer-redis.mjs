import "dotenv/config";
import {
  Annotation,
  END,
  START,
  StateGraph,
} from "@langchain/langgraph";
import { RedisSaver } from "@langchain/langgraph-checkpoint-redis";

// RedisSaver 会把 checkpoint 保存到 Redis。
// 内部依赖 RedisJSON、RediSearch，请使用 Redis Stack 启动：
// docker run -d --name redis-stack -p 6379:6379 redis/redis-stack-server:latest
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";

const StateAnnotation = Annotation.Root({
  visitCount: Annotation({
    reducer: (_prev, next) => next,
    default: () => 0,
  }),
  message: Annotation({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
});

function recordVisit(state) {
  const visitCount = state.visitCount + 1;
  const message = `这是你在本会话里第 ${visitCount} 次进入。`;

  return { visitCount, message };
}

const graph = new StateGraph(StateAnnotation)
  .addNode("recordVisit", recordVisit)
  .addEdge(START, "recordVisit")
  .addEdge("recordVisit", END);

// fromUrl 内部会连接 Redis 并创建所需索引（FT.CREATE），可选第二个参数设置 TTL
const checkpointer = await RedisSaver.fromUrl(redisUrl);
const app = graph.compile({ checkpointer });

const user1 = { configurable: { thread_id: "用户-小张" } };
const user2 = { configurable: { thread_id: "用户-小李" } };

try {
  const res1 = await app.invoke({}, user1);
  const res2 = await app.invoke({}, user1);
  const res3 = await app.invoke({}, user1);
  const res4 = await app.invoke({}, user2);

  console.log("用户-小张 第 1 次进入：", res1);
  console.log("用户-小张 第 2 次进入：", res2);
  console.log("用户-小张 第 3 次进入：", res3);
  console.log("用户-小李 第 1 次进入：", res4);

  // 通过 graph.getState 读回 Redis 中保存的最新状态
  const snapshot = await app.getState(user1);
  console.log("\n从 Redis 读回的最新 state：", snapshot.values);
  console.log("再次运行本脚本，visitCount 会接着上次的值继续累加。");
} finally {
  // 关闭 Redis 客户端连接，否则 Node 进程不会退出
  await checkpointer.end();
}
