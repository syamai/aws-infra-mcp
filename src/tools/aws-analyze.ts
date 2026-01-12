/**
 * aws-analyze - Analyze existing AWS resources
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs';
import * as path from 'path';
import {
  type ToolContext,
  type ToolResponse,
  ANALYSIS_CACHE_FILE,
  STATE_FILE,
} from '../types.js';
import { AWSAnalyzer } from '../core/aws-analyzer.js';

export const awsAnalyzeTool: Tool = {
  name: 'aws-analyze',
  description: 'AWS 계정의 기존 리소스를 분석합니다. EC2, RDS, Lambda, S3, DynamoDB, ECS, EKS, ECR, VPC, API Gateway를 스캔합니다.',
  inputSchema: {
    type: 'object',
    properties: {
      services: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['ec2', 'rds', 'lambda', 's3', 'dynamodb', 'ecs', 'eks', 'ecr', 'vpc', 'apigateway', 'all'],
        },
        description: '분석할 서비스 목록 (기본값: all)',
      },
      refresh: {
        type: 'boolean',
        description: '캐시를 무시하고 새로 분석 (기본값: false)',
      },
    },
  },
};

export async function handleAwsAnalyze(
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

  const services = (args.services as string[]) || ['all'];
  const refresh = args.refresh === true;
  // Note: service filtering not yet implemented, analyzes all by default
  const _analyzeAll = services.includes('all');
  void _analyzeAll;

  // Check cache
  const cachePath = path.join(configRoot, ANALYSIS_CACHE_FILE);
  if (!refresh && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
      const cacheAge = Date.now() - new Date(cached.analyzedAt).getTime();
      const oneHour = 60 * 60 * 1000;

      if (cacheAge < oneHour) {
        return {
          success: true,
          message: `캐시된 분석 결과를 사용합니다 (${Math.round(cacheAge / 60000)}분 전)`,
          data: {
            cached: true,
            analysis: cached,
            summary: buildSummary(cached.resources),
          },
          nextSteps: [
            '새로운 분석을 원하면 refresh: true 옵션을 사용하세요',
            '특정 리소스를 설정에 추가하려면 aws-add-* 도구를 사용하세요',
          ],
        };
      }
    } catch {
      // Cache invalid, proceed with fresh analysis
    }
  }

  // Run analysis
  try {
    const analyzer = new AWSAnalyzer({
      region: config.region,
      profile: config.awsProfile,
    });

    const analysis = await analyzer.analyzeAll();

    // Save to cache
    fs.writeFileSync(cachePath, JSON.stringify(analysis, null, 2));

    // Update state
    state.analyzedAt = analysis.analyzedAt;
    state.analysisCache = analysis;
    state.lastModified = new Date().toISOString();
    fs.writeFileSync(
      path.join(configRoot, STATE_FILE),
      JSON.stringify(state, null, 2)
    );

    const summary = buildSummary(analysis.resources);

    return {
      success: true,
      message: `AWS 리소스 분석이 완료되었습니다. ${analysis.importableResources.length}개의 가져오기 가능한 리소스를 발견했습니다.`,
      data: {
        cached: false,
        region: analysis.region,
        account: analysis.account,
        summary,
        importableResources: analysis.importableResources.slice(0, 20), // First 20
        totalImportable: analysis.importableResources.length,
      },
      nextSteps: [
        '발견된 리소스를 CDK로 가져오려면 import 명령을 사용하세요',
        'aws-add-* 도구로 새 리소스를 설정에 추가하세요',
        'aws-generate-all로 CDK 프로젝트를 생성하세요',
      ],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      message: `AWS 리소스 분석 실패: ${message}`,
      nextSteps: [
        'AWS 자격증명이 올바른지 확인하세요',
        '필요한 IAM 권한이 있는지 확인하세요 (ec2:Describe*, rds:Describe*, lambda:List*, s3:List*, 등)',
      ],
    };
  }
}

function buildSummary(resources: Record<string, unknown[]>): Record<string, number> {
  const summary: Record<string, number> = {};

  for (const [service, items] of Object.entries(resources)) {
    if (Array.isArray(items) && items.length > 0) {
      summary[service] = items.length;
    }
  }

  return summary;
}
