# Deployment Strategy

> **When to load:** checking how Ikaro is deployed: the Cloud Run runtime topology, the delivery model, database changes in a deploy, infrastructure ordering, availability and rollback; provisioning steps are in `docs/INFRASTRUCTURE_SETUP.md`, operator procedures in `docs/RUNBOOKS.md`.
> **Tags:** infra

Ikaro deploys immutable containers to Google Cloud Run in `southamerica-east1`. Terraform is the infrastructure source of truth; GitHub Actions builds, scans, migrates, deploys, promotes, and rolls back.

## Runtime topology

| Component | Runtime | Exposure |
|---|---|---|
| Web | Cloud Run | Public through the edge load balancer in production (`INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`); open in staging (`INGRESS_TRAFFIC_ALL`) |
| BFF | Cloud Run | Internal: staging ingress is internal-only (reached through the web service); production sits behind the internal load balancer via the edge |
| Backend | Cloud Run | Internal service ingress |
| Database | Cloud SQL for PostgreSQL 17 | Private; application access through the Cloud SQL connector |
| Events and scheduled triggers | Pub/Sub + Cloud Scheduler | Push/trigger infrastructure managed by Terraform |
| Object storage | GCS | Tenant-prefixed object paths |
| Telemetry | OTel Collector Cloud Run sidecar for traces and metrics; stdout for logs | Cloud Trace, Managed Prometheus, Cloud Logging |

There is no production observability VM and no self-hosted Grafana/Loki deployment. (An on-demand, IAP-only relay VM does exist for developer access to the private database; it is inert unless enabled — `infra/terraform/modules/relay-vm/`, `docs/RUNBOOKS.md` — and is not an observability VM.)

**Production is not live yet (checked 2026-12-29).** The three `ikaro-prod` Cloud Run services run Google's `cloudrun/hello` placeholder image, `infra/terraform/envs/prod/terraform.tfvars` has `bootstrap_mode = true`, and no Cloud SQL instance is listed in that project (`enable_database` gates it). The table above describes the Terraform design; go-live is M17-S37. The project does already host the shared `ikaro-registry`. Go-live blocker: the prod `cloudrun_web` configuration does not set `BFF_AUTH_MODE=iam`, so server-side BFF calls from web would throw; M17-S53 (production BFF/IAM lockdown) must land before M17-S37.

## Delivery model

Pull requests run the quality and test workflows. A merge to `main` can build digest-addressed images, scan them, push them to the `ikaro-registry` Artifact Registry repository, run migrations, deploy to staging, and smoke-test the result. Production uses the protected promotion workflow; it does not rebuild a different artifact.

See `docs/CI_CD_PIPELINE.md` and the actual files under `.github/workflows/`.

## Database changes

Migrations run in a dedicated Cloud Run job before application deployment. Applications use `synchronize: false` and never migrate at startup. A failed migration prevents the new application revision from deploying.

## Infrastructure states and ordering

Foundation and environment Terraform are separate roots and states. They do not exchange outputs automatically. Provision foundation prerequisites before resources that consume them, and follow the bridging/reconciliation rules in `infra/terraform/README.md`.

## Availability and rollback

Cloud Run revisions make application rollback a traffic operation. Use `.github/workflows/rollback-production.yml`; after any manual diagnostic deployment, verify that traffic is restored to `latestRevision: true`. A rollback itself pins traffic to the chosen revision, until the next `deploy-production.yml` run unpins it (or `gcloud run services update-traffic <service> --to-latest` by hand).

Database rollback is a separately designed operation. Prefer forward-compatible migrations and forward fixes; do not assume reverting an image reverses a schema change.

## Canonical references

- Terraform roots, modules, apply order, and gotchas: `infra/terraform/README.md`
- CI/CD workflow map: `docs/CI_CD_PIPELINE.md`
- Release and rollback procedure: `docs/RELEASE_LIFECYCLE_OPERATIONS.md`
- Observability deployment: `docs/OBSERVABILITY_STRATEGY.md`
- Container implementation: application Dockerfiles and `infra/docker/otel-collector/`
