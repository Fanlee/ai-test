import 'dotenv/config';
import { RunnablePick, RunnableSequence } from "@langchain/core/runnables";

const inputData = {
  name: "神光",
  age: 30,
  city: "北京",
  country: "中国",
  email: "shenguang@example.com",
  phone: "+86-13800138000",
};

const chain = RunnableSequence.from([
  new RunnablePick(["name", "age"]),
  (input) => ({ ...input, fullInfo: `${input.name}，${input.age}岁，来自${input.city}` }),

]);

const result = await chain.invoke(inputData);
console.log(result);