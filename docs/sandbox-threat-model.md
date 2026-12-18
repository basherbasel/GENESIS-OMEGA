# نموذج تهديد العزل على مستوى نظام التشغيل

الحالة: التنفيذ في `src/lib/os_sandbox.ts`. التحقق الآلي يشمل `npm test` محلياً على Windows، ومهمتي `verify` (Ubuntu) و`verify-macos-sandbox` (macOS) في GitHub Actions مع `OMEGA_REQUIRE_SANDBOX_E2E=1`. التشغيل `50187763868` (commit `2737dd7`) نجح بكامل خطوات المهمتين بعد تشديد شبكة Seatbelt، بما في ذلك اختبار e2e لمنع ربط loopback داخل العزل.

## نطاق العزل الحالي

| المنصة | الآلية | ما يُقيَّد فعلياً |
| --- | --- | --- |
| Windows | Job Object عبر مشرف PowerShell (`KILL_ON_JOB_CLOSE` + `CREATE_BREAKAWAY_FROM_JOB`) | عمر العمليات وشجرتها فقط؛ **لا** يقيّد الملفات أو الشبكة |
| Linux | `bwrap`: `--ro-bind / /`، ربط كتابة للـ workspace، `/tmp` خاص، `--unshare-pid/ipc/uts`، `--die-with-parent`، و`--unshare-net` في وضع `network: 'isolated'` الافتراضي فقط | الكتابة خارج الـ workspace، الشبكة افتراضياً (وتُشارَك شبكة المضيف فقط في وضع `host` الصريح)، وPID/IPC/UTS؛ **لا** يقيّد القراءة |
| macOS | `sandbox-exec` بملف Seatbelt `(deny default)` | الكتابة خارج الـ workspace و`/dev/null`، والشبكة افتراضياً عبر `(deny network*)`؛ تُسمح الشبكة فقط في وضع `host` الصريح؛ **لا** يقيّد القراءة |

## سياسة الشبكة والقيود المعروفة

### 1. سياسة الشبكة على macOS

`buildSeatbeltProfile` يطبّق نفس `SandboxNetworkMode` المستخدم في Linux:

- `'isolated'` (الافتراضي): يضمّن `(deny network*)` ولا يضمّن `(allow network*)`، فيمنع الكود المولَّد من ربط المنافذ أو الاتصال بالشبكة.
- `'host'`: يضمّن `(allow network*)` فقط عند الطلب الصريح، وتستخدمه `sandbox_runner` وحدها للمعاينة الحيّة كي يستجيب الخادم المولَّد على `127.0.0.1` ويصل إليه المضيف.
- أي قيمة أخرى ترمي `SandboxUnavailableError` برمز `SANDBOX_UNAVAILABLE` قبل بناء الملف الشخصي أو تشغيل أي عملية.

هذا يُغلق الاستثناء المؤقت السابق الذي كان يسمح بالشبكة دائماً على macOS.

### 2. قراءة نظام ملفات المضيف

`--ro-bind / /` على Linux و`(allow file-read*)` على macOS يتيحان قراءة كل ما يستطيعه المستخدم، بما في ذلك `~/.ssh` و`.env`. الكتابة مقيدة، لكن القراءة ليست كذلك، لذا يمكن لكود غير موثوق تسريب أسرار. البديل المستقبلي: حجب `$HOME` عبر `--tmpfs`، وقصر الربط على مسارات سلاسل الأدوات (`/usr`, `/bin`, `/lib*`, `/etc` المحدد)، وتضييق قواعد القراءة في Seatbelt.

### 3. وضع الشبكة والمعاينة الحيّة

`sandbox_runner.ts` يشغّل الخادم المولَّد ثم يستدعيه المضيف على `http://127.0.0.1:<port>`. داخل network namespace منفصل على Linux أو مع `(deny network*)` على macOS، لا يستطيع الخادم الاستجابة للمضيف.

الحل المنفَّذ: يضيف `spawnIsolated` و`buildBubblewrapArgs` و`buildSeatbeltProfile` معاملاً صريحاً `network: 'isolated' | 'host'`، والافتراضي `'isolated'`، وأي قيمة أخرى ترمي `SANDBOX_UNAVAILABLE` قبل أي تشغيل:

- على Linux: `'isolated'` يضيف `--unshare-net`، و`'host'` يحذفه.
- على macOS: `'isolated'` يبني `(deny network*)`، و`'host'` يبني `(allow network*)`.
- `sandbox_runner` هو المستدعي الوحيد الذي يمرر `network: 'host'` صراحةً للمعاينة الحيّة، فيشارك الخادم شبكة المضيف ويستطيع الاستجابة على loopback، مع بقاء عزل الكتابة وPID/IPC/UTS على POSIX.
- Windows Job Object لا يعزل الشبكة أصلاً ولا يتأثر بهذا المعامل.

**تنبيه:** وضع `host` مقصود للمعاينة الحيّة فقط؛ الكود المولَّد فيه يستطيع الاتصال الصادر أو بخدمات `localhost` الأخرى، مع بقاء عزل الكتابة وPID/IPC/UTS على POSIX. للتنفيذ غير الموثوق استخدم الافتراضي `isolated`.

### 4. اعتماد macOS على `sandbox-exec` المهجور

Apple تعتبر `sandbox-exec` واجهة مهجورة وقد تزيلها في إصدار مستقبلي. البديل طويل المدى هو حاويات أو آلية عزل مدعومة رسمياً.

### 5. إنهاء شجرة العمليات

الإنهاء best-effort: `killProcessTree`/`taskkill /T /F` قد يتأثر بسباقات إعادة استخدام PID، والاعتماد الأساسي يبقى على Job Object ومجموعة العمليات. لا يُعد هذا حداً أمنياً صلباً ضد عمليات ترفض الإنهاء.

## حالة التحقق

- Windows: `npm test` يغطي Job Object وe2e الخادم الحقيقي (آخر تشغيل محلي: 291 نجاح / 0 إخفاق / 4 متخطّاة من 295).
- Linux/macOS: `.github/workflows/ci.yml` يثبّت `bubblewrap` ويشغّل probe صريحاً، ويشغّل مهمة `macos-latest` probe لـ `sandbox-exec` واختبارات `os_sandbox.test.ts` و`omega.test.ts`. المهمتان تضبطان `OMEGA_REQUIRE_SANDBOX_E2E=1`.
- `os_sandbox.test.ts` يؤكد توفر العزل ويفشل بدل التخطي الصامت عند `OMEGA_REQUIRE_SANDBOX_E2E=1`، ويتحقق من أن ملف Seatbelt الافتراضي يمنع الشبكة وأن `host` يسمحها، ويختبر e2e على macOS رفض ربط منفذ loopback داخل العزل.
- `omega.test.ts` يشغّل المعاينة الحيّة عبر `sandbox_runner` ويتحقق من وصول المضيف إلى `/health`، ويفشل بدل التخطي الصامت عند `SANDBOX_UNAVAILABLE` في الوضع الصارم.
- التشغيل `50187763868` (commit `2737dd7`) نجح بكامل خطوات `verify` و`verify-macos-sandbox` بعد تشديد شبكة Seatbelt.

## المخاطر المتبقية

- كود غير موثوق على POSIX يستطيع قراءة أسرار المضيف حتى مع منع الكتابة.
- وضع `host` في المعاينة الحيّة يسمح للكود المولَّد بالوصول إلى الشبكة المضيفة على Linux وmacOS؛ يجب إبقاء استخدامه مقصوراً على المعاينة أو استخدام `isolated`.
- Windows Job Object لا يعزل الشبكة ولا يقيّد قراءة/كتابة الملفات.
- حتى إغلاق البنود أعلاه، يُفضَّل تشغيل الكود غير الموثوق داخل جهاز افتراضي أو حاوية مخصصة، وعدم الاعتماد على Job Object وحده لعزل الملفات على Windows.
