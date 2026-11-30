# STAFF — Fidelidade (Customer Loyalty Lookup)

**Actor(s):** STAFF | MANAGER
**Goal:** Look up any customer's active loyalty balance, earning history, and redemption history from the dashboard
**UCs covered:** UC-016 (admin/staff variant)
**Status:** Built (M13-S25; TD57-S15 feedback states built: `00c` redrawn, `01d`, `01e` added)

## Flow

```mermaid
flowchart TD
    classDef existing fill:#e6ffe6,stroke:#3a3
    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee

    Start(["Sidebar → Fidelidade"]) --> SearchPage["/dashboard/loyalty<br/>Buscar cliente"]
    SearchPage --> Input(("Digita nome, e-mail ou telefone"))
    Input --> Results{"Resultado?"}

    Results -->|"Nenhum cliente"| NoResults["estado vazio<br/>Nenhum resultado"]
    NoResults --> Input

    Results -->|"1+ clientes"| Click(("Click no cliente"))
    Click --> Detail["/dashboard/loyalty/[customerId]?tab=entries|redemptions<br/>Saldo + histórico + resgates"]

    Detail --> HasBalance{"Tem pontos?"}
    HasBalance -->|"Sim"| Balance["Saldo ativo + data de expiração<br/>Histórico de ganhos (paginado)<br/>Histórico de resgates (paginado)"]
    HasBalance -->|"Não"| NoEntries["estado vazio<br/>Sem pontos acumulados"]

    Balance --> Back(("Voltar à busca"))
    NoEntries --> Back
    Back --> SearchPage

    Results -->|"Falha ao buscar"| SearchError["mensagem de página<br/>+ Tentar novamente"]
    SearchError --> Input
    Detail -->|"Falha ao carregar"| RouteError["error.tsx<br/>mensagem de página + Tentar novamente"]
    Balance -->|"Carregar mais falha"| LoadMoreError["mensagem sob 'Exibindo X de Y'<br/>o botão é a nova tentativa"]

    class SearchPage,Detail,NoResults,NoEntries,SearchError,RouteError,LoadMoreError existing
```

**Note (2026-07-31 docs audit):** the detail route's shape drifted from the original query-param design (`/dashboard/loyalty?customerId=`) to a path segment (`/dashboard/loyalty/[customerId]`), and tabs are named `entries`/`redemptions`, not `earn`/`redeem`.

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `/dashboard/loyalty` | `LoyaltySearchPage` | M13-S25 | ✅ Done |
| `/dashboard/loyalty/[customerId]` | `CustomerLoyaltyPage` | M13-S25 | ✅ Done |
| Estado vazio — sem resultados | inline em `LoyaltySearchPage` | M13-S25 | ✅ Done |
| Estado vazio — sem pontos | inline em `CustomerLoyaltyPage` | M13-S25 | ✅ Done |
| Falha na busca, falha do "Carregar mais", `error.tsx` do detalhe | `LoyaltySearchResults`, `CustomerLoyaltyEntriesTab` / `RedemptionsTab`, `[customerId]/error.tsx` | TD57-S15 | ✅ Done — shared `FeedbackMessage` (`manager/feedback-pane.md`) |

## Prototype

Folder: `staff/prototypes/fidelidade/`

| File | Screen | UC | Status |
|---|---|---|---|
| `index.html` | Navigation hub + dry-run checklist | — | ✅ Criado |
| `00-customer-search.html` | Buscar cliente | UC-016 | ✅ Criado |
| `00b-loading.html` | Busca em andamento (skeleton) | UC-016 | ✅ Criado |
| `00c-search-error.html` | Erro na busca | UC-016 | ✅ Criado |
| `01-customer-loyalty.html` | Fidelidade do cliente: saldo, histórico e resgates | UC-016 | ✅ Criado |
| `01b-no-entries.html` | Cliente sem pontos (abas com estado vazio próprio) | UC-016 | ✅ Criado |
| `01c-no-results.html` | Busca sem resultados | UC-016 | ✅ Criado |
| `01d-load-more-error.html` | Falha ao "Carregar mais" (abas Ganhos / Resgates) | UC-016 | ✅ Criado (TD57-S15) |
| `01e-route-error.html` | Erro de rota do detalhe do cliente (`error.tsx`) | UC-016 | ✅ Criado (TD57-S15) |

## Open questions / gaps

- [ ] **Ponto de entrada alternativo:** staff pode chegar à tela de fidelidade do cliente a partir do detalhe do agendamento (UC-003 já mostra o saldo no detalhe) — deve haver um link "Ver histórico completo" no card de fidelidade do booking detail?
- [x] **Paginação:** `GET /v1/customers/:customerId/loyalty/entries` e `/redemptions` retornam paginado. Quantos itens por página? Scroll infinito ou "carregar mais"? — **Resolvido:** `limit=20` por página, botão "Carregar mais" (sem scroll infinito); ver `prototypes/fidelidade/dev-notes.md`.
- [ ] **Resgate manual sem booking:** a tela de busca mostrará um botão "Registrar resgate" desvinculado de agendamento? Decisão de produto — para MVP, a tela não oferece resgate manual; resgates entram via UC-009 (conclusão de agendamento). **Estado do código:** a rota `POST /v1/loyalty/redeem` (`@Roles('MANAGER', 'STAFF')`) já existe no BFF e no backend e está documentada em `docs/USE_CASES.md` UC-146 (somente API), mas nenhuma tela do dashboard a usa; oferecer o botão exigiria um novo fluxo de tela.
- [x] **Busca por telefone:** answered — `GET /v1/customers?search=` matches name, e-mail **and phone** (see the phone example in `apps/bff/http/customers/customers.http`).

**Note:** the customer-search endpoint (`GET /v1/customers?search=`) and the loyalty conversion-rate field (`points_per_currency_unit`/`conversionRate`) are no longer open/unverified dependencies — both are scoped and resolved by `M13-S12` (in `plan/M13-DASHBOARD-FRONTEND.md`). `M13-S25` even treats "Confirm M13-S12 has shipped" as a discovery step, i.e. a settled dependency, not a design question.
