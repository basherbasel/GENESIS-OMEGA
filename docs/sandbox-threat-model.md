# نموذج تهديد العزل على مستوى نظام التشغيل

الحالة: التنفيذ في `src/lib/os_sandbox.ts`. التحقق الآلي يشمل `npm test` محلياً على Windows، وe2e فعلي لـ Linux عبر WSL Ubuntu 24.04 (`bwrap 0.9.0`) مع `OMEGA_REQUIRE_SANDBOX_E2E=1`، ومهمتي `verify` (Ubuntu) و`verify-macos-sandbox` (macOS) في GitHub Actions. آخر تشغيل CI أخضر موثّق قبل تحصين القراءة هو `50187763868` (commit `2737dd7`)؛ تغييرات قصر القراءة الحالية تحتاج تشغيل CI جديداً للتحقق من `sandbox-exec` على macOS.

## نطاق العزل الحالي

| المنصة | الآلية | ما يُقيَّد فعلياً |
| --- | --- | --- |
| Windows | Job Object عبر مشرف PowerShell (`KILL_ON_JOB_CLOSE` + `CREATE_BREAKAWAY_FROM_JOB`) | عمر العمليات وشجرتها فقط؛ **لا** يقيّد الملفات أو الشبكة |
| Linux | `bwrap`: جذر tmpfs فارغ (بلا `--ro-bind / /`)، `--ro-bind-try` لمسارات نظام/سلسلة أدوات منسّقة ومدخلات `/etc` محددة (المحمّل وNSS وTLS والمنطقة الزمنية)، `--dev /dev` و`--proc /proc` و`/tmp` خاص، ربط كتابة للـ workspace، `--unshare-pid/ipc/uts`، `--die-with-parent`، `--new-session`، و`--unshare-net` في وضع `network: 'isolated'` الافتراضي فقط | القراءة من المسارات المنسّقة وworkspace وجذور وقت التشغيل المشتقة من الملف التنفيذي و`readOnlyPaths` فقط (لا `/` ولا مجلد المنزل ولا `/var` ولا `/etc` كاملاً)؛ الكتابة خارج الـ workspace؛ الشبكة افتراضياً (وتُشارَك شبكة المضيف فقط في وضع `host` الصريح)؛ PID/IPC/UTS |
| macOS | `sandbox-exec` بملف Seatbelt `(deny default)` مع قاعدة `(allow file-read* ...)` واحدة محصورة | القراءة من مسارات النظام/سلسلة الأدوات المنسّقة ومدخلات `/private/etc` المحددة والأجهزة وworkspace وجذور الملف التنفيذي و`readOnlyPaths` فقط (بلا `/System/Volumes/Data` ولا `/Users` ولا `/` ولا `/private/etc` كاملة)؛ الكتابة خارج الـ workspace و`/dev/null`؛ الشبكة افتراضياً عبر `(deny network*)`، وتُسمح فقط في وضع `host` الصريح |

## سياسة الشبكة والقيود المعروفة

### 1. سياسة الشبكة على macOS

`buildSeatbeltProfile` يطبّق نفس `SandboxNetworkMode` المستخدم في Linux:

- `'isolated'` (الافتراضي): يضمّن `(deny network*)` ولا يضمّن `(allow network*)`، فيمنع الكود المولَّد من ربط المنافذ أو الاتصال بالشبكة.
- `'host'`: يضمّن `(allow network*)` فقط عند الطلب الصريح، وتستخدمه `sandbox_runner` وحدها للمعاينة الحيّة كي يستجيب الخادم المولَّد على `127.0.0.1` ويصل إليه المضيف.
- أي قيمة أخرى ترمي `SandboxUnavailableError` برمز `SANDBOX_UNAVAILABLE` قبل بناء الملف الشخصي أو تشغيل أي عملية.

هذا يُغلق الاستثناء المؤقت السابق الذي كان يسمح بالشبكة دائماً على macOS.

### 2. قراءة نظام ملفات المضيف

استُبدل السماح العام بالقراءة بسياسة سماح محددة على المنصتين:

- **Linux:** لا يُربط جذر المضيف؛ يبدأ `bwrap` من جذر tmpfs فارغ، ثم يربط قراءة فقط مسارات النظام/سلسلة الأدوات المنسّقة (`/usr`، `/bin`، `/sbin`، `/lib`، `/lib32`، `/lib64`، `/libx32`) ومدخلات `/etc` اللازمة للمحمّل وNSS وTLS والمنطقة الزمنية (`ld.so.cache`، `ld.so.conf.d`، `alternatives`، `ssl`، `ca-certificates`، `pki`، `hosts`، `resolv.conf`، `passwd`، `group`، `localtime`...). لا يُربط `/etc` كاملاً، ولا `/etc/shadow`، ولا `/root` أو `/home` أو `/var`، ولا يُستخدم `--ro-bind / /`. تُستخدم `--ro-bind-try` لتحمّل غياب بعض المسارات في توزيعات مختلفة، ويفشل probe الإقلاع مغلقاً إن لم يتوفر وقت تشغيل صالح.
- **macOS:** قاعدة `(allow file-read* ...)` واحدة تشمل مسارات فرعية منسّقة (`/System/Library`، `/System/Cryptexes`، `/System/Volumes/Preboot`، `/usr`، `/bin`، `/sbin`، `/Library/Frameworks`، `/Library/Developer`، `/opt/homebrew`، `/private/var/db/dyld`، `/private/var/db/timezone`، `/dev/fd`)، ومدخلات `/private/etc` محددة (منها `ssl` و`passwd` و`group` و`hosts` و`resolv.conf`)، وأجهزة (`/dev/null`، `/dev/zero`، `/dev/random`، `/dev/urandom`، `/dev/tty`)، وworkspace. يُستبعد `/System/Volumes/Data` (الذي يحوي مجلدات المستخدمين) و`/Users` و`/` و`/private/etc` كشجرة كاملة.
- **جذور ديناميكية:** يشتق الباني جذر قراءة فقط من `process.execPath` والملف التنفيذي المحلول: بادئة التثبيت (أب مجلد `bin`/`sbin`)، وجذر `node_modules` إن كان الملف التنفيذي داخله (مثل `tsx` المحلي). تُحلّ أسماء الملفات التنفيذية المجردة عبر `PATH` في `spawnPosixIsolated` قبل بناء السياسة.
- **`readOnlyPaths`:** يقبل `SandboxSpawnOptions` خيار `readOnlyPaths` لمسارات سلسلة أدوات إضافية للقراءة فقط؛ المسارات النسبية تُتجاهل، والمسارات التي تُحلّ إلى `/` تُرفض بـ `SANDBOX_UNAVAILABLE`، وتُقلَّم التكرارات والمسارات المغطاة بالسماح الثابت أو المتداخلة.

**المتبقي:** أي أسرار موضوعة داخل المسارات المسموحة (مثل `/usr` أو `/opt/homebrew` أو `/Library/Developer` أو داخل workspace أو `readOnlyPaths` الذي يمرره المستدعي) تبقى قابلة للقراءة؛ و`/etc/passwd` و`/etc/group` بيانات وصفية متاحة عادةً؛ وWindows لا يقيّد الملفات أصلاً.

### 3. وضع الشبكة والمعاينة الحيّة

`sandbox_runner.ts` يشغّل الخادم المولَّد ثم يستدعيه المضيف على `http://127.0.0.1:<port>`. داخل network namespace منفصل على Linux أو مع `(deny network*)` على macOS، لا يستطيع الخادم الاستجابة للمضيف.

الحل المنفَّذ: يضيف `spawnIsolated` و`buildBubblewrapArgs` و`buildSeatbeltProfile` معاملاً صريحاً `network: 'isolated' | 'host'`، والافتراضي `'isolated'`، وأي قيمة أخرى ترمي `SANDBOX_UNAVAILABLE` قبل أي تشغيل:

- على Linux: `'isolated'` يضيف `--unshare-net`، و`'host'` يحذفه.
- على macOS: `'isolated'` يبني `(deny network*)`، و`'host'` يبني `(allow network*)`.
- `sandbox_runner` هو المستدعي الوحيد الذي يمرر `network: 'host'` صراحةً للمعاينة الحيّة، فيشارك الخادم شبكة المضيف ويستطيع الاستجابة على loopback، مع بقاء عزل الكتابة والقراءة وPID/IPC/UTS على POSIX.
- Windows Job Object لا يعزل الشبكة أصلاً ولا يتأثر بهذا المعامل.

**تنبيه:** وضع `host` مقصود للمعاينة الحيّة فقط؛ الكود المولَّد فيه يستطيع الاتصال الصادر أو بخدمات `localhost` الأخرى، مع بقاء عزل الكتابة والقراءة وPID/IPC/UTS على POSIX. للتنفيذ غير الموثوق استخدم الافتراضي `isolated`.

### 4. اعتماد macOS على `sandbox-exec` المهجور

Apple تعتبر `sandbox-exec` واجهة مهجورة وقد تزيلها في إصدار مستقبلي. البديل طويل المدى هو حاويات أو آلية عزل مدعومة رسمياً.

### 5. إنهاء شجرة العمليات

الإنهاء best-effort: `killProcessTree`/`taskkill /T /F` قد يتأثر بسباقات إعادة استخدام PID، والاعتماد الأساسي يبقى على Job Object ومجموعة العمليات. لا يُعد هذا حداً أمنياً صلباً ضد عمليات ترفض الإنهاء.

## فجوة القراءة المتبقية (Read Gap)

<!-- read-gap: documented -->

**الحالة:** موثَّقة منذ التزام `346cf00` (قصر قراءة POSIX + ميزانية خرائط ملفات v6) ولم تُغلَق بعد. هذا القسم هو المرجع الآلي لبوابة الإغلاق `src/lib/support/ci_closure.ts`.

ما تزال قابلاً للقراءة رغم قصر политикات السماح:

1. **أسرار داخل المسارات المسموحة.** القصر يمنع القراءة *خارج* القائمة لا داخلها؛ أي ملف داخل `/usr` أو `/opt/homebrew` أو `/Library/Developer` أو جذر `node_modules` أو workspace أو `readOnlyPaths` التي يمرّرها المستدعي يبقى مقروءاً.
2. **بيانات وصفية وشهادات إلزامية.** `/etc/passwd` و`/etc/group` و`/hosts` و`resolv.conf` و`ssl`/`ca-certificates` و`localtime` داخل `/private/etc` (وعلى Linux داخل مجموعة `/etc` المنسّقة) مسموحة لأن NSS وTLS لا يعملان بدونها.
3. **الأجهزة.** `/dev/null` و`/dev/zero` و`/dev/random` و`/dev/urandom` و`/dev/tty` و`/dev/fd` تقبل القراءة بحكم اتصالها المباشر بالنواة.
4. **الشبكة في وضع `host`.** المعاينة الحيّة تشارك شبكة المضيف، فيصبح الوصول إلى الخدمات المحلية ممكناً رغم بقاء قصر الملفات.
5. **Windows.** لا فجوة قراءة *محدَّدة* لأن العزل لا يقيّد الملفات أصلاً؛ Job Object يقتصر على عمر العمليات وشجرتها.

**كيفية إغلاق الفجوة (قواعد تشغيل):**

- تشغيل `verify` و`verify-macos-sandbox` بلون أخضر على التزام يساوي `346cf00` أو يليه، مع توثيق رقم تشغيل CI.
- الاحتفاظ بالعلامة `<!-- read-gap: documented -->` أعلاه وذكر `346cf00` داخل هذا الملف؛ تقرير `evaluateCiClosure` لا يعطي `closed: true` إلا عند توفّر الاثنين معاً.
- رفض أي تسليم يعتمد على عزل الملفات على Windows، وحصر `host` في المعاينة الحيّة وحدها.
- عدم وضع أسرار داخل أي مسار مسموح، وعدم تمرير `readOnlyPaths` واسعة من المستدعي.

## حالة التحقق

- Windows (2026-12-18): `npm test` → 298 حالة في 43 ملف اختبار: 294 ناجح، 0 فاشل، 4 حالات POSIX في `os_sandbox.test.ts` متخطّاة صراحةً؛ `os_sandbox.test.ts` = 15 حالة (11 ناجحة + 4 متخطّاة). ويغطي e2e الخادم الحقيقي عبر `sandbox_runner`.
- Windows (2026-12-19، بعد طبقات الأعمال الأربع وسطح HTTP لها): `npm test` → 360 حالة (356 ناجح، 0 فاشل، 4 حالات POSIX متخطّاة صراحةً)، `npm run test:e2e` → 17/17، `npm run pre-delivery` → `PRE_DELIVERY_READY` (check + build + e2e + secrets). بوابة الإغلاق `npm run ci:closure` (`src/lib/support/ci_closure.ts`) لا تُغلق الحلقة ما لم يسجّل كل من `verify` و`verify-macos-sandbox` تشغيلاً أخضر على `346cf00` أو بعده، مع بقاء علامة `<!-- read-gap: documented -->` وذكر `346cf00` في هذا الملف.
- Linux (تحقق محلي عبر WSL Ubuntu 24.04، Node v22.14.0، `bwrap 0.9.0`، 2026-12-18): مع `OMEGA_REQUIRE_SANDBOX_E2E=1` مرّ `os_sandbox.test.ts` بـ 10 حالات و0 فشل و5 حالات Windows-only متخطّاة، بما فيه e2e حقيقي يثبت رفض الكتابة خارج workspace، ورفض قراءة سرّ من `/var/tmp`/المنزل، وقراءة `readOnlyPaths` مع منع الكتابة داخله، وقتل مجموعة العمليات. ومرّ اختبار `omega.test.ts` الحي (Python + SQLite تحت `bwrap` بجذر tmpfs فارغ مع `network: 'host'`) 1/1.
- Linux/macOS CI: `.github/workflows/ci.yml` يثبّت `bubblewrap` ويشغّل probe صريحاً، ويشغّل مهمة `macos-latest` probe لـ `sandbox-exec` واختبارات `os_sandbox.test.ts` و`omega.test.ts`. المهمتان تضبطان `OMEGA_REQUIRE_SANDBOX_E2E=1`.
- `os_sandbox.test.ts` يؤكد توفر العزل ويفشل بدل التخطي الصامت عند `OMEGA_REQUIRE_SANDBOX_E2E=1`، ويتحقق من بناء args الـ bwrap (جذر فارغ، مسارات منسّقة، لا `/` ولا منزل، `readOnlyPaths`، رفض `/`، الشبكة)، ومن ملف Seatbelt المحصور في القراءة والكتابة والشبكة، ويختبر e2e حقيقياً على Linux وmacOS لرفض قراءة/كتابة المضيف والسماح بـ `readOnlyPaths` للقراءة فقط.
- macOS: تغييرات Seatbelt (قاعدة `file-read*` المحصورة) مغطاة باختبارات الوحدة التي مرّت على Windows/Linux، لكن e2e الخاص بـ `sandbox-exec` لم يُشغَّل محلياً؛ يلزم تشغيل `verify-macos-sandbox` في CI بعد الدفع للتأكد من سلوك dyld/الأجهزة على macOS الفعلي.
- `omega.test.ts` يشغّل المعاينة الحيّة عبر `sandbox_runner` ويتحقق من وصول المضيف إلى `/health`، ويفشل بدل التخطي الصامت عند `SANDBOX_UNAVAILABLE` في الوضع الصارم.
- آخر تشغيل CI موثّق قبل تحصين القراءة: `50187763868` (commit `2737dd7`) ونجح بكامل خطوات `verify` و`verify-macos-sandbox`.

## المخاطر المتبقية

- كود غير موثوق على POSIX قد يقرأ أي أسرار موجودة داخل المسارات المسموحة (مسارات النظام/سلسلة الأدوات المنسّقة أو جذر الملف التنفيذي أو `readOnlyPaths` الذي يمرره المستدعي أو workspace)؛ لا يمنع العزل ذلك، لذا لا تضع أسراراً في تلك المسارات ولا تمرّر `readOnlyPaths` واسعة.
- وضع `host` في المعاينة الحيّة يسمح للكود المولَّد بالوصول إلى الشبكة المضيفة على Linux وmacOS؛ يجب إبقاء استخدامه مقصوراً على المعاينة أو استخدام `isolated`.
- Windows Job Object لا يعزل الشبكة ولا يقيّد قراءة/كتابة الملفات.
- `sandbox-exec` واجهة مهجورة لدى Apple وقد تزيلها مستقبلاً؛ و`bwrap` يتطلب user namespaces غير مقيّدة (وإلا يفشل probe الإقلاع بـ `SANDBOX_UNAVAILABLE`).
- العزل لا يحمي من ثغرات kernel أو من تسريب البيانات عبر القنوات الجانبية أو الشبكة في وضع `host`.
- حتى إغلاق البنود أعلاه، يُفضَّل تشغيل الكود غير الموثوق داخل جهاز افتراضي أو حاوية مخصصة، وعدم الاعتماد على Job Object وحده لعزل الملفات على Windows.
