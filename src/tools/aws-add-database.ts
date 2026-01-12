/**
 * aws-add-database - Add database resources (RDS, DynamoDB)
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  type ToolContext,
  type ToolResponse,
  type RDSInstanceConfig,
  type AuroraClusterConfig,
  type DynamoDBTableConfig,
  type RDSEngine,
  CONFIG_FILE,
} from '../types.js';

export const awsAddDatabaseTool: Tool = {
  name: 'aws-add-database',
  description: 'RDS, Aurora, DynamoDB 데이터베이스 리소스를 설정에 추가합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        description: '추가할 리소스 유형',
        enum: ['rds', 'aurora', 'dynamodb'],
      },
      name: {
        type: 'string',
        description: '데이터베이스/테이블 이름',
      },
      // RDS/Aurora specific
      engine: {
        type: 'string',
        description: '데이터베이스 엔진',
        enum: ['mysql', 'postgres', 'mariadb', 'aurora-mysql', 'aurora-postgresql'],
      },
      instanceClass: {
        type: 'string',
        description: '인스턴스 클래스 (예: db.t3.micro, db.r5.large)',
      },
      allocatedStorage: {
        type: 'number',
        description: '스토리지 크기 (GB)',
      },
      multiAZ: {
        type: 'boolean',
        description: 'Multi-AZ 배포 활성화',
      },
      // Aurora specific
      instances: {
        type: 'number',
        description: 'Aurora 클러스터 인스턴스 수',
      },
      serverless: {
        type: 'boolean',
        description: 'Aurora Serverless v2 사용',
      },
      minCapacity: {
        type: 'number',
        description: 'Serverless 최소 ACU (0.5 ~ 128)',
      },
      maxCapacity: {
        type: 'number',
        description: 'Serverless 최대 ACU (0.5 ~ 128)',
      },
      // DynamoDB specific
      partitionKey: {
        type: 'string',
        description: 'DynamoDB 파티션 키 (형식: name:type, 예: id:S, userId:N)',
      },
      sortKey: {
        type: 'string',
        description: 'DynamoDB 정렬 키 (선택사항, 형식: name:type)',
      },
      billingMode: {
        type: 'string',
        description: 'DynamoDB 과금 모드',
        enum: ['PAY_PER_REQUEST', 'PROVISIONED'],
      },
      readCapacity: {
        type: 'number',
        description: 'DynamoDB 읽기 용량 (PROVISIONED 모드)',
      },
      writeCapacity: {
        type: 'number',
        description: 'DynamoDB 쓰기 용량 (PROVISIONED 모드)',
      },
    },
    required: ['type', 'name'],
  },
};

export async function handleAwsAddDatabase(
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

  // Initialize database config if needed
  if (!config.database) {
    config.database = {};
  }

  let message = '';
  const generatedId = crypto.randomUUID().slice(0, 8);

  switch (resourceType) {
    case 'rds': {
      const engine = (args.engine as RDSEngine) || 'postgres';
      const instanceClass = (args.instanceClass as string) || 'db.t3.micro';
      const allocatedStorage = (args.allocatedStorage as number) || 20;
      const multiAZ = args.multiAZ === true;

      const rdsConfig: RDSInstanceConfig = {
        id: `rds-${generatedId}`,
        name,
        engine,
        instanceClass,
        allocatedStorage,
        storageType: 'gp3',
        multiAZ,
        publiclyAccessible: false,
        deletionProtection: true,
        backupRetentionPeriod: 7,
        performanceInsightsEnabled: true,
      };

      if (!config.database.rdsInstances) {
        config.database.rdsInstances = [];
      }
      config.database.rdsInstances.push(rdsConfig);
      message = `RDS 인스턴스 '${name}' (${engine}, ${instanceClass})가 추가되었습니다.`;
      break;
    }

    case 'aurora': {
      const engine = (args.engine as 'aurora-mysql' | 'aurora-postgresql') || 'aurora-postgresql';
      const instanceClass = (args.instanceClass as string) || 'db.r5.large';
      const instances = (args.instances as number) || 2;
      const serverless = args.serverless === true;
      const minCapacity = (args.minCapacity as number) || 0.5;
      const maxCapacity = (args.maxCapacity as number) || 16;

      const auroraConfig: AuroraClusterConfig = {
        id: `aurora-${generatedId}`,
        name,
        engine,
        instanceClass: serverless ? 'db.serverless' : instanceClass,
        instances: serverless ? 0 : instances,
        deletionProtection: true,
        backupRetentionPeriod: 7,
      };

      if (serverless) {
        auroraConfig.serverlessV2ScalingConfiguration = {
          minCapacity,
          maxCapacity,
        };
      }

      if (!config.database.auroraClusters) {
        config.database.auroraClusters = [];
      }
      config.database.auroraClusters.push(auroraConfig);

      if (serverless) {
        message = `Aurora Serverless v2 클러스터 '${name}' (${engine}, ${minCapacity}-${maxCapacity} ACU)가 추가되었습니다.`;
      } else {
        message = `Aurora 클러스터 '${name}' (${engine}, ${instances} 인스턴스)가 추가되었습니다.`;
      }
      break;
    }

    case 'dynamodb': {
      const partitionKeyStr = args.partitionKey as string;
      if (!partitionKeyStr) {
        return {
          success: false,
          message: 'DynamoDB 테이블에는 partitionKey가 필요합니다. (형식: name:type)',
        };
      }

      const [pkName, pkType] = partitionKeyStr.split(':');
      if (!pkName || !['S', 'N', 'B'].includes(pkType)) {
        return {
          success: false,
          message: 'partitionKey 형식이 올바르지 않습니다. (예: id:S, userId:N)',
        };
      }

      const billingMode = (args.billingMode as 'PAY_PER_REQUEST' | 'PROVISIONED') || 'PAY_PER_REQUEST';
      const readCapacity = (args.readCapacity as number) || 5;
      const writeCapacity = (args.writeCapacity as number) || 5;

      const dynamoConfig: DynamoDBTableConfig = {
        id: `dynamodb-${generatedId}`,
        name,
        partitionKey: { name: pkName, type: pkType as 'S' | 'N' | 'B' },
        billingMode,
        pointInTimeRecovery: true,
      };

      // Add sort key if provided
      const sortKeyStr = args.sortKey as string | undefined;
      if (sortKeyStr) {
        const [skName, skType] = sortKeyStr.split(':');
        if (skName && ['S', 'N', 'B'].includes(skType)) {
          dynamoConfig.sortKey = { name: skName, type: skType as 'S' | 'N' | 'B' };
        }
      }

      // Add capacity for provisioned mode
      if (billingMode === 'PROVISIONED') {
        dynamoConfig.readCapacity = readCapacity;
        dynamoConfig.writeCapacity = writeCapacity;
      }

      if (!config.database.dynamoDBTables) {
        config.database.dynamoDBTables = [];
      }
      config.database.dynamoDBTables.push(dynamoConfig);

      const skInfo = dynamoConfig.sortKey ? `, SK: ${dynamoConfig.sortKey.name}` : '';
      message = `DynamoDB 테이블 '${name}' (PK: ${pkName}${skInfo}, ${billingMode})가 추가되었습니다.`;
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
