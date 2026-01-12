#!/usr/bin/env node
/**
 * AWS Infra MCP - CLI Entry Point
 *
 * Usage: aws-infra-mcp [project-path]
 *        aws-cdk-gen [project-path]
 */

import { AWSInfraMCPServer } from './server.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const projectPath = args[0] || process.cwd();

  // Handle help flag
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`
AWS Infra MCP Server - AWS CDK 인프라 코드 생성기

Usage:
  aws-infra-mcp [project-path]
  aws-cdk-gen [project-path]

Arguments:
  project-path    CDK 프로젝트를 생성할 경로 (기본값: 현재 디렉토리)

Options:
  --help, -h      도움말 표시
  --version, -v   버전 정보 표시

Available Tools:
  aws-init            프로젝트 초기화, AWS 자격증명 확인
  aws-analyze         기존 AWS 리소스 분석
  aws-status          현재 설정 상태 및 비용 추정 표시
  aws-add-compute     EC2, Lambda, ECS, EKS 리소스 추가
  aws-add-database    RDS, DynamoDB 리소스 추가
  aws-add-storage     S3, EBS, ECR 리소스 추가
  aws-add-network     VPC, API Gateway 리소스 추가
  aws-generate-all    설정된 모든 리소스를 CDK 프로젝트로 생성

Examples:
  # 현재 디렉토리에서 MCP 서버 시작
  aws-infra-mcp

  # 특정 프로젝트 경로에서 시작
  aws-infra-mcp /path/to/project
`);
    process.exit(0);
  }

  // Handle version flag
  if (args.includes('--version') || args.includes('-v')) {
    console.log('aws-infra-mcp version 0.1.0');
    process.exit(0);
  }

  try {
    const server = new AWSInfraMCPServer(projectPath);
    await server.run();
  } catch (error) {
    console.error('Failed to start AWS Infra MCP Server:', error);
    process.exit(1);
  }
}

main();
