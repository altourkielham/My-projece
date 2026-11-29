# البنية والانتقال للنسخة التشغيلية

## هيكل الواجهة
- `src/pages/customer` — الرئيسية، المطاعم، صفحة المطعم، السلة والدفع، الطلبات، الإشعارات، الحساب، الدعم.
- `src/pages/owner` — الطلبات (تنبيه صوتي + شريط إشعار + قبول/رفض بسبب + مدة التجهيز)، الوجبات (أحجام/خيارات/خصم/كمية/إخفاء/ترتيب)، الأقسام، العروض، الدوام، التقارير، المستحقات، التواصل.
- `src/pages/admin` — نظرة عامة، الطلبات المباشرة وتفاصيلها وتعديلها المسجَّل، المطاعم والمالكون والصلاحيات، العملاء، العمولات، المستحقات، طرق الدفع، العروض العامة، الإشعارات، الشكاوى، المحادثات، سجل العمليات، الإعدادات (منها تبديل الإرسال التلقائي/بموافقة المدير).
- `src/store.ts` — **نقطة الربط الوحيدة بالبيانات**. كل دالة في `A` تقابل نقطة API (`placeOrder`, `accept`, `reject`, `setStatus`, `adminEditOrder`...). استبدل تنفيذها بطلبات للخادم دون تغيير الصفحات.

## خط سير الطلب
`placeOrder` → سجل مركزي (`orders`) + إشعار للمدير → (إرسال تلقائي: `new`) أو (`pending_admin` ثم `adminApprove`) → المطعم يقبل مع مدة التجهيز (`accepted`) → `preparing` → `ready` → `completed` (يدخل الإحصاءات والمالية) أو `rejected`/`cancelled`.
العمولة تُثبَّت على الطلب وقت إنشائه (نسبة المطعم أو الافتراضية) فلا تتغير الطلبات القديمة عند تعديل النسب.

## ما يجب تنفيذه في الخادم (مهم أمنياً)
الواجهة الحالية تعزل الأدوار على مستوى العرض فقط. في النسخة التشغيلية يجب:
1. مصادقة حقيقية (OTP عبر SMS/Firebase/Supabase Auth)، كلمات مرور مجزّأة، لا بيانات اعتماد في العميل.
2. فرض الصلاحيات في الخادم (RLS): المالك يصل فقط لصفوف `restaurant_id` الخاص به؛ العميل لطلباته؛ المدير للكل.
3. جدول `orders` بلا صلاحية DELETE لأي دور؛ تعديلات المدير عبر دالة تكتب في `audit_log`.
4. رقم الطلب من `SEQUENCE` في القاعدة، وخصم المخزون داخل معاملة (transaction).
5. الصور في تخزين كائنات (S3/Supabase Storage) بدل data URL.
6. الوقت الفعلي: WebSocket / Supabase Realtime بدل حدث `storage`؛ إشعارات Push للمالك.

## مخطط قاعدة البيانات المقترح (PostgreSQL)
```sql
settings(id, platform_name, platform_logo, brand_color, currency_code, currency_symbol, default_commission, auto_send_orders, ...)
users(id, role, name, phone UNIQUE, password_hash, active, restaurant_id NULL, permissions jsonb)
restaurants(id, name, description, logo, cover, color, color2, address, phone, hours jsonb, manual_open, prep_minutes,
            commission_rate NULL, delivery_fee, min_order, active, owner_id)
categories(id, restaurant_id, name, sort_order, visible)
products(id, restaurant_id, category_id, name, image, description, ingredients, price, discount_price, stock NULL,
         available, hidden, sort_order, sizes jsonb, option_groups jsonb)
offers(id, restaurant_id NULL, title, description, image, active, ends_at)
coupons(id, code UNIQUE, restaurant_id NULL, type, value, min_order, active, uses)
payment_methods(id, name, kind, active, details); restaurant_payment_methods(restaurant_id, payment_method_id)
orders(id, number UNIQUE DEFAULT 'ORD-'||nextval('order_seq'), customer_id, restaurant_id, status, subtotal, discount, coupon_code,
       delivery_fee, total, commission_rate, commission_amount, restaurant_net, payment_method_id, payment_status,
       address, note, prep_minutes, reject_reason, created_at)   -- no DELETE grant
order_items(order_id, product_id, name, size_name, options jsonb, qty, unit_price, note)
order_events(order_id, status, by_user, note, at)
payouts(id, restaurant_id, amount, note, at)
notifications, complaints, messages, reviews
audit_log(id, at, actor_id, role, action, target, details)
-- لاحقاً: drivers(id, user_id, ...), deliveries(order_id, driver_id, status) لنظام السائقين
```
