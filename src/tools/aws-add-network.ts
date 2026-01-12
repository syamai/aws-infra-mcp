/**
 * aws-add-network - Add network resources (VPC, API Gateway)
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  type ToolContext,
  type ToolResponse,
  type VPCConfig,
  type SubnetConfig,
  type APIGatewayConfig,
  CONFIG_FILE,
} from '../types.js';

export const awsAddNetworkTool: Tool = {
  name: 'aws-add-network',
  description: 'VPC, API Gateway 네트워크 리소스를 설정에 추가합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        description: '추가할 리소스 유형',
        enum: ['vpc', 'api-gateway'],
      },
      name: {
        type: 'string',
        description: '리소스 이름',
      },
      // VPC specific
      cidrBlock: {
        type: 'string',
        description: 'VPC CIDR 블록 (예: 10.0.0.0/16)',
      },
      azCount: {
        type: 'number',
        description: '사용할 가용 영역 수 (기본값: 2)',
      },
      natGateways: {
        type: 'number',
        description: 'NAT Gateway 수 (0-3, 기본값: 1)',
      },
      enableDnsSupport: {
        type: 'boolean',
        description: 'DNS 지원 활성화 (기본값: true)',
      },
      // API Gateway specific
      apiType: {
        type: 'string',
        description: 'API Gateway 유형',
        enum: ['REST', 'HTTP', 'WEBSOCKET'],
      },
      cors: {
        type: 'boolean',
        description: 'CORS 활성화',
      },
      corsOrigins: {
        type: 'array',
        items: { type: 'string' },
        description: 'CORS 허용 오리진 목록',
      },
      stageName: {
        type: 'string',
        description: '기본 스테이지 이름 (기본값: prod)',
      },
    },
    required: ['type', 'name'],
  },
};

export async function handleAwsAddNetwork(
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

  // Initialize network config if needed
  if (!config.network) {
    config.network = {};
  }

  let message = '';
  const generatedId = crypto.randomUUID().slice(0, 8);

  switch (resourceType) {
    case 'vpc': {
      const cidrBlock = (args.cidrBlock as string) || '10.0.0.0/16';
      const azCount = (args.azCount as number) || 2;
      const natGateways = Math.min(Math.max((args.natGateways as number) ?? 1, 0), 3);
      const enableDnsSupport = args.enableDnsSupport !== false;

      // Generate subnets based on CIDR and AZ count
      const subnets = generateSubnets(cidrBlock, azCount, generatedId);
      const natGatewayConfigs = generateNatGateways(subnets, natGateways, generatedId);

      const vpcConfig: VPCConfig = {
        id: `vpc-${generatedId}`,
        name,
        cidrBlock,
        enableDnsSupport,
        enableDnsHostnames: true,
        subnets,
        internetGateway: true,
        natGateways: natGatewayConfigs,
        securityGroups: [
          {
            id: `sg-default-${generatedId}`,
            name: `${name}-default-sg`,
            description: 'Default security group',
            ingressRules: [
              {
                protocol: 'tcp',
                fromPort: 443,
                toPort: 443,
                cidrBlocks: ['0.0.0.0/0'],
                description: 'HTTPS',
              },
            ],
            egressRules: [
              {
                protocol: '-1',
                fromPort: 0,
                toPort: 0,
                cidrBlocks: ['0.0.0.0/0'],
                description: 'Allow all outbound',
              },
            ],
          },
        ],
      };

      if (!config.network.vpcs) {
        config.network.vpcs = [];
      }
      config.network.vpcs.push(vpcConfig);

      const publicSubnets = subnets.filter(s => s.type === 'public').length;
      const privateSubnets = subnets.filter(s => s.type === 'private').length;
      message = `VPC '${name}' (${cidrBlock})가 추가되었습니다. `;
      message += `${publicSubnets} 퍼블릭, ${privateSubnets} 프라이빗 서브넷, ${natGateways} NAT Gateway`;
      break;
    }

    case 'api-gateway': {
      const apiType = (args.apiType as 'REST' | 'HTTP' | 'WEBSOCKET') || 'HTTP';
      const cors = args.cors === true;
      const corsOrigins = (args.corsOrigins as string[]) || ['*'];
      const stageName = (args.stageName as string) || 'prod';

      const apiConfig: APIGatewayConfig = {
        id: `apigw-${generatedId}`,
        name,
        type: apiType,
        description: `${name} API Gateway`,
        stages: [
          {
            name: stageName,
            autoDeploy: true,
            throttling: {
              burstLimit: 5000,
              rateLimit: 10000,
            },
          },
        ],
      };

      if (cors) {
        apiConfig.cors = {
          allowOrigins: corsOrigins,
          allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
          allowHeaders: ['Content-Type', 'Authorization', 'X-Api-Key'],
          maxAge: 86400,
          allowCredentials: corsOrigins[0] !== '*',
        };
      }

      if (!config.network.apiGateways) {
        config.network.apiGateways = [];
      }
      config.network.apiGateways.push(apiConfig);

      const features: string[] = [apiType];
      if (cors) features.push('CORS');
      message = `API Gateway '${name}'가 추가되었습니다. (${features.join(', ')}, 스테이지: ${stageName})`;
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

function generateSubnets(cidrBlock: string, azCount: number, id: string): SubnetConfig[] {
  const subnets: SubnetConfig[] = [];
  const azSuffixes = ['a', 'b', 'c'];

  // Parse CIDR to get base IP
  const [baseIp] = cidrBlock.split('/');
  const octets = baseIp.split('.').map(Number);

  for (let i = 0; i < azCount; i++) {
    const az = azSuffixes[i];

    // Public subnet
    subnets.push({
      id: `subnet-public-${az}-${id}`,
      name: `public-${az}`,
      cidrBlock: `${octets[0]}.${octets[1]}.${i * 16}.0/20`,
      availabilityZone: az,
      type: 'public',
      mapPublicIpOnLaunch: true,
    });

    // Private subnet
    subnets.push({
      id: `subnet-private-${az}-${id}`,
      name: `private-${az}`,
      cidrBlock: `${octets[0]}.${octets[1]}.${128 + i * 16}.0/20`,
      availabilityZone: az,
      type: 'private',
      mapPublicIpOnLaunch: false,
    });
  }

  return subnets;
}

function generateNatGateways(
  subnets: SubnetConfig[],
  count: number,
  id: string
): VPCConfig['natGateways'] {
  if (count === 0) return [];

  const publicSubnets = subnets.filter(s => s.type === 'public');
  const natGateways = [];

  for (let i = 0; i < Math.min(count, publicSubnets.length); i++) {
    natGateways.push({
      id: `nat-${i}-${id}`,
      name: `nat-gateway-${i}`,
      subnetId: publicSubnets[i].id,
    });
  }

  return natGateways;
}
