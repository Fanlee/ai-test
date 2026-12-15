import "dotenv/config";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Annotation, Command, END, START, StateGraph } from "@langchain/langgraph";
import { ChatOpenAI } from "@langchain/openai";
import { createAgent, tool } from "langchain";
import { z } from "zod";

import { lookupCityTrivia, lookupWeather } from "./simple-mock.mjs";

/** 全局计时：用开始/结束时间戳直观展示两个子代理是否在并行执行 */
const startedAt = Date.now();
const elapsed = () => `${Date.now() - startedAt}ms`;

const model = new ChatOpenAI({
  modelName: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  configuration: {
    baseURL: process.env.OPENAI_BASE_URL,
  },
  // DeepSeek 默认开启 thinking 模式，关闭它避免多轮工具调用时 reasoning_content 回传报错
  modelKwargs: { thinking: { type: "disabled" } },
});

const lookupWeatherTool = tool(
  async ({ city }) => lookupWeather(city),
  {
    name: "lookup_weather",
    description: "查询某城市当日天气概况（气温区间、天气、空气质量等）。",
    schema: z.object({
      city: z.string().describe("城市名，如 杭州"),
    }),
  }
);

const lookupCityTriviaTool = tool(
  async ({ city }) => lookupCityTrivia(city),
  {
    name: "lookup_city_trivia",
    description: "查询与某城市相关的一句趣味知识。",
    schema: z.object({
      city: z.string().describe("城市名，如 杭州"),
    }),
  }
);

/** 子代理 A：只回答「天气」类问题 */
const weatherAgent = createAgent({
  name: "weather_agent",
  description: "专门查天气",
  model,
  tools: [lookupWeatherTool],
  systemPrompt: "你只处理天气。用户提到城市时，用 lookup_weather 查询后再用中文简短说明。",
});

/** 子代理 B：只回答「城市小知识」 */
const triviaAgent = createAgent({
  name: "trivia_agent",
  description: "专门讲与城市相关的小知识；必须调用 lookup_city_trivia。",
  model,
  tools: [lookupCityTriviaTool],
  systemPrompt: "你只讲城市小知识。先 lookup_city_trivia，再用人话转述，不要编造工具里没有的内容。",
});

/** 并行图的状态：results 用浅合并 reducer，两个并行节点各写各的 key 互不覆盖 */
const AgentState = Annotation.Root({
  question: Annotation({
    reducer: (_, next) => next,
    default: () => "",
  }),
  plan: Annotation({
    reducer: (_, next) => next,
    default: () => [],
  }),
  results: Annotation({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  answer: Annotation({
    reducer: (_, next) => next,
    default: () => "",
  }),
});

/** 从各种形态的消息 content 中提取纯文本 */
function messageText(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        typeof block === "string" ? block : block?.type === "text" ? block.text ?? "" : ""
      )
      .join("");
  }
  return String(content ?? "");
}

/** 路由工具：只用于让调度员模型表达「这一轮要调用哪些子代理」，不会真的执行 */
const routeAgentsTool = tool(async () => "ok", {
  name: "route_agents",
  description: "提交本轮需要执行的子代理列表；选中的子代理会被并行调度",
  schema: z.object({
    agents: z
      .array(z.enum(["weather_agent", "trivia_agent"]))
      .min(1)
      .describe("需要执行的子代理名称列表，可多选"),
  }),
});

const routerModel = model.bindTools([routeAgentsTool]);

/** 调度节点：让模型决定并行执行哪些子代理，然后用 Command.goto 数组一次派发多个目标 */
const planner = async (state) => {
  console.log(`[${elapsed()}] planner 开始：判断需要哪些子代理`);
  const response = await routerModel.invoke([
    new SystemMessage(`你是调度员，只负责选择子代理，不要回答用户的问题本身。
可选子代理：
- weather_agent：查天气、气温、下不下雨、空气质量
- trivia_agent：城市小知识、名胜、历史
规则：如果用户问题同时涉及多类，把它们全部放进 agents 数组，它们会被并行调用。
必须调用 route_agents 工具提交结果，且只调用一次。`),
    new HumanMessage(state.question),
  ]);

  const rawTargets = response.tool_calls?.[0]?.args?.agents;
  let targets = Array.isArray(rawTargets) ? [...new Set(rawTargets)] : [];
  targets = targets.filter((name) => name === "weather_agent" || name === "trivia_agent");
  if (targets.length === 0) {
    console.warn("[planner] 模型未按格式给出路由，兜底为并行调用全部子代理");
    targets = ["weather_agent", "trivia_agent"];
  }

  console.log(`[${elapsed()}] planner 派发 → ${targets.join(" + ")}`);
  // goto 传数组：LangGraph 会在同一个超步并行调度数组里的所有节点
  return new Command({ update: { plan: targets }, goto: targets });
};

/** 把子代理包装成图节点：只接收原始问题，结果写入 results 里自己的 key */
function createAgentNode(agent, resultKey) {
  return async (state) => {
    console.log(`[${elapsed()}] ${resultKey} 开始`);
    const output = await agent.invoke({
      messages: [new HumanMessage(state.question)],
    });
    const text = messageText(output.messages?.at(-1));
    console.log(`[${elapsed()}] ${resultKey} 结束`);
    return { results: { [resultKey]: text } };
  };
}

const weatherNode = createAgentNode(weatherAgent, "weather_agent");
const triviaNode = createAgentNode(triviaAgent, "trivia_agent");

/** 汇总节点：等所有被派发的子代理都完成后执行一次，把结果整理成最终回答 */
const synthesizer = async (state) => {
  const keys = Object.keys(state.results);
  console.log(`[${elapsed()}] synthesizer 开始：汇总 ${keys.join("、")}`);
  const sections = Object.entries(state.results)
    .map(([name, text]) => `【${name}】\n${text}`)
    .join("\n\n");
  const response = await model.invoke([
    new SystemMessage(
      "你是汇总助手。请根据子代理返回的结果，简洁准确地回答用户原始问题，不要编造结果里没有的信息。"
    ),
    new HumanMessage(`用户问题：${state.question}\n\n子代理结果：\n${sections}`),
  ]);
  console.log(`[${elapsed()}] synthesizer 结束`);
  return { answer: messageText(response) };
};

const workflow = new StateGraph(AgentState)
  .addNode("planner", planner, { ends: ["weather_agent", "trivia_agent"] })
  .addNode("weather_agent", weatherNode)
  .addNode("trivia_agent", triviaNode)
  .addNode("synthesizer", synthesizer)
  .addEdge(START, "planner")
  // 两个子代理各自连一条普通边到汇总节点：
  // 都参与时同一超步完成后只触发一次汇总；只派发一个时也能正常汇合
  .addEdge("weather_agent", "synthesizer")
  .addEdge("trivia_agent", "synthesizer")
  .addEdge("synthesizer", END);

const app = workflow.compile();

const drawable = await app.getGraphAsync();
console.log(drawable.drawMermaid({ withStyles: true }));

// 支持通过命令行参数传入问题，例如：node src/multi-agent-parallel.mjs "杭州天气怎么样？"
const question =
  process.argv[2] ?? "查一下杭州的天气，再讲一条和杭州有关的小知识。";

const nodePath = [];
let finalState = null;
const stream = await app.stream(
  { question },
  { streamMode: ["updates", "values"] }
);

for await (const event of stream) {
  const [mode, payload] = event;
  if (mode === "updates" && payload && typeof payload === "object") {
    console.log(`[${elapsed()}] updates: ${Object.keys(payload).join(", ")}`);
    nodePath.push(...Object.keys(payload));
  } else if (mode === "values") {
    finalState = payload;
  }
}

console.log("路径:", nodePath.join(" → "));
console.log("并行计划:", finalState.plan.join(" + "));
console.log("最终回答:\n" + finalState.answer);
