# INVENTORY — جرد الملفات والاختبارات

هذا السجل مولّد من أوامر فعلية، لا من تقدير. آخر تحديث: 2026-12-19 (إضافة طبقات الأعمال الأربع: الاستقبال، حزمة التسليم والاعتماد، الفوترة وطلبات التغيير، والدعم وإغلاق CI، مع سطح تشغيل HTTP لجميع الطبقات في `src/lib/agency_routes.ts`، وحفظ دائم للسجلات في `data/agency-*.json` عبر `src/lib/agency_store.ts`، ولوحة تشغيل ثنائية اللغة `src/components/AgencyView.tsx`، واختبار Playwright للّوحة).

## طريقة الجرد

```
git ls-files | Measure-Object -Line          → 192 ملفاً متتبعاً + 30 ملفاً جديداً بانتظار هذا الالتزام = 222
Get-ChildItem -Path src/lib -Recurse -Filter *.test.ts | Measure-Object → 56 ملف اختبار على القرص (43 منها متتبعة، والـ13 الباقية تُضاف مع الالتزام)
npm test                                     → 386 حالة: 382 ناجح / 0 فاشل / 4 متخطّاة على Windows
npm run test:e2e                             → 18 pass / 0 fail (Playwright chromium)
npm run build                                → dist ناجح
npm run check:secrets                        → SECRETS_OK findings=0 scanned=192
npm run doctor                               → critical 9/9
npm run doctor -- --ci                       → critical 4/4 + 5 متخطّاة معلنة
npm run pre-delivery                         → PRE_DELIVERY_READY (check + build + e2e + secrets، exit 0)
npm run ci:closure                           → CI_CLOSURE_OPEN عند غياب تشغيل أخضر لـ verify-macos-sandbox بعد 346cf00 (exit 1)
```

الحالات الأربع المتخطّاة على Windows هي حالات عزل POSIX في `os_sandbox.test.ts` (bwrap/sandbox-exec)؛ تُشغَّل إلزامياً في CI على Linux وmacOS عبر `OMEGA_REQUIRE_SANDBOX_E2E=1` ولا تُتخطّى صامتاً.

فرق العدّ بين «متتبَّع» و«على القرص» مقصود: الملفات غير المُلتزمة بعد (`src/lib/upload_guard.ts` و`upload_guard.test.ts` و`.tmp-live-*.mjs` وملفات الطبقات الأربع ولوحة `AgencyView.tsx`) تُغطّيها الاختبارات لكنها خارج `git ls-files`، ولذلك يظهر الجدول أدناه 56 ملف اختبار على القرص مقابل 43 متتبَّعاً حالياً (13 ملف اختبار يضيفها هذا التغيير، تصبح 56 بعد الالتزام).

## توزيع الملفات المتتبعة

| المجلد | عدد الملفات | المحتوى |
|---|---|---|
| `(root)` | 28 | `server.ts`، إعدادات الحزمة (`package.json`/`package-lock.json`/`bun.lock`/`tsconfig.json`/`vite.config.ts`/`playwright.config.ts`/`index.html`/`metadata.json`/`models.config.json`)، 15 ملف توثيق `.md` (منها `INVENTORY.md`)، `LICENSE`، `.gitignore`، `.env.example`. |
| `src` | 161 | `App.tsx`، `main.tsx`، `index.css`، 13 مكوّنات (منها `AgencyView.tsx` لوحة العمليات)، و`src/lib` (145): 67 في الجذر (منها `agency_routes.ts` و`agency_store.ts` و`agency_flow.test.ts`) + `brains` (7) + `commercial` (5) + `enterprise` (9) + `fleet` (5) + `orchestrator` (19) + `re_lab` (2) + `runtime` (5) + `security` (3) + `voice` (4) + `intake` (4) + `release` (4) + `billing` (3) + `support` (8)، منها 56 ملف اختبار (ضمن الـ 161). |
| `scripts` | 11 | `backup.ts`, `restore.ts`, `doctor.ts`, `check-secrets.ts`, `windows_job_sandbox.ps1`, `bootstrap.ps1`, `bootstrap.sh`, `vosk_transcribe.mjs`, `omega_run.ps1`, `pre_delivery_check.ts`, `ci_closure_report.ts`. |
| `docs` | 3 | `docs/sandbox-threat-model.md` (نموذج تهديد العزل على OS + قسم فجوة القراءة الموثَّق)، `docs/standalone-builder-ar.md` (أرشيف ملاحظات الباني المستقل)، و`docs/business-operations-layers.md` (مرجع طبقات الأعمال الأربع). |
| `models` | 4 | `models/brains/Modelfile.architect|coder|healer|auditor` — قوالب Ollama متتبعة؛ الأوزان الثنائية مستبعدة. |
| `projects` | 11 | `projects/industrial-digital-twin/` — مشروع v5 الحقيقي: C++17 core + Python bridge + HMI + OS tests. |
| `.github` | 1 | `workflows/ci.yml` — مهمة `verify` (Ubuntu + bwrap) ومهمة `verify-macos-sandbox` (macOS + Seatbelt) مع `OMEGA_REQUIRE_SANDBOX_E2E=1`. |
| `e2e` | 1 | `studio.spec.ts` — 18 اختبار متصفح حقيقية عبر Playwright (منها مختبر v5 ثنائي اللغة، فرقة المتخصصين v6 مع توجيه حتمي وفشل مغلق، وخط أنابيب v6 الكامل مع تحقق مسبق بلا استدعاء نموذج، وحدود مسارات API، ولوحة العمليات التجارية التي تنشئ نطاقاً وحزمة إصدار وتذكرة دعم ثم تُنظّف سجلاتها من `data/`). |
| `public` | 2 | أصول المنصة الأصلية. |
| **المجموع** | **222** | 192 متتبَّعة + 30 ملفاً جديداً في هذا التغيير (`intake` 4، `release` 4، `billing` 3، `support` 8، `agency_flow.test.ts`، `agency_routes.ts`، `agency_routes.test.ts`، `agency_store.ts`، `agency_store.test.ts`، `AgencyView.tsx`، `upload_guard.ts`، `upload_guard.test.ts`، `pre_delivery_check.ts`، `ci_closure_report.ts`، `docs/business-operations-layers.md`)؛ المجموع بعد الالتزام يساوي 222 (باستثناء ملفي `.tmp-live-*.mjs` المؤقتين). |

## سجل الاختبارات (56 ملفاً / 386 حالة)

| الملف | عدد الحالات | ما يغطيه |
|---|---|---|
| `agency_flow.test.ts` | 1 | تدفق الوكالة الكامل عبر الطبقات الأربع: استقبال → تسجيل عقد → رفض/قبول طلب تغيير → فاتورة → حزمة تسليم واعتماد بشري → تسليم → تذكرة دعم على الالتزام المسلَّم → قراءة وثيقة التهديد الحقيقية وإغلاق CI → بوابة ما قبل التسليم. |
| `agency_routes.test.ts` | 13 | سطح HTTP للطبقات الأربع على مسار حقيقي (`express` + `fetch`): استقبال بحالة 201 وفشل مغلق `EMPTY_REQUEST`/`CONTRADICTORY_REQUEST` (400/422) مع حفظ السجل وقائمة وإعادة قراءة بالـid ورفض التكرار 409، حزمة إصدار وبوابة اعتماد (`SIGNOFF_BLOCKED`/`ALREADY_SIGNED`) مع حفظ الحزم وقائمة وإعادة اعتماد بالـid وتعارض 409 على بناء مختلف، دفتر العميل والمشروع وطلب التغيير (`OUT_OF_CONTRACT`/`INVALID_TRANSITION`/`NOT_FOUND`)، فواتير `draft→sent→paid` مع تصدير CSV وMarkdown، فحص حقوق الملكية (`IP_VIOLATION`)، تذاكر دعم مربوطة بالالتزام المسلَّم وانتقالات SLA، إغلاق CI بتشغيلات حقيقية (`OPEN`/`CLOSED`)، وقراءة كل السجلات بخادم ثانٍ فوق مجلد البيانات نفسه بعد إعادة التشغيل، وتسجيل كل تعديل في سجل التدقيق. |
| `agency_store.test.ts` | 7 | مخزن مجموعة عام للطبقات: غياب الملف = مجموعة فارغة بلا إنشاء عند القراءة، `append` يصمد عبر إعادة تشغيل عملية جديدة دون ملف `.tmp`، رفض المعرّف المكرر، `put`/`remove` بفشل مغلق على معرّف مجهول، JSON تالف أو عقد أجنبي أو سجل مكسور كلها `CORRUPT_STORE`، سجل مرفوض لا يترك نصف مستند، وتهيئة مخزن باطلة `INVALID_INPUT`. |
| `auth.test.ts` | 4 | جلسة HttpOnly، مقارنة ثابتة، خنق الدخول. |
| `billing/billing_ledger.test.ts` | 8 | تسجيل عملاء ومشاريع بعقد تذاكر، آلة حالة المشاريع، طلبات تغيير تُربط بتذاكر العقد أو تُرفض `OUT_OF_CONTRACT`، فواتير بلا تخطّي للدورة، تصدير CSV مُهرَّب وMarkdown، فصل ملفات العميل `IP_VIOLATION`، ورفض سجل تالف. |
| `binding_guard.test.ts` | 3 | رفض `HOST=0.0.0.0` بلا مفتاح بـ `INSECURE_BINDING`. |
| `brains/brains.test.ts` | 6 | أربعة عقول حتمية، حل tags المخصصة `omega-*` عند التثبيت والرجوع إلى qwen، فهرسة لغات، ترقيع ذري، حظر سحابة. |
| `brains/dependency_graph.test.ts` | 4 | حل الاستيرادات عبر اللغات، كشف الدورات، ترتيب طوبولوجي، نطاق الانفجار وتقطيع محدود بالرموز. |
| `commercial/commercial_core.test.ts` | 16 | تجسيد 8 مخططات تجارية بحارس مسار (رفض `..` ومسارات النظام والروابط الرمزية) ومانيفست SHA-256، تفكيك المهمة إلى 4 مراحل وشرائح DAG حتمية، تنفيذ مُحكم بفشل مغلق عبر الجسر المحلي، وتسعير ثلاث عملات (EGP/USD/SAR) بعرض عربي/إنجليزي. |
| `dashboard_metrics.test.ts` | 3 | تجميع آمن للحالة الفارغة، درجات واختبارات، قياسات وإصلاح حقيقي. |
| `doctor_ci.test.ts` | 2 | `doctor --ci` يفرض البوابات المحمولة ويُعلن المتخطى. |
| `enterprise/enterprise.test.ts` | 4 | دقة تصنيف الأقسام العشرة، تقدم آلة الحالة إلى `VERIFIED_COMMIT` بتحقق OS حقيقي، فشل مغلق لخطأ الجسر ومسار غير آمن. |
| `enterprise/repo_ingest.test.ts` | 6 | حارس المسار، مانيفست SHA-256 وتدقيق أساس بـ `node --test` فعلي، ترقية ذرّية تحسّن الدرجة وفحص بايتات الملفات غير المعدّلة، فشل مغلق لتراجع الاختبارات أو `TIMEOUT` الجسر، سجل تدقيق محفوظ ورفض جذور النظام. |
| `enterprise/peer_review_and_precision.test.ts` | 5 | فحوص ثابتة حقيقية، ترقيع بعد مراجعة المدقق مع إعادة تحقق OS، فشل مغلق عند خطأ الجسر، رفض `PEER_REVIEW_REJECTED`، قياس زمن/RSS وتكرار وحدود عددية. |
| `fleet/fleet.test.ts` | 23 | مصفوفة قدرات (40 لغة، 17 عائلة خوارزميات، 16 بنية بيانات، 15 مجال رياضيات، 8 صيغ بيانات، 18 بيئة)؛ 25 متخصصاً (24 منفّذ + مستشار معماري وحيد) وتغطية كاملة؛ موجّه حتمي عربي/إنجليزي وتطبيع وتنقيط وبرومبتات محدودة؛ موزّع advisory بتحقق اقتباسات ورفض الهلوسة؛ JSON صارم؛ فشل مغلق للجسر والإلغاء والمهلة؛ حل النماذج؛ implement ببوابات نطاق/عناصر نائبة/أسرار/أنماط خطرة/صياغة/استيراد ورموز وكتابة ذرية؛ حراس المسارات والشروط المسبقة؛ عزل المراقبين الراميين (`onEvent`/`audit`/`onPhase`) في الوضعين advisory وimplement دون كسر التقرير. |
| `event_bus.test.ts` | 4 | عزل المواضيع، إلغاء الاشتراك، إطارات SSE، بث حي، فشل مستمع آمن. |
| `export_fs.test.ts` | 1 | كتابة الحزمة ورفض مسار `../`. |
| `git_deploy.test.ts` | 5 | تعقيم البيئة والـ remote ونشر حقيقي. |
| `healer.test.ts` | 5 | تشخيص ورقع وتحقق ورفض تحسين غير مُقاس. |
| `job_queue.test.ts` | 3 | تسلسل المهام، فشل معزول، أحداث الحالة. |
| `integrity.test.ts` | 5 | SHA-256 وحارس المسارات وتسريب المتغيرات. |
| `i18n.test.ts` | 3 | اكتمال الترجمات (715 مفتاحاً عربية/إنجليزية تشمل لوحة فرقة المتخصصين وخط أنابيب v6 ولوحة العمليات التجارية)، التبديل والتنسيق، رفض لغة غير معروفة. |
| `intake/intake_engine.test.ts` | 9 | وثيقة نطاق داخل/خارج النطاق، حدود تذاكر v6 (ملفات/حجم/مسارات آمنة/اعتماديات للخلف)، حتمية المخرجات، رفض الطلبات الفارغة والمتناقضة سلوكياً (`EMPTY_REQUEST`/`CONTRADICTORY_REQUEST`)، مواعيد وميزانيات مستحيلة، وتصدير JSON/Markdown. |
| `intake/intake_store.test.ts` | 4 | حفظ سجل النطاق على القرص: تدوير كامل بايتاً ببايت عبر إعادة تشغيل عملية جديدة مع الإبقاء على الطوابع الزمنية، توليد المعرّف من المحتوى فيصبح التكرار مرفوضاً، ورفض أي حقل مشتق مُعدَّل (سعر، سطر نطاق، طابع ناقص، معرّف قالب) بـ`CORRUPT_STORE`، وعقد أجنبي يُبلَّغ عنه كفساد. |
| `llama-bridge.test.ts` | 4 | mutex، timeout 100ms، MODEL_NOT_FOUND، ABORTED. |
| `local_models.test.ts` | 7 | كتالوج 34 نموذجاً، توجيه محلي، عميل Ollama، معرّفات Gemini. |
| `local_synthesis.test.ts` | 3 | توليد عبر الجسر، رفض المسارات، فشل مغلق بلا سحابة. |
| `omega.test.ts` | 16 | كتالوج 18 بيئة، SBOM، متحقق OS، مراقب، تصدير، sandbox حي (يفشل بدل التخطي الصامت عند `OMEGA_REQUIRE_SANDBOX_E2E=1`). |
| `orchestrator/core_laws.test.ts` | 7 | القوانين الأساسية الأربعة (اكتمال المواصفة، تنفيذ محلي فقط، سياق محدود، صدق التنفيذ) ورفض السحابة/الدفع الزائد/ادعاء التنفيذ بلا دليل. |
| `orchestrator/omega_company_cli.test.ts` | 2 | CLI الشركة من JSON: نجاح بـ exit 0 وفشل مغلق بـ exit 1. |
| `orchestrator/omega_company_engine.test.ts` | 5 | مهندسو اللغتين، مراجعات الخبراء، كاسر الأمان وإصلاح `eval`، رفض القوانين الناقصة، `EXECUTION_TIMEOUT`/`maxDurationMs`، وسقف الذاكرة. |
| `orchestrator/omega_full_pipeline.test.ts` | 1 | الأنبوب الكامل: مخطط → بناء باني standalone → تحقق مساحة العمل → `VERIFIED_END_TO_END` على هدف حقيقي. |
| `orchestrator/omega_math_and_polyglot.test.ts` | 4 | تقييم معادلات حتمي آمن، فحص Assembly ساكن (أقسام/تعليمات ممنوعة)، مهندسو المسارات متعددة اللغات، ورفض المواصفة الناقصة. |
| `orchestrator/omega_standalone_builder.test.ts` | 53 | بناء standalone offline لأهداف server/website/math/assembly/script مع تنظيف، رفض معادلة خاطئة دون كتابة، حارس مسار وتشغيل محلي آمن، و50 اختبار توليد قوالب لغات/امتدادات (Go, C#, Java, Rust, Haskell, Forth, Nix, VHDL ...). |
| `orchestrator/v6_pipeline.test.ts` | 17 | تنسيق v6: تفكيك المخطط إلى تذاكر، توجيه حتمي إلى متخصص منفّذ، نسخ مساحة عمل معزولة وتمرير ملفات الهدف، تحقق OS حقيقي (`tsc` + `node:test` / Python `py_compile` + `unittest` / C17 فحص وترجمة وتشغيل)، اعتماد ذري أحادي ومتعدد الملفات مع عزل مراقبين راميين، إلغاء قبل التوزيع/قبل الاعتماد مع تراجع كامل، تحويل المهلة الكلية للتحقق إلى `VERIFICATION_TIMEOUT` وتراجع، تصنيف أخطاء التحقق (`NO_TESTS_RAN`/`VERIFICATION_TOOL_MISSING`/JSON/رفض symlink/اتساق مترجم C)، رفض DAG/مراحل الخطة غير الصالحة وروابط junction قبل استدعاء النموذج، تخطي التحقق وفشل مغلق عند فشل الموزّع، وشروط مسبقة وحراس مسار ومحلل أوامر اختبار صارم، وشفاء مغلق محدود يعيد التحقق ويعتمد الملفات المُصلحة أو يرفض ما خرج عن أهداف التذكرة، وميزانية ذاكرة `readWorkspaceFileMap` للملف/السياق/RSS ورفض الشفاء بـ `PAYLOAD_LIMIT_EXCEEDED` مع الحفاظ على الخطأ الأصلي وتراجع كامل. |
| `os_sandbox.test.ts` | 15 (11 على Windows + 4 متخطّاة POSIX) | كشف العزل، فشل مغلق، `network: 'isolated'/'host'` ورفض القيم غير الصالحة، بناء وسائط bwrap (جذر tmpfs فارغ، مسارات منسّقة، بلا `/` أو منزل أو `/etc` كاملة) وملف Seatbelt (قاعدة `file-read*` محصورة بلا `/System/Volumes/Data` أو `/Users`، منع الكتابة خارج workspace و`/dev/null`، منع الشبكة افتراضياً والسماح بها في host فقط)، `readOnlyPaths` مع رفض الجذر وتقليم التكرارات، Job Object وقتل الأحفاد والتقاط stdout، وe2e حقيقي على Linux (bwrap) وmacOS (sandbox-exec) لرفض قراءة/كتابة المضيف وإثبات قراءة `readOnlyPaths` فقط. |
| `piper_tts.test.ts` | 6 | تخزين صوت SHA-256، prosody، اكتشاف النموذج، مسارات آمنة. |
| `rate_limit.test.ts` | 3 | حد الطلبات، نوافذ مستقلة، رفض قيم باطلة. |
| `re_lab/binary_inspector.test.ts` | 7 | رؤوس ELF/PE/Android/GPT/GGUF، إنتروبيا شانون، فك حزمة مع CRC-16، حارس المسار والروابط الرمزية، كاش SHA-256، تصنيف 7 أقسام و3 طبقات. |
| `release/release_packager.test.ts` | 9 | حزمة تسليم بملخص تنفيذي وتقرير فحوص وتراجع ومخاطر، بوابة `evaluateReleaseGate` تمنع الجاهزية عند فشل/تخطّي/تحذير حرج أو اختبارات متسقة أو تراجع غير مُجرَّب أو خطر حرج، و`recordSignOff` يرمي `SIGNOFF_BLOCKED`/`ALREADY_SIGNED`. |
| `release/release_store.test.ts` | 5 | حفظ حزم الإصدار: حزمة بلا اعتماد تُصمد عبر إعادة تشغيل ولا تعدّل، حزمة موقّعة تحفظ اعتمادها، المعرّف مشتق من المحتوى فيصبح بناء مختلف لـ(عنوان/إصدار/التزام) مكرراً مرفوضاً، وتدليس شهادة اعتماد فوق بوابة حمراء أو تزوير دليل الفحوص أو الملخص يُرفض بـ`CORRUPT_STORE`، وعقد أجنبي يُبلَّغ عنه كفساد. |
| `routing.test.ts` | 3 | توجيه الأدوار، رفض الحقن، وجود النماذج المحلية. |
| `runtime/memory_guard.test.ts` | 7 | حدود `MemoryBudgetGuard` الافتراضية (2GiB RSS، 512KiB payload، 1MiB context)، رفض التجاوز والتهيئة غير الصالحة والقراءة غير المنتهية، وتقطيع سياق محدود. |
| `runtime/v4_runtime.test.ts` | 7 | حل العقول المخصصة، كشف هلوسة الاستيراد/الرموز، محرك JSON الصارم، ذاكرة SHA-256 مع إبطال ببايت واحد، ضاغط السياق، كاسر الركود، قتل شجرة العمليات وتنظيف المساحات القديمة بما فيها `omega-v6-sandbox-*`. |
| `sandbox_runner.test.ts` | 3 | تعقيم البيئة، حالة عدم وجود عملية، إيقاف آمن. |
| `security/security_v3.test.ts` | 3 | تتبّع تلوث عبر 8 لغات بأكواد CWE، مرور الكود المُطهَّر، كشف العبث بسجل التجزئة المتسلسل. |
| `solution_catalog.test.ts` | 6 | 24 نطاقاً، تحديد، توليد، اختبارات فعلية (Python/Node) وتشغيل أدوات النظام عند توفرها. |
| `store_repository.test.ts` | 3 | WAL، هجرة JSON، إعادة استيراد بعد restore، فشل مغلق لمرآة تالفة. |
| `store_schema.test.ts` | 2 | قبول متجر صالح ورفض تالف بمخطط Zod. |
| `support/ci_closure.test.ts` | 6 | إغلاق حلقة `verify-macos-sandbox` على `346cf00` فقط بتشغيل أخضر للوظيفتين، إبقاء الحلقة مفتوحة قبل التحصين، إرجاء الفشل الأقدم بتشغيل أخضر أحدث، رفض مراتب/التزامات غير معروفة، وتحقق علامة فجوة القراءة وذكر الأساس في وثيقة التهديد. |
| `support/pre_delivery.test.ts` | 7 | جاهزية أربع مراحل أساسية، إسماع الفشل بالاسم، رفض إخفاء مرحلة أساسية `STAGE_NOT_RUN`، تحقق اختيار المراحل، احتواء استثناء المُشغّل، `fail-fast`، وعرض تقرير Markdown. |
| `support/support_desk.test.ts` | 6 | ربط التذكرة بالإصدار والالتزام المسلَّم وساعة SLA، رفض commit غير حقيقي أو خطورة مجهولة، دورة حياة تطلب `resolution`، حساب التجاوز من الطوابع، مقاييس وبحث بالالتزام، وعرض جدول فارغ صريح. |
| `support/support_store.test.ts` | 7 | حفظ تذاكر الدعم: تذكرة تُصمد عبر إعادة تشغيل مع إبقاء ساعة SLA، انتقال دورة الحياة يُخزَّن بأحداثه، تذكرة مغلقة تحفظ حلها، المعرّف المكرر مرفوض والمجهول يفشل مغلقاً، ورفض اختصار SLA أو حالة مجهولة أو إغلاق بلا حل أو تدليس أول حدث بـ`CORRUPT_STORE`، وعقد أجنبي يُبلَّغ عنه كفساد، وثبات نوع الخطأ الذي تطابقه الواجهة. |
| `upload_guard.test.ts` | 4 | قبول خرائط ملفات صغيرة آمنة وقياس UTF-8 حقيقي، رفض تجاوز الحد للملف/الإجمالي/العدد، قراءة أحجام ZIP من البيانات المركزية بفشل مغلق، وحدود 512KiB الموثّقة. |
| `voice/voice_dialogue.test.ts` | 12 | كشف اللغة، توجيه الأوامر، تنفيذ أو فشل مغلق، الحوار عبر الجسر، نماذج Piper، STT، ونوايا v3/v5 (رسم/سجل/تلوث/أقسام/فحص ثنائي/أمر طبقي). |
| `watcher.test.ts` | 2 | رفض المسارات النظامية، قبول مجلد مؤقت حقيقي، وكشف تغيير SHA-256. |

## أوامر التحقق الدائمة

```
npm run lint         → tsc --noEmit
npm test             → 386 حالة: 382 ناجح + 4 متخطّاة على Windows (POSIX)
npm run test:e2e     → 18/18 (Playwright)
npm run build        → vite build ناجح
npm run check:secrets→ SECRETS_OK findings=0 scanned=192
npm run doctor       → critical 9/9
npm run doctor -- --ci → critical 4/4 · 5 skipped (مُعلن)
npm run check        → lint + test + secrets + doctor
npm run pre-delivery → PRE_DELIVERY_READY: check + build + e2e + secrets كلها خضراء (exit 1 عند أي فشل أو حذف مرحلة أساسية)
npm run pre-delivery -- --json <path> --md <path> → تقرير جاهزية بصيغة JSON وMarkdown
npm run ci:closure   → CI_CLOSURE_CLOSED عند تشغيل أخضر لـ verify وverify-macos-sandbox على 346cf00 أو بعده (وإلا CI_CLOSURE_OPEN + exit 1)
npm run backup       → BACKUP_OK + MANIFEST
npm run restore -- <dir> --yes → RESTORE_OK
scripts/bootstrap.ps1 [-PullModels]  → BOOTSTRAP_OK (Windows)
scripts/bootstrap.sh [--pull-models] → BOOTSTRAP_OK (Linux/macOS)
scripts/omega_run.ps1 -Mode test     → tsc + مجموعة اختبارات الباني المستقل (ليست بديلاً عن npm run check)
npx tsx src/lib/orchestrator/omega_studio_cli.ts --kind server --name local-svc --idea "..." --langs "JavaScript"
npx tsx src/lib/orchestrator/omega_full_pipeline_cli.ts --kind server --name local-svc --idea "..." --langs "JavaScript"
npx tsx src/lib/orchestrator/omega_company_cli.ts → تقرير VERIFIED/FAIL_CLOSED بصيغة JSON
git diff --name-only -- src/lib/ai_pipeline.ts → فارغ إلزامياً
POST /api/voice/converse        → { replyText, lang, intent, actionExecuted, audioUrl, ttsEngine }
POST /api/voice/transcribe      → STT محلي أو 503 STT_NOT_CONFIGURED
POST /api/enterprise/graph      → cycles / buildOrder / blastRadius
POST /api/security/taint-scan   → CWE findings + ledger entry
GET  /api/security/ledger       → entries + verifyLedgerIntegrity()
GET  /api/runtime/metrics        → cache hit rate / savedMs / blocked / stagnation / brains / workspaces
GET  /api/enterprise/deep-tech   → 7 divisions / 3 layers / 5 RE sub-tracks
POST /api/re/inspect-binary      → header + entropy + strings + audit ledger entry
POST /api/re/decode-frame        → field schema + CRC-16 verification
GET  /api/commercial/blueprints  → 8 مخططات تجارية + واجهة تجسيد آمنة
POST /api/commercial/proposal    → عرض سعر EGP/USD/SAR ثنائي اللغة + سجل تدقيق
POST /api/commercial/build       → تجسيد + تفكيك مايكر + تنفيذ مُحكم + أحداث `work_order`
GET  /api/fleet/agents           → 25 متخصصاً برمجياً ثنائي اللغة (عقد genesis-omega/fleet/v1)
GET  /api/fleet/capabilities     → 40 لغة + 17 خوارزميات + 16 بنية + 15 رياضيات + 8 صيغ + تغطية
POST /api/fleet/route            → توجيه حتمي لفرقة متخصصين + قيد `fleet.route`
POST /api/fleet/dispatch         → تنفيذ مُحكم advisory/implement محلياً + أحداث `work_order` وتدقيق
POST /api/v6/execute-ticket      → تذكرة مايكر معزولة: توجيه حتمي → توليد محلي → بوابات أمان/صياغة → تحقق OS → اعتماد ذري أو تراجع (إلغاء اتصال العميل يُمرَّر كـ AbortSignal، والمهلة الكلية → `VERIFICATION_TIMEOUT`، وشفاء حتمي محدود عند فشل تحقق حقيقي)
POST /api/v6/execute-batch       → خطة مايكر متتابعة تتوقف عند أول فشل أو إلغاء مع الإبقاء على الاعتمادات السابقة وأحداث `work_order`
POST /api/agency/intake          → وثيقة نطاق + خطة تذاكر v6 + عرض سعر (JSON وMarkdown)؛ 400 `EMPTY_REQUEST` / 422 `CONTRADICTORY_REQUEST` · 201 وحفظ السجل · `GET /api/agency/intake[/:id]` للقراءة (404 مجهول، 409 تكرار)
POST /api/agency/release/pack    → حزمة تسليم بتقرير بوابة `readyForDelivery` وتقرير اختبارات حقيقي؛ 201 وحفظ الحزمة · 200 لإعادة بناء مطابقة · 409 لبناء مختلف · `GET /api/agency/release/packs[/:id]`
POST /api/agency/release/signoff → اعتماد بشري على الحزمة (بالـ`packId` أو بالجسم)؛ 422 `SIGNOFF_BLOCKED` أو `ALREADY_SIGNED`، 404 لمعرّف مجهول
GET  /api/agency/ledger          → السجل الكامل + Markdown · `GET /api/agency/ledger.md` · `GET /api/agency/invoices/export.csv`
POST /api/agency/clients | /projects | /projects/:id/advance | /change-requests | /invoices → دفتر الفوترة؛ 422 `OUT_OF_CONTRACT`/`INVALID_TRANSITION`، 404 `NOT_FOUND`
POST /api/agency/ip-check        → فصل ملفات العميل عن قوالب النظام؛ 422 `IP_VIOLATION`
POST /api/agency/support/tickets → تذكرة دعم على الإصدار والالتزام المسلَّم + `GET ?commit=` + `POST /:id/transition`
POST /api/agency/ci-closure      → تقرير إغلاق CI من سجل git ووثيقة التهديد الحقيقية (+ `runs` اختيارية) → `report.closed`
data/agency-intake.json · agency-release.json · agency-support.json · agency-ledger.json → حفظ دائم ذرّي (`.tmp` ثم `rename`) مع إعادة تحقق كل سجل عند القراءة وباء فشل `CORRUPT_STORE`
scripts/bootstrap.sh --create-brains  → ollama create omega-{architect,coder,healer,auditor}
```

## آخر الأدلة المسجلة

- `RECOVERY.md` — `last successful restore: 2026-11-22`.
- `PROOF.md` — لا تسليم خارجي حتى الآن؛ أدلة تشغيل داخلية فقط.
- `SECURITY.md` — 5 مخاطر مع حالتها الحالية والتخفيف + نموذج التهديد المحلي أولاً وحواجز المسارات والإبلاغ عن الثغرات.
- `CONTRIBUTING.md` — خريطة معمارية، حظر تعديل `ai_pipeline.ts`، بوابة التحقق وقائمة PR.
- `LICENSE` — MIT باسم بشار باسل المدلل (2026).
- `ARCHITECTURE.md` — شجرة + سطر لكل وحدة + تدفق بيانات.
- `docs/sandbox-threat-model.md` — نطاق عزل Windows/Linux/macOS وقصر القراءة وسياسة الشبكة والقيود المتبقية، مع آخر تشغيل CI أخضر قبل تحصين القراءة `50187763868`، وتحقق Linux محلي عبر WSL، وانتظار تحقق macOS عبر CI بعد الدفع.
- `docs/standalone-builder-ar.md` — أرشيف ملاحظات الباني المستقل.
- `docs/business-operations-layers.md` — مرجع طبقات الأعمال الأربع (الاستقبال، حزمة التسليم والاعتماد، الفوترة وطلبات التغيير، والدعم وإغلاق CI) مع أوامر `npm run pre-delivery` و`npm run ci:closure` وجدول واجهة `/api/agency/*`.
- `OPS.md` — قسم «طبقات الأعمال والتشغيل (تجاري)» بأوامر الطبقات الأربع وبوابة ما قبل التسليم وإغلاق CI وأمثلة `curl` على واجهة الوكالة.

## قاعدة التحديث

أي ملف أو اختبار جديد يُضاف إلى هذا الجرد في نفس الالتزام. أي رقم في هذا الملف يجب أن يكون قابلاً لإعادة الإنتاج بالأوامر أعلاه.
