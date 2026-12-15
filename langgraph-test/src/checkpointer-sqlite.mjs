import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Annotation,
  END,
  START,
  StateGraph,
} from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";

// SqliteSaver 会把每个 checkpoint 写入本地 SQLite 文件，进程退出后状态仍然保留
const dbPath = fileURLToPath(
  new URL("../data/langgraph-sqlite.db", import.meta.url)
);
mkdirSync(dirname(dbPath), { recursive: true });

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

// 传入文件路径即可，首次读写时会自动建表（checkpoints / writes）
const checkpointer = SqliteSaver.fromConnString(dbPath);
const app = graph.compile({ checkpointer });

const user1 = { configurable: { thread_id: "用户-小张" } };
const user2 = { configurable: { thread_id: "用户-小李" } };

const res1 = await app.invoke({}, user1);
const res2 = await app.invoke({}, user1);
const res3 = await app.invoke({}, user1);
const res4 = await app.invoke({}, user2);

console.log("用户-小张 第 1 次进入：", res1);
console.log("用户-小张 第 2 次进入：", res2);
console.log("用户-小张 第 3 次进入：", res3);
console.log("用户-小李 第 1 次进入：", res4);

// 直接查询 SQLite，确认状态确实已经落库
const rows = checkpointer.db
  .prepare(
    "SELECT thread_id, COUNT(*) AS checkpoint_count FROM checkpoints GROUP BY thread_id ORDER BY thread_id"
  )
  .all();
console.log("\nSQLite 中已保存的 checkpoint 统计：");
console.table(rows);
console.log(`数据库文件路径：${dbPath}`);
console.log("再次运行本脚本，visitCount 会接着上次的值继续累加。");

// better-sqlite3 是同步连接，用完手动关闭
checkpointer.db.close();
