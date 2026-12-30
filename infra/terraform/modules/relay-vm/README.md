# modules/relay-vm — on-demand IAP relay VM (TD32)

Closes the gap documented in `docs/RUNBOOKS.md` § Staging (staging DB access and tenant provisioning have no direct network path, TD32): a dev machine has no network-layer path into `ikaro-vpc-{env}`, so neither Cloud SQL's private IP nor `ikaro-backend`'s `ingress: internal` Cloud Run service is reachable. A single minimal `e2-micro` Compute Engine instance, reachable only via Google's Identity-Aware Proxy, closes both gaps at once — once inside the VPC, it can dial Cloud SQL's private IP directly, and its calls to the backend's public `*.a.run.app` hostname are correctly classified as internal-origin traffic (Private Google Access on the subnet).

**No public IP, no firewall rule open to the internet.** The only ingress allowed is TCP/22 from IAP's fixed source range (`35.235.240.0/20`), gated by `roles/iap.tunnelResourceAccessor` + `roles/compute.osLogin` IAM on the admin identity — scoped to this specific instance, not project-wide — never metadata-managed SSH keys.

## On-demand, not always-on

This module is inert by default (`create = false`). Foundation owns its
control plane and its on/off toggle; the normal environment Terraform roots
cannot create the relay VM or modify its service account. Toggling it happens
exclusively through a merged Foundation PR, never a local `terraform apply`:

1. Flip `create_relay_vm = true` in the target Foundation root's reviewed configuration.
2. Open a PR, merge to `main`, then dispatch the protected Foundation apply — its staging/production environment gate creates the VM.
3. Use it (see below).
4. Flip `create_relay_vm` back to `false`, open a PR, merge, and dispatch the protected Foundation apply — it destroys the VM. A real destroy, not a stop, so cost drops to zero between sessions.

`e2-micro` in `southamerica-east1` isn't covered by GCP's Always-Free tier (US-region-only) — running it continuously would cost roughly $8–15/month, which is why this stays a deliberate on/off toggle rather than an always-on host.

## Identity model — the relay VM's own service account does the work (redesigned 2026-07-24)

**Constraint that forced this:** the VM has no external IP and no Cloud NAT (deliberate, `modules/network`). Private Google Access only covers `*.googleapis.com` traffic — it does **not** cover `packages.cloud.google.com` (apt) or `deb.debian.org`, so `gcloud` CLI (whose current releases live on `dl.google.com`, not a Private-Google-Access-covered domain) has no reachable install path here at all. `cloud-sql-proxy` is the one exception — its binary is hosted on `storage.googleapis.com`, a genuine `*.googleapis.com` domain — so it's the *only* tool this module installs (verified live, 2026-07-24: a direct `curl -I` against the pinned release URL returns a real `200`, cross-checked against the GitHub release's own publish date).

Rather than have a human interactively `gcloud auth login` inside the VM (which needs the gcloud CLI — the actual blocker), the relay VM's own attached service account does the real work automatically via GCE's metadata server — no gcloud CLI, no login step, no ADC file to manage, ever:

- `cloud-sql-proxy --auto-iam-authn` auto-starts via systemd the moment the VM finishes booting. It runs as a dedicated unprivileged system user with a restricted systemd sandbox. Application Default Credentials automatically fall back to the instance's own attached service account when nothing else is configured — standard GCE behavior, nothing this module has to wire up beyond granting the SA the right roles.
- The startup script's output reaches Cloud Logging (`logName:"google_metadata_script_runner"`) because the same service account holds `roles/logging.logWriter`, a persistent project-level binding like the Cloud SQL ones. The VM is destroyed after each use and its journal goes with it, so this is the only record of a failed boot afterwards. It is write-only, the narrowest logging role there is, and the Ops Agent is not installed because the VM has no route to `packages.cloud.google.com`.
- Cloud Run identity tokens and Secret Manager access tokens come directly from the metadata server (see Usage below) — plain `curl`, no gcloud CLI needed for either.
- The VM's startup script (`startup-script.sh.tftpl`, rendered with `templatefile()`) installs `/usr/local/bin/provision-tenant.sh` plus every script in the optional `additional_scripts` map (the map is empty until a Foundation root passes scripts; the intended entries are `billing-operator.sh` and `lib/relay-auth.sh`, the library both scripts source from a `lib/` folder next to them), each embedded as base64 in the instance metadata. The scripts are installed **before** the proxy is started, so a proxy failure can never leave the VM without them. Keep the template flush-left: every here-document terminator must start at column 0 (a `terraform test` run pins this; an indented terminator once made bash write the rest of the script into the systemd unit and install nothing, M25-S32). The module grants the relay service account access to both `platform-admin-key` and `internal-api-key`, so tenant provisioning needs no manual secret export. The same service account has service-scoped, read-only `roles/run.viewer` on `ikaro-backend` only to discover the environment-specific backend URI; it does not receive project-wide Cloud Run administration permissions.

This is also the more secure choice on its own terms, not just a workaround for the internet-egress constraint: it confines the actually-sensitive grants (Cloud SQL IAM auth, `run.invoker`, `platform-admin-key` read) to a narrowly-scoped service account with keyless, short-lived credentials minted through the instance metadata server, rather than the human's own long-lived Google identity, which if ever compromised would otherwise carry all of that usable from anywhere. A user with shell access can retrieve and copy a short-lived metadata token, so the boundary is not non-exportability; it is the absence of a long-lived key and the relay VM's narrowly scoped grants. `iam_admin_user` keeps only `iap.tunnelResourceAccessor` + `compute.osLogin`, both scoped to this one instance — i.e., "can SSH into this VM to set up a port-forward or run ad-hoc commands," nothing more.

## Usage

### Option A — DBeaver (or any local GUI client) via SSH port forwarding

`cloud-sql-proxy` is already running on the VM by the time it finishes booting (systemd, auto-started) — you only need to forward its port back to your own machine:

```bash
gcloud compute ssh ikaro-relay-vm-<env> --tunnel-through-iap --zone=<zone> --project=ikaro-<env> \
  -- -N -L 5433:localhost:5433
```

Then in DBeaver: host `127.0.0.1`, port `5433`, database `ikaro`, **username = `ikaro-relay-vm@ikaro-<env>.iam`** (the relay service account's Cloud SQL IAM username — `.gserviceaccount.com` trimmed, per `google_sql_user.relay` — **not** your own Google email; the authenticated identity is now the relay SA, not you), empty password (the proxy injects the credential).

### Option B — provision a tenant

This has to run *from inside* the relay VM via SSH — that's the whole reason it exists; Cloud Run's ingress check cares about network origin, not just auth, so it can't be done from your laptop even with valid credentials.

```bash
gcloud compute ssh ikaro-relay-vm-<env> --tunnel-through-iap --zone=<zone> --project=ikaro-<env>
```

**The installed `/usr/local/bin/provision-tenant.sh` does not work today:** it sources `lib/relay-auth.sh`, which no Foundation root passes in `additional_scripts`. Until it does, copy the scripts with their folder layout from the repository root on your machine:

```bash
gcloud compute scp --recurse --tunnel-through-iap --zone=<zone> --project=ikaro-<env> \
  scripts/provision-tenant.sh scripts/billing-operator.sh scripts/lib ikaro-relay-vm-<env>:~/
```

Inside the VM, the copied script authenticates through the metadata server as the relay VM's own service account. No gcloud CLI, login step, or manual secret export is needed:

```bash
bash ~/provision-tenant.sh \
  "<tenant-name>" \
  "<tenant-slug>" \
  "<admin-email>" \
  "BR" \
  "America/Sao_Paulo" \
  --tax-id "<cpf-cnpj-or-ein>"
```

Every tenant is provisioned through one pattern: the script first reserves an `OPERATOR` Billing registration (`POST /internal/billing/registrations`), then posts to `POST /internal/tenants` with the required `country_code`, the optional IANA `timezone` and the `registrationId` Billing returned. `--tax-id` is optional (the operator is trusted; without it the manager types the tax id in the billing page) and `--exempt` provisions a free tenant (an `ACTIVE`, exempt subscription instead of the trial); both go to the registration, not to the tenant call. If the tenant call fails after the reservation, run the script again: the abandoned `RESERVED` registration is harmless and is released by the one-hour sweep (M26-S08). The full usage is in `docs/RUNBOOKS.md`. A successful response is HTTP `201` and contains the new `tenantId`; the initial manager is created asynchronously from the `TenantProvisioned` event.

## What lands in Cloud Audit Logs (and what doesn't)

**IAP tunnel access (the SSH connection itself)** is logged against `iap.googleapis.com`, attributed to **`iam_admin_user`** — the human's own identity, since they're the one running `gcloud compute ssh --tunnel-through-iap` from their own machine. Foundation owns the opt-in IAP Data Access audit configuration as part of TD34's protected IAM boundary.

**Everything that happens from inside the VM** is attributed to the **relay VM's own service account** instead, since that's the identity actually making those calls (via the metadata server): Secret Manager reads (`AccessSecretVersion`) and Cloud SQL IAM logins (`cloudsql.instances.login`) are both Data Access-classified and opt-in by default. Foundation owns those audit configurations too. Minting the identity token itself is a local metadata-server call, not a network call to a GCP API, so it has nothing to log — but the backend *request* that token authenticates shows up in Cloud Run's own request logs regardless (always-on, not something this module configures).

Correlating the human-attributed IAP log entry (who SSH'd in, when) with the SA-attributed entries that follow (what that session actually did) gives full traceability without either identity carrying the other's blast radius.

**This does not cover arbitrary commands run inside the VM** (raw shell, `psql`/DBeaver queries) — Cloud Audit Logs only records Google Cloud API calls, not in-VM shell activity. Query-level Postgres activity is visible in Cloud SQL's own `pgAudit` logging instead (already enabled by `modules/database`'s `cloudsql.enable_pgaudit`/`pgaudit.log` flags) — a separate log, not Cloud Audit Logs.
