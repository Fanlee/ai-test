import type { DynamicToolUIPart, ToolUIPart } from 'ai'
import { formatValue } from './format'
import { readSendMailInput } from './send-mail'
import './SendMailToolPanel.css'

type AnyToolPart = ToolUIPart | DynamicToolUIPart

interface ToolStateInfo {
  label: string
  tone: 'idle' | 'running' | 'done' | 'error'
}

const STATE_INFO: Record<string, ToolStateInfo> = {
  'input-streaming': { label: '生成参数中', tone: 'running' },
  'input-available': { label: '发送中', tone: 'running' },
  'approval-requested': { label: '等待确认', tone: 'idle' },
  'approval-responded': { label: '已确认', tone: 'idle' },
  'output-available': { label: '已发送', tone: 'done' },
  'output-error': { label: '发送失败', tone: 'error' },
  'output-denied': { label: '已拒绝', tone: 'error' },
}

interface SendMailToolPanelProps {
  part: AnyToolPart
}

function MailIcon() {
  return (
    <svg
      className="send-mail-icon"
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
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <polyline points="3 7 12 13 21 7" />
    </svg>
  )
}

// 发送邮件工具调用面板：展示收件人、主题、正文与发送结果
export default function SendMailToolPanel({ part }: SendMailToolPanelProps) {
  const input = 'input' in part ? part.input : undefined
  const { to, subject, text, html } = readSendMailInput(input)
  const stateInfo = STATE_INFO[part.state] ?? { label: part.state, tone: 'idle' as const }
  const isRunning = stateInfo.tone === 'running'
  const hasContent = Boolean(to || subject || text || html)

  return (
    <section
      className={`send-mail-panel${stateInfo.tone === 'error' ? ' send-mail-panel-error' : ''}`}
      aria-label="发送邮件"
    >
      <header className="send-mail-header">
        <div className="send-mail-heading">
          <MailIcon />
          <span className="send-mail-name">发送邮件</span>
          {to && <span className="send-mail-recipient">{to}</span>}
        </div>
        <span className={`send-mail-status send-mail-status-${stateInfo.tone}`}>
          {stateInfo.label}
        </span>
      </header>

      {isRunning && (
        <div className="send-mail-loading">
          <span className="send-mail-spinner" aria-hidden="true" />
          <span>{to ? '正在发送邮件…' : '正在生成邮件参数…'}</span>
        </div>
      )}

      {hasContent && (
        <dl className="send-mail-fields">
          {to && (
            <div className="send-mail-field">
              <dt>收件人</dt>
              <dd>{to}</dd>
            </div>
          )}
          {subject && (
            <div className="send-mail-field">
              <dt>主题</dt>
              <dd>{subject}</dd>
            </div>
          )}
          {text && (
            <div className="send-mail-field">
              <dt>正文</dt>
              <dd className="send-mail-body">{text}</dd>
            </div>
          )}
          {html && (
            <div className="send-mail-field">
              <dt>HTML 内容</dt>
              <dd>
                <details className="send-mail-html">
                  <summary>查看 HTML 源码</summary>
                  <pre>{html}</pre>
                </details>
              </dd>
            </div>
          )}
        </dl>
      )}

      {part.state === 'output-available' && (
        <div className="send-mail-result">{formatValue(part.output) || '邮件已发送。'}</div>
      )}

      {part.state === 'output-error' && (
        <div className="send-mail-error">{part.errorText}</div>
      )}

      {part.state === 'output-denied' && (
        <div className="send-mail-hint">已拒绝本次发送邮件调用。</div>
      )}
    </section>
  )
}
