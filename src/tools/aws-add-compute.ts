/**
 * aws-add-compute - Add compute resources (EC2, Lambda, ECS, EKS)
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as crypto from 'crypto';
import {
  type ToolContext,
  type ToolResponse,
  type EC2InstanceConfig,
  type LambdaFunctionConfig,
  type ECSClusterConfig,
  type ECSServiceConfig,
  type EKSClusterConfig,
  type LambdaRuntime,
  CONFIG_FILE,
} from '../types.js';
import * as fs from 'fs';
import * as path from 'path';

export const awsAddComputeTool: Tool = {
  name: 'aws-add-compute',
  description: 'EC2, Lambda, ECS, EKS 컴퓨팅 리소스를 설정에 추가합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        description: '추가할 리소스 유형',
        enum: ['ec2', 'lambda', 'ecs-cluster', 'ecs-service', 'eks'],
      },
      name: {
        type: 'string',
        description: '리소스 이름',
      },
      // EC2 specific
      instanceType: {
        type: 'string',
        description: 'EC2 인스턴스 타입 (예: t3.micro, m5.large)',
      },
      ami: {
        type: 'string',
        description: 'AMI ID (선택사항, 미지정시 Amazon Linux 2023 사용)',
      },
      // Lambda specific
      runtime: {
        type: 'string',
        description: 'Lambda 런타임',
        enum: ['nodejs18.x', 'nodejs20.x', 'python3.9', 'python3.10', 'python3.11', 'python3.12', 'java17', 'java21'],
      },
      handler: {
        type: 'string',
        description: 'Lambda 핸들러 (예: index.handler)',
      },
      memorySize: {
        type: 'number',
        description: 'Lambda 메모리 (MB, 기본값: 256)',
      },
      timeout: {
        type: 'number',
        description: 'Lambda 타임아웃 (초, 기본값: 30)',
      },
      // ECS specific
      cpu: {
        type: 'string',
        description: 'ECS Task CPU (예: 256, 512, 1024)',
      },
      memory: {
        type: 'string',
        description: 'ECS Task 메모리 (예: 512, 1024, 2048)',
      },
      containerImage: {
        type: 'string',
        description: '컨테이너 이미지 URI',
      },
      desiredCount: {
        type: 'number',
        description: 'ECS 서비스 원하는 태스크 수',
      },
      // EKS specific
      eksVersion: {
        type: 'string',
        description: 'EKS 클러스터 버전 (예: 1.28, 1.29)',
      },
      nodeInstanceTypes: {
        type: 'array',
        items: { type: 'string' },
        description: 'EKS 노드 그룹 인스턴스 타입',
      },
      nodeMinSize: {
        type: 'number',
        description: 'EKS 노드 그룹 최소 크기',
      },
      nodeMaxSize: {
        type: 'number',
        description: 'EKS 노드 그룹 최대 크기',
      },
    },
    required: ['type', 'name'],
  },
};

export async function handleAwsAddCompute(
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

  const resourceType = args.type as string;
  const name = args.name as string;

  // Initialize compute config if needed
  if (!config.compute) {
    config.compute = {};
  }

  let message = '';
  const generatedId = crypto.randomUUID().slice(0, 8);

  switch (resourceType) {
    case 'ec2': {
      const instanceType = (args.instanceType as string) || 't3.micro';
      const ami = args.ami as string | undefined;

      const ec2Config: EC2InstanceConfig = {
        id: `ec2-${generatedId}`,
        name,
        instanceType,
        ami,
        tags: { Name: name },
      };

      if (!config.compute.ec2Instances) {
        config.compute.ec2Instances = [];
      }
      config.compute.ec2Instances.push(ec2Config);
      message = `EC2 인스턴스 '${name}' (${instanceType})가 추가되었습니다.`;
      break;
    }

    case 'lambda': {
      const runtime = (args.runtime as LambdaRuntime) || 'nodejs20.x';
      const handler = (args.handler as string) || 'index.handler';
      const memorySize = (args.memorySize as number) || 256;
      const timeout = (args.timeout as number) || 30;

      const lambdaConfig: LambdaFunctionConfig = {
        id: `lambda-${generatedId}`,
        name,
        runtime,
        handler,
        memorySize,
        timeout,
      };

      if (!config.compute.lambdaFunctions) {
        config.compute.lambdaFunctions = [];
      }
      config.compute.lambdaFunctions.push(lambdaConfig);
      message = `Lambda 함수 '${name}' (${runtime})가 추가되었습니다.`;
      break;
    }

    case 'ecs-cluster': {
      const ecsClusterConfig: ECSClusterConfig = {
        id: `ecs-cluster-${generatedId}`,
        name,
        capacityProviders: ['FARGATE', 'FARGATE_SPOT'],
        containerInsights: true,
      };

      if (!config.compute.ecsClusters) {
        config.compute.ecsClusters = [];
      }
      config.compute.ecsClusters.push(ecsClusterConfig);
      message = `ECS 클러스터 '${name}'가 추가되었습니다.`;
      break;
    }

    case 'ecs-service': {
      const cpu = (args.cpu as string) || '256';
      const memory = (args.memory as string) || '512';
      const containerImage = args.containerImage as string;
      const desiredCount = (args.desiredCount as number) || 1;

      if (!containerImage) {
        return {
          success: false,
          message: 'ECS 서비스에는 containerImage가 필요합니다.',
        };
      }

      // First, need a cluster
      if (!config.compute.ecsClusters?.length) {
        return {
          success: false,
          message: 'ECS 서비스를 추가하기 전에 ECS 클러스터를 먼저 추가하세요.',
          nextSteps: ['aws-add-compute type: ecs-cluster name: <cluster-name>'],
        };
      }

      const clusterId = config.compute.ecsClusters[0].id;

      // Create task definition first
      const taskDefId = `taskdef-${generatedId}`;
      if (!config.compute.ecsTaskDefinitions) {
        config.compute.ecsTaskDefinitions = [];
      }
      config.compute.ecsTaskDefinitions.push({
        id: taskDefId,
        family: `${name}-task`,
        cpu,
        memory,
        networkMode: 'awsvpc',
        requiresCompatibilities: ['FARGATE'],
        containers: [
          {
            name: `${name}-container`,
            image: containerImage,
            essential: true,
            portMappings: [{ containerPort: 80, protocol: 'tcp' }],
          },
        ],
      });

      const ecsServiceConfig: ECSServiceConfig = {
        id: `ecs-service-${generatedId}`,
        name,
        clusterId,
        taskDefinitionId: taskDefId,
        desiredCount,
        launchType: 'FARGATE',
      };

      if (!config.compute.ecsServices) {
        config.compute.ecsServices = [];
      }
      config.compute.ecsServices.push(ecsServiceConfig);
      message = `ECS 서비스 '${name}' (Fargate, ${cpu} CPU, ${memory} MB)가 추가되었습니다.`;
      break;
    }

    case 'eks': {
      const eksVersion = (args.eksVersion as string) || '1.29';
      const nodeInstanceTypes = (args.nodeInstanceTypes as string[]) || ['t3.medium'];
      const nodeMinSize = (args.nodeMinSize as number) || 1;
      const nodeMaxSize = (args.nodeMaxSize as number) || 3;

      const eksConfig: EKSClusterConfig = {
        id: `eks-${generatedId}`,
        name,
        version: eksVersion,
        endpointPrivateAccess: true,
        endpointPublicAccess: true,
        nodeGroups: [
          {
            id: `ng-${generatedId}`,
            name: `${name}-nodegroup`,
            instanceTypes: nodeInstanceTypes,
            scalingConfig: {
              minSize: nodeMinSize,
              maxSize: nodeMaxSize,
              desiredSize: Math.ceil((nodeMinSize + nodeMaxSize) / 2),
            },
            diskSize: 50,
          },
        ],
      };

      if (!config.compute.eksClusters) {
        config.compute.eksClusters = [];
      }
      config.compute.eksClusters.push(eksConfig);
      message = `EKS 클러스터 '${name}' (v${eksVersion})가 추가되었습니다.`;
      break;
    }

    default:
      return {
        success: false,
        message: `알 수 없는 리소스 유형: ${resourceType}`,
      };
  }

  // Save config
  config.lastModified = new Date().toISOString();
  fs.writeFileSync(
    path.join(configRoot, CONFIG_FILE),
    JSON.stringify(config, null, 2)
  );

  return {
    success: true,
    message,
    data: {
      resourceType,
      name,
      id: `${resourceType}-${generatedId}`,
    },
    nextSteps: [
      'aws-status로 현재 설정을 확인하세요',
      '추가 리소스를 설정하려면 aws-add-* 도구를 사용하세요',
      '설정이 완료되면 aws-generate-all로 CDK 프로젝트를 생성하세요',
    ],
  };
}
