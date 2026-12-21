#!/usr/bin/env bash
# Start (up) or remove (down) a three-node k3s cluster inside Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-up}" in
  up)
    docker build --target odc -t relay-odc:local .
    docker build --target services -t relay-services:local .
    k3d cluster get relay >/dev/null 2>&1 || k3d cluster create --config deploy/k3d.yaml
    k3d image import -c relay relay-odc:local relay-services:local
    kube() { kubectl --context k3d-relay "$@"; }
    kube apply -f deploy/k8s/namespace.yaml
    kube -n relay get secret postgres >/dev/null 2>&1 ||
      kube -n relay create secret generic postgres --from-literal=password="$(openssl rand -hex 16)"
    kube apply -k deploy/k8s
    for item in statefulset/postgres deployment/gateway deployment/link statefulset/odc-a statefulset/odc-b; do
      kube -n relay rollout status "$item" --timeout=180s
    done
    kube -n relay get pods -o wide
    echo 'Ready: http://localhost:8080/?view=cluster'
    ;;
  down) k3d cluster delete relay ;;
  *) echo 'Usage: scripts/k3d.sh [up|down]' >&2; exit 1 ;;
esac
