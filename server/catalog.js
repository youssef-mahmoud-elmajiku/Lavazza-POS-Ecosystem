/**
 * Bon Lavazza - Authoritative Product Catalog & Price Engine
 * Zero-trust server-side validation against price tampering.
 */
const rawData = require('../js/data.js');

// Fast O(1) indexed lookup maps
const beansMap = new Map();
const toolsMap = new Map();

if (rawData.beans && Array.isArray(rawData.beans)) {
  for (const b of rawData.beans) {
    beansMap.set(String(b.id), b);
  }
}

if (rawData.tools && Array.isArray(rawData.tools)) {
  for (const t of rawData.tools) {
    toolsMap.set(String(t.id), t);
  }
}

/**
 * Validate and compute the authoritative server price for a single order item.
 * @param {Object} item - Client-submitted item
 * @returns {Object} Validated item with guaranteed correct price and subtotal
 */
function verifyAndPriceItem(item) {
  if (!item || typeof item !== 'object') {
    throw new Error('بيانات المنتج غير صحيحة');
  }

  const id = String(item.id || '');
  const quantity = Math.max(1, Math.min(50, parseInt(item.quantity, 10) || 1));
  const type = item.type || (beansMap.has(id) ? 'bean' : 'tool');

  if (type === 'bean') {
    const bean = beansMap.get(id);
    if (!bean) {
      throw new Error(`نوع البن المطلوب غير متاح: ${id}`);
    }

    const weight = ['quarter', 'half', 'kilo'].includes(item.weight) ? item.weight : 'quarter';
    const unitPrice = bean.prices[weight];
    if (typeof unitPrice !== 'number' || unitPrice <= 0) {
      throw new Error(`سعر وزن البن غير محدد بدقة: ${weight}`);
    }

    const weightLabels = { quarter: 'ربع كيلو (250 جم)', half: 'نصف كيلو (500 جم)', kilo: 'كيلو كامل (1000 جم)' };
    const grind = item.grind || 'حبوب بدون طحن (Beans)';
    const seasoning = item.seasoning || 'سادة بدون إضافات';

    return {
      id: bean.id,
      name: bean.name,
      type: 'bean',
      weight: weight,
      weightLabel: weightLabels[weight],
      grind: grind,
      seasoning: seasoning,
      unitPrice: unitPrice,
      quantity: quantity,
      subtotal: unitPrice * quantity,
      image: bean.image || 'assets/logo.jpg'
    };
  } else if (type === 'tool') {
    const tool = toolsMap.get(id);
    if (!tool) {
      throw new Error(`الأداة المطلوبة غير متوفرة في المتجر: ${id}`);
    }

    const unitPrice = Number(tool.price);
    if (typeof unitPrice !== 'number' || unitPrice <= 0) {
      throw new Error(`سعر الأداة غير صالح`);
    }

    return {
      id: tool.id,
      name: tool.name,
      type: 'tool',
      category: tool.category,
      unitPrice: unitPrice,
      quantity: quantity,
      subtotal: unitPrice * quantity,
      image: tool.image || 'assets/logo.jpg'
    };
  } else {
    throw new Error(`نوع المنتج غير معروف: ${type}`);
  }
}

/**
 * Validate and price an entire order payload.
 * Recomputes all totals on server.
 */
function validateOrderPayload(orderInput) {
  if (!orderInput || !Array.isArray(orderInput.items) || orderInput.items.length === 0) {
    throw new Error('السلة فارغة. يرجى اختيار المنتجات قبل المتابعة.');
  }

  const validatedItems = [];
  let subtotal = 0;

  for (const rawItem of orderInput.items) {
    const priced = verifyAndPriceItem(rawItem);
    validatedItems.push(priced);
    subtotal += priced.subtotal;
  }

  // Delivery fee logic
  const deliveryFee = subtotal >= 500 ? 0 : 15; // Free delivery over 500 EGP
  const grandTotal = subtotal + deliveryFee;

  return {
    items: validatedItems,
    pricing: {
      subtotal,
      deliveryFee,
      isFreeDelivery: deliveryFee === 0,
      grandTotal,
      currency: 'ج.م'
    }
  };
}

module.exports = {
  beans: rawData.beans,
  tools: rawData.tools,
  branchMenu: rawData.branchMenu,
  branches: rawData.branches,
  verifyAndPriceItem,
  validateOrderPayload
};
