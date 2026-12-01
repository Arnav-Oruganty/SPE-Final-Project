pipeline {
  agent any
  triggers { githubPush() }
  environment { DEPLOYMENT_UPDATED = 'false' }
  stages {
    stage('Checkout') { steps { checkout scm } }
    stage('Test') { steps { sh 'npm ci && npm test' } }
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
        sh 'kubectl set image deployment/investment-research "research-app=$IMAGE" --namespace finance'
        script { env.DEPLOYMENT_UPDATED = 'true' }
      }
    }
    stage('Verify rollout and smoke test') {
      steps {
        sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=120s'
        sh 'kubectl run --rm --restart=Never --image=curlimages/curl:8.12.1 --namespace finance --command -- curl -fsS --max-time 20 http://investment-research/health'
      }
    }
  }
  post {
    failure {
      script {
        if (env.DEPLOYMENT_UPDATED == 'true') {
          sh 'kubectl rollout undo deployment/investment-research --namespace finance'
          sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=120s'
        }
      }
    }
  }
}
