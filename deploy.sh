#!/usr/bin/env bash
# Run from Google Cloud Shell after selecting a billed project.
set -euo pipefail

project="${1:?Usage: bash deploy.sh YOUR_PROJECT_ID}"
region="${REGION:-asia-south1}"
cd "$(dirname "$0")"
gcloud projects describe "$project" --format='value(projectId)'
if [[ "$(gcloud billing projects describe "$project" --format='value(billingEnabled)' | tr '[:upper:]' '[:lower:]')" != "true" ]]; then
  echo "Link an active billing account in the Google Cloud console, then rerun." >&2
  exit 1
fi
gcloud services enable --project="$project" run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com firestore.googleapis.com aiplatform.googleapis.com iam.googleapis.com

database_list="$(gcloud firestore databases list --project="$project" --format='value(name)')"
if ! grep -Fqx "projects/$project/databases/(default)" <<< "$database_list"; then
  gcloud firestore databases create --project="$project" --database='(default)' --location="$region" --type=firestore-native
fi
if [[ "$(gcloud firestore databases describe --project="$project" --database='(default)' --format='value(type)')" != "FIRESTORE_NATIVE" ]]; then
  echo "Select a project with a Firestore Native (default) database." >&2
  exit 1
fi

ensure_account() {
  local account="$1" email="$1@$project.iam.gserviceaccount.com"
  if ! gcloud iam service-accounts describe "$email" --project="$project" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$account" --project="$project" --display-name="$account"
  fi
}
ensure_account foundry-runtime
ensure_account foundry-builder
runtime="foundry-runtime@$project.iam.gserviceaccount.com"
builder="foundry-builder@$project.iam.gserviceaccount.com"
grant() {
  gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$1" --role="$2" --condition=None --quiet >/dev/null
}
grant "$runtime" roles/datastore.user
grant "$runtime" roles/aiplatform.user
grant "$builder" roles/run.builder
runtime_env="FIRESTORE_PROJECT=$project,VERTEX_PROJECT=$project"
if [[ -n "${GEMINI_MODEL:-}" ]]; then
  runtime_env+=",GEMINI_MODEL=$GEMINI_MODEL"
fi
gcloud run deploy foundry --source=. --project="$project" --region="$region" \
  --service-account="$runtime" --build-service-account="projects/$project/serviceAccounts/$builder" \
  --set-env-vars="$runtime_env" \
  --min-instances=0 --max-instances=2 --memory=512Mi --no-invoker-iam-check --quiet
url="$(gcloud run services describe foundry --project="$project" --region="$region" --format='value(status.url)')"
curl --fail --silent --show-error --retry 3 "$url/healthz"
curl --fail --silent --show-error --retry 3 "$url/api/desk" >/dev/null
echo
echo "Public Cloud Run URL: $url"
