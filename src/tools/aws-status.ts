/**
 * aws-status - Show current configuration status
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ToolContext, ToolResponse } from '../types.js';

export const awsStatusTool: Tool = {
  name: 'aws-status',
  description: '현재 AWS 인프라 설정 상태를 표시합니다. 구성된 리소스, 생성된 스택, 예상 비용을 보여줍니다.',
  inputSchema: {
    type: 'object',
    properties: {
      detailed: {
        type: 'boolean',
        description: '상세 정보 표시 (기본값: false)',
      },
    },
  },
};

export async function handleAwsStatus(
  args: Record<string, unknown>,
  context: ToolContext
): Promise<ToolResponse> {
  const { config, state } = context;
  const detailed = args.detailed === true;

  if (!config || !state) {
    return {
      success: false,
      message: 'aws-init을 먼저 실행하세요.',
      nextSteps: ['aws-init 명령으로 프로젝트를 초기화하세요'],
    };
  }

  // Count configured resources
  const resourceCounts = {
    compute: {
      ec2: config.compute.ec2Instances?.length || 0,
      autoScaling: config.compute.autoScalingGroups?.length || 0,
      lambda: config.compute.lambdaFunctions?.length || 0,
      ecsClusters: config.compute.ecsClusters?.length || 0,
      ecsServices: config.compute.ecsServices?.length || 0,
      eksClusters: config.compute.eksClusters?.length || 0,
    },
    database: {
      rds: config.database.rdsInstances?.length || 0,
      aurora: config.database.auroraClusters?.length || 0,
      dynamodb: config.database.dynamoDBTables?.length || 0,
    },
    storage: {
      s3: config.storage.s3Buckets?.length || 0,
      ebs: config.storage.ebsVolumes?.length || 0,
      ecr: config.storage.ecrRepositories?.length || 0,
    },
    network: {
      vpc: config.network.vpcs?.length || 0,
      apiGateway: config.network.apiGateways?.length || 0,
    },
  };

  const totalResources = Object.values(resourceCounts).reduce(
    (sum, category) =>
      sum + Object.values(category).reduce((s, n) => s + n, 0),
    0
  );

  // Build status data
  const statusData: Record<string, unknown> = {
    project: {
      name: config.projectName,
      region: config.region,
      account: config.account || 'Unknown',
      profile: config.awsProfile || 'default',
      environment: config.environment || 'default',
    },
    resources: {
      total: totalResources,
      breakdown: resourceCounts,
    },
    generation: {
      stacksGenerated: state.generatedStacks.length,
      lastAnalyzed: state.analyzedAt || 'Never',
      historyCount: state.generationHistory.length,
    },
    timestamps: {
      configCreated: config.createdAt,
      configModified: config.lastModified,
      stateModified: state.lastModified,
    },
  };

  if (detailed) {
    statusData.configuredResources = {
      compute: config.compute,
      database: config.database,
      storage: config.storage,
      network: config.network,
    };

    statusData.generatedStacks = state.generatedStacks;
    statusData.recentHistory = state.generationHistory.slice(-5);
  }

  // Build next steps based on current state
  const nextSteps: string[] = [];

  if (!state.analyzedAt) {
    nextSteps.push('aws-analyze 명령으로 기존 AWS 리소스를 분석하세요');
  }

  if (totalResources === 0) {
    nextSteps.push('aws-add-* 명령으로 인프라 리소스를 추가하세요');
  } else if (state.generatedStacks.length === 0) {
    nextSteps.push('aws-generate-all 명령으로 CDK 프로젝트를 생성하세요');
  }

  // Build status message
  let message = `프로젝트: ${config.projectName}\n`;
  message += `리전: ${config.region}\n`;
  message += `구성된 리소스: ${totalResources}개\n`;
  message += `생성된 스택: ${state.generatedStacks.length}개`;

  return {
    success: true,
    message,
    data: statusData,
    nextSteps: nextSteps.length > 0 ? nextSteps : undefined,
  };
}
