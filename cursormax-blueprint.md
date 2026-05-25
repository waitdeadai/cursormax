# cursormax — portar el harness `claudemax` sobre Cursor Composer 2.5

**Deep research 2026 · ¿se puede hacer un harness estilo `claudemax` para el nuevo Composer de Cursor?**

Veredicto corto: **sí, se puede, y el mapeo es sorprendentemente 1:1.** Cursor expone exactamente las cuatro piezas que `claudemax` necesita del lado de Anthropic — una superficie *headless* programática, un sistema de *hooks* que puede **bloquear**, paralelismo con aislamiento por worktree, y un sustrato de config en archivos. La diferencia real no está en "se puede o no", sino en **cómo se reconfigura el cost-guard** para el modelo de cómputo de Cursor y en un puñado de caveats que conviene conocer antes de escribir la primera línea.

> Fuentes verificadas a 2026-05-24. Composer cambia rápido; revalidá flags de CLI y precios contra `cursor.com/docs` y `cursor.com/pricing` antes de comprometer presupuesto.

---

## 1. Las cuatro piezas que hacen falta (y que Cursor tiene)

`claudemax` se apoya en cuatro primitivas de Claude Code / Agent SDK. Cada una tiene equivalente directo en Cursor:

| Primitiva en `claudemax` | Para qué la usás | Equivalente en Cursor | Estado |
|---|---|---|---|
| Agent SDK `query()` headless | Spawneás sesiones autónomas sin IDE | `cursor-agent -p` (print/non-interactive) con `--force` | ✅ existe, estable |
| Hooks PreToolUse / PostToolUse que **deniegan** | Los 35 dark-patterns que bloquean `rm -rf`, fake cites, credential leaks | `.cursor/hooks.json` — `preToolUse`, `beforeShellExecution`, `beforeReadFile`, `afterFileEdit`, `beforeMCPExecution`, `stop`, `afterAgentResponse` | ✅ pueden denegar |
| Subagents (Mode A) + Agent Teams + worktrees (Mode B) | Fan-out paralelo del DAG | **Fan-out por procesos `cursor-agent -p` (uno por leaf)** + worktrees hasta 8 (Cursor 3.0). Los subagents *nativos* (`.cursor/agents/`) NO corren en CLI/cloud — solo IDE (ver §5b) | ⚠️ vía procesos, no subagents nativos |
| `CLAUDE.md` + `.claude/skills/` + slash commands | Config, skills, umbrellas | `AGENTS.md`/`CLAUDE.md` (la CLI los lee), `.cursor/rules/`, `.cursor/skills/` + auto-descubre `.claude/skills/`, `.cursor/commands/*.md` | ✅ |

La conclusión arquitectónica: **el orquestador de `claudemax` (el binario `cmax` en TS que decompone, rutea y verifica) se reusa casi entero.** Lo que cambia es la capa de ejecución: en vez de llamar `query()` del Agent SDK, spawneás procesos `cursor-agent -p --output-format stream-json` y parseás los eventos NDJSON.

---

## 2. La superficie headless: `cursor-agent`

Esta es la pieza que muchos asumen que no existe y sí existe. La CLI (`cursor-agent`, también invocable como `agent` desde 2026; `cursor-agent` sigue funcionando por compat) corre interactiva o headless.

Forma básica equivalente a un `query()`:

```bash
# 1 sesión autónoma, edita archivos, emite eventos para tu orquestador
cursor-agent -p --force --model composer-2.5 \
  --output-format stream-json \
  "implementá el SPEC en SPEC.md, dejá los tests en verde"
```

Flags que importan para el harness:

- **`-p`** — print/headless, no interactivo. Es el "modo `query()`".
- **`--force`** — el equivalente real a tu `bypassPermissions`: confía el workspace implícitamente y permite edits sin prompt por-edit. (También se puede declarar `approvalMode: "unrestricted"`, respetado sin `--force` desde feb 2026.)
- **`--model <m>`** — `composer-2.5`, `composer-2-fast`, `gpt-5.5`, `claude-opus-4.7`, etc. Esto es tu **router de modelos**.
- **`--output-format`** — `text` | `json` (un objeto result) | `stream-json` (NDJSON: `system/init` con modelo + CWD + session, `user`, `thinking`, `assistant`, `tool_use`, `result`). El `stream-json` es lo que parseás con `jq` o tu lector de eventos para barras de progreso, gating y rollup.
- **`--resume <session_id>`** / `resume` / `ls` / `create-chat` — control de sesiones.
- **`--file <path>`** — leer el prompt/tarea desde archivo (útil para pasar un sub-SPEC entero sin escaping).
- **Transcripts JSONL** — headless escribe transcripts JSONL. Ese es tu **sustrato de memoria** (donde `claudemax` usa SQLite FTS5, acá indexás los JSONL vos).
- **`sandbox.json`** — controles de red granulares (user-config only / con defaults / allow-all). Acota el blast radius sin OS-level sandbox.

Auth para automatización: `CURSOR_API_KEY` (generás la key en el dashboard → Integrations → User API Keys) o `agent login` por browser.

**Caveat de fiabilidad:** el modo `-p` tuvo un bug donde colgaba indefinidamente si el workspace requería *trust* (reportado ene-2026). Se arregló: ahora `--force` implica trust del workspace. Validá que estés en build de feb-2026 o posterior antes de meter esto en un loop de varios días.

---

## 3. Los hooks: los 35 dark-patterns portan casi enteros

Esto es lo que vuelve viable el port y no solo "técnicamente posible". Cursor tiene hooks de ciclo de vida (desde v1.7, oct-2025; expandidos en ene-2026 con ejecución 10–20x más rápida) que corren como **procesos externos** comunicándose por **stdio con JSON**, y que pueden **denegar** la acción. Config en `.cursor/hooks.json` (proyecto) o `~/.cursor/hooks.json` (global); todos los hooks de todos los niveles se ejecutan.

Mapeo de los hooks de `llm-dark-patterns` → eventos de Cursor:

| Hook dark-pattern | Evento Claude Code | Evento Cursor equivalente |
|---|---|---|
| `no-vibes` (bloquea `rm -rf`, `git reset --hard`) | PreToolUse / Bash | `beforeShellExecution` (con `matcher`) |
| `no-approval-sneak` (edits a `.env`, `secrets/`, `.ssh/`) | PreToolUse / Edit | `afterFileEdit` + `beforeReadFile` |
| `no-credential-leak-in-handoff` (`sk-*`, `ghp_*`, AWS) | PreToolUse | `beforeReadFile` (redacción antes de mandar a la LLM) / `beforeSubmitPrompt` |
| `no-fake-cite`, `no-aggregator-hallucination` | Stop / texto | `afterAgentResponse` / `stop` |
| `no-silent-worker-success`, `no-cherry-pick-rollup` | SubagentStop | `subagentStop` + `stop` |
| MCP gating | — | `beforeMCPExecution` / `afterMCPExecution` |

Eventos Cursor disponibles para Agent: `sessionStart`/`sessionEnd`, `preToolUse`/`postToolUse`/`postToolUseFailure`, `subagentStart`/`subagentStop`, `beforeShellExecution`/`afterShellExecution`, `beforeMCPExecution`/`afterMCPExecution`, `beforeReadFile`/`afterFileEdit`, `beforeSubmitPrompt`, `preCompact`, `stop`, `afterAgentResponse`/`afterAgentThought`. Tab (autocomplete) usa un set separado (`beforeTabFileRead`, `afterTabFileEdit`) — útil si querés políticas distintas para edits autónomos de Tab vs tareas explícitas de Agent.

**El gran caveat de hooks:** Cursor solo soporta **command hooks** (un ejecutable). Claude Code además tiene *prompt hooks* (evaluación semántica vía LLM) y *agent hooks* (análisis profundo con herramientas). Los dark-patterns que en `claudemax` dependían de un juicio semántico de LLM tenés que reimplementarlos como:

1. Un command hook determinista (regex/AST) — para la mayoría (credential leak, rm -rf, paths sensibles) alcanza, y de hecho es **mejor** porque es rápido y no consume tokens.
2. Un command hook que internamente llama a un LLM barato (Composer Standard o Haiku vía API) cuando sí necesitás juicio — más lento, bloquea el loop, usalo solo donde haga falta.

---

## 4. Paralelismo: tus Mode A / Mode B existen los dos

| Modo `claudemax` | Cómo lo hacés en Cursor |
|---|---|
| **Mode A** — SDK subagents para ≤5 sub-Specs / runs cortos | **Spawneás N procesos `cursor-agent -p` desde tu orquestador, uno por hoja del DAG.** (Los subagents *nativos* de Cursor con contexto aislado existen pero **solo en el IDE**, no en CLI/cloud — ver §5b. Para un harness headless el patrón correcto es proceso-por-leaf.) |
| **Mode B** — Agent Teams + worktree isolation para swarms multi-día | Agents Window (Cursor 3.0): hasta **8 agentes paralelos**, cada uno en su **git worktree** aislado (checkout distinto, sin pisarse). `/multitask` (3.2) "Build in Parallel" identifica las partes independientes del plan y las farmea a subagents async. `/best-of-n` corre el mismo prompt en varios modelos y elegís el mejor. |
| **multispec DAG** — Opus decompone, fan-out por leaf | Tu orquestador hace la decompose (con Opus 4.7 o Composer 2.5 como planner) y emite el DAG; cada leaf = un `cursor-agent -p` en su worktree. El rollup verify se hace con un proceso fresco. |
| **Plan/exec split** | "Plan Mode in Background" (Cursor 2.0): planeás con un modelo mientras otro implementa. |

**Caveat de routing en subagents:** Cursor pisa el modelo configurado del subagent en tres casos — el modelo está bloqueado por admin de team, el modelo requiere **Max Mode** y no lo tenés, o el modelo no está en tu plan. En planes legacy request-based sin Max Mode, **los subagents corren Composer pase lo que pase**. En planes usage-based + Max Mode, caen al modelo del padre. Diseñá el router sabiendo esto: si querés Opus en un subagent de verify, necesitás Max Mode habilitado o plan que lo permita; si no, vas a terminar verificando con Composer (que igual empata a Opus en CursorBench, así que tampoco es drama).

---

## 4b. Orquestación multi-modelo: Claude planifica, Composer ejecuta

Este es el corazón del diseño que querés, y la buena noticia es que **es el patrón que Cursor mismo recomienda**: hacer Composer 2.5 el default y routear tareas específicas a Opus 4.7 o GPT-5.5 por hook o por rule. No estás peleando contra el grano de la herramienta — estás usándola como fue pensada.

### Roster de modelos que sirve Cursor (mayo 2026)

Cursor expone, por el mismo model picker y por la CLI vía `--model`: **Composer 2.5** (y `composer-2.5-fast`), Composer 2, **Claude Opus 4.7**, **GPT-5.5**, **Gemini 3.1 Pro**, y otros. Cada uno tiene un costo distinto en el compute pool.

### Reparto de roles (quién hace qué y por qué)

| Rol en el pipeline | Modelo | Por qué ese y no otro |
|---|---|---|
| **Planner / arquitecto** (decompose, multispec, DAG) | **Claude Opus 4.7** | Lidera en razonamiento arquitectónico profundo, contexto largo y reliability one-shot. El plan malo se paga N veces en el fan-out; acá pagás por juicio. |
| **Spec QA / introspect** (verifyHints, gate de confianza) | Opus 4.7 o Composer 2.5 | Si el SPEC es estándar, Composer alcanza; si es novel/security, Opus. |
| **Ejecutor de código** (sub-Spec /goal, el fan-out) | **Composer 2.5 Standard** | Empata a Opus en SWE-Bench Multilingual (79.8% vs 80.5%) y CursorBench (63.2% vs 61.6%) a **~1/10 del input y ~1/30 del output**. Es donde se gasta el 80% de los tokens → acá optimizás costo. |
| **Ejecutor con humano esperando** | Composer 2.5 Fast | Misma inteligencia, más throughput, 6x el precio. Solo si hay alguien mirando. |
| **Especialista terminal/shell** (CI, migraciones, terminal-pesado) | **GPT-5.5** | Lidera Terminal-Bench 2.0 por ~13 puntos sobre Composer y Opus. Routealo solo en leafs shell-heavy. |
| **Verificador ciego (rollup)** | **Claude Opus 4.7** | El verifier no debe ser el mismo modelo que ejecutó. Opus relee el repo y re-chequea condiciones. Independencia + reliability. |
| **Trivial** (search, classify, format) | **Auto mode** | No toca el pool. Gratis. |

La lógica de fondo: **el juicio (plan + verify) se concentra en Claude, la mano de obra (exec) en Composer, el nicho terminal en GPT.** Composer es tan bueno y tan barato en coding que ya no tiene sentido quemar Opus ejecutando; Opus se reserva para las dos puntas donde un error se propaga.

### Cómo asignás modelo por rol — tres mecanismos

**1. Por proceso en el fan-out (el principal para un harness headless).** Tu orquestador decide el modelo de cada leaf y lo pasa por `--model`:

```bash
# planner: Opus decompone y emite el DAG
cursor-agent -p --model claude-opus-4.7 --output-format stream-json \
  --file goal.md > dag.jsonl

# ejecutores: Composer 2.5, uno por leaf, en su worktree
for leaf in "${LEAVES[@]}"; do
  model="composer-2.5"
  [[ "$(cmx classify "$leaf")" == "terminal" ]] && model="gpt-5.5"
  [[ "$(cmx classify "$leaf")" == "novel-security" ]] && model="claude-opus-4.7"
  ( cd "../wt-$leaf" && \
    cursor-agent -p --force --model "$model" \
      --output-format stream-json --file "specs/$leaf.md" \
    | cmx stream-parser --leaf "$leaf" --gate ) &
done
wait

# verifier ciego: Opus, proceso fresco
cursor-agent -p --model claude-opus-4.7 --output-format stream-json \
  --file rollup-conditions.md | cmx gate-verify
```

**2. Por subagent declarativo (`.cursor/agents/*.md`) — para cuando corrés dentro del IDE.** Cursor soporta subagents con frontmatter que incluye `model` por agente. Esto te da el patrón supervisor/executor declarativo:

```markdown
---
name: planner
description: Decompone goals grandes en sub-Specs verificables con DAG. Usar al inicio de cualquier run autónomo.
model: claude-opus-4.7
readonly: true
is_background: false
---
Sos el arquitecto. Decomponé el goal en 2–12 sub-Specs con verifyHints mecánicamente chequeables...
```

```markdown
---
name: executor
description: Implementa un sub-Spec dejando los tests en verde. Usar para cada hoja del DAG.
model: composer-2.5
readonly: false
is_background: true
---
Sos el ejecutor. Implementá el SPEC, corré los tests, iterá hasta verde...
```

```markdown
---
name: verifier
description: Verificación ciega independiente. Usar después de que un sub-Spec se marca done para confirmar que la implementación es funcional.
model: claude-opus-4.7
readonly: true
is_background: false
---
Releé el repo desde cero y re-chequeá cada condición de completitud. No asumas nada del implementador...
```

Campos clave del frontmatter: `model` (inherit / fast / ID específico), `readonly: true` (el agente solo lee — perfecto para planner y verifier, no pueden tocar archivos por accidente), `is_background: true` (async, el padre no espera — para los ejecutores paralelos), `description` (es el **trigger** de auto-delegación: Cursor lo lee para decidir cuándo delegar, escribilo como un job description específico).

**3. Por skill (`SKILL.md` frontmatter) — para chains de fases.** Las skills pueden declarar `model` (y `effort: low|medium|high`) para que cada fase del chain corra en el modelo correcto sin perder el contexto acumulado. Útil para tu chain audit → design → execute → validate.

### El truco de oro para planes altos: BYO key + pool

Podés combinar dos vías de pago para no quemar el pool 20x de Ultra con Opus:

- **Plan + verify (Opus 4.7) por tu propia API key de Anthropic** → pagás a Anthropic directo, **no toca el compute pool de Cursor**.
- **Exec (Composer 2.5) por el pool de Cursor** → el 80% del volumen de tokens corre sobre los créditos de Ultra que ya pagaste.

Resultado: el pool 20x queda casi entero para ejecución (que es barata de por sí), y las dos puntas caras de juicio van por una key separada que controlás aparte. Es el equivalente exacto a tu split de `claudemax` (plan/verify nunca demotados) pero con la economía dada vuelta a tu favor.

---

## 5. Filosofía recalibrada: el cost-guard cambia de eje

La filosofía de `claudemax` ("effectiveness es el techo, el cost-guard solo protege el sobre mensual del crédito Max") **se mantiene**, pero el sobre que protegés es otro. En Anthropic protegías el Agent SDK credit pool ($100 Max5x / $200 Max20x). En Cursor protegés el **compute pool a precios API**.

Lo que tenés que internalizar del modelo de Cursor 2026:

- **Auto mode no toca el pool.** Es efectivamente ilimitado en planes pagos. Para lo trivial (edits chicos, clasificación, búsqueda) → Auto. Equivale a tu demote a Haiku, pero gratis.
- **Composer 2.5 Standard es el caballo de batalla.** $0.50/M input, $2.50/M output. Empata a Opus 4.7 en CursorBench v3.1 (63.2% vs 61.6% en defaults) y SWE-Bench Multilingual (79.8% vs 80.5%) a **~1/10 del costo por token**. Este es tu nuevo "exec default" — donde `claudemax` ponía Sonnet, vos ponés Composer 2.5 Standard.
- **Composer Fast ($3.00/$15.00) solo con humano esperando.** 6x más caro, misma inteligencia, más throughput. Para background/batch/CI/runs largos NO paga. Regla: Fast solo si hay alguien mirando la pantalla.
- **Frontier (Opus 4.7 / GPT-5.5) solo donde el juicio importa.** Opus para arquitectura profunda en contextos muy largos y one-shot reliability. GPT-5.5 lidera Terminal-Bench 2.0 por ~13 puntos → trabajo shell-pesado. Estos sí queman pool fuerte (Opus hasta ~10x el costo de un request base).
- **Max Mode: contexto hasta 1M, ~20% de sobrecargo, 200 tool-calls vs 25 estándar.** "Heavy MAX usage puede quemar tu allowance en días, incluso en Ultra." Reservalo para cuando *de verdad* necesitás el millón de tokens o las 200 tool-calls.
- **BYO API key saltea el pool entero.** Conectás tu propia key de Anthropic/OpenAI y pagás al provider directo a tarifa API. Para un harness esto es oro: ruteás plan/verify (Opus) por tu key de Anthropic y no tocás el pool de Cursor, dejando el pool 20x de Ultra entero para el exec con Composer.

**Multipliers de crédito (orden de magnitud, validar en `cursor.com/pricing`):** GPT-5.5 ≈ 1x base, Composer 2.5 Standard ≈ comparable a base (es lo más barato por token: ~$0.50/$2.50 por M), Claude Opus 4.7 ≈ **hasta 10x** (quema el pool 5–10x más rápido que un modelo base), Max Mode añade ~20% de sobrecargo encima. En costo por tarea medido por Cursor: Composer 2.5 ~$0.50/tarea, GPT-5.5 ~$2.20, Opus 4.7 ~$7. Por eso el reparto de §4b carga la ejecución masiva en Composer y reserva Opus para las dos puntas.

### Routing recomendado para planes altos (Ultra)

| Fase del pipeline | Modelo | Vía | Por qué |
|---|---|---|---|
| `/deepresearch` | Composer 2.5 Standard + `--browser` / WebSearch | pool | barato, suficiente para research sourced |
| decompose / spec / architect | Opus 4.7 | **BYO Anthropic key** | juicio, no quema pool; o Composer 2.5 si querés todo dentro |
| sub-Spec exec (default) | **Composer 2.5 Standard** | pool | empata Opus a 1/10 del costo |
| exec con humano esperando | Composer 2.5 Fast | pool | latencia |
| escalada (novelty/security/complejidad ≥7) | Opus 4.7 o GPT-5.5 | pool o BYO | reliability / terminal-bench |
| trivial (search/classify/format) | Auto mode | gratis | no toca pool |
| blind verify (rollup) | Opus 4.7 | BYO key | verificador independiente, no quema pool |

Spend limit duro seteado el día 1 (Settings → overage cap). Esto reemplaza tu lógica de demote por % de crédito: en Cursor el hard-cap lo pone la plataforma, y tu router decide *qué modelo* dentro de ese cap.

---

## 6. Sustrato de config: rules + commands + skills

- **`.cursor/rules/`** (declarativo, always-on): convenciones, estilo, "usá TS strict". Equivale a la parte estática de tu `CLAUDE.md`.
- **`AGENTS.md` / `CLAUDE.md`**: la CLI los lee directo. **Reusás tu `CLAUDE.md` tal cual.**
- **`.cursor/commands/*.md`** (slash commands): cada umbrella tuya (`/cmax`, `/opusolo`, `/workflow`) es un `.md`. Project-level (`.cursor/commands/`) + global (`~/.cursor/commands/`).
- **Skills `SKILL.md`** (Cursor 2.4, procedural/on-demand): Cursor **auto-descubre `.claude/skills/`, `.codex/skills/` y `.cursor/skills/`**. O sea, **tus skills de `claudemax` son descubiertas sin tocar nada.** Progressive disclosure: el agente ve nombre+descripción, carga el cuerpo solo si lo necesita. `disable-model-invocation: true` las vuelve slash-command puro.
- Comandos built-in que te sirven gratis: `/worktree`, `/multitask`, `/best-of-n`, `/create-rule`, `/migrate-to-skills`.

---

## 7. Lo que NO es 1:1 (caveats honestos)

1. **No hay `cmax doctor` para el plan.** Cursor no expone una API limpia de "qué plan/cuánto crédito me queda" como el Agent SDK. El cost-guard lo basás en el usage dashboard (lectura manual o scraping), en spend limits duros, y en la regla de routing. No vas a poder hacer demote automático por "crédito > 70/90/95%" tan limpio como en `claudemax`.
2. **Hooks command-only.** Sin prompt-hooks ni agent-hooks. Los dark-patterns semánticos se reimplementan deterministas o con un LLM-call dentro del script (ver §3).
3. **Composer corre EXCLUSIVO dentro de Cursor.** No hay API key suelta de Composer; no lo sacás del ecosistema. El harness vive sobre `cursor-agent` sí o sí. Si mañana querés multi-provider de verdad (MiniMax, etc.), eso no entra por acá — para eso seguís con `minmaxing` v1.
4. **Background/cloud agents cobran VM-time metered.** Los agentes cloud (no los locales en worktree) acumulan costo de cómputo aparte. Para runs largos preferí worktree local + `cursor-agent -p` local.
5. **`--force` = mismo blast radius que `bypassPermissions`.** Edita/ejecuta/red/credenciales sin pedir permiso. Los hooks son red de seguridad, no sandbox. Misma disciplina que ya tenés en `claudemax`: `--permission default` equivalente cuando hay secrets/prod en scope.
6. **Subagent model override** (ver §4): el modelo del subagent no siempre se respeta. Plan-dependiente.
7. **⚠️ Los subagents NATIVOS de Cursor (`.cursor/agents/`) NO corren en CLI ni en Cloud Agents — solo en el IDE.** Esto es lo más importante para tu diseño multi-modelo. Confirmado por el equipo de Cursor (limitación conocida, feb-2026): si intentás orquestar con subagents declarativos vía `cursor-agent`, el orquestador los lee y **los ejecuta en serie dentro del mismo contexto** en vez de en paralelo aislado (les falta el Task tool en la CLI). **Implicancia de diseño:** para `cursormax` headless, el paralelismo y el reparto de modelos NO se delega a los subagents nativos — lo hacés vos spawneando N procesos `cursor-agent -p --model X` (el mecanismo #1 de §4b). Los subagents declarativos (`.cursor/agents/*.md`) los reservás para cuando trabajás interactivo dentro del IDE (mecanismo #2). Es decir: el blueprint multi-modelo es correcto, pero la vía de ejecución headless es proceso-por-leaf, no subagent-nativo. Verificá si esto cambió en builds posteriores antes de asumir lo contrario.

---

## 8. Arquitectura `cursormax` (el orquestador)

```
cursormax (TS, monorepo pnpm — reusa el 70% de claudemax)
├── packages/cli            # binario `cmx` / `curmax`
│   ├── ask                 # entry friendly → mismo engine que run
│   ├── run                 # pipeline multispec completo
│   │   ├── deepresearch    # cursor-agent -p --browser, source ledger    [Composer 2.5]
│   │   ├── decompose       # planner: Opus 4.7 (BYO key) → N sub-Specs + DAG
│   │   ├── specqa          # verifyHints mecánicamente chequeables        [Opus o Composer]
│   │   ├── fanout          # spawn N `cursor-agent -p` (1 por leaf), modelo por rol:
│   │   │                   #   exec default → Composer 2.5 Standard
│   │   │                   #   terminal-heavy → GPT-5.5
│   │   │                   #   novel/security → Opus 4.7
│   │   │                   #   (proceso-por-leaf; NO subagents nativos en CLI — §7.7)
│   │   ├── verify          # verifier ciego, proceso fresco              [Opus 4.7 BYO]
│   │   └── rollup-verify   # integración                                 [Opus 4.7 BYO]
│   ├── router              # composer-2.5-std default; escala a Opus/GPT por intent
│   ├── classify            # clasifica leaf → {exec | terminal | novel-security}
│   ├── stream-parser       # lee NDJSON stream-json → progreso/gating
│   ├── doctor              # auth + usage dashboard read (best-effort)
│   └── memory              # indexa transcripts JSONL (FTS5 propio)
├── .cursor/
│   ├── hooks.json          # 35 dark-patterns portados (command hooks)
│   ├── hooks/*.sh          # ejecutables deterministas
│   ├── agents/*.md         # planner/executor/verifier con `model` por rol (solo IDE)
│   ├── commands/*.md       # /cmax /opusolo /workflow
│   └── rules/*.mdc         # convenciones always-on
├── .claude/skills/         # tus skills existentes (auto-descubiertas)
└── AGENTS.md               # reusa CLAUDE.md
```

Núcleo del fan-out (pseudo):

```bash
# por cada hoja del DAG, en su worktree, modelo según router
for leaf in "${LEAVES[@]}"; do
  git worktree add "../wt-$leaf" -b "cmx/$leaf"
  ( cd "../wt-$leaf" && \
    cursor-agent -p --force \
      --model "$(cmx route "$leaf" --emit-model)" \
      --output-format stream-json \
      --file "specs/$leaf.md" \
    | cmx stream-parser --leaf "$leaf" --gate ) &
done
wait
cmx rollup-verify --blind --model claude-opus-4.7   # BYO key
```

---

## 9. Plan de build (milestones)

1. **M1 — Spike headless.** Un `cursor-agent -p --force --output-format stream-json` ejecutando un SPEC trivial; parser NDJSON funcionando. Validar build ≥ feb-2026 (bug del hang).
2. **M2 — Hooks port.** Llevar los 35 dark-patterns a `.cursor/hooks.json` como command hooks. Los deterministas primero; marcar los que necesitan LLM-call.
3. **M3 — Router multi-modelo + cost-guard.** El `classify` que mapea cada leaf a `{exec → Composer 2.5 | terminal → GPT-5.5 | novel-security → Opus 4.7}`. Planner y verifier siempre Opus por BYO Anthropic key. Spend limit duro en Cursor.
4. **M4 — multispec + fan-out Mode A.** Decompose → DAG → N procesos `cursor-agent`. Rollup verify blind.
5. **M5 — Mode B worktrees + Agents Window.** Aislamiento por worktree, hasta 8, `/multitask`.
6. **M6 — Memory.** Indexar transcripts JSONL.
7. **M7 — `cmx doctor` best-effort + remote.** Lectura de usage; la app mobile de Cursor + background agents ya te dan "remote-from-phone" nativo, pero tu stack tmux+Tailscale+ntfy de `setup.sh` funciona igual sobre `cursor-agent`.

---

## 10. TL;DR

- **Se puede.** Las cuatro primitivas existen: headless (`cursor-agent -p`), hooks que deniegan (`.cursor/hooks.json`), paralelismo aislado (worktrees + `/multitask`), config en archivos (rules + commands + skills, con auto-descubrimiento de `.claude/skills/`).
- **El orquestador se reusa.** Cambiás la capa de ejecución de `query()` → `cursor-agent` y parseás `stream-json`.
- **Orquestación multi-modelo = el patrón que Cursor recomienda:** Composer 2.5 default, routear a Opus/GPT por hook o rule. **Claude Opus 4.7 planifica y verifica** (las dos puntas de juicio), **Composer 2.5 ejecuta** (el 80% del volumen, a ~1/10 del costo), **GPT-5.5** para leafs terminal-heavy. Auto mode para lo trivial (gratis).
- **El reparto se asigna por `--model` en el fan-out** (mecanismo headless) o por `model` en `.cursor/agents/*.md` (cuando trabajás en el IDE).
- **⚠️ Subagents nativos solo en IDE, no en CLI/cloud.** Por eso el paralelismo headless es proceso-por-leaf que vos spawneás, no delegación a subagents nativos.
- **Exprimir Ultra (20x):** Composer Standard por el pool para todo el exec; Opus de plan/verify por **BYO Anthropic key** (no toca el pool); Fast solo con humano esperando; Max Mode solo para 1M context / 200 tool-calls.
- **Caveats:** sin API limpia de plan/crédito, hooks command-only, Composer atado a Cursor, subagents nativos no van en CLI, subagent model override plan-dependiente.

> Próximo paso natural: un repo `waitdeadai/cursormax` espejando la estructura de `claudemax`, empezando por M1 (spike headless) para confirmar fiabilidad del `-p` en tu build antes de portar los hooks.
