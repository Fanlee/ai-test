import { getToolName, type DynamicToolUIPart, type ToolUIPart } from 'ai'
import { formatValue } from './format'
import SendMailToolPanel from './SendMailToolPanel'
import WebSearchToolPanel from './WebSearchToolPanel'
import './ToolCallCard.css'

type AnyToolPart = ToolUIPart | DynamicToolUIPart

const TOOL_STATE_LABELS: Record<string, string> = {
  'input-streaming': '生成参数中',
  'input-available': '执行中',
  'approval-requested': '等待确认',
  'approval-responded': '已确认',
  'output-available': '已完成',
  'output-error': '执行失败',
  'output-denied': '已拒绝',
}

interface ToolCallCardProps {
  part: AnyToolPart
}

// 工具调用渲染入口：web_search 与 send_mail 交给专用面板，其余工具使用通用卡片
export default function ToolCallCard({ part }: ToolCallCardProps) {
  const toolName = getToolName(part)

  if (toolName === 'web_search') {
    return <WebSearchToolPanel part={part} />
  }

  if (toolName === 'send_mail') {
    return <SendMailToolPanel part={part} />
  }

  const input = 'input' in part ? part.input : undefined
  const isError = part.state === 'output-error'
  const isRunning = part.state === 'input-streaming' || part.state === 'input-available'
  const stateLabel = TOOL_STATE_LABELS[part.state] ?? part.state

  return (
    <div className={`tool-card${isError ? ' tool-card-error' : ''}`}>
      <div className="tool-header">
        <span className="tool-name">{toolName}</span>
        <span
          className={`tool-state${isRunning ? ' tool-state-running' : ''}${isError ? ' tool-state-error' : ''}`}
        >
          {stateLabel}
        </span>
      </div>

      {input !== undefined && (
        <details className="tool-block">
          <summary>输入参数</summary>
          <pre>{formatValue(input)}</pre>
        </details>
      )}

      {part.state === 'output-available' && (
        <details className="tool-block" open>
          <summary>执行结果</summary>
          <pre>{formatValue(part.output)}</pre>
        </details>
      )}

      {part.state === 'output-error' && (
        <div className="tool-error">{part.errorText}</div>
      )}
    </div>
  )
}
