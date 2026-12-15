import './ThinkingBubble.css'

// 等待 AI 回复时的三点加载气泡
export default function ThinkingBubble() {
  return (
    <article className="message message-assistant">
      <div className="message-avatar">AI</div>
      <div className="message-body">
        <div className="thinking-bubble" aria-label="AI 正在思考">
          <span className="thinking-dot" />
          <span className="thinking-dot" />
          <span className="thinking-dot" />
        </div>
      </div>
    </article>
  )
}
