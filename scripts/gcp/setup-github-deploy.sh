#!/usr/bin/env bash
# One-time setup so GitHub Actions can deploy the backend to the Google VM without any stored key.
# Run it once from a machine where `gcloud` is logged in as a project owner (Cloud Shell works):
#
#   PROJECT_ID=my-project ZONE=us-central1-a VM_NAME=my-vm VM_APP_DIR=/home/me/saas \
#     bash scripts/gcp/setup-github-deploy.sh
#
# Optional: REGION (default: from ZONE), REPOSITORY (default zenvyro), GITHUB_REPOSITORY (default hamdiheb/Zenvyro).
# It is safe to run again: existing resources are kept.
#
# What it does:
#   1. Enables the APIs it needs.
#   2. Creates an Artifact Registry Docker repository for the backend images.
#   3. Creates the service account `github-deployer` with only what a deploy needs:
#      push images, open an IAP tunnel, OS Login with sudo on this one VM.
#   4. Creates a Workload Identity pool and provider trusting GitHub, limited to the `production`
#      environment of this repository (which only `main` may use).
#   5. Turns on OS Login for the VM, opens SSH from Google's IAP range and blocks the database ports.
#   6. Sets the GitHub repository variables and the `production` environment (if `gh` is logged in).
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID}" "${ZONE:?set ZONE}" "${VM_NAME:?set VM_NAME}" "${VM_APP_DIR:?set VM_APP_DIR (the repo clone on the VM)}"
REGION="${REGION:-${ZONE%-*}}"
REPOSITORY="${REPOSITORY:-zenvyro}"
GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-hamdiheb/Zenvyro}"
SERVICE_ACCOUNT_NAME=github-deployer
POOL=github
PROVIDER=github-oidc
IAP_RANGE=35.235.240.0/20

gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }
step() { printf '\n==> %s\n' "$*"; }
exists() { "$@" > /dev/null 2>&1; }

PROJECT_NUMBER=$(gc projects describe "$PROJECT_ID" --format='value(projectNumber)')
SERVICE_ACCOUNT="$SERVICE_ACCOUNT_NAME@$PROJECT_ID.iam.gserviceaccount.com"

step "Enabling APIs"
gc services enable compute.googleapis.com artifactregistry.googleapis.com iap.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com oslogin.googleapis.com

step "Artifact Registry repository $REPOSITORY in $REGION"
exists gc artifacts repositories describe "$REPOSITORY" --location "$REGION" ||
  gc artifacts repositories create "$REPOSITORY" --location "$REGION" --repository-format docker \
    --description "Zenvyro backend images (pushed by GitHub Actions)"

step "Service account $SERVICE_ACCOUNT"
exists gc iam service-accounts describe "$SERVICE_ACCOUNT" ||
  gc iam service-accounts create "$SERVICE_ACCOUNT_NAME" --display-name "GitHub Actions deployer"

gc artifacts repositories add-iam-policy-binding "$REPOSITORY" --location "$REGION" \
  --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/artifactregistry.writer > /dev/null
gc projects add-iam-policy-binding "$PROJECT_ID" --condition=None \
  --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/iap.tunnelResourceAccessor > /dev/null
gc projects add-iam-policy-binding "$PROJECT_ID" --condition=None \
  --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/compute.viewer > /dev/null
# Sudo on this VM only (needed to run docker and the deploy script as root).
gc compute instances add-iam-policy-binding "$VM_NAME" --zone "$ZONE" \
  --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/compute.osAdminLogin > /dev/null

# OS Login to a VM that runs as a service account needs actAs on that account.
VM_SERVICE_ACCOUNT=$(gc compute instances describe "$VM_NAME" --zone "$ZONE" --format='value(serviceAccounts[0].email)')
if [ -n "$VM_SERVICE_ACCOUNT" ]; then
  gc iam service-accounts add-iam-policy-binding "$VM_SERVICE_ACCOUNT" \
    --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/iam.serviceAccountUser > /dev/null
fi

step "Workload Identity Federation for $GITHUB_REPOSITORY"
exists gc iam workload-identity-pools describe "$POOL" --location global ||
  gc iam workload-identity-pools create "$POOL" --location global --display-name "GitHub Actions"
exists gc iam workload-identity-pools providers describe "$PROVIDER" --location global --workload-identity-pool "$POOL" ||
  gc iam workload-identity-pools providers create-oidc "$PROVIDER" --location global --workload-identity-pool "$POOL" \
    --display-name "GitHub OIDC" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition "assertion.repository == '$GITHUB_REPOSITORY'"
# Only jobs running in this repository's `production` environment can act as the deployer. The subject GitHub
# sends is `repo:OWNER/REPO:environment:production`, or with immutable subjects (the default for newer
# repositories) `repo:OWNER@OWNER_ID/REPO@REPO_ID:environment:production`: ask GitHub which prefix it uses.
SUBJECT_PREFIX="repo:$GITHUB_REPOSITORY"
if command -v gh > /dev/null && gh auth status > /dev/null 2>&1; then
  SUBJECT_PREFIX=$(gh api "repos/$GITHUB_REPOSITORY/actions/oidc/customization/sub" --jq '.sub_claim_prefix // empty' 2>/dev/null ||
    true)
  SUBJECT_PREFIX="${SUBJECT_PREFIX:-repo:$GITHUB_REPOSITORY}"
else
  echo "gh is not logged in: assuming the subject prefix $SUBJECT_PREFIX. If the deploy fails with"
  echo "iam.serviceAccounts.getAccessToken denied, run: gh api repos/$GITHUB_REPOSITORY/actions/oidc/customization/sub"
  echo "and bind its sub_claim_prefix the same way."
fi
gc iam service-accounts add-iam-policy-binding "$SERVICE_ACCOUNT" --role roles/iam.workloadIdentityUser \
  --member "principal://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/subject/$SUBJECT_PREFIX:environment:production" > /dev/null
WORKLOAD_IDENTITY_PROVIDER="projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"

step "VM access and firewall"
# OS Login: SSH access is granted with IAM roles instead of keys in metadata. Project owners keep access through
# `gcloud compute ssh`. If you log in with a plain `ssh` key, add it with `gcloud compute os-login ssh-keys add`.
gc compute instances add-metadata "$VM_NAME" --zone "$ZONE" --metadata enable-oslogin=TRUE
NETWORK=$(gc compute instances describe "$VM_NAME" --zone "$ZONE" --format='value(networkInterfaces[0].network.basename())')
exists gc compute firewall-rules describe allow-ssh-from-iap ||
  gc compute firewall-rules create allow-ssh-from-iap --network "$NETWORK" --direction INGRESS --action allow \
    --rules tcp:22 --source-ranges "$IAP_RANGE" --description "SSH through Identity-Aware Proxy (deploys)"
# Defence in depth: docker-compose now binds these to localhost, but never let them be reachable publicly.
exists gc compute firewall-rules describe deny-public-database-ports ||
  gc compute firewall-rules create deny-public-database-ports --network "$NETWORK" --direction INGRESS --action deny \
    --rules tcp:3332,tcp:3333,tcp:8080 --source-ranges 0.0.0.0/0 --priority 900 \
    --description "Postgres and Adminer must never be reachable from the internet"

step "GitHub settings"
VARIABLES=(
  "GCP_PROJECT_ID=$PROJECT_ID"
  "GCP_REGION=$REGION"
  "ARTIFACT_REPOSITORY=$REPOSITORY"
  "GCE_INSTANCE=$VM_NAME"
  "GCE_ZONE=$ZONE"
  "VM_APP_DIR=$VM_APP_DIR"
  "GCP_WORKLOAD_IDENTITY_PROVIDER=$WORKLOAD_IDENTITY_PROVIDER"
  "GCP_DEPLOY_SERVICE_ACCOUNT=$SERVICE_ACCOUNT"
)
if command -v gh > /dev/null && gh auth status > /dev/null 2>&1; then
  for pair in "${VARIABLES[@]}"; do
    gh variable set "${pair%%=*}" --repo "$GITHUB_REPOSITORY" --body "${pair#*=}"
  done
  # The production environment, usable from main only.
  gh api --method PUT "repos/$GITHUB_REPOSITORY/environments/production" \
    -F "deployment_branch_policy[protected_branches]=false" -F "deployment_branch_policy[custom_branch_policies]=true" > /dev/null
  gh api --method POST "repos/$GITHUB_REPOSITORY/environments/production/deployment-branch-policies" \
    -f name=main -f type=branch > /dev/null 2>&1 || true
  echo "GitHub variables and the production environment are set."
else
  echo "gh is not logged in. Set these repository variables (Settings > Secrets and variables > Actions > Variables):"
  printf '  %s\n' "${VARIABLES[@]}"
  echo "and create an environment named 'production' limited to the main branch (Settings > Environments)."
fi

step "Done"
echo "Optional: add the SLACK_WEBHOOK_URL repository secret for Slack failure messages."
echo "Check the VM now: docker compose version (needs v2.20 or newer), and that $VM_APP_DIR is a clean clone."
