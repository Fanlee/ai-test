// send_mail 工具相关的数据解析辅助函数

export interface SendMailInput {
  to: string
  subject: string
  text: string
  html: string
}

// 从工具入参中读取邮件字段，流式阶段字段可能尚未完整生成
export function readSendMailInput(input: unknown): SendMailInput {
  if (!input || typeof input !== 'object') {
    return { to: '', subject: '', text: '', html: '' }
  }
  const record = input as Record<string, unknown>
  return {
    to: typeof record.to === 'string' ? record.to : '',
    subject: typeof record.subject === 'string' ? record.subject : '',
    text: typeof record.text === 'string' ? record.text : '',
    html: typeof record.html === 'string' ? record.html : '',
  }
}
