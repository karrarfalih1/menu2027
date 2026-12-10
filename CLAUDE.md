@AGENTS.md

# menu

منيو إلكتروني للمطاعم: صفحة ويب يفتحها الزبون بمسح QR، بلا تحميل تطبيق.

- Next.js 16 (App Router) + TypeScript + Tailwind 4. اقرأ `node_modules/next/dist/docs/` قبل استعمال أي API، فهذه النسخة تختلف عن المعتاد.
- عربي ومن اليمين لليسار (`dir="rtl"`) بخط Cairo.
- كل مطعم له رابط `/<slug>`، وهو ما يُطبع في QR طاولاته.
- البيانات حالياً ثابتة في `src/lib/menu.ts` (مطعم `demo`)؛ `getRestaurant` هي نقطة الاستبدال بالباك اند حين يُبنى.
- الأسلوب: نصوص وتعليقات بالعربية، بلا تعليقات لما يشرحه الكود نفسه.
- البيجر: `src/lib/orders.ts` (المجال وانتقالات الحالة)، و`db.ts` (`node:sqlite`، ترحيلات تُضاف ولا تُعدَّل)، و`events.ts` (ناقل داخل العملية)، و`push.ts` (`notifyReady` هي نقطة إضافة أي قناة تنبيه). عدة عمليات على نفس ملف القاعدة مدعومة: `PRAGMA data_version` يُبلغ كل عملية بكتابات غيرها. التذكيرات تعمل بمؤقت داخلي وعبر `/api/cron/tick` معاً.
- مع `cacheComponents`: أي قراءة للقاعدة أو `Date.now()` في مكوّن خادم تأتي بعد `await connection()` داخل `<Suspense>`.
- الاختبارات `npm test`، عبر `scripts/test.mjs` لتفادي خلل vitest مع حرف القرص الصغير على ويندوز.
- البناء بـ `next build --webpack` وTailwind عبر `postcss.config.mjs`، وملف الإعداد `next.config.mjs` بلا TypeScript: استضافة Hostinger لا تشغّل مترجم SWC الأصلي (glibc قديم) فتعمل بنسخة WASM، وTurbopack و`next/og` لا يعملان معها، والأيقونات لذلك ملفات ثابتة في `public/icons/`.
