pipeline {
  agent any
  environment { IMAGE = "${DOCKERHUB_USERNAME}/investment-research:${BUILD_NUMBER}" }
  triggers { pollSCM('H/2 * * * *') }
  stages {
    stage('Checkout') { steps { checkout scm } }
    stage('Test') { steps { sh 'npm install && npm test' } }
    stage('Build image') { steps { sh 'docker build -t $IMAGE .' } }
    stage('Push image') { steps { withCredentials([usernamePassword(credentialsId: 'dockerhub-credentials', usernameVariable: 'DOCKERHUB_USERNAME', passwordVariable: 'DOCKERHUB_TOKEN')]) { sh 'echo $DOCKERHUB_TOKEN | docker login -u $DOCKERHUB_USERNAME --password-stdin && docker push $IMAGE' } } }
    stage('Deploy') { steps { sh 'kubectl set image deployment/investment-research research-app=$IMAGE --namespace finance' } }
    stage('Verify rollout') { steps { sh 'kubectl rollout status deployment/investment-research --namespace finance --timeout=120s' } }
  }
  post { always { junit allowEmptyResults: true, testResults: 'test-results/*.xml' } }
}
