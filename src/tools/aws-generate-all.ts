/**
 * aws-generate-all - Generate complete CDK project from configuration
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  type ToolContext,
  type ToolResponse,
  type GenerationEvent,
  type AWSInfraConfig,
  type ComputeConfig,
  type DatabaseConfig,
  type StorageConfig,
  type NetworkConfig,
  CDK_OUTPUT_DIR,
  STATE_FILE,
} from '../types.js';
import { CDKGenerator } from '../core/cdk-generator.js';

export const awsGenerateAllTool: Tool = {
  name: 'aws-generate-all',
  description: '설정된 모든 AWS 리소스를 AWS CDK TypeScript 프로젝트로 생성합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      outputDir: {
        type: 'string',
        description: 'CDK 프로젝트 출력 디렉토리 (기본값: cdk-infra)',
      },
      force: {
        type: 'boolean',
        description: '기존 파일을 덮어쓸지 여부 (기본값: false)',
      },
    },
  },
};

export async function handleAwsGenerateAll(
  args: Record<string, unknown>,
  context: ToolContext
): Promise<ToolResponse> {
  const { configRoot, config, state } = context;

  if (!config || !state) {
    return {
      success: false,
      message: 'aws-init을 먼저 실행하세요.',
    };
  }

  // Count total resources
  const resourceCounts = {
    compute: countComputeResources(config.compute),
    database: countDatabaseResources(config.database),
    storage: countStorageResources(config.storage),
    network: countNetworkResources(config.network),
  };

  const totalResources = Object.values(resourceCounts).reduce((a, b) => a + b, 0);

  if (totalResources === 0) {
    return {
      success: false,
      message: '생성할 리소스가 없습니다. aws-add-* 명령으로 리소스를 추가하세요.',
      nextSteps: [
        'aws-add-network type: vpc name: main-vpc',
        'aws-add-compute type: lambda name: my-function',
        'aws-add-database type: dynamodb name: my-table partitionKey: id:S',
        'aws-add-storage type: s3 name: my-bucket',
      ],
    };
  }

  // Determine output directory
  const outputDirName = (args.outputDir as string) || CDK_OUTPUT_DIR;
  const projectRoot = path.dirname(configRoot);
  const outputDir = path.join(projectRoot, outputDirName);
  const force = args.force === true;

  // Check if output directory exists
  if (fs.existsSync(outputDir) && !force) {
    const files = fs.readdirSync(outputDir);
    if (files.length > 0) {
      return {
        success: false,
        message: `출력 디렉토리 '${outputDirName}'가 이미 존재합니다.`,
        nextSteps: [
          'force: true 옵션으로 덮어쓰기',
          `다른 디렉토리 지정: outputDir: "다른-경로"`,
        ],
        warnings: [`기존 디렉토리에 ${files.length}개의 파일/폴더가 있습니다.`],
      };
    }
  }

  // Generate CDK project
  const generator = new CDKGenerator(config, outputDir);
  const result = await generator.generate();

  if (!result.success) {
    const event: GenerationEvent = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      tool: 'aws-generate-all',
      action: 'Generate CDK project',
      files: [],
      success: false,
      error: result.error || 'Unknown error',
    };
    state.generationHistory.push(event);
    state.lastModified = new Date().toISOString();
    fs.writeFileSync(
      path.join(configRoot, STATE_FILE),
      JSON.stringify(state, null, 2)
    );

    return {
      success: false,
      message: `CDK 프로젝트 생성 실패: ${result.error}`,
    };
  }

  // Update state
  const now = new Date().toISOString();
  state.generatedStacks = result.stacks;
  state.lastModified = now;

  const event: GenerationEvent = {
    id: crypto.randomUUID(),
    timestamp: now,
    tool: 'aws-generate-all',
    action: `Generated ${result.stacks.length} stacks with ${totalResources} resources`,
    files: result.files,
    success: true,
    error: null,
  };
  state.generationHistory.push(event);

  fs.writeFileSync(
    path.join(configRoot, STATE_FILE),
    JSON.stringify(state, null, 2)
  );

  // Build detailed summary
  const stackNames = result.stacks.map(s => s.name);
  const summary = buildResourceSummary(config);

  return {
    success: true,
    message: `CDK 프로젝트가 '${outputDirName}/'에 생성되었습니다.`,
    data: {
      outputDir: result.outputDir,
      stacks: stackNames,
      filesGenerated: result.files.length,
      resourceCounts,
      totalResources,
      summary,
    },
    generatedFiles: result.files,
    nextSteps: [
      `cd ${outputDirName} && npm install`,
      'npx cdk bootstrap (최초 1회)',
      'npx cdk diff (변경사항 확인)',
      'npx cdk deploy --all (배포)',
    ],
  };
}

function countComputeResources(compute: ComputeConfig): number {
  return (
    (compute.ec2Instances?.length ?? 0) +
    (compute.autoScalingGroups?.length ?? 0) +
    (compute.lambdaFunctions?.length ?? 0) +
    (compute.ecsClusters?.length ?? 0) +
    (compute.ecsServices?.length ?? 0) +
    (compute.ecsTaskDefinitions?.length ?? 0) +
    (compute.eksClusters?.length ?? 0)
  );
}

function countDatabaseResources(database: DatabaseConfig): number {
  return (
    (database.rdsInstances?.length ?? 0) +
    (database.auroraClusters?.length ?? 0) +
    (database.dynamoDBTables?.length ?? 0)
  );
}

function countStorageResources(storage: StorageConfig): number {
  return (
    (storage.s3Buckets?.length ?? 0) +
    (storage.ebsVolumes?.length ?? 0) +
    (storage.ecrRepositories?.length ?? 0)
  );
}

function countNetworkResources(network: NetworkConfig): number {
  return (
    (network.vpcs?.length ?? 0) +
    (network.apiGateways?.length ?? 0)
  );
}

function buildResourceSummary(config: AWSInfraConfig): string[] {
  const lines: string[] = [];

  // Network
  if (config.network.vpcs?.length) {
    lines.push(`VPC: ${config.network.vpcs.map(v => v.name).join(', ')}`);
  }
  if (config.network.apiGateways?.length) {
    lines.push(`API Gateway: ${config.network.apiGateways.map(a => a.name).join(', ')}`);
  }

  // Compute
  if (config.compute.ec2Instances?.length) {
    lines.push(`EC2: ${config.compute.ec2Instances.map(e => e.name).join(', ')}`);
  }
  if (config.compute.lambdaFunctions?.length) {
    lines.push(`Lambda: ${config.compute.lambdaFunctions.map(l => l.name).join(', ')}`);
  }
  if (config.compute.ecsClusters?.length) {
    lines.push(`ECS Cluster: ${config.compute.ecsClusters.map(c => c.name).join(', ')}`);
  }
  if (config.compute.eksClusters?.length) {
    lines.push(`EKS: ${config.compute.eksClusters.map(k => k.name).join(', ')}`);
  }

  // Database
  if (config.database.rdsInstances?.length) {
    lines.push(`RDS: ${config.database.rdsInstances.map(r => r.name).join(', ')}`);
  }
  if (config.database.auroraClusters?.length) {
    lines.push(`Aurora: ${config.database.auroraClusters.map(a => a.name).join(', ')}`);
  }
  if (config.database.dynamoDBTables?.length) {
    lines.push(`DynamoDB: ${config.database.dynamoDBTables.map(d => d.name).join(', ')}`);
  }

  // Storage
  if (config.storage.s3Buckets?.length) {
    lines.push(`S3: ${config.storage.s3Buckets.map(s => s.name).join(', ')}`);
  }
  if (config.storage.ecrRepositories?.length) {
    lines.push(`ECR: ${config.storage.ecrRepositories.map(e => e.name).join(', ')}`);
  }

  return lines;
}
