# نموذج تهديد العزل على مستوى نظام التشغيل

الحالة: التنفيذ في `src/lib/os_sandbox.ts`. التحقق المحلي تم على Windows فقط؛ مسارات Linux (`bwrap`) وmacOS (`sandbox-exec`) تُشغَّل فعلياً في CI عند ضبط `OMEGA_REQUIRE_SANDBOX_E2E=1`.

## نطاق العزل الحالي

| المنصة | الآلية | ما يُقيَّد فعلياً |
| --- | --- | --- |
| Windows | Job Object عبر مشرف PowerShell (`KILL_ON_JOB_CLOSE` + `CREATE_BREAKAWAY_FROM_JOB`) | عمر العمليات وشجرتها فقط؛ **لا** يقيّد الملفات أو الشبكة |
| Linux | `bwrap`: `--ro-bind / /`، ربط كتابة للـ workspace، `/tmp` خاص، `--unshare-pid/ipc/uts`، `--die-with-parent`، و`--unshare-net` في وضع `network: 'isolated'` فقط | الكتابة خارج الـ workspace، الشبكة (افتراضياً)، وPID/IPC/UTS؛ **لا** يقيّد القراءة |
| macOS | `sandbox-exec` بملف Seatbelt `(deny default)` | الكتابة خارج الـ workspace و`/dev/null`؛ **لا** يقيّد القراءة أو الشبكة |

## قيود معروفة ومقبولة مؤقتاً

### 1. الشبكة على macOS

`buildSeatbeltProfile` يضمّن `(allow network*)`، أي أن الكود المولَّد على macOS يستطيع الاتصال بالشبكة بحرية، بعكس Linux الذي يستخدم `--unshare-net` في الوضع الافتراضي `isolated`. هذا استثناء مؤقت موثق؛ قبل الاعتماد الإنتاجي يجب تقييد القواعد أو تعطيل الشبكة كلياً إذا لم تكن المعاينة الحيّة تحتاجها.

### 2. قراءة نظام ملفات المضيف

`--ro-bind / /` على Linux و`(allow file-read*)` على macOS يتيحان قراءة كل ما يستطيعه المستخدم، بما في ذلك `~/.ssh` و`.env`. الكتابة مقيدة، لكن القراءة ليست كذلك، لذا يمكن لكود غير موثوق تسريب أسرار. البديل المستقبلي: حجب `$HOME` عبر `--tmpfs`، وقصر الربط على مسارات سلاسل الأدوات (`/usr`, `/bin`, `/lib*`, `/etc` المحدد)، وتضييق قواعد القراءة في Seatbelt.

### 3. وضع الشبكة والمعاينة الحيّة على Linux

`sandbox_runner.ts` يشغّل الخادم المولَّد ثم يستدعيه المضيف على `http://127.0.0.1:<port>`. داخل network namespace منفصل، واجهة loopback مختلفة وغير قابلة للوصول من المضيف.

الحل المنفَّذ: يضيف `spawnIsolated` و`buildBubblewrapArgs` معاملاً صريحاً `network: 'isolated' | 'host'`، والافتراضي `'isolated'`، وأي قيمة أخرى ترمي `SANDBOX_UNAVAILABLE` قبل أي تشغيل:

- `'isolated'` يضيف `--unshare-net` على Linux.
- `'host'` يحذفه، وتستخدمه `sandbox_runner` للمعاينة الحيّة صراحةً، فيشارك الخادم شبكة المضيف ويستطيع الاتصال الصادر أو بخدمات `localhost` الأخرى، مع بقاء عزل الكتابة وPID/IPC/UTS.

**مهم:** هذا المعامل يُغيّر سلوك Linux (`bwrap`) فقط حالياً. macOS يستخدم `sandbox-exec` بملف Seatbelt يضمّن `(allow network*)` بغض النظر عن القيمة، وتشديده مؤجل حتى أول تشغيل أخضر على `macos-latest`.

### 4. اعتماد macOS على `sandbox-exec` المهجور

Apple تعتبر `sandbox-exec` واجهة مهجورة وقد تزيلها في إصدار مستقبلي. البديل طويل المدى هو حاويات أو آلية عزل مدعومة رسمياً.

### 5. إنهاء شجرة العمليات

الإنهاء best-effort: `killProcessTree`/`taskkill /T /F` قد يتأثر بسباقات إعادة استخدام PID، والاعتماد الأساسي يبقى على Job Object ومجموعة العمليات. لا يُعد هذا حداً أمنياً صلباً ضد عمليات ترفض الإنهاء.

## حالة التحقق

- Windows: `npm test` يغطي Job Object وe2e الخادم الحقيقي (آخر تشغيل: 291 نجاح / 0 إخفاق / 4 متخطّاة من 295).
- Linux/macOS: `.github/workflows/ci.yml` يثبّت `bubblewrap` ويشغّل probe صريحاً، ويضيف مهمة `macos-latest` لاختبار `sandbox-exec`.
- `os_sandbox.test.ts` يؤكد توفر العزل ويفشل بدل التخطي الصامت عند `OMEGA_REQUIRE_SANDBOX_E2E=1`.
- `omega.test.ts` يفشل بدل التخطي الصامت عند `SANDBOX_UNAVAILABLE` في الوضع الصارم.
- لا يُعتبر مسار POSIX جاهزاً للإنتاج قبل نجاح CI فعلياً على GitHub Actions.

## المخاطر المتبقية

- كود غير موثوق على POSIX يستطيع قراءة أسرار المضيف حتى مع منع الكتابة.
- كود غير موثوق على macOS يستطيع استخدام الشبكة أيضاً.
- حتى إغلاق البندين، يُفضَّل تشغيل الكود غير الموثوق داخل جهاز افتراضي أو حاوية مخصصة، وعدم الاعتماد على Job Object وحده لعزل الملفات على Windows.
