# أبو يامن الحبيب

تطبيق أندرويد (Capacitor) يحوّل نص الإحاطة إلى صفحات A4 رسمية بصيغة PNG، ويعمل بدون إنترنت.

- كود الواجهة: `www/` (يعمل أيضاً كموقع PWA: `npm run serve`)
- الحصول على APK: GitHub → Actions → «Build Android APK» → Artifacts → `abu-yamen-alhabib-apk`
- بناء محلي (يتطلب Android SDK و Java 21): `npm ci && npx cap sync android && cd android && ./gradlew assembleDebug`
- المعرّف: `com.abuyamen.alhabib`
