import {
  isFileUIPart,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type UIMessage,
} from 'ai'
import { code } from '@streamdown/code'
import { mermaid } from '@streamdown/mermaid'
import { Streamdown } from 'streamdown'
import 'streamdown/styles.css'
import ToolCallCard from './ToolCallCard'
import './MessageItem.css'

type MessagePart = UIMessage['parts'][number]

// Streamdown 插件：代码高亮（Shiki）与 Mermaid 图表
const STREAMDOWN_PLUGINS = { code, mermaid }

function renderPart(part: MessagePart, key: string) {
  if (isTextUIPart(part)) {
    if (!part.text) return null
    return (
      <Streamdown
        key={key}
        className="part-text"
        animated
        isAnimating={part.state === 'streaming'}
        plugins={STREAMDOWN_PLUGINS}
      >
        {part.text}
      </Streamdown>
    )
  }

  if (isReasoningUIPart(part)) {
    if (!part.text) return null
    return (
      <details key={key} className="part-reasoning">
        <summary>{part.state === 'streaming' ? '思考中…' : '思考过程'}</summary>
        <div className="reasoning-text">{part.text}</div>
      </details>
    )
  }

  if (isToolUIPart(part)) {
    return <ToolCallCard key={key} part={part} />
  }

  if (isFileUIPart(part)) {
    if (part.mediaType.startsWith('image/')) {
      return (
        <img
          key={key}
          className="part-image"
          src={part.url}
          alt={part.filename ?? '图片'}
        />
      )
    }
    return (
      <a key={key} className="part-file" href={part.url} target="_blank" rel="noreferrer">
        {part.filename ?? '文件'}
      </a>
    )
  }

  if (part.type === 'source-url') {
    return (
      <a key={key} className="part-source" href={part.url} target="_blank" rel="noreferrer">
        {part.title ?? part.url}
      </a>
    )
  }

  return null
}

interface MessageItemProps {
  message: UIMessage
}

// 单条聊天消息：按 part 类型分发渲染
export default function MessageItem({ message }: MessageItemProps) {
  const isUser = message.role === 'user'

  return (
    <article className={`message ${isUser ? 'message-user' : 'message-assistant'}`}>
      <div className="message-avatar">{isUser ? '我' : 'AI'}</div>
      <div className="message-body">
        {message.parts.map((part, index) => renderPart(part, `${message.id}-${index}`))}
      </div>
    </article>
  )
}
