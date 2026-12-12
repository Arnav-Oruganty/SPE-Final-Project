pipeline {
  agent any
  triggers { githubPush() }
  environment {
    DEPLOYMENT_UPDATED = 'false'
    PREVIOUS_IMAGE = ''
  }
  stages {
    stage('Checkout') { steps { checkout scm } }
    stage('Test') {
      steps {
        sh '''
          set -eu
          trap 'docker compose stop postgres >/dev/null 2>&1 || true' EXIT
          docker compose up --detach postgres
          docker compose run --build --rm test
        '''
      }
    }
    stage('Validate deployment configuration') {
      steps {
        sh 'docker compose config --quiet'
        sh '''
          python3 -m venv .venv-ansible
          .venv-ansible/bin/python -m pip install --disable-pip-version-check -r infrastructure/ansible/requirements.txt
          .venv-ansible/bin/ansible-galaxy collection install -r infrastructure/ansible/requirements.yml
          .venv-ansible/bin/ansible-playbook --syntax-check -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml
          .venv-ansible/bin/python -c 'import json, yaml; from pathlib import Path; files = sorted(Path("infrastructure/k8s").glob("*.yaml*")); assert files; [list(yaml.safe_load_all(path.read_text())) for path in files]; yaml.safe_load(Path("infrastructure/elk/filebeat.yml").read_text()); [json.loads(line) for line in Path("infrastructure/elk/kibana/financial-research.ndjson").read_text().splitlines()]; print(f"Validated {len(files)} Kubernetes manifests, Filebeat YAML, and Kibana saved objects")'
        '''
      }
    }
    stage('Build and publish image') {
      when { expression { env.BRANCH_NAME == 'main' || env.GIT_BRANCH == 'origin/main' } }
      steps {
        withCredentials([usernamePassword(credentialsId: 'dockerhub-credentials', usernameVariable: 'DOCKERHUB_USERNAME', passwordVariable: 'DOCKERHUB_TOKEN')]) {
          script {
            env.IMAGE_TAG = "git-${sh(script: 'git rev-parse --short=12 HEAD', returnStdout: true).trim()}"
            env.IMAGE = "${env.DOCKERHUB_USERNAME}/investment-research:${env.IMAGE_TAG}"
          }
          withEnv(["DOCKER_CONFIG=${env.WORKSPACE}/.docker-config"]) {
            sh '''
              set -eu
              mkdir -p "$DOCKER_CONFIG"
              trap 'docker logout >/dev/null 2>&1 || true; rm -rf "$DOCKER_CONFIG"' EXIT
              docker build -t "$IMAGE" .
              printf "%s" "$DOCKERHUB_TOKEN" | docker login -u "$DOCKERHUB_USERNAME" --password-stdin
              docker push "$IMAGE"
            '''
          }
        }
      }
    }
    stage('Deploy') {
      when { expression { env.BRANCH_NAME == 'main' || env.GIT_BRANCH == 'origin/main' } }
      steps {
        withCredentials([file(credentialsId: 'kubernetes-kubeconfig', variable: 'KUBECONFIG')]) {
          script {
            env.PREVIOUS_IMAGE = sh(
              script: 'kubectl get deployment investment-research --namespace finance --ignore-not-found -o=jsonpath="{.spec.template.spec.containers[0].image}"',
              returnStdout: true
            ).trim()
            env.DEPLOYMENT_UPDATED = 'true'
            def vaultCredAvailable = false
            try {
              withCredentials([file(credentialsId: 'ansible-vault-password', variable: 'ANSIBLE_VAULT_PASSWORD_FILE')]) {
                vaultCredAvailable = true
              }
            } catch (Exception _) {
              echo 'ansible-vault-password credential not configured; relying on pre-provisioned Kubernetes Secrets.'
            }
            if (vaultCredAvailable) {
              withCredentials([file(credentialsId: 'ansible-vault-password', variable: 'ANSIBLE_VAULT_PASSWORD_FILE')]) {
                sh '.venv-ansible/bin/ansible-playbook -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml --vault-password-file "$ANSIBLE_VAULT_PASSWORD_FILE" --extra-vars "app_image=$IMAGE create_namespace=false"'
              }
            } else {
              sh '.venv-ansible/bin/ansible-playbook -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml --extra-vars "app_image=$IMAGE create_namespace=false load_vault_secrets=false"'
            }
          }
        }
      }
    }
    stage('Verify rollout and smoke test') {
      when { expression { env.BRANCH_NAME == 'main' || env.GIT_BRANCH == 'origin/main' } }
      steps {
        withCredentials([file(credentialsId: 'kubernetes-kubeconfig', variable: 'KUBECONFIG')]) {
          sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=180s'
          sh 'kubectl run "smoke-test-${BUILD_NUMBER:-ci}" --rm --attach --restart=Never --image=curlimages/curl:8.12.1 --namespace finance --command -- curl -fsS --max-time 20 http://investment-research/readyz'
        }
      }
    }
  }
  post {
    failure {
      script {
        if (env.DEPLOYMENT_UPDATED == 'true') {
          withCredentials([file(credentialsId: 'kubernetes-kubeconfig', variable: 'KUBECONFIG')]) {
            if (env.PREVIOUS_IMAGE?.trim()) {
              sh 'kubectl set image deployment/investment-research "research-app=$PREVIOUS_IMAGE" --namespace finance'
              sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=180s'
            } else {
              echo 'No previous application image was deployed; inspect the initial deployment in Kubernetes.'
            }
          }
        }
      }
    }
  }
}
