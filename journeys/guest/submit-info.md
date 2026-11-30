# GUEST — Responder à Solicitação de Informação

**Actor(s):** GUEST (main path — unauthenticated, email link); CUSTOMER (alt path — authenticated, via minha-conta)
**Goal:** Submit the additional information requested by the admin so the booking returns to PENDING and can be approved.
**UCs covered:** UC-005 A2
**Status:** Built — implemented via `M13-S38`/`M13-S39`/`M13-S40` (all ✅ Done in `plan/M13-DASHBOARD-FRONTEND.md`)

## Flow

```mermaid
flowchart TD
    Email(["📧 Email: 'Precisamos de mais informações'"])
    Email --> TokenDecode{"Token válido\ne não expirado?"}

    TokenDecode -->|"Inválido / expirado\n/ já utilizado"| InvalidLink["✅ Tela de link inválido\n/bookings/[id]/submit-info"]
    TokenDecode -->|"Válido"| Form["✅ Formulário de resposta\n/bookings/[id]/submit-info"]

    Form --> FillText(("Preenche resposta\n(texto obrigatório)"))
    FillText --> PhotoOpt{"Upload de fotos\n(opcional)?"}
    PhotoOpt -->|"Sem fotos"| Submit
    PhotoOpt -->|"Com fotos"| Upload(("Upload via\npresigned URL GCS"))
    Upload --> Submit(("Clica 'Enviar resposta'"))

    Submit --> API["PATCH /v1/bookings/:id/submit-info/guest\n?token=…"]
    API -->|"Erro de rede\nou servidor"| ErrRetry["✅ Tela de erro\n(retry disponível)"]
    ErrRetry --> Submit
    API -->|"Sucesso 200"| Success["✅ Confirmação\n/bookings/[id]/submit-info"]

    AuthCustomer(["Cliente autenticado\nrecebe o email com outro link"])
    AuthCustomer -->|"Link → /{slug}/my-account/bookings/:id"| DashDetail["EXISTENTE: Detalhe do agendamento\n/{slug}/my-account/bookings/[id]"]
    DashDetail -->|"Clica 'Responder'"| CustomerForm["✅ Formulário embutido (InfoSubmitForm)\n(Minha Conta journey)"]

    classDef gap stroke:#f00,stroke-dasharray: 5 5,fill:#fee
    classDef existing fill:#e6ffe6,stroke:#3a3
    class InvalidLink,Form,ErrRetry,Success,DashDetail,CustomerForm existing
```

**Legend:** `existing` (green) = code already in production. `gap` (red, dashed) = no design or prototype exists yet — genuinely undesigned.

## Prototype screens

All files are in `guest/prototypes/submit-info/` (`index.html` is the navigation hub; `dev-notes.md` documents `01`, `01b` and `01f` in detail).

| File | Screen |
|---|---|
| `01-submit-form.html` | Formulário "Responder solicitação" (resposta + fotos) |
| `01b-invalid-link.html` | Link inválido ou expirado |
| `01c-submitting.html` | Enviando — formulário bloqueado |
| `01d-validation-error.html` | Erro de validação (mensagem sob o campo, `aria-invalid`) |
| `01e-submit-error.html` | Erro ao enviar (mensagem de erro no painel de ações, `role="alert"`) |
| `01f-success.html` | Resposta enviada |

## Pages referenced

| Page / Route | Component | Story | Status |
|---|---|---|---|
| `apps/web/app/bookings/[id]/submit-info/page.tsx` | `SubmitInfoPage` | M13-S38/S39/S40 | ✅ Existing |

**Note on routing:** `bookings/` is a static Next.js segment and takes priority over the `[slug]/` dynamic segment — no conflict. The page lives outside both the hotsite (`[slug]/`) and the dashboard (`dashboard/`).

**Note on authenticated path:** The customer's email links to `/{slug}/my-account/bookings/:id` (`buildRespondLink()` — only guests get the `/submit-info?token=` link; `/dashboard/bookings/:id` is the staff page). The submission form for authenticated customers will be embedded in `BookingDetailPage` (Minha Conta journey — tracked separately as IA gap #2).

## Implementation history

`buildRespondLink()` in `apps/backend/src/contexts/notification/application/use-cases/send-booking-info-requested-notification/send-booking-info-requested-notification.use-case.ts` was updated (and its `.spec.ts` companion) to emit `/bookings/:id/submit-info?token=` instead of the old `/responder` path, as part of the same story that shipped the frontend page (for a guest; an authenticated customer's email links to `/{slug}/my-account/bookings/{id}`, see the note above).

## Open questions / gaps

- [x] Tenant branding on this page — **Resolved.** `SubmitInfoPage` fetches the tenant's hotsite manifest (`fetchManifestSafely`) and applies `applyBranding()`/`brandName` to both `SubmitInfoForm` and `InvalidLinkView`.
- [x] Photo upload: presigned URL endpoint needed for unauthenticated context — **Resolved**, but via a different design than speculated: no dedicated guest presigned-URL endpoint was created. The existing `POST /bookings/attachments/signed-url` route gained a `guestToken`+`bookingId` branch (`createGuestAttachmentSignedUrl()` in `apps/web/features/booking/api/public.ts`).
- [x] What should the page say if the booking has already been approved/rejected before the guest submits info (booking status is no longer `INFO_REQUESTED`)? — **Resolved.** The API returns `409`/non-`INFO_REQUESTED`; `M13-S40`'s invalid-link view gets a `reason="processed"` variant with copy "este agendamento já foi processado." (No dedicated clickable prototype screen exists yet for this specific reason — only the generic invalid-link screen. Candidate for the next prototype touch-up pass.)
- [ ] Does the "Criar conta / Entrar" link on the success screen (`01f-success.html`) generate real value for the guest at that moment, or is it noise that distracts from the confirmation message? (raised in `prototypes/submit-info/index.html` dry-run checklist item 5)
