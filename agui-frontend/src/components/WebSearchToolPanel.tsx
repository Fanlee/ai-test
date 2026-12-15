import type { DynamicToolUIPart, ToolUIPart } from 'ai'
import { formatValue } from './format'
import { formatPublishedAt, parseWebSearchResults, readWebSearchInput } from './web-search'
import './WebSearchToolPanel.css'

type AnyToolPart = ToolUIPart | DynamicToolUIPart

interface ToolStateInfo {
  label: string
  tone: 'idle' | 'running' | 'done' | 'error'
}

const STATE_INFO: Record<string, ToolStateInfo> = {
  'input-streaming': { label: '生成参数中', tone: 'running' },
  'input-available': { label: '搜索中', tone: 'running' },
  'approval-requested': { label: '等待确认', tone: 'idle' },
  'approval-responded': { label: '已确认', tone: 'idle' },
  'output-available': { label: '已完成', tone: 'done' },
  'output-error': { label: '搜索失败', tone: 'error' },
  'output-denied': { label: '已拒绝', tone: 'error' },
}

interface WebSearchToolPanelProps {
  part: AnyToolPart
}

function SearchIcon() {
  return (
    <svg
      className="web-search-icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  )
}

// 联网搜索工具调用面板：展示搜索关键词、执行状态与搜索结果列表
export default function WebSearchToolPanel({ part }: WebSearchToolPanelProps) {
  const input = 'input' in part ? part.input : undefined
  const { query, count } = readWebSearchInput(input)
  const stateInfo = STATE_INFO[part.state] ?? { label: part.state, tone: 'idle' as const }
  const isRunning = stateInfo.tone === 'running'
  const results = part.state === 'output-available' ? parseWebSearchResults(part.output) : []

  return (
    <section
      className={`web-search-panel${stateInfo.tone === 'error' ? ' web-search-panel-error' : ''}`}
      aria-label="联网搜索"
    >
      <header className="web-search-header">
        <div className="web-search-heading">
          <SearchIcon />
          <span className="web-search-name">联网搜索</span>
          {query && <span className="web-search-query">“{query}”</span>}
          {count !== undefined && <span className="web-search-count">最多 {count} 条</span>}
        </div>
        <span className={`web-search-status web-search-status-${stateInfo.tone}`}>
          {stateInfo.label}
        </span>
      </header>

      {isRunning && (
        <div className="web-search-loading">
          <span className="web-search-spinner" aria-hidden="true" />
          <span>{query ? '正在搜索相关网页…' : '正在生成搜索参数…'}</span>
        </div>
      )}

      {part.state === 'output-available' &&
        (results.length > 0 ? (
          <>
            <div className="web-search-summary">共 {results.length} 条搜索结果</div>
            <ul className="web-search-results">
              {results.map((item, index) => (
                <li key={`${item.url}-${index}`} className="web-search-result">
                  <span className="web-search-index">{item.index}</span>
                  <div className="web-search-result-main">
                    <a
                      className="web-search-result-title"
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {item.title || item.url || '未命名结果'}
                    </a>
                    {(item.siteName || item.publishedAt) && (
                      <div className="web-search-result-meta">
                        {item.siteName && <span>{item.siteName}</span>}
                        {item.publishedAt && (
                          <span>{formatPublishedAt(item.publishedAt)}</span>
                        )}
                      </div>
                    )}
                    {item.summary && (
                      <p className="web-search-result-summary">{item.summary}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="web-search-raw">{formatValue(part.output) || '未找到相关结果。'}</div>
        ))}

      {part.state === 'output-error' && (
        <div className="web-search-error">{part.errorText}</div>
      )}

      {part.state === 'output-denied' && (
        <div className="web-search-hint">已拒绝本次搜索调用。</div>
      )}
    </section>
  )
}
