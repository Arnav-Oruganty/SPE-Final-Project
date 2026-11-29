pipeline {
  agent any
  triggers { pollSCM('H/2 * * * *') }
  stages {
    stage('Checkout') { steps { checkout scm } }
    stage('Test') { steps { sh 'npm ci && npm test' } }
    stage('Build and publish image') {
      steps {
        withCredentials([usernamePassword(credentialsId: 'dockerhub-credentials', usernameVariable: 'DOCKERHUB_USERNAME', passwordVariable: 'DOCKERHUB_TOKEN')]) {
          script { env.IMAGE = "${env.DOCKERHUB_USERNAME}/investment-research:${env.BUILD_NUMBER}" }
          sh 'docker build -t "$IMAGE" .'
          sh 'printf "%s" "$DOCKERHUB_TOKEN" | docker login -u "$DOCKERHUB_USERNAME" --password-stdin'
          sh 'docker push "$IMAGE"'
        }
      }
    }
    stage('Deploy') { steps { sh 'kubectl set image deployment/investment-research "research-app=$IMAGE" --namespace finance' } }
    stage('Verify rollout') { steps { sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=120s' } }
  }
}
