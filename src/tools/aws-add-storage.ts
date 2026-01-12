/**
 * aws-add-storage - Add storage resources (S3, EBS, ECR)
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  type ToolContext,
  type ToolResponse,
  type S3BucketConfig,
  type ECRRepositoryConfig,
  CONFIG_FILE,
} from '../types.js';

export const awsAddStorageTool: Tool = {
  name: 'aws-add-storage',
  description: 'S3 버킷, ECR 리포지토리 스토리지 리소스를 설정에 추가합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        description: '추가할 리소스 유형',
        enum: ['s3', 'ecr'],
      },
      name: {
        type: 'string',
        description: '버킷/리포지토리 이름',
      },
      // S3 specific
      versioning: {
        type: 'boolean',
        description: 'S3 버전 관리 활성화',
      },
      encryption: {
        type: 'string',
        description: 'S3 암호화 유형',
        enum: ['AES256', 'aws:kms'],
      },
      blockPublicAccess: {
        type: 'boolean',
        description: 'S3 퍼블릭 액세스 차단 (기본값: true)',
      },
      website: {
        type: 'boolean',
        description: 'S3 정적 웹사이트 호스팅 활성화',
      },
      lifecycleDays: {
        type: 'number',
        description: '객체 만료 일수 (선택사항)',
      },
      // ECR specific
      imageScanOnPush: {
        type: 'boolean',
        description: 'ECR 푸시 시 이미지 스캔 활성화 (기본값: true)',
      },
      imageTagMutability: {
        type: 'string',
        description: 'ECR 이미지 태그 변경 가능 여부',
        enum: ['MUTABLE', 'IMMUTABLE'],
      },
      maxImageCount: {
        type: 'number',
        description: 'ECR 이미지 최대 개수 (수명 주기 정책)',
      },
    },
    required: ['type', 'name'],
  },
};

export async function handleAwsAddStorage(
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

  // Initialize storage config if needed
  if (!config.storage) {
    config.storage = {};
  }

  let message = '';
  const generatedId = crypto.randomUUID().slice(0, 8);

  switch (resourceType) {
    case 's3': {
      const versioning = args.versioning === true;
      const encryption = (args.encryption as 'AES256' | 'aws:kms') || 'AES256';
      const blockPublicAccess = args.blockPublicAccess !== false;
      const website = args.website === true;
      const lifecycleDays = args.lifecycleDays as number | undefined;

      const s3Config: S3BucketConfig = {
        id: `s3-${generatedId}`,
        name,
        versioning,
        encryption: { type: encryption },
      };

      if (blockPublicAccess) {
        s3Config.publicAccessBlock = {
          blockPublicAcls: true,
          blockPublicPolicy: true,
          ignorePublicAcls: true,
          restrictPublicBuckets: true,
        };
      }

      if (website) {
        s3Config.websiteConfiguration = {
          indexDocument: 'index.html',
          errorDocument: 'error.html',
        };
        // Disable public access block for website hosting
        s3Config.publicAccessBlock = {
          blockPublicAcls: false,
          blockPublicPolicy: false,
          ignorePublicAcls: false,
          restrictPublicBuckets: false,
        };
      }

      if (lifecycleDays) {
        s3Config.lifecycleRules = [
          {
            id: 'default-expiration',
            enabled: true,
            expiration: { days: lifecycleDays },
          },
        ];
      }

      if (!config.storage.s3Buckets) {
        config.storage.s3Buckets = [];
      }
      config.storage.s3Buckets.push(s3Config);

      const features = [];
      if (versioning) features.push('버전관리');
      if (website) features.push('웹사이트');
      if (lifecycleDays) features.push(`${lifecycleDays}일 만료`);

      message = `S3 버킷 '${name}'가 추가되었습니다.`;
      if (features.length > 0) {
        message += ` (${features.join(', ')})`;
      }
      break;
    }

    case 'ecr': {
      const imageScanOnPush = args.imageScanOnPush !== false;
      const imageTagMutability = (args.imageTagMutability as 'MUTABLE' | 'IMMUTABLE') || 'MUTABLE';
      const maxImageCount = args.maxImageCount as number | undefined;

      const ecrConfig: ECRRepositoryConfig = {
        id: `ecr-${generatedId}`,
        name,
        imageScanningEnabled: imageScanOnPush,
        imageTagMutability,
        encryptionType: 'AES256',
      };

      if (maxImageCount) {
        ecrConfig.lifecyclePolicy = {
          rules: [
            {
              rulePriority: 1,
              description: 'Keep only recent images',
              selection: {
                tagStatus: 'any',
                countType: 'imageCountMoreThan',
                countNumber: maxImageCount,
              },
              action: { type: 'expire' },
            },
          ],
        };
      }

      if (!config.storage.ecrRepositories) {
        config.storage.ecrRepositories = [];
      }
      config.storage.ecrRepositories.push(ecrConfig);

      const features = [];
      if (imageScanOnPush) features.push('이미지스캔');
      if (imageTagMutability === 'IMMUTABLE') features.push('불변태그');
      if (maxImageCount) features.push(`최대 ${maxImageCount}개`);

      message = `ECR 리포지토리 '${name}'가 추가되었습니다.`;
      if (features.length > 0) {
        message += ` (${features.join(', ')})`;
      }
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
