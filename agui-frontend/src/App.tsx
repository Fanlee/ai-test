import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  DefaultChatTransport,
  isFileUIPart,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type ChatStatus,
  type UIMessage,
} from 'ai'
import { useChat } from '@ai-sdk/react'
import MessageItem from './components/MessageItem'
import ThinkingBubble from './components/ThinkingBubble'
import './App.css'

const API_BASE = 'http://localhost:3000'

const STATUS_LABELS: Record<ChatStatus, string> = {
  ready: '就绪',
  submitted: '已提交',
  streaming: '生成中',
  error: '出错',
}

// 判断消息中是否已有可渲染的内容（文本、思考过程或工具调用）
function hasRenderablePart(message: UIMessage): boolean {
  return message.parts.some((part) => {
    if (isTextUIPart(part) || isReasoningUIPart(part)) {
      return part.text.trim().length > 0
    }
    return isToolUIPart(part) || isFileUIPart(part) || part.type === 'source-url'
  })
}

function App() {
  const chatUrl = `${API_BASE}/ai/chat`

  const transport = useMemo(() => {
    return new DefaultChatTransport({ api: chatUrl })
  }, [chatUrl])

  const { messages, sendMessage, status, stop, error, clearError, regenerate } =
    useChat<UIMessage>({ transport })

  const [input, setInput] = useState('')

  const listRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const stickToBottomRef = useRef(true)

  const isBusy = status === 'submitted' || status === 'streaming'

  const submit = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || isBusy) return
    stickToBottomRef.current = true
    setInput('')
    void sendMessage({ text: trimmed }).catch(() => undefined)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submit(input)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter 发送，Shift + Enter 换行；输入法组合输入期间不触发发送
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit(input)
    }
  }

  const handleScroll = () => {
    const el = listRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  }

  // 新消息或流式输出时自动滚动到底部
  useEffect(() => {
    const el = listRef.current
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages, status])

  // 输入框根据内容自适应高度
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  const lastMessage = messages[messages.length - 1]
  const showThinking =
    isBusy &&
    (!lastMessage || lastMessage.role !== 'assistant' || !hasRenderablePart(lastMessage))

  const handleRetry = () => {
    clearError()
    void regenerate().catch(() => undefined)
  }

  return (
    <div className="chat-app">
      <header className="chat-header">
        <div className="chat-title">
          <span className="chat-title-dot" />
          AI 助手
        </div>
        <span className={`chat-status chat-status-${status}`}>{STATUS_LABELS[status]}</span>
      </header>

      <main className="chat-messages" ref={listRef} onScroll={handleScroll}>
        {messages.map((message) => (
          <MessageItem key={message.id} message={message} />
        ))}
        {showThinking && <ThinkingBubble />}
      </main>

      {error && (
        <div className="chat-error" role="alert">
          <span className="chat-error-text">请求失败：{error.message || '未知错误'}</span>
          <div className="chat-error-actions">
            <button type="button" onClick={handleRetry}>
              重试
            </button>
            <button type="button" onClick={clearError}>
              关闭
            </button>
          </div>
        </div>
      )}

      <form className="chat-form" onSubmit={handleSubmit}>
        <textarea
          ref={textareaRef}
          className="chat-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入消息，Enter 发送，Shift + Enter 换行"
          rows={1}
        />
        {isBusy ? (
          <button type="button" className="chat-button chat-button-stop" onClick={stop}>
            停止
          </button>
        ) : (
          <button type="submit" className="chat-button" disabled={!input.trim()}>
            发送
          </button>
        )}
      </form>
    </div>
  )
}

export default App
