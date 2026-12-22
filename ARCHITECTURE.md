# ARCHITECTURE — بنية استوديو GENESIS-OMEGA

هذه الوثيقة تصف البنية كما هي الآن على القرص، لا كما تُخطَّط. كل سطر أدناه مقابل ملف أو مجلد موجود فعلياً.

## شجرة المجلدات

```
genesis-omega/
├── server.ts                  نقطة الدخول: Express + Vite middleware + كل مسارات /api و/sandbox.
├── LICENSE                    ترخيص MIT باسم بشار باسل المدلل (2026).
├── CONTRIBUTING.md            قواعد المساهمة، حظر ai_pipeline.ts، بوابة التحقق.
├── index.html                 شلّ تطبيق React (نقطة تحميل main.tsx).
├── package.json               الهوية genesis-omega@1.0.0، السكربتات، التبعيات.
├── vite.config.ts             إعدادات Vite + استثناء مراقبة data/ وdist/.
├── tsconfig.json              إعدادات TypeScript الصارمة.
├── metadata.json              بيانات منصة AI Studio (الاسم، الصلاحيات).
├── .env                       إعدادات محلية غير متتبعة (OLLAMA_HOST, HOST).
├── .env.example               قالب المتغيرات القابل للتتبع.
├── .gitignore                 يستبعد data/ وbackups/ وmodels/ و*.gguf و.env.
├── scripts/
│   ├── backup.ts              نسخة موقوتة مع MANIFEST وSHA-256 واحتفاظ 30.
│   ├── restore.ts             استعادة محقّقة من MANIFEST مع تأكيد صريح.
│   ├── doctor.ts              فحص تشغيلي بجدول [✓/✗] وexit 0/1.
│   └── check-secrets.ts       فحص git ls-files لأنماط بيانات سرية.
│   ├── bootstrap.ps1          تهيئة Windows: Node≥20، Ollama، npm install/doctor/check، سحب نماذج اختياري صريح.
│   ├── bootstrap.sh           تهيئة POSIX: نفس البوابات بلا PATH changes ولا أسرار.
│   ├── vosk_transcribe.mjs    مُكيّف Vosk اختياري (يُحمَّل فقط عند ضبط OMEGA_VOSK_MODEL).
│   ├── omega_run.ps1          تشغيل مختصر (Windows): فحص سلامة ai_pipeline + tsc + اختبارات الباني المستقل + الأنبوب الكامل.
│   ├── pre_delivery_check.ts  بوابة ما قبل التسليم: check + build + e2e + فحص الأسرار مع exit 0/1 وتصدير JSON/Markdown.
│   └── ci_closure_report.ts   تقرير إغلاق CI: يقرأ `git rev-list` و`docs/sandbox-threat-model.md` ويقيم `verify-macos-sandbox` على `346cf00`.
├── docs/
│   ├── sandbox-threat-model.md  نطاق عزل OS (Job Object/bwrap/Seatbelt) وقصر القراءة وسياسة الشبكة والقيود المتبقية، مع قسم فجوة القراءة الموثَّق بعلامة آلية لبوابة `ci_closure`.
│   ├── standalone-builder-ar.md أرشيف ملاحظات الباني المستقل offline.
│   └── business-operations-layers.md مرجع الطبقات الأربع: الاستقبال والتسعير، حزمة التسليم والاعتماد، الفوترة وطلبات التغيير، والدعم وإغلاق CI.
├── src/
│   ├── App.tsx                حالة الواجهة العامة والتوجيه بين العروض الستة.
│   ├── index.css              تنسيقات Tailwind والثيم الداكن.
│   ├── main.tsx               تحميل React في جذر DOM.
│   ├── components/            ثلاثة عشر مكوّن واجهة (انظر القائمة أدناه).
│   ├── lib/                   وحدات المنطق (انظر القائمة أدناه).
│   ├── lib/brains/            عقول محلية، فهرس، رسم تبعيات، ومثبّت هلوسة صارم (v2–v4).
│   ├── lib/enterprise/        الأقسام العشرة وآلة حالة أوامر العمل وصيانة المستودعات ومجلس المراجعة ومقياس الدقة (v2/v3).
│   ├── lib/security/          حارس المسارات وفاحص التلوث متعدد اللغات والسجل المشفر متسلسل التجزئة.
│   ├── lib/runtime/           ذاكرة SHA-256، حارس ميزانية الذاكرة، ضاغط سياق، بوابة صياغة، كاسر ركود وحارس عمليات (v4).
│   ├── lib/commercial/        مخططات تجارية جاهزة للتشغيل، تفكيك مايكر، وتسعير عروض ثلاثي العملات (v6).
│   ├── lib/fleet/             مصفوفة قدرات برمجية، سجل 25 متخصصاً، موجّه ثنائي اللغة حتمي، وموزّع مُحكم (v6 الجزء 2).
│   ├── lib/orchestrator/      منسّق v6 الكامل والمحقق الحتمي، القوانين الأساسية، محرك الشركة، الباني المستقل متعدد اللغات، وواجهات CLI (v6/v6.1).
│   ├── lib/re_lab/            فاحص ثنائي/برمجي/بروتوكولي بمسارات حارسية وكاش محتوى (v5).
│   ├── lib/voice/             توجيه نوايا ثنائي اللغة، حوار محلي، STT محلي، تطهير بيئة العمليات.
│   ├── lib/agency_routes.ts   سطح HTTP للطبقات الأربع: `/api/agency/*` (استقبال، حزمة واعتماد، دفتر الفوترة، دعم وإغلاق CI) بأكواد أخطاء مغلقة وسجل تدقيق لكل تعديل.
│   ├── lib/agency_store.ts    مخزن مجموعة عام للسجلات: `{ contract, records }`، كتابة ذرّية `.tmp` ثم `rename`، إعادة تحقق كل سجل عند القراءة وعند الكتابة، وفشل مغلق `CORRUPT_STORE`/`DUPLICATE_ID`/`NOT_FOUND`.
│   ├── lib/intake/            طبقة الأعمال 1: وصف عميل خام → وثيقة نطاق + تذاكر v6 محدودة بالحجم + عرض وجدول تسليم.
│   ├── lib/release/           طبقة الأعمال 2: حزمة تسليم للعميل وبوابة اعتماد بشري تمنع «جاهز للتسليم» عند الفشل.
│   ├── lib/billing/           طبقة الأعمال 3: سجل عملاء ومشاريع وطلبات تغيير وفواتير + فصل ملفات العميل عن قوالب النظام.
│   └── lib/support/           طبقة الأعمال 4: تذاكر دعم بـ SLA، قواعد إغلاق CI، وبوابة ما قبل التسليم.
├── data/                      حالة التشغيل: omega_store.db (WAL) + مرآة omega_store.json + سجلات الوكالة agency-{intake,release,support}.json ودفتر الفوترة agency-ledger.json (عند أول كتابة) + workspaces/exports/voice_cache.
├── backups/                   نسخ احتياطية موسومة بالطابع الزمني.
├── models.config.json         إعداد Ollama المحلي (النماذج والأدوار).
├── models/brains/Modelfile.*  أربعة قوالب Ollama للعقول omega-* (الأوزان *.gguf مستبعدة).
├── projects/industrial-digital-twin/  مشروع v5 ثلاثي الطبقات: C++17 core + Python bridge + HMI + OS tests.
├── public/assets/aistudio/    أصول واجهة المنصة الأصلية.
├── playwright.config.ts       إعداد Playwright: webServer + chromium + baseURL.
├── e2e/studio.spec.ts         18 اختبار E2E حقيقية (تنقل/لغة/لوحة/نموذج/SSE/أقسام/أمر عمل/PDF/صيانة/تبديل/حوار/لوحات v3/قياسات v4/مختبر v5/فرقة المتخصصين v6/خط أنابيب v6 الكامل/حدود API/لوحة العمليات التجارية).
└── .github/workflows/ci.yml   verify (Ubuntu + bwrap: lint + test صارم + doctor --ci + build) وverify-macos-sandbox (macOS + Seatbelt: probe + اختبارات os_sandbox/omega صارمة).
```

## وحدات src/lib — سطر لكل وحدة

| الوحدة | الدور |
|---|---|
| ai_pipeline.ts | يوجّه التوليد إلى Ollama أو Gemini ويجمع الملفات المُولّدة بعد التحقق من المسارات. |
| apidocs.ts | يكتشف نقاط النهاية ويولّد OpenAPI وSwagger واختبارات mock. |
| auth.ts | جلسة HttpOnly ومقارنة ثابتة الزمن وخنق محاولات الدخول. |
| cognitive.ts | تحليل النبرة والنية واستخراج السمات من الحوار الصوتي. |
| diagrams.ts | مخططات ERD وتسلسل معمارية جاهزة للمشاريع المولّدة. |
| ecosystems.ts | كتالوج 18 بيئة لغوية وكشف اللغة من الامتدادات. |
| export.ts | يبني manifest حزمة التصدير ويُطهّر أوامر Git. |
| export_fs.ts | ي materialize الحزمة إلى القرص ويهيّئ مستودعاً محلياً. |
| gemini_models.ts | مصدر واحد لمعرّفات Gemini مع تجاوزات OMEGA_MODEL_*. |
| git_deploy.ts | ينفّذ init/add/commit/push ببيئة معقّمة وقائمة سماح بالremote. |
| healer.ts | دورة تشخيص→رقعة→تحقق حقيقي→قبول أو رفض. |
| legacy.ts | يكتشف COBOL/Pascal/Fortran ويولّد هجرة باختبارات تطابق. |
| local_models.ts | كتالوج 34 نموذجاً محلياً/مكمّماً مع توصية حسب الذاكرة. |
| local_synthesis.ts | توليد محلي عبر الجسر المحمي بفشل مغلق، دون أي استدعاء سحابي. |
| ollama_client.ts | عميل HTTP استنتاج محلي مع timeout وAbortSignal مدمجين. |
| llama-bridge.ts | single-flight mutex ورموز أخطاء صريحة وفشل مغلق بلا fallback. |
| offline_audio_player.ts | مشغّل صوت محلي للتجربة بدون إنترنت. |
| piper_tts.ts | محرك Piper العصبي غير المتصل، نماذج عربية/إنجليزية حسب اللغة، وتخزين WAV بـ SHA-256. |
| routing.ts | توزيع الأدوار الستة على النماذج المحلية أو السحابية. |
| runtime_env.ts | قارئ متغيرات بيئة آمن للمتصفح والخادم معاً. |
| sandbox_runner.ts | يشغّل عملية المشروع المولّد على منفذ حر ويتحكم في دورة حياتها، ويطلب `network: 'host'` صراحةً للمعاينة الحية فقط. |
| os_sandbox.ts | عزل OS حقيقي: Job Object على Windows، `bwrap` على Linux (جذر tmpfs فارغ، `--ro-bind-try` لمسارات نظام/سلسلة أدوات منسّقة ومدخلات `/etc` محددة، workspace rw، `/tmp` خاص)، و`sandbox-exec` (Seatbelt) على macOS بقاعدة `file-read*` محصورة (بلا `/System/Volumes/Data` أو منازل المستخدمين) وقاعدة كتابة لworkspace و`/dev/null`؛ `network: 'isolated'` افتراضي و`'host'` للمعاينة، `readOnlyPaths` اختيارية مع رفض الجذر `/`، وجذور قراءة مشتقة من الملف التنفيذي و`node_modules`، مع probe إقلاع يفشل بـ `SANDBOX_UNAVAILABLE` وقتل مجموعة العمليات/الشجرة. |
| security.ts | فحص الأسرار والتراجع الذري وحارس المسارات وفاحص الأنماط الخطرة. |
| security/taint_scanner.ts | تحليل تلوث ثابت عبر 8 لغات: مصادر إدخال → مخاطر CWE-78/89/22/94/79 مع إصلاح. |
| security/audit_ledger.ts | سجل تدقيق append-only بسلسلة SHA-256 وكشف عبث/حذف/إعادة ترتيب. |
| brains/anti_hallucination.ts | تثبيت واردات/رموز حقيقي وخاص بـ JSON/PATCH صارم يمنع الهلوسة قبل التحويل. |
| runtime/fast_cache.ts | ذاكرة محتوى SHA-256 بـ LRU 256، ضاغط سياق، بوابة صياغة سريعة. |
| runtime/resilience_guard.ts | كاسر ركود الإصلاح، قتل شجرة العمليات (`taskkill /T` على Windows ومجموعة العمليات على POSIX)، وتنظيف المساحات القديمة بما فيها `omega-v6-sandbox-*`. |
| runtime/memory_guard.ts | حارس ميزانية ذاكرة صارم وفشل مغلق (`MEMORY_BUDGET_EXCEEDED`/`PAYLOAD_LIMIT_EXCEEDED`/`CONTEXT_LIMIT_EXCEEDED`): 2GiB RSS، 512KiB payload، 1MiB سياق افتراضياً. |
| commercial/blueprint_sources.ts | ثمانية مخططات تجارية كاملة كقوالب نصية `String.raw` مع رموز `{{PLACEHOLDER}}` (مشروع/عميل/سنة/علامة رجوع). |
| commercial/blueprint_factory.ts | فهرس المخططات وتجسيدها إلى ملفات حقيقية + `manifest.json` بتجزئة SHA-256، مع حارس مسار مقيّد وتطهير بيئة العمليات وبوابة صياغة سريعة. |
| commercial/decomposer.ts | تفكيك المهمة التجارية إلى شرائح مايكر عبر أربع مراحل حتمية وترتيب DAG، وتنفيذها بجارٍ مُحكم (تحقق رموز/استيراد + فشل مغلق عبر `local_synthesis`). |
| commercial/proposal_engine.ts | محرك عروض الأسعار متعدد العملات (EGP/USD/SAR) بمعاملات استعجال/مخاطر ونسب مراحل، ومخرجات markdown ثنائية اللغة + JSON مُهيكل. |
| agency_routes.ts | سطح تشغيل الطبقات الأربع عبر HTTP: `registerAgencyRoutes(app, deps)` تُستدعى من `server.ts` وتنشر مسارات `/api/agency/*` (استقبال، حزمة إصدار واعتماد، دفتر الفوترة، فحص حقوق الملكية، تذاكر دعم، إغلاق CI) مع قراءة السجلات المحفوظة؛ الأخطاء مُصنَّفة 400/404/409/422/500 بفشل مغلق دون تسريب داخلي، وكل تعديل يمر على سجل التدقيق. لا يستورد `ai_pipeline.ts`. |
| agency_store.ts | مخزن مجموعة مشترك للطبقات: `createAgencyCollectionStore({ filePath, contract, parseRecord })` يعيد `{ contract, records }`، يقرأ بفشل مغلق (`CORRUPT_STORE`) عند JSON تالف أو عقد أجنبي أو سجل مكسور، يكتب ذرّياً عبر `.tmp` ثم `rename`، يعيد تحقق السجل عند الكتابة، ويرفض التكرار (`DUPLICATE_ID`) والمجهول (`NOT_FOUND`). |
| intake/intake_engine.ts | طبقة الأعمال 1: يحوّل وصف العميل الخام إلى وثيقة نطاق (داخل/خارج النطاق) + خطة تذاكر v6 مُتحقَّق منها مقابل `V6_TICKET_BOUNDS` + عرض تجاري + جدول تسليم مرحلي، مع رفض `EMPTY_REQUEST`/`CONTRADICTORY_REQUEST` وتصدير JSON وMarkdown. |
| release/release_packager.ts | طبقة الأعمال 2: يبني حزمة التسليم (ملخص تنفيذي غير تقني، تقرير فحوص، changelog، تشغيل، تراجع، مخاطر) ويقيّم بوابة `evaluateReleaseGate`؛ `recordSignOff` يرمي `SIGNOFF_BLOCKED` على حزمة حمراء ويقبل الاعتماد مرة واحدة فقط. |
| billing/ledger_store.ts | طبقة الأعمال 3 (تخزين): سجل JSON محكوم بالتحقق (`parseLedgerState` يرفض المستندات التالفة) لعملاء ومشاريع وطلبات تغيير وفواتير، مع مخزن ذري الكتابة `.tmp`+rename ومخزن ذاكرة للاختبارات. |
| billing/billing_ledger.ts | طبقة الأعمال 3 (عمليات): تسجيل عملاء ومشاريع بآلة حالة مقيّدة، طلبات تغيير تُربط بتذاكر العقد وإلا `OUT_OF_CONTRACT`، فواتير `draft/sent/paid/disputed` بلا تخطّي، تصدير CSV وMarkdown، وفصل ملفات العميل (`IP_VIOLATION`) مع بند ملكية. |
| support/support_desk.ts | طبقة الأعمال 4 (دعم): تذاكر ما بعد التسليم مربوطة بالإصدار و`commit` المسلَّم فعلياً، SLA (sev1 4h … sev4 168h) محسوب من الطوابع الزمنية، دورة حياة `open→investigating→fixed→verified→closed` تطلب `resolution`. |
| support/ci_closure.ts | طبقة الأعمال 4 (إغلاق CI): يقيّم أخضر `verify` و`verify-macos-sandbox` على `346cf00` أو بعده ويتحقق من علامة فجوة القراءة وذكر الأساس في `docs/sandbox-threat-model.md`، مع checklist تشغيلي. |
| support/pre_delivery.ts | طبقة الأعمال 4 (بوابة التسليم): يجمع `check` + `build` + `e2e` + فحص الأسرار؛ الجاهزية تتطلب تشغيل كل مرحلة أساسية ونجاحها، وإلا `STAGE_NOT_RUN`/`STAGE_FAILED`. |
| fleet/capability_matrix.ts | مصفوفة قدرات نقية: 40 لغة برمجة، 17 عائلة خوارزميات، 16 بنية بيانات، 15 مجال رياضيات بمعادلات، 8 صيغ بيانات، وخريطة 18 بيئة لغوية. |
| fleet/agent_roster.ts | سجل 25 متخصصاً برمجياً ثنائي اللغة (24 منفّذ + مستشار معماري وحيد `canImplement:false`)، قواعد مانعة للهلوسة، برومبت محدود ≤2600 حرف، وتحقّق بنيوي وتغطية. |
| fleet/router.ts | موجّه حتمي عربي/إنجليزي بتطبيع الحروف والتشكيل، كشف لغات من النص والامتدادات، تنقيط كلمات/لغات وترتيب حتمي، خطة بمعرّف SHA-256 وبناة برومبت محدودة 6000 حرف مع مخرجات JSON صارمة. |
| fleet/dispatcher.ts | موزّع مُحكم: advisory يتحقق من الاقتباسات في ملفات حقيقية بلا كتابة أو تنفيذ؛ implement يفرض JSON صارم، نطاق الملفات، منع العناصر النائبة والأسرار والأنماط الخطرة، بوابة صياغة، وتحقق استيراد/رموز، ثم يكتب ذرّياً بعد نجاح كل المراحل عبر `local_synthesis` فقط مع AbortSignal ومهلة؛ يبلّغ عن مراحل `local_generation`/`security_syntax_gates` عبر خطاف `onPhase` الاختياري، وتُعزل استثناءات مراقبي `onEvent`/`audit`/`onPhase` كي لا يُسقط مستمع تالف التوزيع أو الكتابة. |
| orchestrator/v6_pipeline.ts | المنسّق الأعلى v6: يحوّل المخطط التجاري إلى خطة مايكر، يتحقق من سلامة الخطة الموردة (معرّفات مراحل مسموحة وفريدة، تغطية كل تذكرة مرة واحدة في مرحلتها الصحيحة، تطابق `fileCount` مع ملفات التذاكر، و`dependsOn` لتذاكر سابقة فقط بلا تكرار أو اعتماد ذاتي)، يوجّه كل تذكرة حتمياً عبر `router.ts`، يوزّعها عبر `dispatcher.ts` في وضع implement داخل نسخة معزولة من مساحة العمل (رفض الروابط الرمزية وحارس `realpath`)، يحترم إلغاء الطلب في نقاط ما قبل/بعد النسخ وقبل التحقق وقبل الاعتماد فيتراجع كاملاً بـ `ABORTED`، يشغّل التحقق الحتمي بمهلة كلية، وعند فشل تحقق حقيقي يدخل شفاءً مغلقاً محدوداً (`HEAL_MAX_ITERATIONS=2`، حتى 8 ملفات/500KB، إعادة تحقق إلزامية، رفض أي تغيير خارج أهداف التذكرة) مع قراءة خريطة ملفات مساحة العمل عبر `readWorkspaceFileMap` المصدَّرة بحدود `MemoryBudgetGuard` (512KiB/ملف، 1MiB سياق تراكمي، 2GiB RSS)، ثم يعتمد الملفات ذرّياً أو يتراجع بالكامل؛ يبث `v6.ticket_progress`/`v6.ticket_complete`/`v6.batch_complete` ويعزل مراقبي SSE والتدقيق، ويسجّل كل مرحلة مع دليل خطوات التحقق (رمز الخروج/الإشارة/المدة/الاقتطاع/رمز الخطأ) في سجل التدقيق بما فيه `v6.healing`. |
| orchestrator/verification.ts | محقق OS حتمي عبر عمليات فرعية بلا shell وبيئة معقّمة ومهلة كلية/خطوة وسقف مخرجات: `tsc --noEmit` + `node:test` لـ TypeScript، `py_compile` + `unittest` لبايثون، فحص/ترجمة/تشغيل لـ C/C++ بالمترجم نفسه المعلن في المخطط، و`JSON.parse` للأهداف JSON؛ يقتل شجرة العملية عند الإلغاء/المهلة عبر `killProcessTree` مع مهلة أمان، ويميّز `ABORTED` عن `VERIFICATION_TIMEOUT`، ويرفض الروابط الرمزية في كل مقطع مسار مع حصر `realpath` القانوني داخل المساحة، ويفشل مغلقاً عند الأوامر غير المسموحة أو غياب الأدوات (`VERIFICATION_TOOL_MISSING`) أو عدم تشغيل اختبارات (`NO_TESTS_RAN`). |
| orchestrator/core_laws.ts | القوانين الأساسية الأربعة الحتمية: اكتمال المواصفة، تنفيذ محلي فقط، سياق محدود بميزانية الذاكرة، وصدق ادعاء التنفيذ/التحقق؛ الانتهاك يعيد `CoreLawReport` و`CoreLawError` (`CORE_LAWS_REJECTED`). |
| orchestrator/omega_company_engine.ts | محرك شركة برمجيات محلية: مهندسو لغتين، مراجعات خبراء، كاسر أمان ثابت، شفاء اختياري، `maxDurationMs`/`EXECUTION_TIMEOUT`، وفحص القوانين والذاكرة قبل `VERIFIED`. |
| orchestrator/omega_math_and_polyglot.ts | تقييم معادلات حتمي آمن، فحص Assembly ساكن يرفض التعليمات المحظورة، سجل مهندسين متعددي المسارات، وبناء تقرير شركة متعدد اللغات. |
| orchestrator/omega_project_blueprint.ts | يولّد مخطط مشروع حتمياً (اسم، لغات، مخرجات متوقعة، `maxDurationMs`) من `kind`/`name`/`idea`/`languages`. |
| orchestrator/omega_standalone_builder.ts | باني standalone offline: عشرة أنواع أهداف وقوالب لأكثر من 45 لغة/تقنية، يفرض القوانين والذاكرة ثم يكتب ذرّياً عبر مجلد staging وإعادة تسمية، ويعيد `BUILT_AND_VERIFIED` أو `FAIL_CLOSED` بلا أي سحابة. |
| orchestrator/omega_artifact_runner.ts | يتحقق من ملف دخول داخل مشروع (رفض المسار الخارج) ويشغّله محلياً عند الطلب ضمن ميزانية وذاكرة. |
| orchestrator/omega_workspace_verifier.ts | يفحص مساحة العمل المولّدة (عدد الملفات/البايتات ونتائج كاسر الأمان) قبل اعتماد `VERIFIED_END_TO_END`. |
| orchestrator/omega_company_cli.ts | CLI يحوّل JSON إلى `buildSoftwareCompanySystem` ويطبع التقرير بـ exit 0/1. |
| orchestrator/omega_full_pipeline_cli.ts | CLI الأنبوب الكامل: مخطط → بناء standalone → تحقق مساحة العمل → كتابة `BUILD_REPORT.json`. |
| orchestrator/omega_studio_cli.ts | محلل وسائط CLI (`--kind/--name/--idea/--langs`) ونقطة دخول `buildStandaloneTarget`. |
| enterprise/deep_tech_divisions.ts | 7 أقسام R&D عميقة، تصنيف حتمي، وخطة معمارية إلزامية بثلاث طبقات. |
| re_lab/binary_inspector.ts | رؤوس ثنائية/برمجية، إنتروبيا، نصوص، فك حزم بروتوكول مع CRC-16 وحارس مسار. |
| solution_catalog.ts | 24 نطاق حل emits حزمة كاملة قابلة للتحقق. |
| toolchain_doctor.ts | يفحص توفر أدوات الأنظمة والبيئات لكل لغة. |
| types.ts | العقود المشتركة: ProjectRecord وGovernorStats أنواع الواجهة. |
| dashboard_metrics.ts | تجميع نقي للدرجات والاختبارات والقياسات والإصلاح من ProjectRecord. |
| event_bus.ts | ناقل pub-sub داخلي وإطارات SSE لدفع تغييرات الحالة والمهام إلى الواجهة. |
| job_queue.ts | طابور worker تسلسلي بمعرّف وحالة وقبول/رفض للفشل بلا توقف. |
| store_repository.ts | مخزن SQLite WAL بواجهة load/save ومرآة JSON وهجرة تلقائية عند الاستعادة. |
| store_schema.ts | مخطط Zod يمنع تحميل متجر تالف قبل استخدام حقوله. |
| verifier.ts | يشغّل اختبارات نظام التشغيل الفعلية ويمنع أرقاماً مُختلقة. |
| watcher.ts | يراقب المجلدات ويقارن SHA-256 ويُطلق تدقيقاً عند التغيير. |
| `i18n.ts` | قاموس عربي/إنجليزي من 715 مفتاحاً يغطي كل شلّ الواجهة والحوار الصوتي ولوحات v3/v4/v5 وفرقة المتخصصين وخط أنابيب v6 ولوحة العمليات التجارية، مع حفظ اللغة محلياً. |
| brain_registry.ts | 4 ملفات عقول محلية ببارامترات حتمية وخريطة نماذج مثبّتة. |
| repo_indexer.ts | فهرس رموز متعدد اللغات بلا تبعيات مع ميزانية رموز. |
| surgical_patcher.ts | SEARCH/REPLACE آمن بفحص مسارات وتحقق وتراجع ذري. |
| dependency_graph.ts | رسم تبعيات موجّه متعدد اللغات، كشف دورات، ترتيب طوبولوجي، نطاق انفجار وتقطيع سياق محدود. |
| enterprise/departments.ts | 10 أقسام هندسية بعقود وبوابات تحقق وتصنيف حتمي يربط كل قسم بعقل محلي. |
| enterprise/work_order_engine.ts | آلة حالة persisted لأوامر العمل مع فشل مغلق صريح وبث كل انتقال عبر SSE. |
| enterprise/repo_ingest.ts | استيعاب مستودع قائم للقراءة فقط مع تدقيق أساس SHA-256 وبوابة ترقية ذرّية للتطوّر/التحصين وبث كل مرحلة عبر SSE. |
| enterprise/peer_review_council.ts | مراجعة عدائية: فحوص ثابتة + عقل `auditor` عبر الجسر المحلي، ترقيع جراحي وإعادة تحقق OS قبل الترقية. |
| enterprise/precision_verifier.ts | قياس زمن/RSS حقيقي، تكرار وتحقق عددية واختبارات حدودية للنطاقات العلمية والخوارزمية. |
| voice/voice_dialogue.ts | كشف لغة المتحدث، توجيه نوايا حتمي (أمر عمل/مستودع/إصلاح/لغة/دكتور/ملخص) وحوار محلي عبر `local_synthesis` بفشل مغلق. |
| voice/offline_stt.ts | تفريغ صوتي محلي اختياري (Whisper/Vosk) بسقف بايتات وبيئة معقّمة و`STT_NOT_CONFIGURED`. |
| voice/voice_process.ts | تطهير بيئة العمليات الفرعية وإدارة حمولة الصوت وامتداداته. |
| `*.test.ts` | 56 ملف اختبار على القرص (43 منها متتبَّعة) تغطي 382 حالة من 386 (آخر تشغيل على Windows: 382 ناجح، 4 متخطّاة POSIX، 0 فاشل؛ الجدول الكامل في `INVENTORY.md`). |
| `playwright.config.ts` + `e2e/studio.spec.ts` | 18 اختبار متصفح E2E منفصلة عن `npm test`، منها اختبار ينشئ سجلاً في كل طبقة ثم ينظّفه من `data/`. |

## مكوّنات الواجهة

| المكوّن | الدور |
|---|---|
| TopNav.tsx | شريط التنقل بين ثمانية عروض وزر مشروع جديد. |
| LiveWaveformHud.tsx | موجات صوتية حية وشريك معرفي وأوامر صوتية. |
| StudioView.tsx | خط الإنتاج وتفاصيل المشروع وتوزيع النماذج. |
| SolutionCatalogView.tsx | كتالوج الـ24 نطاقاً ورفعها إلى خط الإنتاج. |
| WatchView.tsx | إدارة المجلدات المراقبة ونتائج المسح. |
| VaultView.tsx | خزنة الخبرات وحالة النظام والملف المعرفي. |
| MigrationView.tsx | هجرة الأنظمة القديمة واختبارات التطابق. |
| ExportModal.tsx | تصدير ZIP ونشر Git واختيار Dry Run. |
| AuthGate.tsx | شاشة الدخول عندما يُضبط OMEGA_API_KEY. |
| DashboardView.tsx | لوحة قياسات بـ CSS خالص من بيانات المتجر والمتحقق. |
| EnterpriseView.tsx | تبويب أوامر الشركة: الأقسام العشرة، إنشاء/تشغيل أمر، مراقبة الانتقالات الحيّة، لوحات الصيانة/v3/v4/v5، لوحة فرقة المتخصصين v6 (عرض القدرات والـ25 متخصصاً، توجيه المهمة، وتقرير التوزيع المُحكم)، ولوحة خط أنابيب v6 (`enterprise-v6`) بمدخلات المخطط/مساحة العمل/التذكرة وأشرطة تقدم حية لكل تذكرة (توجيه → توليد محلي → بوابات أمان وصياغة → تحقق حتمي → اعتماد/تراجع) مع التقرير النهائي. |
| AgencyView.tsx | لوحة العمليات التجارية بأربعة تبويبات (`intake`/`release`/`billing`/`support`) تقرأ كل شيء من `/api/agency/*`: نموذج استقبال يولّد وثيقة نطاق ويعرضها بجانب السجلات المحفوظة، بطاقات حزم إصدار بحالة البوابة والاعتماد وزر اعتماد/رفض، إحصاءات دفتر الفوترة وجدول الفواتير ورابط Markdown، نموذج تذاكر دعم بانتقالات دورة الحياة وملاحظة/حل إلزاميين، ولوحة تقييم إغلاق CI؛ كل رقم يأتي من القرص ولا يُشتق شيء في المتصفح. |
| VoiceHud.tsx | حوار صوتي ثنائي اللغة: اختيار اللغة، Push-to-Talk، محادثة مستمرة، Barge-In، مؤشرات حالة، وسجل حوار. |

كل مكوّنات الشلّ تستقبل `language` وتمرّر نصوصها الثابتة عبر `t(language, key)`؛ عناوين المشاريع ومخرجات المتحقق تبقى بيانات بلغتها الأصلية. سكربتات `bootstrap.ps1/.sh` لا تغيّر PATH ولا تسحب نماذج إلا بعلم صريح، و`CONTRIBUTING.md` يمنع تعديل `ai_pipeline.ts`.

## تدفق البيانات

1. المستخدم يكتب أو يتحدث → `LiveWaveformHud` → `POST /api/voice/command`.
2. `cognitive.ts` يستخرج النية و`server.ts` ينفّذ الإجراء أو يفتح اقتراحاً.
3. إنشاء مشروع → `POST /api/projects` → `runPipelineSynthesis` في server.ts.
4. `ecosystems.ts` يحدد البيئة، `routing.ts` يحدد نماذج الأدوار، `local_models.ts` يوصي بالمحلي.
5. التوليد يمر عبر `llama-bridge.ts` → `ollama_client.ts` → خادم Ollama على 11434.
6. `security.ts` يفحص المسارات والأسرار، ثم `verifier.ts` ينفّذ اختبارات OS حقيقية.
7. `healer.ts` يمكنه إصلاح الفشل المُقاس فقط، و`App.tsx` يعرض النتيجة النهائية.
8. `backup.ts` يتولى نسخ حالة `data/` دورياً، و`doctor.ts` يتحقق من الجاهزية.
9. الحوار الصوتي: `VoiceHud` → `POST /api/voice/converse` → `voice_dialogue.ts` يوجّه النية → `WorkOrderEngine` / `repo_ingest` / `healer` أو حوار عبر `local_synthesis` → `llama-bridge` → Piper WAV أو Web Speech، مع بث `voice` على SSE.
10. التفريغ الصوتي: `POST /api/voice/transcribe` يستخدم Whisper/Vosk محلياً إن وُجد، وإلا `503 STT_NOT_CONFIGURED` — المتصفح يستخدم SpeechRecognition بدلاً منه.
11. قبل الترقية: `dependency_graph` يحدّد المتأثرين ويمرّر سياقاً مركّزاً إلى `coder`/`healer`، ثم `peer_review_council` يراجع ويعالج، ثم `precision_verifier` يقيس الزمن/RSS والتكرار والحدود — أي فشل CRITICAL/HIGH يُغلق دون كتابة.
12. فحص التلوث `taint_scanner` يعمل في مرحلة `SECURITY_AUDIT` لأوامر العمل وفي تدقيق المستودعات، وكل نتيجة/ترقية/إجراء صوتي يُسجَّل في `audit_ledger` بسلسلة تجزئة ويُبثّ على `ledger` over SSE.
13. v4: `anti_hallucination` يفحص الواردات والرموز قبل أي تحقق OS، ثم `fast_cache` يعيد استخدام نتائج الرسم/التلوث للملفات غير المعدّلة، ثم `fast_fail syntax gate` يفحص الصياغة قبل تشغيل الاختبارات الكاملة؛ `resilience_guard` يوقف دورات الإصلاح الراكدة ويقتل أشجار العمليات وينظّف المساحات القديمة. `/api/runtime/metrics` يقرأ كل هذه العدّادات الحقيقية.
14. v5: أوامر العمل العميقة تُصنَّف تلقائياً إلى 7 أقسام وتحصل على خطة ثلاثية الطبقات؛ `/api/re/inspect-binary` يفحص الملف بمسار حارسى وكاش SHA-256 ويسجّل النتيجة في `audit_ledger`، و`/api/re/decode-frame` يفك الحزم حسب مخطط حقول صريح مع تحقق CRC-16.
15. v6: `GET /api/commercial/blueprints` يعرض كتالوج المخططات الثمانية، و`POST /api/commercial/proposal` يعيد عرضاً ثلاثي العملات بالعربية والإنجليزية مع قيد في `audit_ledger`، و`POST /api/commercial/build` يجسّد المخطط إلى `projects/` بحارس مسار، ثم `decomposer` يقطّع المهمة إلى شرائح مايكر وينفّذها عبر `local_synthesis` → `llama-bridge` بلا أي سحابة، مع بث `work_order` على SSE وقيد `commercial.build` في السجل.
16. v6 الجزء 2: `GET /api/fleet/agents` و`GET /api/fleet/capabilities` يعرضان 25 متخصصاً ومصفوفة القدرات؛ `POST /api/fleet/route` يوجّه المهمة ثنائية اللغة حتمياً إلى فرقة ويبني برومبتات محدودة؛ `POST /api/fleet/dispatch` ينفّذ حتى `maxStages` مراحل عبر `local_synthesis` → `llama-bridge` (advisory بتحقق اقتباسات بلا كتابة/تنفيذ، وimplement ببوابات صارمة وكتابة ذرّية بعد النجاح فقط) مع بث `work_order` وتدقيق `fleet.route`/`fleet.stage`/`fleet.dispatch_complete`. تعرض لوحة `EnterpriseView.tsx` (`enterprise-fleet`) القدرات والمتخصصين وتوجّه المهام وتستدعي التوزيع في اللغتين، مع فشل مغلق في الواجهة عند غياب مساحة العمل أو ملفات الهدف لوضع implement.
17. v6 الجزء 3: `POST /api/v6/execute-ticket` و`POST /api/v6/execute-batch` يتحققان أولاً من مساحة العمل الحقيقية داخل الجذور المسموحة ثم المخطط والخطة والتذكرة وملفات الهدف قبل أي استدعاء نموذج؛ ينفّذ `v6_pipeline` كل تذكرة في نسخة معزولة تحت `os.tmpdir()` عبر `dispatcher` (`local_synthesis` → `llama-bridge`، صفر سحابة)، ثم `verification` يشغّل فحص الصياغة والاختبارات فعلياً، وبعد النجاح فقط تُكتب الملفات ذرّياً وتُرفع `verificationRan: true`؛ أي فشل بوابة أو تحقق يستدعي تراجعاً ذرّياً كاملاً. عند فشل تحقق حقيقي (لا فشل بوابة أمان/صياغة) يحاول `healer` إصلاحاً حتمياً داخل مساحة مرشحة معزولة بحدود صارمة (جولتان، 6 مرشحات لكل جولة، 8 ملفات/500KB، 6 مراحل تحقق) مع قراءة خريطة ملفات مساحة العمل عبر `readWorkspaceFileMap` بحدود `MemoryBudgetGuard` (512KiB/ملف، 1MiB سياق تراكمي، 2GiB RSS)، ثم يعيد التحقق الإلزامي؛ يُقبل الإصلاح فقط إن بقي داخل أهداف التذكرة ونجح التحقق، ويُسجَّل `v6.healing` بدليل المحاولات، وإلا يبقى الخطأ الأصلي مع تراجع كامل. تُبثّ المراحل routing → local_generation → security_syntax_gates → deterministic_verification → accept/rollback على `work_order` وتُسجَّل في `audit_ledger` مع دليل خطوات التحقق، وتعرض `EnterpriseView` شريط تقدم حياً لكل تذكرة. يمرّر المساران إلغاء اتصال العميل (`res.close` إن لم ينتهِ الرد) كـ `AbortSignal` إلى خط الأنابيب فيتحول إلى `ABORTED` مع تراجع كامل، وتُحوَّل المهلة الكلية للتحقق داخلياً إلى `VERIFICATION_TIMEOUT` مع قتل شجرة العملية؛ استثناءات مراقبي SSE/التدقيق معزولة، والتنظيف عند الإقلاع يشمل `omega-v6-sandbox-*`.
18. عزل OS: `sandbox_runner`/`spawnIsolated` يشغّلان العملية المولّدة عبر Job Object (Windows) أو `bwrap` (Linux) أو `sandbox-exec` (macOS) مع `network: 'isolated'` افتراضياً و`'host'` صراحةً للمعاينة الحية؛ على POSIX تُحصر القراءة في مسارات النظام/سلسلة الأدوات المنسّقة ومدخلات `/etc`/`/private/etc` المحددة وworkspace وجذور الملف التنفيذي و`readOnlyPaths` (لا جذر مضيف ولا منزل ولا `/etc/shadow` ولا `/System/Volumes/Data`)، وتُقيَّد الكتابة بworkspace (و`/dev/null` على macOS)؛ probe إقلاع فعلي يفشل بـ `SANDBOX_UNAVAILABLE` عند غياب الأداة أو فشلها، و`os_sandbox.test.ts` و`omega.test.ts` يشغّلان e2e حقيقياً في CI على Linux/macOS مع `OMEGA_REQUIRE_SANDBOX_E2E=1` (مع تحقق Linux محلي عبر WSL وانتظار تحقق macOS في CI).
19. الباني المستقل offline (v6.1): `omega_studio_cli` / `omega_full_pipeline_cli` / `omega_company_cli` و`scripts/omega_run.ps1` تمر عبر `omega_project_blueprint` → `omega_standalone_builder` → `omega_workspace_verifier` مع `MemoryBudgetGuard` (2GiB/512KiB/1MiB) و`core_laws` (اكتمال المواصفة، محلي فقط، سياق محدود، صدق التنفيذ) وقوالب متعددة اللغات؛ الكتابة ذرّية (staging ثم rename) وأي انتهاك يعيد `FAIL_CLOSED` بلا كتابة.
20. طبقات الأعمال الأربع عبر HTTP: `registerAgencyRoutes` (تُستدعى من `server.ts` قبل مُعالج 404 الخاص بـ `/api`) تنشر `/api/agency/*` — `POST /intake` يحوّل وصف العميل الخام إلى وثيقة نطاق وتذاكر v6 محدودة وعرض سعر (فشل مغلق `EMPTY_REQUEST` 400 و`CONTRADICTORY_REQUEST` 422)، `POST /release/pack` و`POST /release/signoff` يبنيان حزمة التسليم ويسجّلان اعتماداً بشرياً لا يمرّ فوق فشل بوابة (`SIGNOFF_BLOCKED`/`ALREADY_SIGNED`)، دفتر `/clients` و`/projects` و`/projects/:id/advance` و`/change-requests` و`/invoices` مع `GET /ledger` و`/ledger.md` و`/invoices/export.csv` وفصل ملفات العميل عن قوالب النظام (`OUT_OF_CONTRACT`/`INVALID_TRANSITION`/`IP_VIOLATION`، و404 لغير المعروف)، تذاكر `/support/tickets` مربوطة بالإصدار والالتزام المسلَّم وساعة SLA مع انتقالات موثّقة، و`/ci-closure` يقرأ سجل git و`docs/sandbox-threat-model.md` فعلياً للحكم على إغلاق `verify-macos-sandbox` بعد `346cf00`؛ الأخطاء تُصنَّف 400/404/409/422/500 برسائل عامة دون تسريب داخلي، وكل تعديل يمرّ على `recordAudit`.
21. حفظ ولوحة تشغيل: كل استقبال وحزمة إصدار وتذكرة دعم تُكتب في `data/agency-{intake,release,support}.json` عبر `agency_store.ts` (ذرّي `.tmp` ثم `rename`، إعادة تحقق عند القراءة والكتابة)، فيصمد السجل عبر إعادة تشغيل الخادم؛ دفتر الفوترة في `data/agency-ledger.json`. تقرأ `AgencyView.tsx` (تبويب «الوكالة» في `TopNav`) نفس المسارات عبر `GET /api/agency/*` وتعرض الأرقام كما هي من القرص، ويغطيها اختبار Playwright واحد ينشئ نطاقاً وحزمة وتذكرة بعلامة فريدة ثم ينظّفها في `finally` حتى تبقى `data/` بلا سجلات اصطناعية.
