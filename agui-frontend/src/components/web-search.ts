// web_search 工具相关的数据解析辅助函数

export interface WebSearchResultItem {
  index: number
  title: string
  url: string
  summary: string
  siteName: string
  siteIcon: string
  publishedAt: string
}

export interface WebSearchInput {
  query: string
  count?: number
}

// 后端 web_search 返回的格式化文本字段行，例如：标题: xxx
const FIELD_PATTERN = /^(引用|标题|URL|摘要|网站名称|网站图标|发布时间)\s*[:：]\s*(.*)$/

// 从工具入参中读取搜索关键词与结果数量
export function readWebSearchInput(input: unknown): WebSearchInput {
  if (!input || typeof input !== 'object') return { query: '' }
  const record = input as Record<string, unknown>
  const query = typeof record.query === 'string' ? record.query : ''
  const count = typeof record.count === 'number' ? record.count : undefined
  return { query, count }
}

// 解析后端 web_search 返回的格式化文本为结构化结果列表
export function parseWebSearchResults(output: unknown): WebSearchResultItem[] {
  if (typeof output !== 'string') return []

  const results: WebSearchResultItem[] = []
  let current: Partial<WebSearchResultItem> | null = null
  let inSummary = false

  const flush = () => {
    if (current && (current.title || current.url)) {
      results.push({
        index: current.index ?? results.length + 1,
        title: current.title ?? '',
        url: current.url ?? '',
        summary: current.summary ?? '',
        siteName: current.siteName ?? '',
        siteIcon: current.siteIcon ?? '',
        publishedAt: current.publishedAt ?? '',
      })
    }
    current = null
    inSummary = false
  }

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    const match = line.match(FIELD_PATTERN)
    if (match) {
      const field = match[1]
      const value = (match[2] ?? '').trim()

      if (field === '引用') {
        flush()
        current = { index: Number(value) || results.length + 1 }
        continue
      }

      if (!current) current = {}
      inSummary = false

      switch (field) {
        case '标题':
          current.title = value
          break
        case 'URL':
          current.url = value
          break
        case '摘要':
          current.summary = value
          inSummary = true
          break
        case '网站名称':
          current.siteName = value
          break
        case '网站图标':
          current.siteIcon = value
          break
        case '发布时间':
          current.publishedAt = value
          break
      }
      continue
    }

    // 摘要可能跨多行，非字段行追加到当前摘要
    if (current && inSummary) {
      current.summary = current.summary ? `${current.summary}\n${line}` : line
    }
  }

  flush()
  return results
}

// 格式化发布时间，非法日期原样返回
export function formatPublishedAt(value: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
