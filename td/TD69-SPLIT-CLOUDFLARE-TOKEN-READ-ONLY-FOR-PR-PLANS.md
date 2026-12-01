# TD69 — SPLIT-CLOUDFLARE-TOKEN-READ-ONLY-FOR-PR-PLANS

## Status

- **Type**: Technical Debt / CI secrets scope (the Cloudflare API token that PR-time jobs can read)
- **Priority**: Medium (no incident: today only the owner can push branches. The exposure grows with every additional account that has write access, so it should land before one is added)
- **Context**: `.github/workflows/infra-deploy.yml` (jobs `plan-prod`, `drift-prod`, `apply-prod`, `verify-normal-deployer-prod`), the `CLOUDFLARE_API_TOKEN` repository secret, `infra/terraform/envs/prod/providers.tf`, the Cloudflare dashboard
- **Created**: 2026-12-01
- **Discovered**: 2026-12-01, reading the CI while deciding which secrets a branch workflow can reach for an additional write-access account. The `plan-prod` job, which runs on every PR with no `environment:`, receives a Cloudflare token that can edit DNS.
- **State**: Open — one story, with a first step that can end it: read the token's real permissions in the Cloudflare dashboard. If it is already read-only, close this TD as no-action. Awaiting story discovery.
- **Related**: `docs/BOOTSTRAP_LOG.md` (the token: `Zone:DNS:Edit` + `Zone:Cache Purge`, resource-scoped to `ikaro.online`), TD54-S2 (the repo-level scope of plan-time secrets, `infra-deploy.yml:30-37`), `infra/terraform/SECRETS.md` (the `cloudflare-api-token` row), `infra/terraform/README.md` § Public-repository security, `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Repository Secrets vs. Variables — GCP/WIF identifiers default to Secrets

## Problem

`CLOUDFLARE_API_TOKEN` is one token used for two different jobs. `docs/BOOTSTRAP_LOG.md` records it as a custom token with `Zone:DNS:Edit` and `Zone:Cache Purge`, scoped to the `ikaro.online` zone (a later `cloudflare_zone_setting` change may have widened it; the dashboard is the source of truth). It is a **repository** secret (the GitHub API lists it among the repository secrets; the `production-infrastructure`, `staging-infrastructure` and `production` environments hold no secrets). `infra/terraform/SECRETS.md` says it is "a GitHub environment secret", which is not what is configured.

Four jobs in `.github/workflows/infra-deploy.yml` pass it to Terraform as `TF_VAR_cloudflare_api_token`:

| Job | Line | Trigger | Environment gate | What it needs |
|---|---|---|---|---|
| `plan-prod` | 427 | `pull_request` | none | read (a plan refreshes the zone resources) |
| `drift-prod` | 1110 | `schedule` / dispatch from `main` | none | read |
| `apply-prod` | 795 | push to `main` | `production-infrastructure` | write |
| `verify-normal-deployer-prod` | 935 | dispatch from `main` | `production-infrastructure` | write |

The two jobs that only read, and one of them runs on every PR, hold a credential that can write. The `plan-prod` job runs with no environment on purpose (TD54-S2: PR plans must run without an approval gate), and GitHub makes repository secrets available to a `pull_request` run from a branch of the same repository, using the workflow file of that branch. The owner's approval gate acts at **merge**, after the run. So a branch that changes a workflow file, or the plan job, can read the token before anyone reviews it. Today the only account that can push such a branch is the owner's, hence no incident; the point of this TD is to remove the credential from that path before a second one exists.

Not part of this problem, checked 2026-12-01: the repository's Actions defaults are read-only and `can_approve_pull_request_reviews` is `false` (a workflow cannot approve a PR); the deployer identities trust only `repository@ref@environment` (the `main` ref and a protected environment), so a branch cannot obtain them. The read-only planner identity trusts any workflow of the repository (`foundation_planner_wif`, `attribute.repository`) and can read the Terraform state: out of scope here, noted for the story discovery.

## Chosen approach (proposed 2026-12-01, to confirm in story discovery)

Split the credential: a **read-only token** for the jobs that run without an environment gate, and the **existing write token moved into the protected environment** that already gates the apply. Keeps the TD54-S2 design (PR plans need no approval) and changes only what the plan can read.

Rejected: moving the whole token into the environment (the plan jobs declare no environment by design, so PR plans would stop working or would need an approval gate on every PR); dropping the Cloudflare provider from the PR plan, or planning with `-refresh=false` (the plan stops showing drift on the zone, which is what it is for); relying on PR review alone (the review happens at merge, after the run has read the secret).

## Stories

### Story 0 — Give the PR plan a read-only Cloudflare token and move the write token into the protected environment

**Agent:** devops
**Complexity:** S
**Docs to load:** `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Repository Secrets vs. Variables — GCP/WIF identifiers default to Secrets, `infra/terraform/SECRETS.md` (the `cloudflare-api-token` row), `infra/terraform/README.md` § Public-repository security and § Pipeline triggers and manual dispatches, `docs/BOOTSTRAP_LOG.md` (the Cloudflare API token entries)
**Dependencies:** none in code. Manual and owner-only: creating a token in the Cloudflare dashboard and setting GitHub secrets (the agent never sees a secret value, as in `docs/BOOTSTRAP_LOG.md`).
**Pattern:** plain composition. No named pattern applies: least privilege applied by splitting one credential into a read token and a write token.

**Discovered:** 2026-12-01, a review of what a branch workflow can read (see Problem).
**Root cause:** one repository secret, `CLOUDFLARE_API_TOKEN` (`Zone:DNS:Edit` + `Zone:Cache Purge`), is read by `plan-prod` (`infra-deploy.yml:427`) and `drift-prod` (`infra-deploy.yml:1110`), jobs with no `environment:`, as well as by `apply-prod` (`:795`) and `verify-normal-deployer-prod` (`:935`), which run under `production-infrastructure`.

**Description:**
Do the first step before anything else: open the token in the Cloudflare dashboard and read its permissions. If it is already read-only, record that and close the TD as no-action. Otherwise:

1. **Cloudflare:** create a second, **read-only** token scoped to the `ikaro.online` zone only, with the permissions that `terraform plan` needs to refresh the zone resources the `modules/edge` module manages (likely zone, DNS and zone-settings read; find the exact set by running the plan with it).
2. **GitHub:** `gh secret set CLOUDFLARE_API_TOKEN_PLAN` (repository secret) with the read-only token. Set `CLOUDFLARE_API_TOKEN` as a secret of the **`production-infrastructure` environment**, with the current write token's value.
3. **Workflow:** in `infra-deploy.yml`, make `plan-prod` and `drift-prod` read `secrets.CLOUDFLARE_API_TOKEN_PLAN` (two lines). `apply-prod` and `verify-normal-deployer-prod` keep reading `secrets.CLOUDFLARE_API_TOKEN`, which now resolves to the environment secret.
4. **Docs:** correct `infra/terraform/SECRETS.md` (it must say what is true: the write token is an environment secret and a read-only token exists for plans), add the split to `infra/terraform/README.md` § Public-repository security, and add the rule to `docs/GITHUB_WORKFLOWS_GUIDELINES.md` § Repository Secrets vs. Variables (a credential that can write is environment-scoped; the PR-time jobs get a read-only one).
5. **Delete** the repository-level `CLOUDFLARE_API_TOKEN` only after the PR is merged and verified (see the sequence).

**Backend HTTP surface:** none.
**BFF endpoint spec:** none.
**New migration / i18n keys / env vars / feature flags:** one new repository secret, `CLOUDFLARE_API_TOKEN_PLAN`; one environment secret, `CLOUDFLARE_API_TOKEN`, in `production-infrastructure`.

**Files to create/modify:**
- `.github/workflows/infra-deploy.yml` (modify: the `TF_VAR_cloudflare_api_token` lines of `plan-prod` and `drift-prod`)
- `infra/terraform/SECRETS.md` (modify: the `cloudflare-api-token` row)
- `infra/terraform/README.md` (modify: § Public-repository security)
- `docs/GITHUB_WORKFLOWS_GUIDELINES.md` (modify: § Repository Secrets vs. Variables)

**Acceptance criteria — product:**
- [ ] A PR that changes `infra/terraform/**` gets a green `plan-prod` using only the read-only token.
- [ ] The apply and the manual verification of the normal deployer still work with the write token, now an environment secret.
- [ ] The docs state where each token lives and what it can do.

**Acceptance criteria — technical:**
- [ ] **Never: a job without the environment sees the write token.** Named check: a throwaway branch with a workflow that runs on `pull_request` and prints `test -n "$T" && echo present || echo absent` with `T: ${{ secrets.CLOUDFLARE_API_TOKEN }}` must print `absent` (the token's value is never printed); the branch is deleted afterwards.
- [ ] The read-only token cannot create or change a DNS record (checked in the Cloudflare dashboard's permissions list, not by trying to write).
- [ ] `grep -n "CLOUDFLARE_API_TOKEN" .github/workflows/*.yml` shows the plain name only under `apply-prod` and `verify-normal-deployer-prod`, and `_PLAN` under `plan-prod` and `drift-prod`.
- Checkov: n/a, no Terraform changes (the step in `pr-tests.yml` scans `infra/terraform` only).

**IAM / permissions:**

| Principal | Permissions | Resource | Used by |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN_PLAN` (new, repository secret) | read-only: those `terraform plan` needs to refresh `modules/edge` (zone, DNS and zone-settings read, to confirm) | zone `ikaro.online` | `plan-prod`, `drift-prod` |
| `CLOUDFLARE_API_TOKEN` (existing, moved to the `production-infrastructure` environment) | `Zone:DNS:Edit`, `Zone:Cache Purge` (and any zone-settings edit the dashboard shows) | zone `ikaro.online` | `apply-prod`, `verify-normal-deployer-prod` |

**Live-verification check:** after the merge, (1) the PR's own CI shows `Infra PR Checks Passed` with `plan-prod` green; (2) from `main`, run `infra-deploy.yml` with `verify_normal_deployer_environment=prod` and see `verify-normal-deployer-prod` pass; (3) the next scheduled or dispatched `drift-prod` run passes; (4) the throwaway-branch check above prints `absent`. Only then delete the repository-level `CLOUDFLARE_API_TOKEN`.
**PR sequence:** one PR (the workflow lines and the docs), with ordered manual steps around it, because the order matters: (1) create the read-only token; (2) set `CLOUDFLARE_API_TOKEN_PLAN`; (3) set the environment secret `CLOUDFLARE_API_TOKEN` (a job in the environment sees the environment secret, every other job the repository one, so both can coexist); (4) open and merge the PR; (5) run the live check; (6) delete the repository-level `CLOUDFLARE_API_TOKEN`. Deleting it earlier would break every open PR's plan (their workflows still read the old name); merging earlier would make the plan jobs fail for want of the new secret. Not an infra + app mix.

## Self-dry-run findings

- **Need check (create-td Step 1b):** *Evidence:* two jobs read a write-capable token with no approval gate (`infra-deploy.yml:427`, `:1110`), verified in the workflow and the secrets listing; zero incidents, and the exposure needs write access to this repository. *Cost:* one more token to rotate and one more secret to document. *Cheaper layer:* none works: PR review acts at merge, after the run; the environment gate cannot be put on the plan jobs without losing TD54-S2's design. *Existing solution:* the environment-scoped deploy secrets are the right home for the write token, and are not used for it today. Verdict: warranted as prevention, with an exit if the token is already read-only.
- **Premises verified before drafting (2026-12-01):** the four usage lines and their triggers and environments (`infra-deploy.yml`), the secret's repository scope and the empty environments (GitHub API, secret names only), the token's recorded permissions (`docs/BOOTSTRAP_LOG.md`), the planner and deployer trust conditions (`foundation/modules/control-plane/main.tf`), and the Actions defaults (`read`; `can_approve_pull_request_reviews: false`).
- **Open for `/story-discovery`:** (a) the token's actual permissions in the dashboard (it may differ from the bootstrap record); (b) the exact read permissions `plan-prod` needs, and whether `drift-prod` can share the read token; (c) whether a staging Cloudflare credential is ever introduced (none today: the secret is prod only); (d) the planner identity's read access to Terraform state, noted above and left out of this TD.
- **Doc drift fixed by this TD:** `infra/terraform/SECRETS.md` calls the token a GitHub environment secret while it is a repository secret.
- **Public repository:** this TD describes an exposure and a credential's scope. It needs write access to this repository to matter, and it names no secret value; the owner decides when it is pushed.
