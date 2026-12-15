// 模拟商品库存表，key 为 SKU
const INVENTORY = {
  "SKU-001": { name: "机械键盘", stock: 42 },
  "SKU-002": { name: "无线鼠标", stock: 0 },
  "SKU-003": { name: "27 寸显示器", stock: 7 },
};

// 按 SKU 查询商品名与库存，直接返回可读文本供工具节点使用
export function getProductBySku(sku) {
  const key = String(sku ?? "").trim().toUpperCase();
  const item = INVENTORY[key];
  if (!item) {
    return `未找到 SKU 为 ${sku} 的商品`;
  }
  return `${item.name}（${key}）当前库存 ${item.stock} 件`;
}
