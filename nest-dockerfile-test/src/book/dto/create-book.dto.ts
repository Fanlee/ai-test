export class CreateBookDto {
  // 书名
  title: string;

  // 作者
  author: string;

  // 简介
  description: string;

  // 价格
  price: number;

  // 库存，默认 0
  stock: number;

  // 出版日期，字符串格式（如 '2024-01-01'），service 中再转为 Date
  publishedAt: string;
}
