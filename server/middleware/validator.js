/**
 * Bon Lavazza - Order Schema Validator & Anti-Spam Honeypot
 */

function validateOrderRequest(req, res, next) {
  const body = req.body || {};

  // Honeypot trap check for automated spam bots
  if (body._roastery_code && String(body._roastery_code).trim().length > 0) {
    // Bot detected: return generic pseudo-success without executing order
    return res.status(200).json({
      success: true,
      message: 'تم استلام طلبك بنجاح',
      orderId: 'LAV-BOT-BLOCKED'
    });
  }

  const customer = body.customer;
  if (!customer || typeof customer !== 'object') {
    return res.status(400).json({
      success: false,
      error: 'بيانات العميل (الاسم ورقم الهاتف والعنوان) مطلوبة لإتمام الطلب.'
    });
  }

  const name = String(customer.name || '').trim();
  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({
      success: false,
      error: 'يرجى إدخال اسم العميل بشكل صحيح (حرفين على الأقل).'
    });
  }

  const phone = String(customer.phone || '').trim().replace(/[\s-]/g, '');
  const egPhoneRegex = /^(010|011|012|015)[0-9]{8}$/;
  if (!egPhoneRegex.test(phone)) {
    return res.status(400).json({
      success: false,
      error: 'يرجى إدخال رقم هاتف محمول مصري صحيح مكون من 11 رقماً (مثال: 01012345678).'
    });
  }

  const address = String(customer.address || '').trim();
  if (address.length < 5 || address.length > 250) {
    return res.status(400).json({
      success: false,
      error: 'يرجى إدخال عنوان تفصيلي للتوصيل داخل الفيوم (مثال: المسلة - بجوار مسجد النور).'
    });
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'سلة المشتريات فارغة. يرجى اختيار المنتجات قبل تأكيد الطلب.'
    });
  }

  if (body.items.length > 30) {
    return res.status(400).json({
      success: false,
      error: 'الحد الأقصى للطلب الفردي هو 30 صنفاً. لطلبات الجملة يرجى التواصل مع إدارة المبيعات.'
    });
  }

  // Sanitized body
  req.cleanCustomer = {
    name,
    phone,
    address,
    branchId: customer.branchId || 'ring-road-1',
    branchName: customer.branchName || 'فرع الدائري (دخلة ابشواي)',
    notes: String(customer.notes || '').slice(0, 300).trim()
  };

  next();
}

module.exports = {
  validateOrderRequest
};
