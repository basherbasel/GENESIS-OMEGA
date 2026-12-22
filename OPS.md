# OPS — التشغيل اليومي للورشة الشخصية

هذه الورشة تعمل محلياً على Windows، مع دعم POSIX (Linux/macOS) عبر `scripts/bootstrap.sh` ومهمتي CI، بدون Docker وبدون نشر سحابي. التشغيل اليومي يعتمد على أوامر قليلة واضحة.

## خطة التشغيل الشاملة

| الركن | الملف المرجعي | ما يضمنه |
|---|---|---|
| جرد الملفات والاختبارات | `INVENTORY.md` | 222 ملفاً بعد هذا الالتزام (192 متتبَّعة + 30 جديداً)، 56 ملف اختبار، 386 حالة (382 ناجح + 4 POSIX متخطّاة على Windows) — بالأوامر لا بالتقدير |
| مخزن الحالة | `data/omega_store.db` (WAL) + مرآة `omega_store.json` | كتابة ذرية، وهجرة تلقائية من المرآة عند الاستعادة |
| البث المباشر | `GET /api/events` (SSE) | `event: ready` و`event: state` و`event: job`، نبضة كل 15 ثانية |
| المهام الخلفية | `POST /api/jobs` + `GET /api/jobs/:id` | يُعيد `jobId` فوراً؛ الحالة `queued/running/done/failed` وتُدفع عبر SSE |
| لوحة القياسات | تبويب «لوحة القياسات» | أرقام من المتجر مباشرة؛ أشرطة CSS بلا مكتبة خارجية |
| تقرير PDF | زر «حفظ PDF» → `report/html?print=1` | طباعة المتصفح إلى PDF؛ لا مولّد أصلي |
| اللغة | زر `English`/`العربية` في الشريط | يبدّل نصوص الواجهة الثابتة ويُحفظ في `localStorage` |
| خارطة التوسّع | `ROADMAP.md` | المراحل 0–4 + خارطة v2.0–v6.0 (v6 الأجزاء 1 و2 و3 ✅) + تحديثات ما بعد الدمج ✅ |
| النسخ والاستعادة | `RECOVERY.md` | استعادة فعلية موثّقة بتاريخ |
| الحدود المعروفة | `LIMITATIONS.md` | ما لا يفعله العزل ولا يتحقق منه النظام |
| القرارات | `DECISIONS.md` | لماذا لا Docker ولماذا 3 مشاريع |
| الإثبات | `PROOF.md` | الفرق بين دليل تشغيل ودليل تسليم |

## الأوامر الأساسية

```
npm run dev            تشغيل الاستوديو على 127.0.0.1:3000
npm run backup         نسخ حالة التشغيل
npm run check          lint + 386 اختبار (382 ناجح + 4 POSIX متخطّاة على Windows) + فحص أسرار + doctor
npm run pre-delivery   بوابة ما قبل التسليم: check + build + e2e + فحص الأسرار (exit 1 عند أي فشل أو حذف مرحلة)
npm run ci:closure     قائمة إغلاق verify-macos-sandbox على 346cf00 (exit 1 ما لم تكن الخضراء موثّقة)
npm run doctor         فحص جاهزية مفصّل بجدول [✓/✗/—]
npm run doctor -- --ci فحص CI: البوابات المحمولة تُنفَّذ، والبوابات المضيفة تُعلَن كمتخطاة لا كنجاح صامت
npm run test:e2e    18 اختبار متصفح حقيقي (Playwright chromium)، منفصل عن npm test
npm run check:secrets  فحص الملفات المتتبعة لأنماط البيانات السرية
npm run build          بناء واجهة Vite إلى dist/
scripts/bootstrap.ps1 [-PullModels]   تهيئة Windows (Node≥20 + Ollama + install + doctor + check)
scripts/bootstrap.sh [--pull-models]  تهيئة Linux/macOS (نفس البوابات)
```

## أوامر الباني المستقل offline (v6.1)

```powershell
# بناء هدف standalone محلي (10 أنواع: project/app/program/server/website/script/code/data/math/assembly)
npx tsx src/lib/orchestrator/omega_studio_cli.ts --kind server --name local-svc --idea "خادم محلي" --langs "JavaScript"

# الأنبوب الكامل: مخطط → بناء → تحقق مساحة العمل → BUILD_REPORT.json
npx tsx src/lib/orchestrator/omega_full_pipeline_cli.ts --kind server --name local-svc --idea "خادم محلي" --langs "JavaScript,Python"

# CLI الشركة (نموذج JSON مدمج): تقرير VERIFIED/FAIL_CLOSED بصيغة JSON وexit 0/1
npx tsx src/lib/orchestrator/omega_company_cli.ts

# مختصر Windows: فحص سلامة ai_pipeline.ts + tsc + 6 ملفات اختبار للباني + الأنبوب الكامل
powershell -ExecutionPolicy Bypass -File scripts/omega_run.ps1 -Mode test
powershell -ExecutionPolicy Bypass -File scripts/omega_run.ps1 -Mode build
powershell -ExecutionPolicy Bypass -File scripts/omega_run.ps1 -Mode full
```

`omega_run.ps1` أداة مختصرة وليست بديلاً عن `npm run check`؛ يتحقق من عدم تعديل `src/lib/ai_pipeline.ts` منذ `22ca7cb`، ويشغّل `tsc --noEmit` ومجموعة اختبارات مستقلة (6 ملفات)، ثم الأنبوب الكامل حسب `-Mode`. المخرجات الافتراضية تذهب إلى `generated_targets/` المستبعد من Git.

## أوامر الشركة وصيانة المستودعات (v2.0)

```bash
curl http://127.0.0.1:3000/api/enterprise/departments
curl http://127.0.0.1:3000/api/enterprise/work-orders
curl http://127.0.0.1:3000/api/enterprise/ingest/runs
curl -X POST http://127.0.0.1:3000/api/enterprise/ingest \
  -H 'Content-Type: application/json' -d '{"path":"E:\\code\\my-repo"}'
curl -X POST http://127.0.0.1:3000/api/enterprise/ingest/evolve \
  -H 'Content-Type: application/json' -d '{"path":"E:\\code\\my-repo","mode":"harden-only"}'

# الحوار الصوتي ثنائي اللغة (ينفّذ أوامر حقيقية ويبث حدث voice)
curl -X POST http://127.0.0.1:3000/api/voice/converse \
  -H 'Content-Type: application/json' \
  -d '{"transcript":"Genesis, build an API service","preferredLang":"auto"}'
curl -X POST http://127.0.0.1:3000/api/voice/converse \
  -H 'Content-Type: application/json' \
  -d '{"transcript":"حالة الأدوات والبيئة؟","preferredLang":"ar"}'
curl -X POST http://127.0.0.1:3000/api/voice/transcribe \
  -H 'Content-Type: application/json' -d '{"audioBase64":"...","mimeType":"audio/webm"}'

# v3: رسم التبعيات، فحص التلوث، وسلامة السجل المشفّر
curl -X POST http://127.0.0.1:3000/api/enterprise/graph \
  -H 'Content-Type: application/json' \
  -d '{"path":"E:\\code\\my-repo","targetFile":"src/index.ts"}'
curl -X POST http://127.0.0.1:3000/api/security/taint-scan \
  -H 'Content-Type: application/json' -d '{"path":"E:\\code\\my-repo"}'
curl http://127.0.0.1:3000/api/security/ledger
curl http://127.0.0.1:3000/api/runtime/metrics
curl http://127.0.0.1:3000/api/enterprise/deep-tech
curl -X POST http://127.0.0.1:3000/api/re/inspect-binary \
  -H 'Content-Type: application/json' -d '{"path":"E:\\firmware.bin"}'
curl -X POST http://127.0.0.1:3000/api/re/decode-frame \
  -H 'Content-Type: application/json' \
  -d '{"hex":"010300000002c40b","schema":[{"name":"slave","type":"uint8"},{"name":"func","type":"uint8"},{"name":"start","type":"uint16be"},{"name":"count","type":"uint16be"},{"name":"crc","type":"crc16_modbus"}]}'

# v6 الجزء 1: المصنع التجاري (مخططات حقيقية، تسعير ثلاثي العملات، تفكيك مايكر)
curl http://127.0.0.1:3000/api/commercial/blueprints
curl -X POST http://127.0.0.1:3000/api/commercial/proposal \
  -H 'Content-Type: application/json' \
  -d '{"clientName":"Acme","projectTitle":"Inventory Portal","rawBrief":"متجر إلكتروني مع لوحة إدارة ومدفوعات","blueprintId":"ecommerce-inventory-sync","currency":"EGP","urgency":"standard"}'
curl -X POST http://127.0.0.1:3000/api/commercial/build \
  -H 'Content-Type: application/json' \
  -d '{"blueprintId":"ecommerce-inventory-sync","brief":"لوحة إدارة مخزون","projectName":"Inventory Portal","clientName":"Acme"}'

# v6 الجزء 2: فرقة المتخصصين البرمجيين (توجيه حتمي؛ التوزيع عبر النموذج المحلي ومحدود المعدل)
curl http://127.0.0.1:3000/api/fleet/agents
curl http://127.0.0.1:3000/api/fleet/capabilities
curl -X POST http://127.0.0.1:3000/api/fleet/route \
  -H 'Content-Type: application/json' \
  -d '{"mission":"ابنِ نموذج تعلم آلي لتصنيف النصوص باستخدام Python مع تقييم على بيانات محجوزة","reportLanguage":"ar"}'
# ثم أرسل الخطة الناتجة إلى POST /api/fleet/dispatch مع mode=advisory أو mode=implement (يتطلب workspaceDir وtargetFiles).

# v6 الجزء 3: المنسّق الكامل (تذكرة واحدة أو خطة كاملة) — يتطلب مساحة عمل آمنة تحت data/workspaces أو projects أو os.tmpdir()
curl -X POST http://127.0.0.1:3000/api/v6/execute-ticket \
  -H 'Content-Type: application/json' \
  -d '{"blueprintId":"web-saas-rbac","workspaceDir":"data/workspaces/commercial/web-saas-rbac","ticketId":"T2.1"}'
curl -X POST http://127.0.0.1:3000/api/v6/execute-batch \
  -H 'Content-Type: application/json' \
  -d '{"blueprintId":"web-saas-rbac","workspaceDir":"data/workspaces/commercial/web-saas-rbac"}'
```

مراحل التدقيق والتطوير تُبثّ على `/api/events` تحت الموضوع `ingest` وتظهر مباشرة في تبويب أوامر الشركة. توزيع الفرقة (`/api/fleet/dispatch`) محدود المعدل ويُبثّ على الموضوع `work_order`، ولوحة «فرقة المتخصصين البرمجيين» في تبويب أوامر الشركة تعرض القدرات وتوجّه المهام وتُظهر تقرير التوزيع وفشله المغلق. منسّق v6 (`/api/v6/execute-ticket` و`/api/v6/execute-batch`) محدود المعدل أيضاً، يبثّ `v6.ticket_progress`/`v6.ticket_complete`/`v6.batch_complete` على `work_order`، ويعرض شريط تقدم حياً لكل تذكرة في لوحة `enterprise-v6`. عند قطع اتصال العميل يُمرَّر `AbortSignal` إلى خط الأنابيب فيتوقف بأمان ويعيد التراجع دون كتابة؛ المهلة الكلية للتحقق تُعاد كـ `VERIFICATION_TIMEOUT` مع قتل شجرة العملية، وأي مستمع SSE/تدقيق تالف معزول عن النتيجة، والتنظيف الدوري يزيل نسخ `omega-v6-sandbox-*` القديمة. عند فشل تحقق حقيقي (لا فشل بوابة أمان/صياغة) يحاول المنسّق شفاءً حتمياً محدوداً (جولتان كحد أقصى، 6 مرشحات/جولة، 8 ملفات و500KB كحد أقصى، إعادة تحقق إلزامية) ضمن أهداف التذكرة فقط، ويُسجَّل القرار في التدقيق تحت `v6.healing`؛ تُقرأ خريطة ملفات مساحة العمل عبر `readWorkspaceFileMap` بحدود `MemoryBudgetGuard` (512KiB/ملف، 1MiB سياق تراكمي، 2GiB RSS)، وأي تجاوز يرفض الشفاء بالخطأ الأصلي مع تراجع كامل.

## طبقات الأعمال والتشغيل (تجاري)

أربع طبقات فوق المنسّق لا تمس `src/lib/ai_pipeline.ts` ولا تُضعف `memory_guard`/`core_laws`/`os_sandbox`، وكلها تفشل مغلقاً: `docs/business-operations-layers.md`.

```bash
# 1) الاستقبال والتسعير: وصف عميل خام → وثيقة نطاق + تذاكر v6 محدودة بالحجم + عرض وجدول تسليم
#    src/lib/intake/intake_engine.ts  (runIntake / intakeToJson / intakeToMarkdown)
#    يرفض الطلبات الفارغة والمتناقضة سلوكياً برموز: EMPTY_REQUEST / CONTRADICTORY_REQUEST

# 2) حزمة التسليم والاعتماد البشري: ملخص غير تقني + تقرير فحوص + changelog + تشغيل + تراجع
#    src/lib/release/release_packager.ts  (buildReleasePack / recordSignOff / isDeliverable)
#    البوابة تمنع «جاهز للتسليم» عند فشل أو تحذير حرج: SIGNOFF_BLOCKED

# 3) الفوترة وطلبات التغيير والملكية: سجل JSON محكوم بالتحقق + CSV/Markdown للمحاسبة
#    src/lib/billing/  (registerProject / raiseChangeRequest / linkChangeRequestTickets / createInvoice)
#    أي تذكرة خارج العقد → OUT_OF_CONTRACT، وأي ملف قالب نظام في تسليم العميل → IP_VIOLATION

# 4) بوابة ما قبل التسليم: check + build + e2e + فحص الملفات الحساسة (exit 1 عند أي فشل أو حذف مرحلة)
npm run pre-delivery
npm run pre-delivery -- --json data/exports/pre-delivery.json --md data/exports/pre-delivery.md
npm run pre-delivery -- --only check,secrets --fail-fast

# إغلاق حلقة verify-macos-sandbox على 346cf00 (يقرأ git rev-list وdocs/sandbox-threat-model.md فعلياً)
npm run ci:closure
npm run ci:closure -- --runs data/ci-runs.json --md data/exports/ci-closure.md
```

سطح تشغيل الطبقات الأربع عبر HTTP في `src/lib/agency_routes.ts` (تُستدعى من `server.ts`): المسارات خاضعة لبوابة تسجيل الدخول والحد المعدل، وكل تعديل يمرّ على `recordAudit`. الاستقبال وحزم الإصدار وتذاكر الدعم تُحفظ في `data/agency-intake.json` و`data/agency-release.json` و`data/agency-support.json`، ودفتر الفوترة في `data/agency-ledger.json`، جميعها بكتابة ذرّية (`.tmp` ثم `rename`) وإعادة تحقق عند القراءة والكتابة — فيصمد السجل عبر إعادة تشغيل الخادم، ويفشل مستند تالف بـ`500` (`CORRUPT_STORE`). تقرأ لوحة «الوكالة» (`src/components/AgencyView.tsx`) هذه المسارات نفسها و تعرض الأرقام كما هي من القرص. الأخطاء مُصنَّفة: `400` مُدخلات غير صالحة، `404` سجل غير معروف، `409` تكرار معرّف محتوى مشتق (استقبال أو بناء حزمة مختلف لنفس الإصدار)، `422` قرار مستحيل (`CONTRADICTORY_REQUEST` / `SIGNOFF_BLOCKED` / `ALREADY_SIGNED` / `OUT_OF_CONTRACT` / `IP_VIOLATION` / `INVALID_TRANSITION`)، `500` بيانات تالفة — ورسائل عامة لا تسرّب داخلياً.

```bash
# 1) الاستقبال: وصف خام → وثيقة نطاق + تذاكر v6 + عرض سعر (JSON وMarkdown)
curl -X POST http://127.0.0.1:3000/api/agency/intake -H 'Content-Type: application/json' \
  -d '{"clientName":"Northwind","projectTitle":"Warehouse portal","rawBrief":"<40+ حرف وصف غير متناقض>","blueprintId":"web-saas-rbac","currency":"USD","urgency":"standard"}'

# 2) حزمة التسليم ثم الاعتماد البشري (422 SIGNOFF_BLOCKED عند فشل بوابة، 422 ALREADY_SIGNED عند التكرار)
curl -X POST http://127.0.0.1:3000/api/agency/release/pack -H 'Content-Type: application/json' -d @release-pack.json
curl -X POST http://127.0.0.1:3000/api/agency/release/signoff -H 'Content-Type: application/json' \
  -d '{"pack":{"...":"أعد إرسال حزمة /release/pack"},"decision":"approved","approvedBy":"delivery-owner"}'

# 3) دفتر الفوترة وملكية الملفات
curl http://127.0.0.1:3000/api/agency/ledger
curl http://127.0.0.1:3000/api/agency/invoices/export.csv
curl -X POST http://127.0.0.1:3000/api/agency/clients -H 'Content-Type: application/json' -d '{"name":"Northwind","email":"billing@northwind.test"}'
curl -X POST http://127.0.0.1:3000/api/agency/ip-check -H 'Content-Type: application/json' \
  -d '{"clientFiles":["src/app.tsx"],"systemTemplateFiles":["templates/system/blueprint.ts"]}'

# 4) تذاكر الدعم وإغلاق CI
curl -X POST http://127.0.0.1:3000/api/agency/support/tickets -H 'Content-Type: application/json' \
  -d '{"projectId":"prj-0001","releasedVersion":"1.0.0","deliveredCommit":"346cf00","severity":"sev1","description":"<وصف البلاغ>"}'
curl "http://127.0.0.1:3000/api/agency/support/tickets?commit=346cf00"
curl -X POST http://127.0.0.1:3000/api/agency/ci-closure -H 'Content-Type: application/json' \
  -d '{"runs":[{"job":"verify","commit":"346cf00","conclusion":"success"},{"job":"verify-macos-sandbox","commit":"346cf00","conclusion":"success"}]}'
```

تذاكر الدعم ما بعد التسليم (`src/lib/support/support_desk.ts`) تربط كل بلاغ بإصدار و`commit` مسلَّمين فعليين مع SLA (sev1=4h … sev4=168h)، ودورة الحياة `open → investigating → fixed → verified → closed` تطلب `resolution` للإغلاق. الاختبار التكاملي `src/lib/agency_flow.test.ts` يمرّ بالطبقات الأربع معاً وقراءة وثيقة التهديد الحقيقية، و`agency_routes.test.ts` يشغّل خادم `express` حقيقياً فوق مجلد بيانات مؤقت (بما فيه إعادة قراءة كل السجلات بخادم ثانٍ بعد إعادة التشغيل)، واختبار Playwright في `e2e/studio.spec.ts` يفتح تبويب «الوكالة» وينشئ نطاقاً وحزمة وتذكرة دعم بعلامة فريدة ثم ينظّفها في `finally` حتى تبقى `data/` بلا سجلات اصطناعية.

## التهيئة على جهاز جديد

```powershell
# Windows (PowerShell 5.1/7+)
.\\scripts\\bootstrap.ps1              # لا يسحب نماذج
.\\scripts\\bootstrap.ps1 -PullModels  # يسحب qwen2.5-coder:1.5b و3b صراحةً
.\\scripts\\bootstrap.ps1 -CreateBrains # ينشئ omega-* من Modelfile.* صراحةً
```

```bash
# Linux / macOS
sh scripts/bootstrap.sh
sh scripts/bootstrap.sh --pull-models
sh scripts/bootstrap.sh --create-brains
```

السكربتات تتحقق من Node ≥ 20 ومن اتصال Ollama على `OLLAMA_HOST` (الافتراضي `http://127.0.0.1:11434`)، تنفّذ `npm install` و`npm run doctor` و`npm run check`، ثم تطبع `OMEGA_LOCAL_FIRST=1 npm run dev`. لا تغيّر PATH ولا تحتوي أسراراً. v4 يضبط تحسينات Ollama داخل العملية (`OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0`, `OLLAMA_KEEP_ALIVE=15m`, `OLLAMA_NUM_PARALLEL=1`, `OLLAMA_MAX_LOADED_MODELS=1`) ويطبع إرشادات وضع نماذج Piper في `models/piper/`.

## روتين يومي (قبل 시작 العمل)

1. شغّل `npm run check` — يجب أن ينتهي بـ exit 0 و`critical: 9/9 passed`.
2. راجع سطر `Last backup < 7 days` في جدول doctor؛ إن تجاوز 7 أيام نفّذ `npm run backup`.
3. شغّل `ollama list` وتأكد من وجود `qwen2.5-coder:1.5b`.
4. ابدأ `npm run dev` وأبقِه في الخلفية أثناء العمل.
5. عند إنهاء العمل نفّذ `npm run backup` قبل إغلاق الجهاز.

## جدولة النسخ الاحتياطي عبر Task Scheduler (Windows)

1. افتح "Task Scheduler" → Create Basic Task.
2. الاسم: `GenesisOmega-DailyBackup`، الوصف: `نسخ حالة الاستوديو يومياً`.
3. Trigger: Daily، الساعة 23:00 (أو قبل إيقاف الجهاز بساعة).
4. Action: Start a program.
5. Program: مسار `npm.cmd` الكامل، مثال: `C:\Program Files\nodejs\npm.cmd`.
6. Arguments: `run backup`.
7. Start in: `E:\genesis-omega-autonomous-software-studio`.
8. في تبويب Conditions: شغّل فقط عند اتصال التيار الكهربائي إن كان جهازاً محمولاً.
9. في تبويب Settings: فعّل "Run task as soon as possible after a scheduled start is missed".
10. تحقق يدوياً بـ "Run" ثم راجع أحدث مجلد داخل `backups/`.

## الاحتفاظ (Retention)

- السقف 30 نسخة، يطبّقه `scripts/backup.ts` بعد كل إنشاء.
- التسمية `YYYY-MM-DD-HHmmss` تجعل الترتيب المعجمي مساوياً للترتيب الزمني.
- أول 29 نسخة من القائمة بعد استبعاد الأحدث تُحذف؛ لا حاجة لتدخل يدوي.
- إن أردت أرشفة طويلة المدى، انسخ مجلداً واحداً إلى وسيط خارجي قبل أن يُحذف.

## مراقبة الصحّة

| الفحص | مصدره | ماذا يعني الفشل |
|---|---|---|
| Node >= 20 | `process.versions.node` | بيئة تشغيل قديمة |
| llama-cli / Ollama | `ollama --version` | لا يوجد محرك استنتاج محلي |
| qwen2.5-coder:1.5b | `ollama list` | النموذج غير محمّل |
| مساحة >= 5GB | `statfsSync` | لا مجال للنسخ والعمل |
| .env + OLLAMA_HOST | ملف `.env` | التوليد المحلي غير مُهيّأ |
| أنماط .gitignore | `.gitignore` | خطر تتبع أسرار أو نماذج ضخمة |
| فحص الأسرار | `check-secrets.ts` | مفتاح مرشح داخل git |
| عمر النسخة | مجلد `backups/` | لا توجد نقطة استعادة حديثة |
| Piper AR/EN | `OMEGA_PIPER_MODEL_AR` / `OMEGA_PIPER_MODEL_EN` أو `models/piper/ar_*.onnx` و`en_*.onnx` | يبقى Web Speech بديلاً |
| STT محلي | `OMEGA_WHISPER_BIN` أو `OMEGA_VOSK_MODEL` | `503 STT_NOT_CONFIGURED`، المتصفح يتولى التفريغ |

## استكشاف الأخطاء

- `SECRETS_FOUND` → افتح السطر المذكور في المخرج، احذف القيمة، أعد `npm run check:secrets`.
- `EPERM` أثناء restore → أُصلح في `restore.ts` بمنح صلاحية كتابة مؤقتة.
- `INSECURE_BINDING` → يرفضه `binding_guard.ts` عند الإقلاع إذا كان `HOST` غير محلي بلا `OMEGA_API_KEY`؛ تأكد أن `HOST=127.0.0.1` في `.env`.
- `page reload` أثناء توليد مشروع → تأكد أن `vite.config.ts` يستبعد `**/data/**`.

## حدود التشغيل

- الخادم افتراضياً يربط على 127.0.0.1 فقط؛ `binding_guard.ts` يرفض 0.0.0.0 بلا `OMEGA_API_KEY`.
- rate limit مطبّق على `/api/projects` و`/api/voice/*` و`/api/solutions/generate` و`/api/fleet/dispatch` و`/api/v6/*` و`/api/agency/*` بـ 120/دقيقة؛ يمكن تضييقه بـ `OMEGA_RATE_LIMIT_MAX`.
- طلبات v6 الطويلة تحترم قطع الاتصال والمهلة الكلية (`VERIFICATION_TIMEOUT`)؛ لا تُرسل استجابة إذا أُغلق الاتصال، وتُنظَّف النسخ المؤقتة في `finally`.
- بقية مسارات `/api/*` و`/sandbox/*` غير محدودة؛ لا تعرض المنفذ للشبكة.
- `/api/projects/:id/sandbox/start` يشغّل العملية داخل Job Object على Windows؛ الإيقاف يقتل الأبناء تلقائياً. على Linux يُغلَّف التشغيل بـ `bwrap` (جذر tmpfs فارغ ومسارات نظام/سلسلة أدوات منسّقة للقراءة فقط، و`--unshare-net` في وضع `isolated`) وعلى macOS بـ `sandbox-exec` (Seatbelt `(deny default)` بقاعدة `file-read*` محصورة و`(deny network*)` في وضع `isolated`).
- العزل الافتراضي `network: 'isolated'` يمنع الشبكة والكتابة خارج مساحة العمل ويحصر القراءة في مسارات النظام/سلسلة الأدوات المنسّقة ومدخلات `/etc`/`/private/etc` المحددة وworkspace وجذور الملف التنفيذي و`readOnlyPaths`؛ لا يُربط جذر المضيف ولا مجلد المنزل ولا `/etc/shadow` ولا `/System/Volumes/Data`، وتبقى المسارات المسموحة نفسها قابلة للقراءة. `network: 'host'` يُستخدم صراحةً في `sandbox_runner` للمعاينة الحية فقط (loopback)، و`sandbox-exec` واجهة مهجورة لدى Apple.
- غياب `bwrap`/`sandbox-exec` أو فشل probe الإقلاع يُرجع `SANDBOX_UNAVAILABLE` ولا يوجد مسار غير معزول. التفاصيل والقيود المتبقية في `docs/sandbox-threat-model.md` و`LIMITATIONS.md`.
