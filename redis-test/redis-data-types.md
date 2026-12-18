# Redis 核心数据类型学习手册（小白版）

> **一句话定位**：Redis 是一个把数据全部放在内存里的 Key-Value 数据库，读写极快（十万级 QPS），常用于缓存、计数器、排行榜、分布式锁、简单消息队列等场景。
>
> **怎么用这份文档**：按章节顺序看，每个类型都是「一句话理解 → 重点使用场景 → 核心命令 → 真实业务案例 → 扩展知识 & 避坑」的结构。建议边看边在本地 `redis-cli` 里敲一遍，文中关键输出均为本机 Redis 8.8.0 实测结果。
>
> **本地环境**：`redis-test/docker-compose.yml` 已启动两个容器 —— `agent_redis`（Redis 本体，端口 6379，已开启 AOF 持久化）和 `redis_insight`（官方可视化 Web GUI，浏览器打开 http://localhost:5540）。

---

## 零、开始之前：3 个必知基础

### 0.1 先把 Redis 想成一个"大字典"

Redis 里所有数据都是 **key → value** 的映射，命令本质上就是对这个大字典做增删改查。

- 命令**不区分大小写**：`SET` 和 `set` 等价（文档习惯大写，值/key 区分大小写）。
- 每个 key 是唯一的，`user:1` 和 `User:1` 是两个不同的 key。
- key 的类型决定了你能对 value 用什么命令（用 `TYPE key` 查看）。

### 0.2 key 命名规范：用冒号分层

推荐格式：`业务:对象:标识[:维度]`，例如：

| key | 含义 |
| --- | --- |
| `user:info:1001` | 用户 1001 的基础信息 |
| `verification:mobile:13800138000` | 该手机号的验证码 |
| `rank:course` | 课程排行榜 |
| `user:sign:1001:202508` | 用户 1001 在 2025 年 8 月的签到位图 |

好处：见名知意、不同业务不冲突；RedisInsight 还会按冒号把 key 展示成树形目录。

通用建议：key 别太长（浪费内存）、别用中文和空格、缓存类 key **一定要设置过期时间**。

### 0.3 通用命令（所有数据类型都能用）

| 命令 | 作用 | 示例 / 说明 |
| --- | --- | --- |
| `TYPE key` | 查看 value 类型 | `TYPE user:info:1001` → `hash` |
| `EXISTS key` | key 是否存在 | 返回 1 / 0 |
| `DEL key [key...]` / `UNLINK key` | 删除 | DEL 同步删除，UNLINK 异步删除（删大 key 用） |
| `EXPIRE key 秒` | 设置过期时间 | 到期后 Redis 自动删除 key |
| `TTL key` | 查看剩余秒数 | `-1` 永不过期，`-2` key 不存在 |
| `PERSIST key` | 移除过期时间 | 变回永久 |
| `OBJECT ENCODING key` | 查看底层编码 | 学习底层结构的神器（如 `listpack`、`intset`） |
| `DBSIZE` | 当前库 key 总数 | |
| `KEYS pattern` | 按模式匹配 key | ⚠️ 生产禁用，见第 9 节 |
| `SCAN cursor MATCH pattern COUNT n` | 游标式遍历 key | 生产环境代替 KEYS |

### 0.4 本地怎么敲命令

```bash
# 方式一：进容器用 redis-cli（推荐新手）
docker exec -it agent_redis redis-cli

# 方式二：浏览器打开 http://localhost:5540 （RedisInsight，图形化查看 key 树、类型、TTL）
```

进入 `redis-cli` 后直接输入命令回车即可，`exit` 退出。

### 0.5 全景图：7 种常用类型 + 3 个进阶能力

先建立一个**重要认知**：Redis 真正的基础类型只有 **5 种**（String、Hash、List、Set、ZSet），另外两种是"衍生"出来的 —— Bitmap 本质是 String，Geo 本质是 ZSet。

| 类型 | 一句话本质 | 真实底层 | 典型用途 |
| --- | --- | --- | --- |
| String | 最基础的键值 | SDS 动态字符串 | 验证码、Token、计数器、分布式锁 |
| Hash | key 下面的"小字典" | listpack / hashtable | 用户信息、购物车 |
| List | 有序可重复的双端队列 | quicklist | 消息队列、浏览历史 |
| Set | 无序、自动去重的集合 | intset / listpack / hashtable | 去重、黑名单、共同好友 |
| ZSet | 带分数、自动排序的集合 | listpack / 跳表+哈希表 | 排行榜、延迟队列 |
| Bitmap | 一串 0/1 开关 | 本质是 String | 海量签到、在线状态 |
| Geo | 经纬度 + 成员 | 本质是 ZSet | 附近门店、距离计算 |

进阶扩展（第 8 节）：HyperLogLog（基数统计）、Stream（消息队列）、Pub/Sub（发布订阅，不是数据类型）。

---

## 一、String 字符串 —— 最基础、最常用

**一句话理解**：一个 key 对应一个 value，value 可以是文本、数字或二进制，最大 512MB。就像储物柜：一个编号对应一件东西。

**重点使用场景**：
- **验证码**：核心是配合过期时间自动销毁，无需自己写清理任务
- **登录 Token / Session**：服务端存储会话状态
- **计数器**：文章阅读量、点赞数、接口限流
- **分布式锁**：`SET key value NX EX 秒`
- **缓存对象**：把 JSON 序列化成字符串整体存取
- **配置项、开关**
- **AI 场景**：短期记忆 / 对话摘要（会话级缓存，过期即"忘记"）

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `SET key value [EX 秒] [NX\|XX]` | 写值；可带过期；NX 不存在才写，XX 存在才写 | `SET name "张三" EX 60` |
| `GET key` | 读值 | `GET name` → `"张三"` |
| `SETEX key 秒 value` | 写值 + 过期（等价于 `SET key value EX 秒`） | 老写法，了解即可 |
| `MSET k1 v1 k2 v2` / `MGET k1 k2` | 批量写 / 批量读 | 减少网络往返 |
| `INCR key` / `DECR key` | 自增 1 / 自减 1，返回新值 | `INCR counter:article:1024` → `1` |
| `INCRBY key 步长` | 自增指定数值 | `INCRBY counter 5` |
| `INCRBYFLOAT key 步长` | 浮点自增 | |
| `APPEND key value` / `STRLEN key` | 追加内容 / 字节长度 | |
| `GETDEL key` / `GETEX key EX 秒` | 读并删除 / 读并改过期（6.2+） | 滑动会话续期用 GETEX |

### 真实业务案例（建议动手敲）

**案例 1：手机验证码，5 分钟过期**

```bash
SET verification:mobile:13800138000 666888 EX 300   # 返回 OK
GET verification:mobile:13800138000                 # → "666888"
TTL verification:mobile:13800138000                 # → 约 300（倒计时剩余秒数）
```

讲解：验证时 `GET` 取出比对即可；300 秒后 Redis 自动删除，**不需要自己写定时清理任务**。若担心手机号明文出现在 key 中，可先对手机号做哈希脱敏再当 key。

**案例 2：用户登录 Token，24 小时过期**

```bash
SET session:token:adf245kjndsa3 userid:1001 EX 86400
```

讲解：登录成功后生成随机 token 写入 Redis；之后每次请求带着 token，服务端 `GET session:token:adf245kjndsa3` → 拿到 `userid:1001` 就说明已登录。

扩展用法：用户每次操作时用 `GETEX session:token:adf245kjndsa3 EX 86400` 刷新过期时间 → 实现"30 分钟不操作自动下线"的滑动会话（高频请求下建议先 `TTL` 判断剩余时间再决定是否续期，避免每次无谓写入）。

**案例 3：文章阅读量自增**

```bash
INCR counter:article:1024   # 第一次返回 1，再执行返回 2
```

讲解：`INCR` 是**单命令原子操作**，高并发下不会丢计数。注意**不要**写"GET 出来 +1 再 SET 回去"——两个命令之间可能被其他请求插入，产生竞态。

**案例 4：分布式锁，10 秒过期，防止重复执行**

```bash
SET lock:order:2001 "token-abc-123" NX EX 10   # 返回 OK = 抢到锁；返回 nil = 锁被占用
```

讲解：
- `NX` 保证并发下只有一个客户端写成功，才拿到锁；
- `EX 10` 保证持锁者宕机后锁到期自动释放，不会死锁；
- value 必须放一个**自己的随机 token**（如 UUID），用于释放时确认"锁还是我的"。

**释放锁必须校验持有者**（否则可能删掉别人的锁），推荐 Lua 脚本让"判断 + 删除"原子执行：

```lua
-- KEYS[1] = 锁的 key，ARGV[1] = 自己的随机 token
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end
```

命令行调用（实测：传错 token 返回 `0`，传对返回 `1`）：

```bash
EVAL "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end" 1 lock:order:2001 token-abc-123
```

**案例 5：AI 对话摘要（短期记忆），1 小时过期**

```bash
SET agent:memory:user:1001 "用户想学习 PostgreSQL 向量检索" EX 3600
```

讲解：给大模型做"会话级短期记忆"，超过 1 小时自动清理，不用自己维护清理逻辑。

### 扩展知识 & 避坑

1. **底层是 SDS（简单动态字符串）**：C 语言字符串的增强版，头部记录了长度，二进制安全（可以存图片、序列化后的字节），所以 `STRLEN` 是 O(1)。共有 3 种编码：
   - `int`：纯整数（实测 `INCR` 后的计数器返回 `int`）
   - `embstr`：≤ 44 字节的短字符串（实测 `hello` 返回 `embstr`）
   - `raw`：长字符串
   可以用 `OBJECT ENCODING key` 观察。
2. **过期是怎么删除的**：惰性删除（访问 key 时才检查是否过期）+ 定期删除（每秒抽样清理一部分过期 key）。过期 key 的内存是逐步释放的，并非到期瞬间消失。
3. **分布式锁进阶**：`SET NX EX` 是入门版，生产还要考虑：
   - 锁续期：业务执行时间超过锁的过期时间 → 看门狗机制（如 Redisson）；
   - 主从切换可能丢锁 → 强一致场景用 Redlock 或数据库唯一约束兜底；
   - 释放锁必须 Lua 原子校验（见案例 4）。
4. **库存扣减防超卖**：`DECR` 把库存减到 0 后继续执行会变成负数，Redis 不会自动拦截；应在 Lua 脚本中先 `GET` 判断库存 > 0 再扣减，保证"判断 + 扣减"原子执行。
5. **大 key 警告**：单个 String 不要存几百 KB 以上的 JSON，缓存对象要精简字段，超大对象分片或压缩。

---

## 二、Hash 哈希

**一句话理解**：一个 key 下面挂一张"字段 → 值"的小表（field → value），天然适合存**对象**。就像表格中的一行，或一个带标签的格子抽屉。

**重点使用场景**：
- **用户信息、商品资料**（对象缓存）
- **购物车**：field = 商品 ID，value = 数量，`HINCRBY` 加购 / 减购
- **结构化会话上下文**（messages、summary 分字段存）
- **局部字段更新**：只改一个字段，不用读出整个对象再写回

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `HSET key f1 v1 [f2 v2 ...]` | 写字段（可一次多个） | `HSET user:info:1001 name 张三 age 28` |
| `HSETNX key field value` | 字段不存在时才写 | |
| `HGET key field` / `HMGET key f1 f2` | 读 1 个 / 读多个字段 | `HGET user:info:1001 name` |
| `HGETALL key` | 读全部字段（大 hash 慎用） | |
| `HKEYS` / `HVALS` / `HLEN` | 所有字段名 / 所有值 / 字段数量 | |
| `HEXISTS key field` | 字段是否存在 | 返回 1 / 0 |
| `HINCRBY key field 增量` | 字段数值自增 | `HINCRBY user:info:1001 age 1` |
| `HDEL key f1 [f2 ...]` | 删除字段 | |
| `HSCAN key cursor COUNT n` | 游标遍历大 hash | 分批取，避免阻塞 |

> ⚠️ 老教程里的 `HMSET` 已被官方标记废弃，功能被 `HSET` 完全取代（`HSET` 本身就支持多对 field value），新代码统一用 `HSET`。

### 真实业务案例

**案例 1：存储用户基础信息**

```bash
HSET user:info:1001 name "张三" age 28 phone "13800138000"   # 返回 3（新增 3 个字段）
HGET user:info:1001 name        # → "张三"
HMGET user:info:1001 name age   # → 1) "张三"  2) "28"
HGETALL user:info:1001          # → 字段名/值交替输出：name 张三 age 28 phone 13800138000
HINCRBY user:info:1001 age 1    # → 29（过生日改年龄）
TYPE user:info:1001             # → hash
```

**案例 2：电商购物车（field = 商品 ID，value = 购买数量）**

```bash
HSET cart:user:1001 product:10086 2 product:10087 1
HINCRBY cart:user:1001 product:10086 1    # 再加一件 → 3
HGETALL cart:user:1001                     # 查看购物车全部商品
HDEL cart:user:1001 product:10087          # 删除某商品
```

**案例 3：存储 AI 会话完整上下文**

```bash
HSET agent:session:user:1001 messages "最近 5 轮对话" summary "对话摘要"
HGET agent:session:user:1001 summary
EXPIRE agent:session:user:1001 3600        # 给整个会话设置 1 小时过期
```

> 注意：Hash 的过期只能设在**整个 key** 上，不能给单个 field 设过期（Redis 7.4+ 才新增了 `HEXPIRE` 字段级过期命令，老版本不支持）。

### 扩展知识 & 避坑

1. **Hash 存对象 vs String 存 JSON，怎么选？**

| 对比维度 | Hash | String（JSON） |
| --- | --- | --- |
| 局部读写 | ✅ 只读写某个字段，省流量 | ❌ 整体读出 → 改 → 整体写回 |
| 嵌套结构 | ❌ 只有一层 field-value | ✅ 任意嵌套 |
| 数值自增 | ✅ `HINCRBY` 直接支持 | 需自己处理 |
| 适用结论 | 字段明确、需要局部更新 | 结构复杂、嵌套深、整体读写 |

2. **底层编码**：元素少时用 `listpack`（紧凑省内存，实测小 hash 返回 `listpack`）；当字段数超过 128 个 或 单个字段值超过 64 字节（默认 `hash-max-listpack-entries` / `hash-max-listpack-value`）时转成 `hashtable`（哈希表，查询 O(1) 但更占内存）。实测塞入一个 72 字节的 value 后编码从 `listpack` 变成 `hashtable`。
3. **`HGETALL` 慎用**：字段特别多的 hash（如存了上万条消息）全量取出会阻塞单线程 → 用 `HSCAN key 0 COUNT 100` 分批取。
4. **删除大 hash**：用 `UNLINK`（后台异步释放）而不是 `DEL`（同步删除会卡住主线程）。

---

## 三、List 列表

**一句话理解**：有序、可重复、两头都能进出的"排队队伍"（双端队列）。左/右都能进出，所以既能当队列（FIFO）也能当栈（LIFO）。

**重点使用场景**：
- **简单消息队列 / 任务队列**：生产者 `RPUSH`，消费者 `BLPOP`
- **浏览历史、操作日志**：`LPUSH` 新记录 + `LTRIM` 只留最近 N 条
- **聊天历史、时间线**（天然有序）
- **待办队列、关注流**

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `LPUSH` / `RPUSH key v1 v2 ...` | 左 / 右入队 | `RPUSH queue:order order_1001 order_1002` |
| `LPOP` / `RPOP key [count]` | 左 / 右出队 | `LPOP queue:order` |
| `BLPOP` / `BRPOP key 超时秒` | 阻塞出队：没数据就等，超时返回 nil | `BLPOP queue:order 30` |
| `LRANGE key start stop` | 按下标取范围（`0 -1` = 全部） | `LRANGE user:history:1001 0 9` |
| `LLEN key` | 长度 | |
| `LINDEX key idx` / `LSET key idx val` | 按下标取 / 改 | |
| `LTRIM key start stop` | 只保留区间内元素（裁剪） | `LTRIM user:history:1001 0 9` |
| `LREM key count value` | 删除指定值 | |
| `LMOVE src dst LEFT RIGHT` | 把元素从源列表原子移到目标列表（6.2+） | 可靠队列核心 |

> 方向口诀：`LPUSH + RPOP` 或 `RPUSH + BLPOP` = **先进先出（FIFO 队列）**；`LPUSH + LPOP` = **后进先出（LIFO 栈）**。

### 真实业务案例

**案例 1：订单消息队列（FIFO）**

```bash
# 生产者：右侧入队
RPUSH queue:order order_1001 order_1002
# 消费者：左侧阻塞取出（有数据立刻返回，没数据最多等 30 秒）
BLPOP queue:order 30      # → 返回两行：queue:order 和 order_1001
```

讲解：先入队的 `order_1001` 先被消费（FIFO）。`BLPOP` 是阻塞式读取，比"循环 LPOP + sleep"更省资源且实时性更好。阻塞期间会占住一个连接，消费端用独立连接即可。

**案例 2：用户浏览历史，只保留最近 10 条**

```bash
LPUSH user:history:1001 "查看了 AI 课程" "查看了 Redis 教程"
# 列表现在是：["查看了 Redis 教程", "查看了 AI 课程"]，最新记录在最左边
LRANGE user:history:1001 0 -1
LTRIM user:history:1001 0 9    # 裁剪：只保留前 10 条，防止列表无限增长
```

**案例 3：后台任务队列**

```bash
RPUSH queue:task "生成对话摘要" "向量入库"
BLPOP queue:task 5             # 消费者阻塞等待 5 秒
```

**案例 4（进阶）：可靠队列，防止消费过程中丢消息**

`BLPOP` 取出消息的瞬间如果消费进程挂了，消息就丢了。更可靠的做法是：用 `LMOVE` 把消息从"待处理队列"**原子**移到"处理中队列"，处理成功后用 `LREM` 删除；进程崩溃后可扫描"处理中队列"恢复未完成任务：

```bash
LMOVE queue:task queue:task:processing RIGHT LEFT   # 取消息到处理中列表
LREM queue:task:processing 1 "生成对话摘要"         # 处理成功后删除
```

### 扩展知识 & 避坑

1. **底层 quicklist**：由多个 listpack 节点串成的双向链表（元素少时整个列表是一个紧凑的 `listpack`，实测小列表 `OBJECT ENCODING` 返回 `listpack`）。头尾 push/pop 是 O(1)，中间下标访问是 O(N)，所以 `LRANGE` 取大范围要小心。
2. **List 做消息队列的局限**：没有 ack、没有消费组、无法避免重复消费等机制。专业需求请用 **Stream**（第 8 节）或 Kafka / RabbitMQ。
3. **大列表风险**：不做 `LTRIM` 的 List 可能长到几十万元素，`LRANGE key 0 -1` 全量取会阻塞 → 按页取（如 `LRANGE 0 99`）。
4. 需要"优先级队列"→ 用 ZSet（见下节）。

---

## 四、Set 集合

**一句话理解**：无序、自动去重的"袋子"，支持交集、并集、差集运算。元素唯一，判断某成员是否存在是 O(1)。

**重点使用场景**：
- **数据去重**：文章标签、已读用户、小规模 UV 统计
- **每日签到**（人员集合版，和 Bitmap 版对比见第六节）
- **IP 黑名单 / 白名单**：`SISMEMBER` 判断极快
- **共同好友 / 共同关注**：`SINTER` 交集
- **抽奖**：`SRANDMEMBER` 随机抽，`SPOP` 抽中即移除
- **权限标签、人群圈选**

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `SADD key m1 m2 ...` | 添加成员（自动去重） | `SADD sign:20250820:user 1001 1002 1003` |
| `SMEMBERS key` | 取全部成员（大集合慎用） | |
| `SISMEMBER key member` | 成员是否在集合中 | 返回 1 / 0 |
| `SCARD key` | 成员数量 | |
| `SREM key m1` | 移除成员 | |
| `SINTER` / `SUNION` / `SDIFF k1 k2` | 交集 / 并集 / 差集 | `SINTER user:friend:1001 user:friend:1002` |
| `SINTERSTORE dest k1 k2` | 交集结果存到新集合 | |
| `SRANDMEMBER key n` | 随机取 n 个（不移除） | |
| `SPOP key [n]` | 随机弹出（会移除） | 抽奖 / 抢券 |
| `SSCAN key cursor COUNT n` | 游标遍历 | |

### 真实业务案例

**案例 1：记录当日签到用户**

```bash
SADD sign:20250820:user 1001 1002 1003   # → 3
SADD sign:20250820:user 1001              # → 0（已存在，自动去重）
SCARD sign:20250820:user                  # → 3（今日签到人数）
SISMEMBER sign:20250820:user 1002         # → 1（1002 已签到）
```

**案例 2：网站 IP 黑名单**

```bash
SADD blacklist:ip "192.168.1.100" "192.168.1.101"
SISMEMBER blacklist:ip "192.168.1.100"    # → 1，拦截
SISMEMBER blacklist:ip "10.0.0.1"         # → 0，放行
```

**案例 3：查询两位用户的共同好友**

```bash
SADD user:friend:1001 "张三" "李四" "王五"
SADD user:friend:1002 "李四" "王五" "赵六"
SINTER user:friend:1001 user:friend:1002   # → 李四、王五
```

**案例 4：抽奖（保证不重复中奖）**

```bash
SADD lottery:2026 1001 1002 1003 1004
SPOP lottery:2026 2    # 随机抽 2 人并从集合移除，不会重复中奖
```

### 扩展知识 & 避坑

1. **底层编码**：
   - 成员全是整数且数量 ≤ 512（`set-max-intset-entries`）时用 `intset`（紧凑整数数组，实测返回 `intset`）；
   - Redis 7.2+ 小集合可用 `listpack`（`set-max-listpack-entries`）；
   - 超出阈值转 `hashtable`。
   不用背参数，用 `OBJECT ENCODING` 观察即可。
2. **`SMEMBERS` 慎用**：几十万成员的集合全量取出是 O(N)，会阻塞主线程 → 用 `SSCAN` 分页。
3. **Set 做 UV 统计内存很大**：1 亿用户 IP 全塞进 Set 要 GB 级内存 → 用 **HyperLogLog**（固定 12KB，0.81% 误差，见第 8 节）。
4. **大集合交集也慢**：`SINTER` 两个百万集合开销很大，亿级标签圈选考虑 Bitmap 或专用分析引擎。

---

## 五、ZSet 有序集合

**一句话理解**：Set + 每个成员带一个分值 **score**，Redis 自动按 score 从小到大排序。既有集合的去重，又有排序能力。

**重点使用场景**：
- **排行榜**：积分榜、课程热度、文章热度
- **带优先级的队列 / 权重队列**
- **延迟队列**：score 存"计划执行的时间戳"，到点捞取
- **滑动窗口限流**：score 存"请求时间戳"，统计窗口内请求数
- **范围检索**：按分数区间取前 N 个

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `ZADD key s1 m1 s2 m2 ...` | 添加 / 更新成员分值 | `ZADD rank:course 98 "PostgreSQL 实战" 95 "AI Agent 开发"` |
| `ZINCRBY key 增量 member` | 给成员加分，返回新分值 | `ZINCRBY rank:course 5 "Redis 从入门到精通"` |
| `ZSCORE key member` | 查某成员分值 | |
| `ZREVRANK key member` | 降序排名（从高到低，0 开始，0 即第一名） | |
| `ZRANK key member` | 升序排名（从低到高） | |
| `ZREVRANGE key 0 -1 [WITHSCORES]` | 降序取范围（常用：Top N） | `ZREVRANGE rank:course 0 2 WITHSCORES` |
| `ZRANGE key 0 -1 REV WITHSCORES` | 6.2+ 新写法，等价于 ZREVRANGE | |
| `ZRANGE key min max BYSCORE` | 按分数区间取（替代旧 ZRANGEBYSCORE） | |
| `ZCOUNT key min max` / `ZCARD key` | 分数区间计数 / 总成员数 | |
| `ZREM key m1` | 移除成员 | |
| `ZPOPMIN` / `ZPOPMAX [n]` | 弹出分数最低 / 最高的成员 | |
| `ZREMRANGEBYRANK` / `BYSCORE` | 按下标 / 分数区间删除 | |
| `ZSCAN` | 游标遍历 | |

> 说明：`ZREVRANGE`、`ZRANGEBYSCORE` 等"旧命令"仍可用，但 Redis 6.2 起官方推荐统一的新语法 `ZRANGE ... REV / BYSCORE / BYLEX`（老项目里两种都会见到）。

### 真实业务案例

**案例 1：课程热度排行榜**

```bash
ZADD rank:course 98 "PostgreSQL 实战" 95 "AI Agent 开发" 92 "Redis 从入门到精通"
ZREVRANGE rank:course 0 2 WITHSCORES    # 取 Top 3（降序 + 带分值）
# → PostgreSQL 实战 98 / AI Agent 开发 95 / Redis 从入门到精通 92
ZINCRBY rank:course 5 "Redis 从入门到精通"   # 热度 +5 → 返回 97
ZREVRANK rank:course "Redis 从入门到精通"    # → 1（升到第 2 名，下标从 0 开始）
```

**案例 2：用户积分排行榜**

```bash
ZADD rank:user:points 1000 "张三" 850 "李四"
ZINCRBY rank:user:points 200 "李四"          # 李四赢了 200 分 → 1050
ZREVRANGE rank:user:points 0 -1 WITHSCORES   # 完整排名
```

**案例 3：文章热度排序**

```bash
ZADD hot:article 1200 article:1024 980 article:1025
ZRANGE hot:article 1000 +inf BYSCORE        # 只看热度 ≥ 1000 的文章
```

**案例 4（进阶）：延迟队列**

```bash
ZADD delay:queue 1766000000 task:order-timeout:2001    # score = 计划执行的时间戳（秒）
# 取出所有已到期任务（score ≤ 当前时间戳），一次 100 条
ZRANGE delay:queue 0 <当前时间戳> BYSCORE LIMIT 0 100
# 取出执行后 ZREM 删除；多消费者场景用 Lua 把"取出+删除"打包为原子操作，防止重复消费
```

> 注意：`ZRANGE ... BYSCORE` 只是查询待办，必须配合删除动作。简单场景也可用 `ZPOPMIN`，但要自己判断是否到点（没到点需放回去）。

### 扩展知识 & 避坑

1. **score 相同时怎么排？** 按 member 的字典序（字符串顺序）排。若业务要求"同分时先达到的排前面"，可把时间编码进 score（如 `score * 10^10 + (10^10 - 时间戳)`）或接受字典序。
2. **底层编码**：元素少时 `listpack`（实测小 ZSet 返回 `listpack`）；超过阈值（默认 128 个成员 或 成员名超过 64 字节，`zset-max-listpack-entries/value`）转 `skiplist + hashtable`。跳表负责按分排序和范围查询 O(log N)，哈希表负责按成员查 score O(1)。
3. **旧命令与新语法对照**：`ZREVRANGE` → `ZRANGE ... REV`；`ZRANGEBYSCORE` → `ZRANGE ... BYSCORE`；`ZREVRANGEBYSCORE` → `ZRANGE ... BYSCORE REV`。
4. **分页排行榜**：`ZREVRANGE key start stop WITHSCORES`，一页 10~50 条，不要一次全取。
5. **限流与延迟队列**这类"取出来还要判断/删除"的组合场景，推荐配合 Lua 脚本保证原子性。
6. 排行榜数据量极大（亿级）时要考虑分片或有损近似方案。

---

## 六、Bitmap 位图

**一句话理解**：Bitmap **不是独立类型**（`TYPE` 看到的是 `string`），而是把 String 的每一个位（bit）当成一个 0/1 开关。1 个 bit 记一个状态，1 亿个状态只要 12.5MB —— 极致省内存的布尔数组。

**重点使用场景**：
- **海量用户签到**：1 人 1 天 1 bit
- **在线状态 / 日活统计**
- **布尔标记**：是否已读、是否领取、是否活跃
- **连续签到天数**（配合 BITFIELD / BITPOS）
- 超大规模去重、布隆过滤器的基础

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `SETBIT key offset 0/1` | 设置第 offset 位（返回该位旧值） | `SETBIT user:sign:1001:202508 0 1` |
| `GETBIT key offset` | 读第 offset 位 | `GETBIT user:sign:1001:202508 4` |
| `BITCOUNT key [start end]` | 统计值为 1 的位数 | `BITCOUNT user:sign:1001:202508` |
| `BITPOS key bit [start end]` | 找第一个 0 或 1 的位置 | `BITPOS user:sign:1001:202508 1` |
| `BITOP AND/OR/XOR/NOT dest k1 k2` | 多张位图按位运算 | 合并多用户活跃记录 |
| `BITFIELD key ...` | 按位域（如 1 字节）读写 / 自增 | 高级用法 |
| `STRLEN key` | 占用字节数（验证省内存） | |

### 真实业务案例

**案例 1：记录用户当月签到，统计签到天数**

约定：**offset = 日期 - 1**（1 号对应 0，10 号对应 9，31 号对应 30，偏移从 0 开始计数）。

```bash
SETBIT user:sign:1001:202508 0 1    # 1 号签到 → 返回 0（该位旧值）
SETBIT user:sign:1001:202508 4 1    # 5 号签到 → 返回 0
SETBIT user:sign:1001:202508 9 1    # 10 号签到 → 返回 0
GETBIT user:sign:1001:202508 4      # → 1（5 号已签到）
GETBIT user:sign:1001:202508 9      # → 1（10 号已签到）
BITCOUNT user:sign:1001:202508      # → 3（当月共签到 3 天）
BITPOS user:sign:1001:202508 1      # → 0（第一次签到在 1 号）
STRLEN user:sign:1001:202508        # → 2（只占了 2 个字节！）
TYPE user:sign:1001:202508          # → string
```

> 实测：offset 0/4/9 共占 2 字节；即使整月 31 天（offset 30）也只要 4 字节。一个用户一个月的数据不到 4 字节。

**案例 2：合并统计多用户活跃**

```bash
# 假设 user:active:1001 / user:active:1002 是两位用户 8 月的活跃位图（offset = 日期-1）
BITCOUNT user:active:1001                                    # 1001 号用户 8 月活跃天数
BITOP OR dest:active:any user:active:1001 user:active:1002   # 合并：至少一人活跃的日期
```

### 扩展知识 & 避坑

1. **内存计算**：1 亿用户按天签到 = 1 亿 bit = 100,000,000 / 8 ≈ **12.5MB**。String 上限 512MB → offset 最大 2^32 - 1 ≈ 42.9 亿。
2. **⚠️ 偏移量稀疏大坑**：offset 越大，Redis 会为中间所有位分配空间（补 0）。如果直接拿 10 位数的用户 ID 当 offset，会瞬间撑爆内存！正确做法：
   - **按用户分 key**：`user:sign:{userId}:{yyyyMM}`，offset 用日期（推荐）；
   - 或用紧凑递增序号映射用户 ID。
3. **日期偏移必须团队统一**：用"日期 - 1"还是"日期"，要写进约定（本文档统一用"日期 - 1"）。
4. **`BITFIELD`**：可按 u8（1 字节）等位域为单位计数，如 `BITFIELD checkin:1001 INCRBY u8 0 1` 记录连续签到次数，了解即可。
5. **Bitmap vs HyperLogLog**：Bitmap 精确、要求知道 ID 范围；海量用户的"去重计数"（UV）可用 HyperLogLog。
6. **不能对大的 bitmap 做整串 GET**（会拉出很大的字符串阻塞）→ 只用 `GETBIT` / `BITCOUNT` / `BITPOS` 等位操作命令。

---

## 七、Geo 地理位置

**一句话理解**：基于 ZSet 的地理封装 —— 把"经度 + 纬度"编码成一个 52 位整数，存进 ZSet 的 score。所以 Geo 的 key 能用 ZSet 命令查看，但**不能乱用 ZADD 修改**。

**重点使用场景**：
- **附近门店 / 附近的人**（LBS）
- **两地距离计算**
- **范围检索**：半径 / 矩形内找目标
- 打车派单、外卖范围匹配

### 核心命令

| 命令 | 作用 | 示例 |
| --- | --- | --- |
| `GEOADD key 经度 纬度 名称 ...` | 添加位置（⚠️ **先经度后纬度**） | `GEOADD shop:location 116.481028 39.921983 "北京总店"` |
| `GEOPOS key member` | 查元素经纬度 | `GEOPOS shop:location "北京总店"` |
| `GEODIST key m1 m2 [单位]` | 两地直线距离（m/km/mi/ft） | `GEODIST shop:location "北京总店" "上海分店" km` |
| `GEOSEARCH key FROMMEMBER m / FROMLONLAT lon lat BYRADIUS r unit` | 半径范围搜索（6.2+ 推荐） | 见下方案例 |
| `GEOSEARCH ... BYBOX 宽 高 unit` | 矩形范围搜索 | |
| `GEOSEARCH ... ASC/DESC [COUNT n] [WITHDIST] [WITHCOORD]` | 排序 / 限量 / 附带距离或坐标 | |
| `GEOSEARCHSTORE dest ...` | 搜索结果存到新 key | |
| `GEOHASH key member` | 返回 geohash 字符串 | |

> 旧的 `GEORADIUS` 已不推荐，统一用 `GEOSEARCH`（查询与存储分离、语法更清晰）。

### 真实业务案例

**案例 1：添加线下门店经纬度**

```bash
GEOADD shop:location 116.481028 39.921983 "北京总店"
GEOADD shop:location 121.473701 31.230416 "上海分店"
GEOADD shop:location 116.397128 39.916527 "天安门分店"
GEOPOS shop:location "北京总店"   # → 116.48102849721909  39.921983728285866
```

> ⚠️ 经纬度顺序坑：`GEOADD` / `FROMLONLAT` 都是 **经度在前、纬度在后**（lon lat），和口头说的"北纬东经"相反，写反会报错或定位错误。经度范围 -180~180，纬度范围约 -85.05~85.05。

**案例 2：计算两家门店之间的直线距离**

```bash
GEODIST shop:location "北京总店" "上海分店" km     # → 1066.5512（约 1067 公里，实测）
GEODIST shop:location "北京总店" "天安门分店" km   # → 7.1827
```

讲解：单位可选 `m`（默认）、`km`、`mi`（英里）、`ft`（英尺）。这是球面直线距离（大圆距离），不是驾车路径距离。

**案例 3：搜索附近门店（10km 内，按距离升序，带距离）**

```bash
GEOSEARCH shop:location FROMLONLAT 116.48 39.92 BYRADIUS 10 km ASC WITHDIST
# → 实测返回：北京总店 0.2374 km、天安门分店 7.0800 km（上海分店超出范围不返回）

# 也可以以已有成员为中心搜索：
GEOSEARCH shop:location FROMMEMBER "天安门分店" BYRADIUS 10 km ASC WITHDIST
```

### 扩展知识 & 避坑

1. **本质是 ZSet**：实测 `TYPE shop:location` → `zset`，`ZRANGE shop:location 0 -1 WITHSCORES` 能看到 score 是像 `4054803464923931` 这样的 geohash 整数。因此 `ZREM`、`ZSCORE` 等 ZSet 命令可以混用，但**绝不能用 ZADD 随便写 score**，会破坏坐标编码。
2. **精度**：52 位 geohash，误差约 0.6 米，足够城市级 LBS 使用。
3. **不适合的场景**：跨城路径规划、复杂多边形区域判定、千万级 POI 的复杂聚合 → 用 PostGIS / ES 的 geo_point，或 Redis GeoHash 粗筛 + 数据库精算。
4. **忘记写单位是常见错误**：`BYRADIUS 10` 默认单位是米，10 米而不是 10 公里，要写 `BYRADIUS 10 km`。

---

## 八、进阶扩展：HyperLogLog、Stream、Pub/Sub（了解即可）

### 8.1 HyperLogLog —— 海量 UV 基数统计

统计"去重后的数量"（基数），但只保存估算值：**固定 12KB 内存，标准误差 0.81%**，适合亿级去重计数（网站 UV、搜索去重词数）。实测 `TYPE` 返回 `string`（本质是 String 的特殊编码）。

```bash
PFADD uv:20250820:article:1024 user:1001 user:1002 user:1003 user:1001  # 重复元素自动忽略
PFCOUNT uv:20250820:article:1024                # → 3（估算基数）
PFMERGE uv:week:article:1024 uv:day1 uv:day2    # 合并多天统计
PFCOUNT uv:week:article:1024
```

局限：**不能判断"某元素是否存在"**，也**不能删除单个元素**。Set 精确但费内存，HyperLogLog 省内存但不精确 —— 按业务对误差的容忍度选择。

### 8.2 Stream —— 新一代消息队列（Redis 5.0+）

List 做队列缺 ack 和消费组，Stream 补齐了：消息持久化 + 消费组 + ack 确认 + 待处理消息列表。

```bash
XADD stream:order * orderId 1001 status created   # * 让 Redis 自动生成消息 ID，如 1797565768657-0
XLEN stream:order                                  # 消息数量
XRANGE stream:order - +                            # 查看全部消息（- 最早，+ 最新）
XGROUP CREATE stream:order g1 0                    # 创建消费组 g1（0 = 从头消费）
XREADGROUP GROUP g1 c1 COUNT 10 STREAMS stream:order '>'  # 消费者 c1 拉取新消息
XACK stream:order g1 <消息ID>                       # 处理成功后确认（ack）
```

注意用 `XADD stream:order MAXLEN ~ 10000 * ...` 控制消息数量，避免无限增长（`~` 表示近似裁剪，性能更好）。

### 8.3 Pub/Sub 发布订阅（不是数据类型，是消息模式）

```bash
SUBSCRIBE channel:chat                  # 客户端 A：订阅频道（之后进入监听状态）
PUBLISH channel:chat "新消息来了"        # 客户端 B：发布，A 会实时收到
```

特点：实时广播，但**不持久化、无 ack**，订阅者掉线期间的消息直接丢失 → 适合在线通知/广播/实时推送，**不要当可靠队列用**。

---

## 九、通用知识 & 生产避坑清单

### 9.1 Redis 为什么快还安全？

- 纯内存操作 + 高效数据结构（跳表、哈希表、listpack 等）。
- **命令执行是单线程的**（核心执行线程）：每条命令天然原子，不需要加锁；反过来，一条慢命令会卡住所有请求。Redis 6.0+ 在**网络 I/O** 上引入了多线程，命令执行仍是单线程。

### 9.2 生产环境要小心的命令

| 危险操作 | 原因 | 替代方案 |
| --- | --- | --- |
| `KEYS *` | 全量遍历 O(N)，阻塞主线程 | `SCAN` 游标遍历 |
| `FLUSHALL` / `FLUSHDB` | 清空数据库 | 操作前确认环境！ |
| 对大 key 用 `SMEMBERS` / `HGETALL` / `LRANGE 0 -1` | 一次拉太多数据阻塞 | `SSCAN` / `HSCAN` / 分页 `LRANGE` |
| `DEL` 大 key | 同步释放大内存耗时长 | `UNLINK` 异步删除 |
| `MONITOR` | 打印所有命令，性能骤降 | 仅调试短时间开启 |

### 9.3 缓存三大经典问题（使用场景高频考点）

| 问题 | 现象 | 解决思路 |
| --- | --- | --- |
| **缓存穿透** | 查询根本不存在的数据，每次都打到数据库 | 空值缓存（短 TTL）；布隆过滤器拦截；参数校验 |
| **缓存击穿** | 某个热点 key 过期瞬间，大量请求同时回源 DB | 互斥锁重建（`SET NX` 只让一个请求回源）；热点 key 逻辑过期或永不过期后台更新 |
| **缓存雪崩** | 大量 key 同时过期，或 Redis 宕机，请求全压到 DB | 过期时间加随机偏移；多级缓存（本地缓存 + Redis）；高可用部署；限流降级 |

### 9.4 大 Key / 热 Key

- **大 Key**：单个 String 过大（几百 KB 以上）或集合元素过多（几万个）。危害：网络阻塞、删除耗时、集群内存倾斜。排查：`redis-cli --bigkeys`、`MEMORY USAGE key`。
- **热 Key**：某个 key 访问 QPS 极高（秒杀商品、明星微博）。危害：单节点被打满。解决：本地缓存、key 加随机后缀分散到多个 key、读写分离。
- 预防：设计阶段定好 value 大小上限、集合分片（按 hash 分桶）和过期策略。

### 9.5 持久化：Redis 重启后数据还在吗？

两种机制，生产一般同时开启：

- **RDB**：定时把内存快照写入 `dump.rdb`，恢复快，但可能丢失最后一次快照之后的数据。
- **AOF**：把每条写命令追加到日志（`appendonly yes`），默认每秒刷盘（`everysec`），最多丢约 1 秒数据，重启时重放日志恢复。
- Redis 4.0+ 支持混合持久化（AOF 文件前半段是 RDB 快照格式）。
- 本项目 `docker-compose.yml` 的 Redis 已通过 `command: redis-server --appendonly yes` 开启 AOF，数据卷挂载在 `D:\docker\volumes\redis-test\redis`，重启容器数据不丢。

### 9.6 原子性：MULTI 事务 与 Lua 脚本

- `MULTI ... EXEC`：把多条命令打包顺序执行，中间不会插入其他客户端的命令；但它**没有回滚**（某条命令失败，其他命令仍会执行）。
- **Lua 脚本（EVAL）**：最常用！把"读 → 判断 → 写"打包成一个原子操作，如分布式锁释放（案例见 String 案例 4）、库存扣减、限流。整个脚本执行期间不会被其他命令打断。

### 9.7 内存淘汰策略 maxmemory-policy（缓存场景必知）

Redis 内存用满时怎么办？常用策略：

| 策略 | 含义 | 适用 |
| --- | --- | --- |
| `noeviction`（默认） | 写命令直接报错 | 当数据库用 |
| `allkeys-lru` | 淘汰最久未使用的 key | 纯缓存（经典） |
| `allkeys-lfu` | 淘汰访问频率最低的 key | 纯缓存（抗突发扫描，更推荐） |
| `volatile-lru` / `volatile-ttl` | 只在设置了过期时间的 key 中淘汰 | 缓存与持久数据混用 |

---

## 十、速查表（场景 → 选型）

| 业务场景 | 首选类型 | 核心命令 | 备注 |
| --- | --- | --- | --- |
| 验证码 / Token / 会话 | String + EX | `SET ... EX`、`GET`、`GETEX` | 过期自动清理 |
| 计数器 / 点赞 / 阅读量 | String | `INCR`、`INCRBY` | 单命令原子 |
| 分布式锁 | String | `SET NX EX` + Lua 释放 | 注意续期与兜底 |
| 用户信息 / 商品 / 购物车 | Hash | `HSET`、`HGET`、`HINCRBY` | 局部更新省流量 |
| 消息队列 / 任务队列 | List | `RPUSH` + `BLPOP` / `LMOVE` | 可靠需求用 Stream |
| 浏览 / 聊天历史 | List | `LPUSH` + `LTRIM` + `LRANGE` | 定长裁剪防大 key |
| 去重 / 黑名单 / 共同好友 | Set | `SADD`、`SISMEMBER`、`SINTER` | 大集合运算慎用 |
| 抽奖 / 抢券 | Set | `SRANDMEMBER` / `SPOP` | SPOP 弹出即中奖 |
| 排行榜 / 热度榜 | ZSet | `ZADD`、`ZINCRBY`、`ZREVRANGE` | 同分按字典序 |
| 延迟队列 / 滑动限流 | ZSet | `ZADD`（时间戳 score）+ `ZRANGE BYSCORE` | 取出+删除用 Lua 原子 |
| 海量签到 / 在线状态 | Bitmap | `SETBIT`、`BITCOUNT` | 1 亿 bit ≈ 12.5MB |
| 附近门店 / 距离计算 | Geo | `GEOADD`、`GEODIST`、`GEOSEARCH` | 经度在前；本质 ZSet |
| 亿级 UV 去重统计 | HyperLogLog | `PFADD`、`PFCOUNT` | 12KB 固定，误差 0.81% |
| 可靠消息队列 | Stream | `XADD`、`XREADGROUP`、`XACK` | 消费组 + ack |
| 在线广播 / 实时通知 | Pub/Sub | `PUBLISH`、`SUBSCRIBE` | 不持久化，掉线会丢 |

---

## 十一、在 Node.js 里怎么用（延伸）

`redis-test` 是 pnpm 工作区内的独立包，用到时在里面安装客户端即可（以 `ioredis` 为例）：

```bash
cd redis-test
pnpm add ioredis
```

```js
import Redis from 'ioredis'

const redis = new Redis({ host: '127.0.0.1', port: 6379 })

// 命令和 redis-cli 一一对应，参数顺序一致
await redis.set('verification:mobile:13800138000', '666888', 'EX', 300)
const code = await redis.get('verification:mobile:13800138000')

// 分布式锁：NX + EX，返回 'OK' 表示拿到锁，返回 null 表示锁被占用
const locked = await redis.set('lock:order:2001', 'token-abc', 'NX', 'EX', 10)
```

> 说明：上述示例依赖尚未安装，需要时在 `redis-test` 目录执行 `pnpm add ioredis` 即可运行。

---

## 学习建议

1. 对照本文档，在 `redis-cli` 里把每个命令敲一遍；
2. 每写一个 key，用 `TYPE` 和 `OBJECT ENCODING` 看看它变成了什么；
3. 打开 RedisInsight（http://localhost:5540）观察 key 树、数据类型和 TTL 倒计时；
4. 重点吃透**场景选型**：先想清楚"数据结构长什么样、按什么方式读写"，再选类型 —— 这是用对 Redis 的核心。
