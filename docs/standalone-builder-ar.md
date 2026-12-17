# أرشيف باني standalone offline

> ملاحظات مؤرشفة لدفعة `standalone offline builder`. هذا الملف ليس ملخصاً محدّثاً لكل ما أُضيف لاحقاً (مثل `core_laws` و`v6_pipeline` وعزل POSIX)؛ راجع `README.md` و`docs/sandbox-threat-model.md` للحالة الحالية.

حزمة تعمل محلياً دون إنترنت أو سقوط سحابي، وتفرض سقف ذاكرة صارماً (`2 GiB` افتراضياً) وفشلاً مغلقاً (`FAIL_CLOSED`) وتراجعاً ذرّياً، دون تعديل `src/lib/ai_pipeline.ts`.

## المكوّنات

- `src/lib/runtime/memory_guard.ts` + `memory_guard.test.ts`
- `src/lib/orchestrator/omega_company_engine.ts` + `omega_company_engine.test.ts` (يدعم `maxDurationMs` و`EXECUTION_TIMEOUT` وقاطع الدائرة وكسر الثغرات)
- `src/lib/orchestrator/omega_math_and_polyglot.ts` + `omega_math_and_polyglot.test.ts` (معادلات حتمية + فحص Assembly بالأقسام والمبادئ)
- `src/lib/orchestrator/omega_company_cli.ts` + `omega_company_cli.test.ts`
- `src/lib/orchestrator/omega_standalone_builder.ts` + `omega_studio_cli.ts` + `omega_standalone_builder.test.ts`

## التحقق

المكوّنات موجودة مباشرة في المستودع، ويمكن التحقق منها دون نسخ أو فك أرشيف:

```powershell
npx tsc --noEmit
npx tsx --test src/lib/runtime/memory_guard.test.ts src/lib/orchestrator/omega_company_engine.test.ts src/lib/orchestrator/omega_math_and_polyglot.test.ts src/lib/orchestrator/omega_company_cli.test.ts src/lib/orchestrator/omega_standalone_builder.test.ts
npx tsx src/lib/orchestrator/omega_studio_cli.ts --kind server --name local-svc --idea "خادم محلي" --langs "JavaScript"
```
