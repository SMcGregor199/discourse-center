# AGENTS.md

These instructions apply throughout the Discourse Center repository.

## 1. Repository orientation

Discourse Center is a browser-based academic research and writing workspace.
It uses React 19, TypeScript, Vite 7, React Router 7, Tiptap 3, and ProseMirror.
Projects and images live in browser `localStorage`. Citations use MLA, and the
AI research assistant returns mock results.

The guided workflow links research items, annotations, claims, draft passages,
provenance review, and Markdown export. Guided passages and rich-text documents
are stored separately.

- `src/main.tsx` starts the app. `src/App.tsx` defines routes and layout.
- `src/components/` contains screens, including `EditorShell.tsx` for editing and autosave.
- `src/lib/storage.ts` defines data models, persistence, normalization, and citation formatting.
- `src/lib/tutorial.ts` manages tutorial state and progress.
- `tests/` contains Vitest suites using jsdom and React Testing Library.

The guided evidence-to-prose MVP and its [specification](docs/features/guided-evidence-to-prose-mvp.md)
represent an earlier product exploration. The [product vision](docs/product/PRODUCT_VISION.md)
establishes the current approved working direction. The [discovery record](docs/product/PRODUCT_DISCOVERY.md)
is nonbinding except for explicitly approved decisions. Preserve existing
functionality unless explicitly authorized to change it. Do not independently extend the historical
MVP model into new features.

## 2. Engineering commands

Run commands from the repository root. Prefer `npm ci` to install locked
dependencies. The audit used Node.js 24.22.3 and npm 11.19.1. The repository
has no explicit Node.js version pin.

| Purpose | Command from `package.json` | Run during audit? |
|---|---|---|
| Start development server | `npm run dev` | Yes |
| Type-check and build | `npm run build` | Yes |
| Run tests once | `npm run test:run` | Yes |
| Lint | `npm run lint` | Yes |
| Generate coverage | `npm run test:coverage` | Yes |
| Run Vitest interactively | `npm test` or `npm run test:watch` | No |
| Open Vitest UI | `npm run test:ui` | No |
| Preview production build | `npm run preview` | No |

## 3. Verification baseline

The 2026-12-10 audit at commit `0c82f0d` recorded these results.

- **Passed** — `npm ci`, development server HTTP smoke checks, production build,
  and all 47 tests across two files.
- **Failed** — ESLint reported two unused `_citationStyle` parameters in
  `src/lib/storage.ts`. Coverage could not run because `@vitest/coverage-v8` was missing.
- **Warnings** — npm flagged the esbuild install script, Tiptap reported a
  duplicate `link` extension, and Vite flagged a bundle over 500 kB.
- **Gaps** — No committed CI/CD workflow or real-browser end-to-end suite.
  Automated checks cover little of editor autosave, image operations, citation
  insertion, or storage failures.

Check the current baseline before editing. Run relevant tests during development.
For application code changes, run the build, test suite, and lint whenever possible.
Verify affected user workflows when practical.

Do not introduce regressions. Investigate failures and distinguish new issues
from existing ones. Never silently weaken, skip, or remove tests or assertions.
Never report failed checks as passing. Existing failures do not authorize
unrelated fixes or dependency changes.

## 4. Agent operating boundaries

Within an approved task, you may inspect the repository and history, install
locked dependencies, run existing checks, and make bounded, reversible changes
to code, relevant tests, and directly affected documentation. Follow existing
patterns. Preserve user work and compatibility with stored data. Avoid unrelated
refactoring and speculative abstractions. Never expose or commit credentials
or sensitive user data.

These actions require explicit maintainer approval unless the task already grants it.

- Changing product direction, requirements, or user-facing scope.
- Making major architectural changes or changing persisted models, storage keys, or migrations.
- Adding, removing, or upgrading dependencies.
- Introducing external services, APIs, or AI integrations.
- Introducing or changing infrastructure or CI/CD workflows.
- Performing destructive operations, deleting user data, or deploying to production.

**Git safeguards.** Push to remotes and open pull requests only within the
authority granted by the task. Force-pushing, rewriting shared history, merging
into protected branches, and publishing releases require explicit authorization.

## 5. Product and documentation conflicts

The README describes multiple citation styles and a default first project.
The app supports MLA only and can start with an empty dashboard. The MVP spec
still describes the implemented guided workflow as unstarted.

Neither existing behavior nor historical specifications establish approved
future direction. When a discrepancy materially affects the task, identify
the conflict, explain its implications, and request clarification before
making a consequential product decision.

When a decision blocks progress, complete all safe, independent work within
scope. Once that work is exhausted, report the blocker, explain the available
options, and recommend a course of action. Never infer authorization to proceed.

## 6. Task completion and reporting

Review the final changes against the approved scope and acceptance criteria.
Report the following concisely.

- Changes made and relevant files.
- Commands and functional checks performed, actual test counts, failures,
  warnings, and any skipped, blocked, or unrun checks.
- Unresolved issues, risks, and outstanding work.
- Material assumptions and decisions.
- Documentation updates and remaining discrepancies.
