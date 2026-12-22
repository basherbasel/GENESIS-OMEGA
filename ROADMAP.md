# خارطة طريق GENESIS-OMEGA
### النسخة الشخصية الحصرية — المهندس **بشار**

> هذه الوثيقة مملوكة و executable بواسطة **المهندس بشار** وحده.
> دورك: المهندس المنفرد (Solo Engineer) — المالك، المطوّر، المُختبر، والناشر.
> الذكاء الاصطناعي (أنا) يعمل كمساعد تنفيذي تحت إشرافك؛ القرار النهائي لك دائماً.

---

## 0. الافتراضات الشخصية (عدّلها إن اختلفت)

| العنصر | الافتراض الحالي | للتعديل |
|---|---|---|
| متاح أسبوعياً | ~10–12 ساعة (5 أيام × ساعتين) | عدّل الجدول في القسم 7 |
| الهدف الأساسي | تسليم منتج مستقر قابل للنشر + إتقان المعمارية | إن كان هدفك تعلّمياً، ركّز على القسم 8 |
| تاريخ الانطلاق | الأحد 22 نوفمبر 2026 | — |
| الأفق الزمني | 8 أسابيع (حتى 17 يناير 2027) | — |
| مستوى الألفة بالـ TypeScript | متوسط–متقدم | — |
| النشر النهائي | Docker + reverse proxy + OMEGA_API_KEY | — |

> أرسل لي أي تعديل على هذا الجدول وأُحدّث الوثيقة فوراً.

---

## 1. مبادئك الحاكمة (Bashar's Rules)

1. **لا تغيير بلا تحقق:** أي تعديل كود يُتبع بـ `npm test` و`npm run lint` في نفس الجلسة.
2. **الحقيقة من التشغيل لا من الوعود:** أؤمن بمقولة المشروع نفسها — لا أرقام اختبارات مُختلقة، ولا benchmark sans قياس حقيقي.
3. **الأمان قبل الميزة:** أي ميزة جديدة تمر على `security.ts` و`isSafeRelativePath` قبل الدمج.
4. **دورة مغلقة:** كل مشكلة تُكتشف تُسجَّل في `OMEGA_REPORT.md` وتُعالَج عبر `healer.ts` أو بيدك، ثم تُعاد إعادة التحقق.
5. **الوثيقة هي الذاكرة:** تحدّث هذا الملف بعد كل مرحلة — أنت لست مضطراً لتذكّر التفاصيل.

---

## 2. أهدافك الشخصية (KPIs بنهاية الأسبوع 8)

> **تحديث 22 نوفمبر 2026 — اكتملت المرحلة 0 والمرحلة 1 بواسطة بشار.**
> الالتزامات: `8b70564` (الهوية)، `55732f9` (توثيق المرحلة 0)، `6181f85` (اختبارات المرحلة 1).
> الكتالوج المحلي (34 نموذجاً) وعميل Ollama أُنجزا قبل المرحلة 0.

| # | الهدف | مقياس النجاح | الحالة |
|---|---|---|---|
| K1 | هوية المشروع نظيفة | `package.json` باسم `genesis-omega` وإصدار `1.0.0` | ✅ |
| K2 | معرّفات Gemini حقيقية | استبدال `gemini-4-*` بـ `gemini-3.8-flash` / `3.1-pro-preview` + `OMEGA_MODEL_*` | ✅ |
| K3 | تغطية اختبارات | `npm test` → 68/68 أخضر + 5 ملفات اختبار مخصصة | ✅ |
| K4 | CI يعمل | `ci.yml`: install + lint + test + build، و`npm run check` محلياً يشمل doctor | ✅ |
| K5 | جاهز للإنتاج | Dockerfile غير جذري + مصادقة إجبارية + rate limit | ⬜ |
| K6 | أداء متوقع | استبدال مخزن JSON بـ SQLite WAL | ⬜ |
| K7 | سجل شخصي | 8 أسابيع موثّقة في القسم 9 | ⬜ |

---

## 3. خريطة الملكية (من يفعل ماذا)

| المجال | بشار | الذكاء الاصطناعي (مساعدك) |
|---|---|---|
| القرارات المعمارية | ✅ يقرر ويوقع | يقترح البدائل مع الإيجاب/السلبي |
| كتابة الكود | ✅ يراجع ويعتمد | يولّد المسودة والاختبارات |
| التحقق والاختبار | ✅ يشغّل ويقرأ النتائج | يفسّر الفشل ويقترح الرقعة |
| الأمان والنشر | ✅ المُشغّل الوحيد | يجهّز الأوامر ويتحقق من الآثار الجانبية |
| التوثيق | ✅ صاحب الكلمة الأخيرة | يكتب المسودة بصوتك |

---

## 4. المرحلة 0 — الأساس باسمك (الأيام 1–2 · P0)

### 4.1 إعادة الهوية ✅
- [x] تعديل `package.json`: `"name": "genesis-omega"`, `"version": "1.0.0"`, `"author": "Bashar"`, `"description"`.
- [x] `metadata.json` يعكس الاسم الجديد بالفعل.
- [x] قسم Quick Start أُضيف أعلى `README.md` باسمك.
- [x] `package-lock.json` وُلّد ليعمل `npm ci` في CI.

**أمر التحقق:**
```bash
npm run lint && npm test
```

**معايير القبول:** لا أخطاء TypeScript، كل الاختبارات تمر، الاسم الجديد ظاهر في `/api/status`.

### 4.2 تصحيح عقود النماذج ✅
- [x] مراجعة وثائق Gemini الرسمية عبر Context7: `gemini-3.8-flash-lite-tts` و`gemini-3.5-transcribe` كانا صحيحين؛ `gemini-4-*` كانت معرّفات وهمية.
- [x] الاستبدال بـ `gemini-3.8-flash` (سريع)، `gemini-3.1-flash-lite` (خفيف)، `gemini-3.7-flash` (متوازن)، `gemini-3.1-pro-preview` (عميق).
- [x] تجميعها في `src/lib/gemini_models.ts` مع 7 متغيرات `OMEGA_MODEL_*`، و`src/lib/runtime_env.ts` الآمن للمتصفح.
- [x] `/api/status` يعرض المعرّفات الجديدة فعلياً.

**معايير القبول:** تحققت عبر الوثائق + `tsc` + 53 اختباراً + فحص واجهة المتصفح (صفر أخطاء console). اختبار TTS/transcribe بمفتاح حقيقي يبقى معلّقاً حتى يتوفر `GEMINI_API_KEY`.

> درس مستفاد: `routing.ts` يُستورد من الواجهة، لذا أي `process.env` فيه يكسر Vite — كل القراءات تمر الآن عبر `runtimeEnvValue()`.

### 4.3 المشروع تحت Git ✅
- [x] `git init` + `git config user.name "Bashar"`.
- [x] `.gitignore` يغطي `data/`, `dist/`, `.aistudio/`, `models/`, `voices/`, `.env*`.
- [x] أول commit فعلي: `8b70564 chore: establish genesis-omega v1.0.0 (Bashar)` — 60 ملفاً.

---

## 5. المرحلة 1 — الثقة والجودة (الأسبوع 2 · P0)

- [x] `.github/workflows/ci.yml`: `npm ci --ignore-scripts && npm run lint && npm test && npm run build` (استُبدل `doctor` بـ `build` لأن doctor يفحص أدوات Non-TypeScript غير متوفرة على CI).
- [x] اختبارات وحدات جديدة: `sandbox_runner.test.ts` (3)، `watcher.test.ts` (2)، `export_fs.test.ts` (1)، `routing.test.ts` (3)، `store_schema.test.ts` (2).
- [x] مخطط Zod في `src/lib/store_schema.ts` يستدعيه `loadStore()` في `server.ts` قبل استخدام أي حقل.

**معايير القبول:** `npm run check` → exit 0، `npm test` → 68/68، الخادم يعيد التحميل ويقرأ 8 مشاريع بعد التحقق.

---

## 6. المرحلة 2 — الأمان قبل النشر (الأسبوع 3 · P0) 🔴

- [x] `HOST=127.0.0.1` — نُفّذ في المرحلة 0 (`server.ts:104`, `.env`, `.env.example`).
- [x] backup/restore — نُفّذ في المرحلة 0 مع استعادة موثّقة في `RECOVERY.md`.
- [x] حارس `INSECURE_BINDING` يمنع الربط العام بدون مفتاح — اختبار فعلي: `HOST=0.0.0.0` → exit 1.
- [x] rate limit على `/api/projects`, `/api/voice/*`, `/api/solutions/generate` — تحقق فعلي: 200، 200، ثم 429.
- [x] عزل OS فعلي على Windows: Job Object + `CREATE_BREAKAWAY_FROM_JOB` + `KILL_ON_JOB_CLOSE`.
- [x] رفض التشغيل بدون عزل: `SANDBOX_UNAVAILABLE` صريح عند فشل المشرف.
- [x] تحقق فعلي: `spawnIsolated` التقط stdout من عملية معزولة، واختبار المتحقق الحي نجح (16/16، صفر تخطٍ).
- Docker وdocker-compose **مؤجلان** في `BACKLOG.md` بقرار صريح؛ لا يُعاد إدراجهما هنا.

**معايير القبول:** المنفذ 3000 غير مكشوف للعالم بدون مفتاح ✓، فحص الأسرار 0 تسريب ✓، عزل OS ✓ (دورة حياة العملية).

---

## 7. المرحلة 3 — التوسّع (الأسبوع 4–5 · P2)

- [x] نقل المتجر إلى SQLite WAL عبر `src/lib/store_repository.ts` مع مرآة JSON للتوافق مع backup/restore.
  - دليل فعلي: `journal=wal`, `projects=8`, `vault=3`, `watches=2` من `data/omega_store.db`.
  - 3 اختبارات: WAL، هجرة JSON، إعادة استيراد بعد restore، رفض مرآة تالفة.
- [x] بثّ مباشر عبر `/api/events` (SSE) و`src/lib/event_bus.ts`؛ `App.tsx` يشترك بدل التحديث المتكرر.
  - دليل حي: `event: ready` ثم `event: state` بعد كل عملية تعديل (حالتا state مُلاحظتان).
  - 4 اختبارات event bus + بث SSE فعلي عبر http.
- [x] طابور worker عبر `src/lib/job_queue.ts` + `POST /api/jobs` و`GET /api/jobs/:id`.
  - دليل حي: `jobId=1` انتقل إلى `done` وأنشأ المشروع `#9` (97/100, verified)، وعدد المشاريع 8←9.
  - أحداث `event: job` ظهرت 3 مرات على SSE (queued/running/done).
  - 3 اختبارات: تسلسل بلا تداخل، فشل لا يوقف الطابور، أحداث الحالة.

**معايير القبول:** إنشاء مشروع مع 24 نطاقاً لا يسبب timeout، والسجلات تظهر لحظياً.

---

## 8. المرحلة 4 — التمييز الشخصي (الأسبوع 6–8 · P2/P3)

- [x] لوحة قياسات `DashboardView` من `dashboard_metrics.ts` — أشرطة CSS بلا مكتبة رسوم.
  - دليل حي من الواجهة: 10 مشاريع، 9 مُتحقّقة، متوسط 95.5/100، 103 اختبار، 503 RPS، توزيع python:8/go:1/cobol:1.
  - 3 اختبارات تجميع نقية (حالة فارغة، تجميع، قياسات/إصلاح).
- [x] تصدير PDF عبر `@media print` + زر `window.print()` في `report/html`، ورابط «حفظ PDF» بـ `?print=1`.
  - دليل حي: `has_print_button=True`, `has_media_print=True`, `has_title=True`.
  - حد صريح: PDF يولّده محرك طباعة المتصفح، لا مولّد PDF أصلي — انظر `LIMITATIONS.md`.
- [x] مفتاح لغة عربي/إنجليزي عبر `i18n.ts` + زر في `TopNav` + حفظ في `localStorage`.
  - دليل E2E: التبديل إلى `Production line` ثم `Dashboard` ثم العودة إلى `خط الإنتاج`، و`dir=ltr` أثناء الإنجليزية.
- [x] اختبار Playwright E2E — `e2e/studio.spec.ts` + `playwright.config.ts`، 5/5 ناجح على chromium.

---

## 9. الجدول الأسبوعي لبشار (8 أسابيع)

| الأسبوع | التركيز | المخرج القابل للتسليم |
|---|---|---|
| 1 | المرحلة 0 | v1.0.0 مُسمّى بـ Bashar + Git |
| 2 | المرحلة 1 | CI أخضر + اختبارات موسّعة |
| 3 | المرحلة 2 | ربط آمن + rate limit + عزل Job Object (بلا Docker) |
| 4 | المرحلة 3 (SQLite ✅) | `omega_store.db` بـ WAL + مرآة JSON |
| 5 | المرحلة 3 (SSE + طابور) | سجلات لحظية + لا timeouts |
| 6 | المرحلة 4 (لوحة + PDF) | Dashboard |
| 7 | المرحلة 4 (E2E) | 5 اختبارات Playwright + لوحة + PDF |
| 8 | مراجعة نهائية | إصدار 1.0.0 جاهز للنشر + توثيق |

### روتينك اليومي (ساعتان)
```
20 د  مراجعة سجل الإنجازات + اختيار مهمة واحدة من القائمة
60 د  تنفيذ المهمة (أنا أوبّخ المسودة، أنت تراجع وتعتمد)
20 د  npm test + npm run lint
20 د  تحديث هذه الوثيقة + كتابة ما تعلّمته
```

---

## 10. مسارك الشخصي في إتقان المعمارية

خلال التنفيذ، ركّز على فهم هذه الملفات بعمق (هي جوهر المشروع):
1. `server.ts` — خط الأنابيب وكيف تُرسم القرارات.
2. `verifier.ts` + `healer.ts` — فلسفة "التحقق الحقيقي" والتحسين المُقاس.
3. `security.ts` + `watcher.ts` — حماية الحدود بين النظام والمستخدم.
4. `piper_tts.ts` + `cognitive.ts` — الواجهة الصوتية كمنتج لا كإضافة.

---

## 11. سجل إنجازات بشار (املؤه بعد كل أسبوع)

| الأسبوع | ما أنجزته | ما تعلّمته | عائق واجهك | القرار المتخذ |
|---|---|---|---|---|
| 1 | — | — | — | — |
| 2 | — | — | — | — |
| 3 | — | — | — | — |
| 4 | — | — | — | — |
| 5 | — | — | — | — |
| 6 | — | — | — | — |
| 7 | — | — | — | — |
| 8 | — | — | — | — |

---

## 12. مخاطر شخصية وتخفيفها

| الخطر | التأثير | التخفيف |
|---|---|---|
| أنت نقطة فشل وحيدة (Bus factor = 1) | توقف المشروع بغيابك | وثّق كل قرار في هذه الوثيقة و`README` |
| الإرهاق من مهام الأمان | ملل وانقطاع | روتين الساعتين + مكافأة أسبوعية (مراجعة الإنجاز) |
| ثقة عمياء في مخرجات الذكاء الاصطناعي | أخطاء صامتة | "لا تغيير بلا تحقق" — القاعدة رقم 1 |
| نسيان أسماء النماذج الحقيقية | فشل صامت في TTS | أدرجها في اختبار CI (المرحلة 1) |

---

## 13. خطة الشركة البرمجية — الحالة الآن

> أرقام الأقسام 13–14 لقطات تاريخية وقت كتابتها؛ المصدر الحالي المعتمد للأرقام هو `INVENTORY.md` والقسم 15 أدناه (آخر تحديث 2026-12-22).

الشركة هنا تعني **نظاماً قابلاً للتدقيق والتكرار**، لا فريقاً ولا نشراً سحابياً. الأساس جاهز:

| الركن | الحالة | الدليل |
|---|---|---|
| هوية وإصدار | ✅ | `package.json` → `genesis-omega@1.0.0`, author `Bashar` |
| مستودع وتاريخ | ✅ | 116 التزاماً حتى `53ce1fd` (طبقات الأعمال الأربع + الحفظ الدائم + لوحة التشغيل) |
| بوابات جودة | ✅ | `npm run check` → `critical 9/9`, `npm test` → 386 حالة (382 ناجح + 4 POSIX متخطّاة على Windows)، E2E 18/18، و`npm run pre-delivery` → `PRE_DELIVERY_READY` |
| طبقات الأعمال الأربع | ✅ | استقبال وتسعير (`intake`)، حزمة تسليم واعتماد بشري (`release`)، فوترة وطلبات تغيير وملكية (`billing`)، ودعم SLA وإغلاق CI وما قبل التسليم (`support`) — مع سطح تشغيل HTTP `/api/agency/*` في `src/lib/agency_routes.ts`، وحفظ دائم في `data/agency-*.json` عبر `src/lib/agency_store.ts`، ولوحة تشغيل ثنائية اللغة `src/components/AgencyView.tsx` — `docs/business-operations-layers.md` |
| أمان حدودي | ✅ | `INSECURE_BINDING`, rate limit, check-secrets، Job Object (Windows) و`bwrap`/Seatbelt (POSIX) مع قصر القراءة على المسارات المنسّقة وworkspace و`network: 'isolated'` افتراضياً |
| نسخ واستعادة | ✅ | `RECOVERY.md` → `last successful restore: 2026-11-22` |
| توثيق | ✅ | 15 ملفاً في الجذر + 3 في `docs/` (منها `INVENTORY.md` — جرد بالأوامر، و`docs/business-operations-layers.md` — مرجع الطبقات الأربع) |
| CI | ✅ | `ci.yml`: lint + test + `doctor --ci` + build؛ و`npm run ci:closure` يقيّم أخضر `verify-macos-sandbox` على `346cf00` مع توثيق فجوة القراءة |
| إثبات تسليم خارجي | ⬜ | `PROOF.md` — لا مستلم بعد |

### الخطوات التالية بترتيب صارم (واحدة في كل جلسة)

1. ~~**المرحلة 3أ** — مخزن SQLite WAL مع طبقة repository واختبار هجرة.~~ ✅ منجز.
2. ~~**المرحلة 3ب** — بث SSE بدل `hydrateAll()`.~~ ✅ منجز (`/api/events`).
3. ~~**المرحلة 3ج** — طابور worker بمعرّف مهمة وحالة.~~ ✅ منجز.
4. ~~**المرحلة 4أ** — لوحة قياسات من `/api/status` و`/api/projects`.~~ ✅ منجز (`DashboardView`).
5. ~~**المرحلة 4ب (PDF)**~~ ✅ منجز عبر طباعة المتصفح. E2E ولغة ثانية مؤجلان بقرار موثّق.
6. ~~**ربط `llama-bridge` بخط الإنتاج**~~ ✅ منجز عبر `local_synthesis.ts` واختيار في `server.ts` — **دون لمس `ai_pipeline.ts`**.

**قاعدة:** لا تُبدأ خطوة قبل أن يمر `npm run check` ويُحدَّث `INVENTORY.md` والالتزام في نفس الجلسة. Docker و24 نطاقاً ونشر سحابي مؤجلة بقرار في `DECISIONS.md` و`BACKLOG.md`.

## 14. الخريطة الكاملة والحقيقية بعد الإصلاحات (لقطة تاريخية عند إغلاق v5.0)

### 14.1 حالة المراحل

| المرحلة | الحالة | المخرج الموثّق |
|---|---|---|
| 0 — الأساس | ✅ | هوية `genesis-omega@1.0.0`، Git، 15 ملف توثيق، backup/restore، doctor، check-secrets |
| 1 — الثقة | ✅ | CI: lint + test + `doctor --ci` + build؛ 22 ملف اختبار |
| 2 — الأمان | ✅ | `INSECURE_BINDING`، rate limit، Job Object مع `CREATE_SUSPENDED`، فحص أسرار 0 |
| 3أ — المخزن | ✅ | `omega_store.db` بـ WAL + مرآة JSON، هجرة وإعادة استيراد مُختبرتان |
| 3ب — البث | ✅ | `/api/events` SSE: ready/state/job + heartbeat |
| 3ج — الطابور | ✅ | `POST /api/jobs`، states مرئية، عامل تسلسلي واحد |
| 4أ — اللوحة | ✅ | `DashboardView` بـ CSS خالص من `dashboard_metrics.ts` |
| 4ب — PDF | ✅ | `@media print` + `window.print()` + رابط `?print=1` |
| 5 — ربط الجسر المحلي | ✅ | `local_synthesis.ts`، `engine=ollama-local` حياً، `ai_pipeline.ts` لم يُلمس |
| 4ج — E2E | ✅ | 11 اختبارات Playwright حقيقية (`npm run test:e2e`) |
| 5 — الحوار الصوتي | ✅ | `VoiceHud` + `voice_dialogue` + STT محلي + Piper ثنائي اللغة |
| 4د — لغة إنجليزية | ✅ | `i18n.ts` + زر تبديل + اختبار E2E |

### 14.2 خريطة الملفات (158 ملف متتبع — لقطة إغلاق v5.0؛ الجرد الحالي في `INVENTORY.md`)

| المسار | Count | الوظيفة |
|---|---|---|
| `server.ts` | 1 | Express + كل المسارات + SSE + طابور المهام + خط الإنتاج + الحوار الصوتي |
| `src/App.tsx` + `main.tsx` + `index.css` | 3 | إدارة الواجهة والتنقل والبث المباشر |
| `src/components/` | 12 | Studio / Dashboard / Vault / Watch / Migration / Catalog / Export / HUD / VoiceHud / Nav / Auth / Enterprise |
| `src/lib/` | 91 | وحدات إنتاج + 33 اختباراً + `i18n.ts` بـ 536 مفتاحاً + `voice/` (4) + `security/` (3) + `runtime/` (3) + `re_lab/` (2) + وحدات v3/v4 |
| `scripts/` | 8 | backup / restore / doctor / check-secrets / Job Object / bootstrap.ps1 / bootstrap.sh / vosk adapter |
| `.github/workflows/ci.yml` | 1 | بوابات CI الأربع |
| جذر المشروع | 27 | توثيق + LICENSE + CONTRIBUTING + إعدادات + مرآة المتجر + حزمة التأمينات |

### 14.3 الخوارزميات الصحيحة المطبّقة

| المشكلة | الحل | الدليل |
|---|---|---|
| سباق التفريخ قبل الإسناد | `CREATE_SUSPENDED` ثم `ResumeThread` بعد `AssignProcessToJobObject` | اختبار قتل الأحفاد ناجح |
| ACCESS_DENIED عند الإسناد اللاحق | `CREATE_BREAKAWAY_FROM_JOB` وإنشاء العملية داخل الـ Job | `ATTACHED alive=True` |
| قفل ملفات السجل | `FILE_SHARE_READ\|FILE_SHARE_WRITE` + `bInheritHandle` | التقاط `ALIVE` من stdout |
| فقدان الحالة عند الاستعادة | مرآة JSON + مقارنة hash عند الإقلاع | اختبار `Restored JSON` |
| تضخم الذاكرة في limiter | تقليم دوري كل 128 فحص | `rate_limit.test.ts` |
| تداخل التوليد الثقيل | طابور أحادي العامل | `maxInFlight=1` |
| توليد محلي بلا قفل | `local_synthesis.ts` يمر عبر `llama-bridge` لا عبر عميل مباشر | `engine=ollama-local` للمشروع #11 |

### 14.4 البوابات والأوامر

```
npm run lint        → tsc --noEmit
npm test            → 154 pass / 0 fail / 0 skipped
npm run check       → lint + test + check:secrets + doctor = exit 0
npm run doctor      → critical 9/9
npm run doctor -- --ci → 4/4 مُنفَّذ + 5 مُعلَن تخطيها
npm run backup      → MANIFEST + retention 30
npm run restore -- <dir> --yes → RESTORE_OK
```

### 14.5 ما لا يُعدّ منجزاً عن قصد

- عزل الشبكة/الملفات داخل الـ Job (دورة الحياة فقط) — لقطة v5.0؛ أُضيف لاحقاً عزل POSIX عبر `bwrap`/Seatbelt في القسم 15.
- مولّد PDF أصلي (الطباعة تتم في المتصفح).
- لا شيء من بنود الخارطة متبقٍ؛ المؤجلات خارج الخارطة موثّقة في `BACKLOG.md` و`DECISIONS.md`.
- Docker و24 نطاقاً ونشر سحابي (قرار `DECISIONS.md`).
- إثبات تسليم خارجي (`PROOF.md` فارغ من التسليم).

## 15. v2.0 — Autonomous Software House (خارطة جديدة)

الانتقال من استوديو توليد إلى شركة برمجيات محلية بالكامل، فوق خط الأساس `0b0d1b5`، دون لمس `ai_pipeline.ts`.

| المرحلة | الحالة | الوحدات |
|---|---|---|
| **1 — العقول المحلية وفهرس المستودعات** | ✅ منجزة | `brains/brain_registry.ts` · `brains/repo_indexer.ts` · `brains/surgical_patcher.ts` + 4 اختبارات |
| **2 — محرك الشركة والأقسام العشرة** | ✅ منجزة | `enterprise/departments.ts` · `enterprise/work_order_engine.ts` · `EnterpriseView.tsx` + 4 اختبارات |
| 3 — صيانة المشاريع القائمة | ✅ منجزة | `enterprise/repo_ingest.ts` · `local_synthesis.synthesizeTextWithBridge` · لوحة الصيانة في `EnterpriseView.tsx` |
| 4 — الجاهزية مفتوحة المصدر | ✅ منجزة | `LICENSE` · `CONTRIBUTING.md` · `SECURITY.md` · `scripts/bootstrap.ps1/.sh` · شلّ ثنائي اللغة بالكامل · 10 اختبارات E2E |
| 5 — الحوار الصوتي ثنائي اللغة | ✅ منجزة | `voice/voice_dialogue.ts` · `voice/offline_stt.ts` · `VoiceHud.tsx` · 10 اختبارات + E2E حواري |
| v3 الجزء 1 — الرسم/Build Radius، مجلس المراجعة، مقياس الدقة | ✅ منجزة | `brains/dependency_graph.ts` · `enterprise/peer_review_council.ts` · `enterprise/precision_verifier.ts` + 9 اختبارات |
| v3 الجزء 2 — تلوث، سجل مشفّر، pair-programmer، واجهات v3 | ✅ منجزة | `security/taint_scanner.ts` · `security/audit_ledger.ts` · مسارات `/api/security/*` · لوحات Enterprise v3 + 4 اختبارات |
| v4.0 — عقول omega، تثبيت هلوسة، كاش SHA-256، مرونة، قياسات | ✅ منجزة | `models/brains/Modelfile.*` · `anti_hallucination.ts` · `runtime/fast_cache.ts` · `runtime/resilience_guard.ts` · `/api/runtime/metrics` + 8 اختبارات |
| v5.0 — 7 أقسام R&D عميقة، معمارية 3 طبقات، مختبر هندسة عكسية | ✅ منجزة | `deep_tech_divisions.ts` · `re_lab/binary_inspector.ts` · `/api/enterprise/deep-tech` · `/api/re/*` + 8 اختبارات |
| v6 الجزء 1 — المصنع التجاري: 8 مخططات، تفكيك مايكر، تسعير ثلاثي العملات | ✅ منجزة | `commercial/blueprint_factory.ts` · `blueprint_sources.ts` · `decomposer.ts` · `proposal_engine.ts` · `/api/commercial/*` + 16 اختباراً |
| v6 الجزء 2 — فرقة المتخصصين البرمجيين ثنائية اللغة والموزّع المُحكم | ✅ منجزة | `fleet/capability_matrix.ts` · `agent_roster.ts` · `router.ts` · `dispatcher.ts` · `/api/fleet/*` · لوحة `EnterpriseView` + 23 اختباراً (بعد عزل المراقبين) + E2E خامس عشر |
| v6 الجزء 3 — المنسّق الكامل: تفكيك → توجيه → تنفيذ معزول → تحقق OS → اعتماد/تراجع ذري | ✅ منجزة | `orchestrator/v6_pipeline.ts` · `verification.ts` · `/api/v6/execute-ticket` · `/api/v6/execute-batch` · لوحة `enterprise-v6` + 12 اختباراً (تحصين الإلغاء/المهلة/شجرة العمليات/DAG/عزل المراقبين) + E2E سادس عشر |
| v6.1 — الباني المستقل offline والقوانين الأساسية | ✅ منجزة | `orchestrator/core_laws.ts` (4 قوانين) · `runtime/memory_guard.ts` (2GiB/512KiB/1MiB) · `omega_standalone_builder.ts` (10 أنواع أهداف + أكثر من 45 قالب لغة) · `omega_math_and_polyglot.ts` · `omega_company_engine.ts` · `omega_workspace_verifier.ts` · `omega_artifact_runner.ts` · `omega_project_blueprint.ts` · 3 واجهات CLI · `scripts/omega_run.ps1` + 79 اختباراً |
| عزل POSIX (PR #1 المدمج) | ✅ منجزة | `os_sandbox.ts`: `bwrap` على Linux و`sandbox-exec` (Seatbelt) على macOS مع `network: 'isolated'` افتراضي و`host` صريح للمعاينة فقط، probe إقلاع و`SANDBOX_UNAVAILABLE`، `docs/sandbox-threat-model.md`، ومهمتا CI `verify`/`verify-macos-sandbox` مع `OMEGA_REQUIRE_SANDBOX_E2E=1`؛ الدمج `3b0a208` فوق `c50f6d5` |
| v6 — شفاء مغلق محدود عند فشل التحقق الحقيقي | ✅ منجزة | `v6_pipeline.ts`: جولتان كحد أقصى، 6 مرشحات/جولة، ≤8 ملفات و500KB، ≤6 مراحل إعادة تحقق، تغييرات ضمن أهداف التذكرة فقط، إعادة تحقق إلزامية، وتدقيق `v6.healing`؛ + 5 اختبارات في `v6_pipeline.test.ts` (المجموع 17، منها اختبارا ميزانية خريطة الملفات ورفض الشفاء) |
| تحصين قراءة POSIX وميزانية خريطة ملفات v6 | ✅ منجزة | `os_sandbox.ts`: جذر tmpfs فارغ بلا `--ro-bind / /`، `--ro-bind-try` لمسارات نظام/سلسلة أدوات منسّقة ومدخلات `/etc` محددة، قاعدة `file-read*` واحدة محصورة على macOS بلا `/System/Volumes/Data` أو `/Users`، `readOnlyPaths` مع رفض الجذر وتقليم التكرارات، وجذور مشتقة من الملف التنفيذي/`node_modules`؛ `readWorkspaceFileMap` بحدود 512KiB/ملف و1MiB سياق و2GiB RSS؛ +3 اختبارات (المجموع 298 حالة)، تحقق Linux محلي عبر WSL (10/0/5 و1/1)، وتحقق CI macOS ينتظر الدفع |
| تحقق ما بعد الدمج والتحصين | ✅ منجز | 2026-12-18: `lint` بلا أخطاء، 298 حالة (294 ناجح + 4 POSIX متخطّاة على Windows)، E2E 16/16، `build` ناجح، `SECRETS_OK findings=0 scanned=192`، doctor 9/9، `doctor --ci` 4/4 + 5 متخطّاة، `omega_run.ps1 -Mode test` 72/72، و`src/lib/ai_pipeline.ts` غير ملموس |
| **طبقات الأعمال الأربع (v2.1): استقبال، حزمة تسليم واعتماد، فوترة وملكية، دعم وإغلاق CI** | ✅ منجزة | `intake/intake_engine.ts` · `release/release_packager.ts` · `billing/ledger_store.ts` + `billing_ledger.ts` · `support/support_desk.ts` + `ci_closure.ts` + `pre_delivery.ts` · `scripts/pre_delivery_check.ts` + `scripts/ci_closure_report.ts` · `docs/business-operations-layers.md` و`OPS.md` + 61 اختباراً في المجلدات الأربعة + `agency_store.test.ts` (7) + `agency_flow.test.ts` التكاملي |
| **سطح تشغيل الطبقات عبر HTTP + الحفظ الدائم + لوحة التشغيل** | ✅ منجز | `src/lib/agency_routes.ts` يُستدعى من `server.ts` قبل مُعالج 404 الخاص بـ `/api` وينشر ~20 مساراً تحت `/api/agency/*` (استقبال، حزمة واعتماد، دفتر الفوترة وتصديره، فحص الملكية، تذاكر دعم، إغلاق CI) بفشل مغلق 400/404/409/422/500 وسجل تدقيق لكل تعديل، مع قراءة السجلات المحفوظة؛ `src/lib/agency_store.ts` مخزن مجموعة عام يكتب ذرّياً (`.tmp` ثم `rename`) في `data/agency-{intake,release,support}.json` ويعيد تحقق كل سجل عند القراءة والكتابة؛ `src/components/AgencyView.tsx` لوحة بأربعة تبويبات تقرأ `GET /api/agency/*`؛ `agency_routes.test.ts` (13 اختباراً على HTTP حقيقي بما فيها إعادة قراءة بعد إعادة التشغيل) + اختبار Playwright في `e2e/studio.spec.ts` ينشئ سجلاً في كل طبقة ثم ينظّفه من `data/` |
| تحقق الطبقات الأربع | ✅ منجز | 2026-12-19: `lint` بلا أخطاء، `npm test` 360 حالة (356 ناجح + 4 POSIX متخطّاة + 0 فاشل)، E2E 17/17، `npm run build`، `SECRETS_OK findings=0 scanned=192`، `npm run pre-delivery` → `PRE_DELIVERY_READY` (check + build + e2e + secrets)، `npm run ci:closure` يقرأ `git rev-list` (115 التزاماً حتى `346cf00`) و`docs/sandbox-threat-model.md`، و`git diff --name-only -- src/lib/ai_pipeline.ts` فارغ |

**ما أُنجز فعلياً في المرحلة 1:**
- 4 ملفات عقول (`architect`, `coder`, `healer`, `auditor`) ببارامترات حتمية (temperature 0.05–0.25، num_ctx 4096–8192) وعقود نظام، مع اختيار نموذج Ollama مثبّت فقط — لا معرّف سحابي واحد.
- فهرس رموز حقيقي بلا تبعيات يغطي TS/JS وPython وGo وRust وC/C++ وJava وC# مع نطاقات أسطر وميزانية رموز `formatIndexForPrompt`.
- ترقيع جراحي `SEARCH/REPLACE` بحماية مسارات، تفريق حالة غموض، تحقق JSON/أقواس، وتراجع ذري للدفعة كاملة.
- اختبار يقرأ ملفات الوحدات الثلاثة ويؤكد خلوّها من أي client سحابي.

**ما أُنجز فعلياً في المرحلة 2:**
- 10 أقسام هندسية بعقود وبوابات تحقق صارمة وتصنيف حتمي (كلمات مفتاحية موزونة + مطابقة رموز كاملة لمنع `ui` من مطابقة `fluid`)، وربط كل قسم بدور عقل محلي.
- آلة حالة persisted لـ أوامر العمل: `BACKLOG → SPEC_BLUEPRINT → IMPLEMENTATION → OS_VERIFICATION → SECURITY_AUDIT → SELF_HEALING → VERIFIED_COMMIT` مع `FAILED_CLOSED` يسجّل رمز الخطأ والمرحلة.
- كل انتقال يُحفظ في SQLite (meta key `workOrders`) ويُبث عبر موضوع `work_order` على `/api/events`؛ المسارات: `GET/POST /api/enterprise/work-orders` و`GET /api/enterprise/work-orders/:id` و`POST .../:id/run` و`GET /api/enterprise/departments`.
- التحقق من مسار الكتابة داخل مساحة العمل (`isSafeRelativePath` + فحص الانزلاق)، وفحص أسرار حقيقي `scanSecretsAndSecurity`، ودورة شفاء حقيقية عبر `healProject` ثم إعادة تحقق — بلا أي fallback سحابي.
- 4 اختبارات: دقة التصنيف، تقدم كامل بتحقق OS حقيقي (`node --check`)، فشل مغلق لخطأ الجسر (`MODEL_NOT_FOUND`)، ورفض مسار `../` قبل أي كتابة. E2E أصبح 8/8 (و10/10 بعد المرحلتين 3 و4).

**ما أُنجز فعلياً في المرحلة 3:**
- استيعاب مستودع قائم بقراءة فقط: رفض جذور النظام و`..` والمسارات النسبية غير الآمنة قبل أي قراءة، مشي محدود (4000 ملفاً/96MB) بلا تتبّع symlink، ومانيفست SHA-256 لكل ملف، مع نسخة معزولة مؤقتة تُحذف دائماً في `finally`.
- تدقيق أساس حقيقي: تنفيذ OS فعلي للتحقق (`node --check`…) + فحص أسرار/ثغرات ساكن عبر `scanSecretsAndSecurity` + درجة من `computeHealingScore`، وكل مرحلة تُبث على موضوع `ingest` في `/api/events`.
- تطوّر/تحصين ذرّي: ترقيع `SEARCH/REPLACE` من الجسر المحلي (فشل مغلق بلا سحابة) يُطبَّق داخل النسخة المعزولة فقط، ثم تحقق OS وإعادة فحص وشفاء حقيقي عبر `healProject`، وبوابة ترقية ترفض أي انخفاض درجة أو سرّ جديد أو تراجع اختبارات — وإلا تبقى الملفات الأصلية ببايتاتها الحرفية.
- المسارات: `POST /api/enterprise/ingest` (تدقيق) و`POST /api/enterprise/ingest/evolve` (مع `harden-only`/`develop-feature`/`full-evolve` وcommit اختياري) و`GET /api/enterprise/ingest/runs` (20 عملية محفوظة في meta `ingestRuns`)، مع لوحة صيانة في `EnterpriseView.tsx` تعرض المراحل المباشرة وسجل العمليات.
- 6 اختبارات وحدة تعمل على مستودعات حقيقية: حارس المسار، مانيفست SHA-256 وتدقيق أساس بتشغيل `node --test` فعلي، ترقية ذرّية تحسّن الدرجة مع فحص بايتات الملفات غير المعدّلة، فشل مغلق عند تراجع الاختبارات أو `TIMEOUT` الجسر، وسجل تدقيق persists مع رفض جذور النظام. E2E التاسع ينفّذ تدقيقاً حقيقياً ويرفض `C:\Windows\System32` بـ 400 ويعرض اللوحة.

**ما أُنجز فعلياً في المرحلة 4:**
- حوكمة:`LICENSE` (MIT باسم بشار باسل المدلل، 2026)، `CONTRIBUTING.md` (خريطة معمارية، قاعدة عدم تعديل `ai_pipeline.ts`، سياسة محلية/فشل مغلق، بوابة `tsc`/`npm test`/`npm run test:e2e`/`npm run check`، قائمة PR)، وتوسيع `SECURITY.md` بنموذج التهديد المحلي وحواجز المسارات والبيئة المعقّمة والمصادقة والإبلاغ عن الثغرات.
- تهيئة صفرية عبر `scripts/bootstrap.ps1` (Windows 5.1/7+) و`scripts/bootstrap.sh` (POSIX): تحقق Node≥20، فحص Ollama على `OLLAMA_HOST` (الافتراضي `http://127.0.0.1:11434`)، `npm install`، `npm run doctor` لتقرير 18 بيئة، ثم `npm run check` وطباعة `OMEGA_LOCAL_FIRST=1 npm run dev`. سحب النماذج (`qwen2.5-coder:1.5b` و`3b`) لا يحدث إلا بعلم صريح (`-PullModels`/`--pull-models`)؛ لا PATH ولا أسرار في السكربتات.
- شلّ ثنائي اللغة بنسبة 100%: 425 مفتاحاً في `i18n.ts` تغطي كل العروض والأزرار والحقول والحالات الفارغة والتلميحات (Studio، Export، HUD، Catalog، Watch، Vault، Migration، Auth، Enterprise، Dashboard) مع `dir` و locale ديناميكيين. اختبار E2E عاشر يبدّل اللغة عبر كل العروض بما فيها أوامر الشركة وصيانة المستودعات.
- توثيق متزامن: `INVENTORY.md` (122 ملفاً، 27 ملف اختبار، 115 حالة، 10 E2E)، `ARCHITECTURE.md`، `LIMITATIONS.md`، `OPS.md`، `README.md` مع أوامر التهيئة ومسارات `/api/enterprise/*`.

**ما أُنجز فعلياً في المرحلة 5:**
- `src/lib/voice/voice_dialogue.ts`: كشف لغة المتحدث بـ Unicode حتمي، توجيه نوايا عربي/إنجليزي إلى أوامر عمل حقيقية (`WorkOrderEngine`)، وتدقيق/تحصين مستودعات بعد `validateRepoRoot`، وإصلاح ذاتي، وتبديل لغة، وحالة أدوات، وملخص أوامر. الحوار العام يمر عبر `synthesizeTextWithBridge()` → `llama-bridge.generate()` ببرنامج نظام بلغة المتحدث، `numCtx/numPredict` محدودين، 60 ثانية، AbortSignal، وأكواد خطأ صريحة بلا سحابة.
- Piper ثنائي اللغة: `OMEGA_PIPER_MODEL_AR`/`OMEGA_PIPER_MODEL_EN` مع اكتشاف `ar_*`/`en_*`، اختيار النموذج حسب `lang`، تخزين WAV بـ SHA-256 يشمل اللغة والنموذج، وتطهير بيئة العملية الفرعية من مفاتيح `API_KEY/TOKEN/SECRET/PASSWORD/AUTH`.
- `POST /api/voice/converse` ينفّذ الحوار، يولّد Piper WAV إن توفر، ويبث حدث `voice` على `/api/events`. `POST /api/voice/transcribe` محلي فقط (Whisper/Vosk) بسقف 8MB وملفات مؤقتة تُحذف، و`503 STT_NOT_CONFIGURED` عند غياب المحرك. `/api/status` يعرض `voice.offline_stt_ready` و`voice.bilingual_tts`.
- `VoiceHud.tsx`: اختيار `Auto/العربية/English`، Push-to-Talk ومحادثة مستمرة، Barge-In يوقف الصوت ويُلغي الطلب، مؤشرات الحالة والمحرك، سجل الحوار، وحقل نص بديل؛ كل التسميات في `i18n.ts` (469 مفتاحاً).
- 10 اختبارات صوتية + E2E حادي عشر يجري جولة عربية وإنجليزية فعلية عبر `/api/voice/converse` ويتحقق من بث `voice`.

**ما أُنجز فعلياً في v3 الجزء 1:**
- `brains/dependency_graph.ts`: رسم موجّه حقيقي فوق `repo_indexer` يغطي 14 لغة، حلّ استيرادات relative/module/include، كشف دورات حتمي، ترتيب طوبولوجي مع بقاء العقد الدوّارة ظاهرة، ونطاق انفجار (مباشر/متعدٍ) مع `buildFocusedContextSlice()` محدود بالرموز. الفهرِس يدعم الآن PHP/Ruby/Lua/Dart/Fortran/Pascal/COBOL.
- ربط المخطط بـ `repo_ingest.ts`: قبل التوليد يُختار ملف هدف من نتائج التدقيق ويُمرّر سياق المتأثرين فقط إلى `coder`/`healer`، ويُسجَّل عدد المتأثرين والدورات في سجل الجريمة.
- `enterprise/peer_review_council.ts`: فحوص ثابتة حقيقية (eval/exec، أسرار، غياب حارس مسار، أخطاء مبتلعة، تعقيد، حلقات بلا مخرج) + مراجعة عقل `auditor` عبر `synthesizeTextWithBridge()` (فشل مغلق برمز صريح). أي CRITICAL/HIGH يُحفِّز ترقيعاً جراحياً وإعادة تحقق OS؛ أي CRITICAL/HIGH غير محلول يُنتج `PEER_REVIEW_REJECTED` دون ترقية.
- `enterprise/precision_verifier.ts`: قياس زمن حقيقي وpeak RSS عبر `process.resourceUsage()`، تكرار للتحقق من الحتمية، كشف `NaN/Infinity`، وتحقق حدودي للنطاقات `physics-simulation` و`algorithms-optimization` و`ai-ml-signal` و`embedded-iot` و`data-engineering`؛ ترفض البوابة بـ `PRECISION_REJECTED`.
- 4 اختبارات رسم + 5 اختبارات مراجعة/دقة، و`npm test` → 134/134.

**ما أُنجز فعلياً في v3 الجزء 2 (اكتمال v3.0):**
- `security/taint_scanner.ts`: تتبّع مصادر غير موثوقة إلى مخاطر `CWE-78/89/22/94/79` عبر JS/TS وPython وC/C++ وPHP وGo وJava وC# وRuby، مع بوابة صفرية للكود المُطهَّر؛ مُدمج في `SECURITY_AUDIT` لأوامر العمل وفي `auditIngestedRepo`.
- `security/audit_ledger.ts`: سجل append-only محفوظ في meta `auditLedger` بـ SQLite WAL، يحسب `SHA256(prevHash|seq|timestamp|actor|action|target|outcomeHash)` ببداية `0...0`، ويتحقق من التسلسل والسلسلة ويكشف العبث والحذف وإعادة الترتيب. كل أمر عمل/ترقية مستودع/فحص تلوث/إجراء صوتي يُسجَّل ويُبث على `ledger`.
- برمجة صوتية تفاعلية: استعلامات الرسم ونطاق التأثير وسلامة السجل وفحص التلوث وإدارة الأوامر بالعربية والإنجليزية عبر نوايا حتمية وربط مباشر بالمحركات الحقيقية. مسارات `POST /api/enterprise/graph` و`POST /api/security/taint-scan` و`GET /api/security/ledger` مع `validateRepoRoot` قبل أي قراءة.
- ثلاث لوحات جديدة في `EnterpriseView` (رسم/تأثير، تلوث/مراجعة، سجل مشفّر) بمفاتيح عربية/إنجليزية كاملة (502 مفتاحاً)، وE2E ثاني عشر يتحقق من اللوحات والحوار في اللغتين.
- 3 اختبارات أمنية جديدة + اختبار صوتي v3، و`npm test` → 138/138، E2E → 12/12.

**ما أُنجز فعلياً في v4.0:**
- أربعة قوالب Modelfile متتبعة في `models/brains/` للعقول `omega-architect` و`omega-coder` و`omega-healer` و`omega-auditor` ببارامترات وتعاقدات صارمة؛ `.gitignore` يستبعد الأوزان الثنائية ويسمح بtemplates فقط. `brain_registry` يفضّل الوسم المخصص عند تثبيته فعلياً ويعود إلى `qwen2.5-coder:*` بدونه. سكربتات التهيئة تدعم `--create-brains`/`-CreateBrains` وتضبط تحسينات Ollama المحلية داخل العملية فقط، مع إرشادات نماذج Piper ثنائية اللغة.
- `anti_hallucination.ts` يتحقق من الواردات والرموز مقابل الملفات الحقيقية والفهرس والmanifestات قبل أي تحقق OS، ويرفض مخرجات JSON/Patch غير الصارمة أو المراسي غير الموجودة (`HALLUCINATED_IMPORT`/`UNRESOLVED_SYMBOL`) مع تسجيل في السجل المشفر.
- `runtime/fast_cache.ts` يخزّن نتائج الرسم والتلوث في SQLite بمفتاح SHA-256 لمحتوى الملفات مع LRU 256، ويوفّر `pruneContextForLocalModel` وبوابة صياغة سريعة قبل تشغيل الاختبارات الكاملة. `runtime/resilience_guard.ts` يكسر ركود الإصلاح بتوقيع خطأ حتمي، يقتل أشجار العمليات عبر taskkill/process-group، وينظّف المساحات القديمة عند الإقلاع.
- `GET /api/runtime/metrics` يعيد عدّادات وإحصاءات حقيقية فقط؛ شريط ثنائي اللغة في `EnterpriseView` يعرضها. 7 اختبارات v4 + اختبار عقول مخصص + E2E ثالث عشر، و`npm test` → 146/146، E2E → 13/13.

**ما أُنجز فعلياً في v5.0:**
- `enterprise/deep_tech_divisions.ts`: 7 أقسام R&D بعقود ولغات وأدوات وتسليمات، 5 مسارات هندسة عكسية، تصنيف حتمي `classifyDeepTechMission`، وخطة `buildLayeredArchitecturePlan` تُنتج الطبقات الثلاث (C/C++/Rust core → FastAPI/pybind11/llama.cpp/ONNX middleware → React/Three.js/PyQt6 HMI). مُدمجة في `WorkOrderEngine.create` وبرومبت المعماري.

- `re_lab/binary_inspector.ts`: فاحص ثنائي بلا تبعيات، حارس مسار وحجم 32MiB، رؤوس ELF/PE/Mach-O/Android boot.img/GPT/GGUF، إنتروبيا شانون بنوافذ، نصوص ASCII/UTF-16 بإزاحات، وفك حزم بروتوكول بـ 8 أنواع حقول وتحقق CRC-16/Modbus. يستخدم `IncrementalArtifactCache` بمفتاح SHA-256 ويُسجَّل في `audit_ledger`.
- مسارات `GET /api/enterprise/deep-tech` و`POST /api/re/inspect-binary` و`POST /api/re/decode-frame`، أوامر صوتية عربية/إنجليزية للاستعلام والتفتيش وإطلاق أمر ثلاثي الطبقات، ولوحة `EnterpriseView` ثنائية اللغة (536 مفتاحاً).
- 8 اختبارات فاحص + اختبار صوت v5 + E2E رابع عشر، و`npm test` → 154/154، E2E → 14/14.
- مشروع تطبيقي حقيقي: `projects/industrial-digital-twin/` — توأم رقمي صناعي بثلاث طبقات (C++17/Python/HMI) يُبنى ويُختبر بـ g++ وpython3 على OS، مع 5 اختبارات نظام فعلية.

**ما أُنجز فعلياً في v6 الجزء 1 (المصنع التجاري):**
- `commercial/blueprint_sources.ts` و`blueprint_factory.ts`: 8 مخططات تجارية كاملة قابلة للتشغيل (`web-saas-rbac`، `desktop-pos-repair-suite`، `hardware-serial-protocol-lab`، `embedded-mcu-firmware`، `cybersec-audit-toolkit`، `local-ai-automation-agent`، `ecommerce-inventory-sync`، `mobile-offline-sync-backend`) كقوالب `String.raw` مع تجسيد حقيقي، `manifest.json` بتجزئة SHA-256، حارس مسار مقيّد (`assertSafeCommercialTarget`) يرفض `..` وجذور النظام ومحركات الأقراص النسبية والروابط الرمزية، وتطهير بيئة العمليات الفرعية.
- `commercial/decomposer.ts`: تفكيك حتمي للمهمة إلى 4 مراحل وشرائح مايكر (1–3 ملفات للشريحة) وترتيب DAG، تنفيذ متسلسل عبر `local_synthesis` → `llama-bridge.generate()` مع بوابات صياغة/استيراد ورموز وفشل مغلق بلا سحابة.
- `commercial/proposal_engine.ts`: تسعير حتمي شفاف بثلاث عملات (EGP/USD/SAR) مع معاملات استعجال ومخاطر ونسب مراحل، وعرض Markdown ثنائي اللغة + JSON مُهيكل، وقيد `commercial.proposal` في `audit_ledger`.
- مسارات `GET /api/commercial/blueprints` و`POST /api/commercial/proposal` و`POST /api/commercial/build`، و16 اختباراً حقيقياً في `commercial/commercial_core.test.ts` (المجموع 170 اختباراً آنذاك).

**ما أُنجز فعلياً في v6 الجزء 2 (فرقة المتخصصين البرمجيين):**
- `fleet/capability_matrix.ts`: مصفوفة قدرات نقية — 40 لغة، 17 عائلة خوارزميات، 16 بنية بيانات، 15 مجال رياضيات بمعادلات، 8 صيغ بيانات، وخريطة كل البيئات الـ18 إلى لغات الفرقة.
- `fleet/agent_roster.ts`: 25 متخصصاً برمجياً ثنائي اللغة (24 منفّذ + `software-architect` استشاري فقط) يغطون الأقسام العشرة وأدوار العقول الأربعة، مع مهارات وأساليب وتسليمات وبوابات تحقق وقواعد مانعة للهلوسة عالمية وخاصة، وتحقّق بنيوي `fleetCatalogIssues()` يعيد `[]` وتغطية كاملة.
- `fleet/router.ts`: موجّه حتمي عربي/إنجليزي بتطبيع التشكيل/التطويل، كشف اللغات من النص والامتدادات، تنقيط كلمات/لغات وترتيب حتمي، خطة بمعرّف SHA-256 (`fleet-<16hex>`) وبرومبتات مراحل محدودة ≤6000 حرف ومخطط JSON صارم، وأخطاء صريحة (`EMPTY_MISSION`/`UNKNOWN_AGENT`).
- `fleet/dispatcher.ts`: موزّع مُحكم عبر `local_synthesis` فقط مع مهلة وAbortSignal؛ `advisory` يتحقق من صحة الاقتباسات مقابل ملفات حقيقية ويرفض الهلوسة/الأسطر خارج النطاق/المسارات غير الآمنة بلا كتابة أو تنفيذ؛ `implement` يفرض مساحة عمل آمنة وملفات هدف صريحة، JSON صارم، منع العناصر النائبة والأسرار والأنماط الخطرة، بوابة صياغة، وتحقق استيراد/رموز، ثم كتابة ذرّية بعد نجاح كل المراحل، مع `verificationRan:false` صريحاً.
- مسارات `GET /api/fleet/agents` و`GET /api/fleet/capabilities` و`POST /api/fleet/route` و`POST /api/fleet/dispatch` (الأخير محدود المعدل ويبث `work_order`)، و23 اختباراً في `fleet/fleet.test.ts` (منها عزل المراقبين الراميين `onEvent`/`audit`/`onPhase` في الوضعين advisory وimplement).
- لوحة «فرقة المتخصصين البرمجيين» في `EnterpriseView.tsx` (عرض القدرات والمتخصصين، نموذج التوجيه، عرض الخطة والفرقة والمراحل، التوزيع الاستشاري/التنفيذ مع فشل مغلق في الواجهة عند غياب مساحة العمل أو ملفات الهدف) و73 مفتاح ترجمة جديداً (المجموع 609 مفاتيح).
- E2E خامس عشر يتحقق من حتمية `/api/fleet/route` وثوابت `/api/fleet/agents` و`/api/fleet/capabilities` وأخطاء `EMPTY_MISSION`/`INVALID_PLAN`/`WORKSPACE_REQUIRED`، ولوحة الفرقة بالعربية والإنجليزية دون استدعاء نموذج حقيقي. `npm test` → 192/192، `npm run test:e2e` → 15/15، `npm run check` → `SECRETS_OK findings=0 scanned=168` و`critical 9/9`.

**ما أُنجز فعلياً في v6 الجزء 3 (المنسّق الكامل — End-to-End Autonomous Execution Loop):**
- `orchestrator/v6_pipeline.ts`: يربط تفكيك المخطط التجاري بتوجيه حتمي عبر `router.ts` ثم توزيع `dispatcher.ts` في وضع `implement` داخل نسخة عمل معزولة تحت `os.tmpdir()` (رفض الروابط الرمزية وحارس `realpath` للمساحة والهدف والنسخة والاعتماد والتراجع)، مع تحقق مسبق من مساحة العمل الحقيقية والمخطط والخطة والتذكرة وملفات الهدف قبل أي استدعاء نموذج. كل مرحلة تُسجَّل في `audit_ledger` وتُبثّ على `work_order`: `v6.route` → `v6.local_generation` → `v6.security_syntax_gates` → `v6.verification` → `v6.accept` أو `v6.rollback` → `v6.ticket_complete`.
- `orchestrator/verification.ts`: محقق OS حتمي بعمليات فرعية بلا shell وبيئة معقّمة ومهلة اختيارية وإلغاء وسقف مخرجات: `tsc --noEmit` + `node:test` لـ TypeScript، `py_compile` + `unittest` لبايثون، فحص/ترجمة/تشغيل لـ C/C++، و`JSON.parse` للأهداف JSON؛ يرفض الأوامر غير المسموحة ويفشل مغلقاً عند غياب الأدوات أو عدم تشغيل اختبارات.
- الاعتماد ذري بلقطات بايتات واحتياطي مؤقت + إعادة تسمية؛ أي فشل بوابة أو تحقق يستعيد النسخ الأصلية بالكامل ويُبقي `verificationRan:false`، ولا يصبح `true` إلا بعد نجاح التحقق الفعلي واكتمال الاعتماد. التنفيذ الدفعي يتوقف عند أول تذكرة فاشلة مع الإبقاء على الاعتمادات السابقة.
- مسارات `POST /api/v6/execute-ticket` و`POST /api/v6/execute-batch` في `server.ts` ضمن محدود المعدل، مع تمرير `onEvent`/`audit`/`resolveModel` عبر `brainInferenceOptions` و`resolveBrainModel` و`local_synthesis` → `llama-bridge` فقط (صفر سقوط سحابي)، وأخطاء التحقق المسبق 400 برمز صريح وأخطاء البوابات تقرير 200 بـ `passed:false`.
- لوحة `enterprise-v6` في `EnterpriseView.tsx`: اختيار المخطط، موجز اختياري، مساحة عمل، معرّف تذكرة اختياري، زرّا تنفيذ تذكرة/دفعة، وأشرطة تقدم حية لكل تذكرة (`routing → local_generation → security_syntax_gates → deterministic_verification → accept/rollback`) مع تقرير نهائي وأخطاء عربية/إنجليزية؛ 23 مفتاح ترجمة جديداً (المجموع 632).
- **تحصين دقيق إضافي (2026-12-17):** رُبط قطع اتصال العميل في مساري v6 بـ `AbortSignal` يصل إلى المنسّق فيتراجع كاملاً بـ `ABORTED` قبل التوزيع/بعد النسخ/قبل التحقق/قبل الاعتماد، والدفعة تتوقف بين التذاكر وتُبلّغ `ABORTED` إن لم تبدأ التالية، ولا تُرسل استجابة على اتصال مغلق. أضيفت مهلة كلية داخلية للتحقق تميّز `VERIFICATION_TIMEOUT` عن `ABORTED` وتقتل شجرة العملية عبر `killProcessTree` (مجموعة عمليات POSIX / `taskkill /T` مع مهلة أمان)، مع رفض `symlink` في كل مقطع مسار وحصر `realpath` القانوني واستخدام مترجم المخطط في فحص C. صار تحليل الخطة يفرض صلاحية المراحل وفرادتها وتغطية التذاكر وتطابق `fileCount` واعتماديات DAG السابقة فقط، وعُزلت استثناءات مراقبي SSE/التدقيق/المراحل في المنسّق والموزّع والدفعة، وأُضيف دليل خطوات التحقق إلى نتائج التدقيق وبادئة `omega-v6-sandbox-` إلى التنظيف.
- 12 اختباراً في `orchestrator/v6_pipeline.test.ts` (TypeScript/Python/C حقيقيون باعتماد ذري، اعتماد متعدد الملفات مع مراقبين راميين، إلغاء قبل التوزيع/الاعتماد، مهلة كلية، تصنيف أخطاء تحقق ورفض symlink، رفض DAG/مراحل وjunction، تخطي التحقق وفشل مغلق، شروط مسبقة/محلل أوامر) و23 اختباراً للفرقة، وE2E سادس عشر يغطي التحقق المسبق والفشل المغلق واللوحة باللغتين دون استدعاء نموذج. `npm test` → 205/205، `npm run test:e2e` → 16/16، `npm run build` ناجح، `npm run check` → `SECRETS_OK findings=0 scanned=171` و`critical 9/9`، و`ai_pipeline.ts` لم يُلمس.

**ما أُضيف بعد v6.0 (حتى 2026-12-18):**
- **عزل POSIX المدمج (`3b0a208`، PR #1):** `os_sandbox.ts` يغلّف العمليات بـ `bwrap` على Linux و`sandbox-exec`/Seatbelt على macOS مع `network: 'isolated'` افتراضي (`--unshare-net`/`(deny network*)`) و`host` صريح فقط للمعاينة الحية، وprobe إقلاع يفشل بـ `SANDBOX_UNAVAILABLE`. أُضيف `docs/sandbox-threat-model.md`، وتحقّق CI بمهمتي `verify` و`verify-macos-sandbox` عبر `OMEGA_REQUIRE_SANDBOX_E2E=1` (آخر تشغيل أخضر `50187763868` عند `2737dd7`). شُدّدت القراءة لاحقاً في بند التحصين أدناه؛ القيود المتبقية: المسارات النظامية/سلسلة الأدوات المسموحة وworkspace و`readOnlyPaths` تبقى قابلة للقراءة، وضع `host` يسمح بالشبكة للمعاينة، و`sandbox-exec` مهجورة لدى Apple.
- **الشفاء المغلق المحدود في v6:** `v6_pipeline.ts` يحاول إصلاحاً حتمياً عبر `healer.ts` فقط عند فشل تحقق حقيقي، بحدود `HEAL_MAX_ITERATIONS=2` و6 مرشحات/جولة و8 ملفات/500KB و6 مراحل إعادة تحقق، ولا يقبل إلا تغييرات ضمن أهداف التذكرة بعد إعادة تحقق إلزامية ناجحة؛ يسجّل `v6.healing` وإلا يعيد الخطأ الأصلي مع تراجع كامل. ارتفع `v6_pipeline.test.ts` إلى 17 اختباراً بعد إضافة اختبارَي ميزانية `readWorkspaceFileMap` ورفض الشفاء عند تجاوز الحمولة.
- **الباني المستقل offline (v6.1):** `core_laws.ts` (القوانين الأربعة: اكتمال المواصفة، محلي فقط، سياق محدود، صدق التنفيذ)، `memory_guard.ts` (2GiB RSS/512KiB payload/1MiB سياق، فشل مغلق)، `omega_standalone_builder.ts` (10 أنواع أهداف، أكثر من 45 لغة/تقنية، كتابة ذرّية staging→rename)، `omega_math_and_polyglot.ts` (معادلات حتمية بلا `eval` + فحص Assembly ساكن)، `omega_company_engine.ts`، `omega_workspace_verifier.ts`، `omega_artifact_runner.ts`، `omega_project_blueprint.ts`، ثلاثة CLIs و`scripts/omega_run.ps1`، مع 79 اختباراً جديداً (منها 53 للباني) وE2E بلا تغيير (16).
- **تحصين قراءة POSIX وميزانية خريطة ملفات v6 (2026-12-18):** Linux يبدأ من جذر tmpfs فارغ بلا `--ro-bind / /` ويربط `--ro-bind-try` مسارات نظام/سلسلة أدوات منسّقة ومدخلات `/etc` محددة؛ macOS يستخدم قاعدة `(allow file-read* ...)` واحدة محصورة بمسارات منسّقة ومدخلات `/private/etc` محددة وأجهزة وworkspace وجذور الملف التنفيذي، بلا `/System/Volumes/Data` أو `/Users`؛ وأُضيف `SandboxSpawnOptions.readOnlyPaths` مع رفض `/` وتقليم التكرارات وجذور مشتقة من الملف التنفيذي و`node_modules` وحل أسماء الملفات التنفيذية عبر `PATH`. في `v6_pipeline.ts` صُدِّرت `readWorkspaceFileMap` بحدود `MemoryBudgetGuard` (512KiB/ملف، 1MiB سياق تراكمي، 2GiB RSS) وترفض الشفاء بالخطأ الأصلي وتراجع كامل. ارتفع `os_sandbox.test.ts` إلى 15 حالة والمجموع إلى 298 حالة. الأدلة: `npm run check` (lint + 298 حالة = 294 ناجح + 4 POSIX متخطّاة على Windows + `SECRETS_OK findings=0 scanned=192` + doctor 9/9)، `npm run doctor -- --ci` 4/4 + 5 متخطّاة، `npm run build`، `npm run test:e2e` 16/16، `omega_run.ps1 -Mode test` 72/72، وتحقق Linux محلي عبر WSL Ubuntu 24.04 (`bwrap 0.9.0`، `OMEGA_REQUIRE_SANDBOX_E2E=1`): `os_sandbox.test.ts` 10/0/5 حالات Windows-only متخطّاة و`omega.test.ts` الحي 1/1. تحقق macOS عبر `sandbox-exec` ينتظر تشغيل CI بعد الدفع.
- **تحقق ما بعد الدمج على Windows (2026-12-18):** `npm run lint` exit 0؛ `npm test` 298 حالة = 294 ناجح + 4 حالات POSIX متخطّاة صراحةً + 0 فاشل؛ `npm run test:e2e` 16/16؛ `npm run build` ناجح؛ `npm run check:secrets` → `SECRETS_OK findings=0 scanned=192`؛ `npm run doctor` → `critical 9/9`؛ `npm run doctor -- --ci` → `critical 4/4` + 5 متخطّاة؛ 43 ملف اختبار و192 ملفاً متتبعاً؛ `git diff --name-only 22ca7cb..HEAD -- src/lib/ai_pipeline.ts` فارغ.

**التالي:** اكتملت v5.0 وv6.0 ومتابعتها (v6.1 + عزل POSIX + الشفاء المغلق المحدود) — لا مرحلة تالية؛ أي عمل جديد يُسجَّل أولاً في `BACKLOG.md` بقرار وتاريخ.

**التوقيع:** المهندس بشار — owner & executor
**آخر تحديث:** 18 ديسمبر 2026

> الوثيقة المرجعية للحالة الآن: `INVENTORY.md`. خطة التشغيل: `OPS.md`. الحدود: `LIMITATIONS.md`.
