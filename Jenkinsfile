pipeline {
  agent any
  triggers { githubPush() }
  environment {
    DEPLOYMENT_UPDATED = 'false'
    PREVIOUS_IMAGE = ''
  }
  stages {
    stage('Checkout') { steps { checkout scm } }
    stage('Test') { steps { sh 'npm ci && npm test' } }
    stage('Validate deployment configuration') {
      steps {
        sh 'docker compose config --quiet'
        sh '''
          python3 -m venv .venv-ansible
          .venv-ansible/bin/python -m pip install --disable-pip-version-check -r infrastructure/ansible/requirements.txt
          .venv-ansible/bin/ansible-galaxy collection install -r infrastructure/ansible/requirements.yml
          .venv-ansible/bin/ansible-playbook --syntax-check -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml
          .venv-ansible/bin/python -c 'import yaml; from pathlib import Path; files = sorted(Path("infrastructure/k8s").glob("*.yaml*")); assert files; [list(yaml.safe_load_all(path.read_text())) for path in files]; print(f"Validated YAML in {len(files)} Kubernetes manifest files")'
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
          sh 'docker build -t "$IMAGE" .'
          sh 'printf "%s" "$DOCKERHUB_TOKEN" | docker login -u "$DOCKERHUB_USERNAME" --password-stdin'
          sh 'docker push "$IMAGE"'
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
          }
          sh '.venv-ansible/bin/ansible-playbook -i infrastructure/ansible/inventory.ini infrastructure/ansible/deploy.yml --extra-vars "app_image=$IMAGE"'
        }
      }
    }
    stage('Verify rollout and smoke test') {
      when { expression { env.BRANCH_NAME == 'main' || env.GIT_BRANCH == 'origin/main' } }
      steps {
        withCredentials([file(credentialsId: 'kubernetes-kubeconfig', variable: 'KUBECONFIG')]) {
          sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=180s'
          sh 'kubectl run --rm --restart=Never --image=curlimages/curl:8.12.1 --namespace finance --command -- curl -fsS --max-time 20 http://investment-research/readyz'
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
