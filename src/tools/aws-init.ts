/**
 * aws-init - Initialize AWS Infra MCP project
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs';
import * as path from 'path';
import {
  type ToolContext,
  type ToolResponse,
  type AWSRegion,
} from '../types.js';
import {
  createDefaultConfig,
  createDefaultState,
  saveConfig,
  saveState,
} from '../server.js';
import { AWSAnalyzer } from '../core/aws-analyzer.js';

export const awsInitTool: Tool = {
  name: 'aws-init',
  description: 'AWS CDK 프로젝트를 초기화합니다. AWS 자격증명을 확인하고 설정 디렉토리를 생성합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      projectName: {
        type: 'string',
        description: '프로젝트 이름 (CDK 스택 이름에 사용)',
      },
      region: {
        type: 'string',
        description: 'AWS 리전 (기본값: ap-northeast-2)',
        enum: [
          'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
          'eu-west-1', 'eu-west-2', 'eu-central-1',
          'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3',
          'ap-southeast-1', 'ap-southeast-2', 'sa-east-1',
        ],
      },
      profile: {
        type: 'string',
        description: 'AWS CLI 프로필 이름 (선택사항)',
      },
      environment: {
        type: 'string',
        description: '환경 이름 (dev, staging, prod 등)',
      },
    },
    required: ['projectName'],
  },
};

export async function handleAwsInit(
  args: Record<string, unknown>,
  context: ToolContext
): Promise<ToolResponse> {
  const projectName = args.projectName as string;
  const region = (args.region as AWSRegion) || 'ap-northeast-2';
  const profile = args.profile as string | undefined;
  const environment = args.environment as string | undefined;

  // Check if already initialized
  if (context.config) {
    return {
      success: false,
      message: '이미 초기화되었습니다. 설정을 재설정하려면 .aws-infra-mcp 디렉토리를 삭제하세요.',
      warnings: [`기존 프로젝트: ${context.config.projectName}`],
    };
  }

  // Verify AWS credentials
  let accountId: string | undefined;
  try {
    const analyzer = new AWSAnalyzer({ region, profile });
    const credentials = await analyzer.verifyCredentials();
    accountId = credentials.account;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: `AWS 자격증명 확인 실패: ${message}`,
      nextSteps: [
        'AWS CLI가 설치되어 있는지 확인하세요: aws --version',
        'AWS 자격증명이 구성되어 있는지 확인하세요: aws configure',
        '프로필을 지정한 경우 해당 프로필이 존재하는지 확인하세요',
      ],
    };
  }

  // Create config directory
  const configRoot = context.configRoot;
  if (!fs.existsSync(configRoot)) {
    fs.mkdirSync(configRoot, { recursive: true });
  }

  // Create config and state
  const config = createDefaultConfig(projectName, region, profile);
  config.account = accountId;
  config.environment = environment;

  const state = createDefaultState();

  // Save files
  saveConfig(configRoot, config);
  saveState(configRoot, state);

  // Create .gitignore for config directory
  const gitignorePath = path.join(configRoot, '.gitignore');
  fs.writeFileSync(gitignorePath, `# AWS Infra MCP
state.json
analysis-cache.json
`);

  return {
    success: true,
    message: `AWS CDK 프로젝트 '${projectName}'가 초기화되었습니다.`,
    data: {
      projectName,
      region,
      account: accountId,
      profile: profile || 'default',
      environment: environment || 'default',
      configDir: configRoot,
    },
    generatedFiles: [
      path.join(configRoot, 'config.json'),
      path.join(configRoot, 'state.json'),
      gitignorePath,
    ],
    nextSteps: [
      'aws-analyze 명령으로 기존 AWS 리소스를 분석하세요',
      'aws-add-* 명령으로 인프라 리소스를 추가하세요',
      'aws-generate-all 명령으로 CDK 프로젝트를 생성하세요',
    ],
  };
}
