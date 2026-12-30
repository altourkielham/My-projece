# براق BURAQ

منصة طلب وتوصيل عربية (RTL) متعددة المتاجر: أربعة تطبيقات على خادم واحد وقاعدة بيانات واحدة، مع مزامنة لحظية.

| التطبيق | العنوان | لمن |
|---|---|---|
| الزبون | `/` | كل الزبائن |
| المتجر | `/partner/` | أصحاب المطاعم والمتاجر والصيدليات وغيرها |
| السائق | `/driver/` | السائقون |
| المدير (من اللابتوب فقط) | `/admin/` | المالك وفريق الإدارة |

## التشغيل السريع (بيئة تجريبية معزولة)
يلزم [Node.js](https://nodejs.org) نسخة LTS (22.13 أو أحدث).

```bash
npm run setup    # مرة واحدة: تثبيت وبناء
npm run demo     # ثم افتح http://localhost:4000
```
تظهر عناوين التطبيقات والحسابات التجريبية في الشاشة. الشرح الكامل، ومنه التشغيل الحقيقي و Windows والهاتف: [SETUP.md](BURAQ_FINAL_REPORT/SETUP.md).

## للمطورين
| الأمر | الوظيفة |
|---|---|
| `npm test` | اختبارات الخادم |
| `npm run typecheck` | فحص الأنواع |
| `npm run build` | بناء التطبيقات الأربعة |
| `npm start` | التشغيل الحقيقي (يقرأ `.env`، انظر `.env.example`) |
| `npm run admin:create -- --email … --name … --password …` | إنشاء حساب المالك |
| `npm run backup:restore -- <ملف>` | استعادة نسخة احتياطية |

للنشر على خادم Ubuntu مع HTTPS: `sudo bash deploy/buraq.sh install`، والشرح في [DEPLOY.md](BURAQ_FINAL_REPORT/DEPLOY.md).
للتجربة على هاتف أندرويد والرسائل من شريحتك: [PHONE.md](BURAQ_FINAL_REPORT/PHONE.md).

اختبارات المتصفح والشبكة والضغط في `e2e/`. البنية في [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)، ونتائج الاختبارات في [BURAQ_FINAL_REPORT](BURAQ_FINAL_REPORT/SUMMARY.md).
