/**
 * AWS Resource Analyzer
 *
 * Analyzes existing AWS resources using AWS SDK v3
 */

import { EC2Client, DescribeInstancesCommand, DescribeVpcsCommand } from '@aws-sdk/client-ec2';
import { RDSClient, DescribeDBInstancesCommand } from '@aws-sdk/client-rds';
import { S3Client, ListBucketsCommand, GetBucketVersioningCommand, GetBucketEncryptionCommand } from '@aws-sdk/client-s3';
import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';
import { DynamoDBClient, ListTablesCommand, DescribeTableCommand } from '@aws-sdk/client-dynamodb';
import { ECSClient, ListClustersCommand, DescribeClustersCommand } from '@aws-sdk/client-ecs';
import { EKSClient, ListClustersCommand as EKSListClustersCommand, DescribeClusterCommand } from '@aws-sdk/client-eks';
import { ECRClient, DescribeRepositoriesCommand } from '@aws-sdk/client-ecr';
import { ApiGatewayV2Client, GetApisCommand } from '@aws-sdk/client-apigatewayv2';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import type {
  AWSRegion,
  AWSResourceAnalysis,
  AnalyzedEC2Instance,
  AnalyzedRDSInstance,
  AnalyzedLambdaFunction,
  AnalyzedS3Bucket,
  AnalyzedDynamoDBTable,
  AnalyzedECSCluster,
  AnalyzedEKSCluster,
  AnalyzedECRRepository,
  AnalyzedVPC,
  AnalyzedAPIGateway,
  ImportableResource,
} from '../types.js';

export interface AWSAnalyzerOptions {
  region: AWSRegion;
  profile?: string;
}

export interface AWSCredentialsInfo {
  account: string;
  userId: string;
  arn: string;
}

export class AWSAnalyzer {
  private region: AWSRegion;
  private clientConfig: { region: string };

  constructor(options: AWSAnalyzerOptions) {
    this.region = options.region;
    this.clientConfig = { region: options.region };

    // If profile is specified, set environment variable
    // AWS SDK v3 will automatically use AWS_PROFILE
    if (options.profile) {
      process.env.AWS_PROFILE = options.profile;
    }
  }

  /**
   * Verify AWS credentials and get account info
   */
  async verifyCredentials(): Promise<AWSCredentialsInfo> {
    const client = new STSClient(this.clientConfig);
    const response = await client.send(new GetCallerIdentityCommand({}));

    return {
      account: response.Account || '',
      userId: response.UserId || '',
      arn: response.Arn || '',
    };
  }

  /**
   * Analyze all AWS resources
   */
  async analyzeAll(): Promise<AWSResourceAnalysis> {
    const credentials = await this.verifyCredentials();

    const [
      ec2,
      rds,
      lambda,
      s3,
      dynamodb,
      ecs,
      eks,
      ecr,
      vpc,
      apiGateway,
    ] = await Promise.all([
      this.analyzeEC2(),
      this.analyzeRDS(),
      this.analyzeLambda(),
      this.analyzeS3(),
      this.analyzeDynamoDB(),
      this.analyzeECS(),
      this.analyzeEKS(),
      this.analyzeECR(),
      this.analyzeVPC(),
      this.analyzeAPIGateway(),
    ]);

    const importableResources = this.buildImportableResources({
      ec2, rds, lambda, s3, dynamodb, ecs, eks, ecr, vpc, apiGateway,
    });

    return {
      region: this.region,
      account: credentials.account,
      analyzedAt: new Date().toISOString(),
      resources: { ec2, rds, lambda, s3, dynamodb, ecs, eks, ecr, vpc, apiGateway },
      importableResources,
    };
  }

  /**
   * Analyze EC2 instances
   */
  async analyzeEC2(): Promise<AnalyzedEC2Instance[]> {
    try {
      const client = new EC2Client(this.clientConfig);
      const response = await client.send(new DescribeInstancesCommand({}));

      const instances: AnalyzedEC2Instance[] = [];
      for (const reservation of response.Reservations || []) {
        for (const instance of reservation.Instances || []) {
          const nameTag = instance.Tags?.find((t) => t.Key === 'Name');
          instances.push({
            instanceId: instance.InstanceId || '',
            name: nameTag?.Value,
            instanceType: instance.InstanceType || '',
            state: instance.State?.Name || '',
            vpcId: instance.VpcId,
            subnetId: instance.SubnetId,
            publicIpAddress: instance.PublicIpAddress,
            privateIpAddress: instance.PrivateIpAddress,
            tags: Object.fromEntries(
              (instance.Tags || []).map((t) => [t.Key || '', t.Value || ''])
            ),
          });
        }
      }
      return instances;
    } catch {
      return [];
    }
  }

  /**
   * Analyze RDS instances
   */
  async analyzeRDS(): Promise<AnalyzedRDSInstance[]> {
    try {
      const client = new RDSClient(this.clientConfig);
      const response = await client.send(new DescribeDBInstancesCommand({}));

      return (response.DBInstances || []).map((db) => ({
        dbInstanceIdentifier: db.DBInstanceIdentifier || '',
        engine: db.Engine || '',
        engineVersion: db.EngineVersion || '',
        dbInstanceClass: db.DBInstanceClass || '',
        allocatedStorage: db.AllocatedStorage || 0,
        status: db.DBInstanceStatus || '',
        multiAZ: db.MultiAZ || false,
        publiclyAccessible: db.PubliclyAccessible || false,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Analyze Lambda functions
   */
  async analyzeLambda(): Promise<AnalyzedLambdaFunction[]> {
    try {
      const client = new LambdaClient(this.clientConfig);
      const response = await client.send(new ListFunctionsCommand({}));

      return (response.Functions || []).map((fn) => ({
        functionName: fn.FunctionName || '',
        functionArn: fn.FunctionArn || '',
        runtime: fn.Runtime || '',
        handler: fn.Handler || '',
        memorySize: fn.MemorySize || 0,
        timeout: fn.Timeout || 0,
        lastModified: fn.LastModified || '',
      }));
    } catch {
      return [];
    }
  }

  /**
   * Analyze S3 buckets
   */
  async analyzeS3(): Promise<AnalyzedS3Bucket[]> {
    try {
      const client = new S3Client(this.clientConfig);
      const response = await client.send(new ListBucketsCommand({}));

      const buckets: AnalyzedS3Bucket[] = [];
      for (const bucket of response.Buckets || []) {
        let versioning = false;
        let encryption = false;

        try {
          const versioningResponse = await client.send(
            new GetBucketVersioningCommand({ Bucket: bucket.Name })
          );
          versioning = versioningResponse.Status === 'Enabled';
        } catch {
          // Bucket might be in different region
        }

        try {
          await client.send(new GetBucketEncryptionCommand({ Bucket: bucket.Name }));
          encryption = true;
        } catch {
          // No encryption or different region
        }

        buckets.push({
          name: bucket.Name || '',
          creationDate: bucket.CreationDate?.toISOString() || '',
          region: this.region,
          versioning,
          encryption,
        });
      }
      return buckets;
    } catch {
      return [];
    }
  }

  /**
   * Analyze DynamoDB tables
   */
  async analyzeDynamoDB(): Promise<AnalyzedDynamoDBTable[]> {
    try {
      const client = new DynamoDBClient(this.clientConfig);
      const listResponse = await client.send(new ListTablesCommand({}));

      const tables: AnalyzedDynamoDBTable[] = [];
      for (const tableName of listResponse.TableNames || []) {
        try {
          const describeResponse = await client.send(
            new DescribeTableCommand({ TableName: tableName })
          );
          const table = describeResponse.Table;
          if (table) {
            tables.push({
              tableName: table.TableName || '',
              tableArn: table.TableArn || '',
              status: table.TableStatus || '',
              itemCount: Number(table.ItemCount) || 0,
              tableSizeBytes: Number(table.TableSizeBytes) || 0,
              billingMode: table.BillingModeSummary?.BillingMode || 'PROVISIONED',
            });
          }
        } catch {
          // Skip tables we can't describe
        }
      }
      return tables;
    } catch {
      return [];
    }
  }

  /**
   * Analyze ECS clusters
   */
  async analyzeECS(): Promise<AnalyzedECSCluster[]> {
    try {
      const client = new ECSClient(this.clientConfig);
      const listResponse = await client.send(new ListClustersCommand({}));

      if (!listResponse.clusterArns?.length) {
        return [];
      }

      const describeResponse = await client.send(
        new DescribeClustersCommand({ clusters: listResponse.clusterArns })
      );

      return (describeResponse.clusters || []).map((cluster) => ({
        clusterName: cluster.clusterName || '',
        clusterArn: cluster.clusterArn || '',
        status: cluster.status || '',
        runningTasksCount: cluster.runningTasksCount || 0,
        pendingTasksCount: cluster.pendingTasksCount || 0,
        activeServicesCount: cluster.activeServicesCount || 0,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Analyze EKS clusters
   */
  async analyzeEKS(): Promise<AnalyzedEKSCluster[]> {
    try {
      const client = new EKSClient(this.clientConfig);
      const listResponse = await client.send(new EKSListClustersCommand({}));

      const clusters: AnalyzedEKSCluster[] = [];
      for (const clusterName of listResponse.clusters || []) {
        try {
          const describeResponse = await client.send(
            new DescribeClusterCommand({ name: clusterName })
          );
          const cluster = describeResponse.cluster;
          if (cluster) {
            clusters.push({
              name: cluster.name || '',
              arn: cluster.arn || '',
              version: cluster.version || '',
              status: cluster.status || '',
              endpoint: cluster.endpoint || '',
            });
          }
        } catch {
          // Skip clusters we can't describe
        }
      }
      return clusters;
    } catch {
      return [];
    }
  }

  /**
   * Analyze ECR repositories
   */
  async analyzeECR(): Promise<AnalyzedECRRepository[]> {
    try {
      const client = new ECRClient(this.clientConfig);
      const response = await client.send(new DescribeRepositoriesCommand({}));

      return (response.repositories || []).map((repo) => ({
        repositoryName: repo.repositoryName || '',
        repositoryArn: repo.repositoryArn || '',
        repositoryUri: repo.repositoryUri || '',
        imageCount: 0, // Would need additional API call
      }));
    } catch {
      return [];
    }
  }

  /**
   * Analyze VPCs
   */
  async analyzeVPC(): Promise<AnalyzedVPC[]> {
    try {
      const client = new EC2Client(this.clientConfig);
      const response = await client.send(new DescribeVpcsCommand({}));

      return (response.Vpcs || []).map((vpc) => ({
        vpcId: vpc.VpcId || '',
        cidrBlock: vpc.CidrBlock || '',
        state: vpc.State || '',
        isDefault: vpc.IsDefault || false,
        tags: Object.fromEntries(
          (vpc.Tags || []).map((t) => [t.Key || '', t.Value || ''])
        ),
      }));
    } catch {
      return [];
    }
  }

  /**
   * Analyze API Gateways
   */
  async analyzeAPIGateway(): Promise<AnalyzedAPIGateway[]> {
    try {
      const client = new ApiGatewayV2Client(this.clientConfig);
      const response = await client.send(new GetApisCommand({}));

      return (response.Items || []).map((api) => ({
        apiId: api.ApiId || '',
        name: api.Name || '',
        protocolType: api.ProtocolType || '',
        apiEndpoint: api.ApiEndpoint || '',
      }));
    } catch {
      return [];
    }
  }

  /**
   * Build importable resources list
   */
  private buildImportableResources(resources: {
    ec2: AnalyzedEC2Instance[];
    rds: AnalyzedRDSInstance[];
    lambda: AnalyzedLambdaFunction[];
    s3: AnalyzedS3Bucket[];
    dynamodb: AnalyzedDynamoDBTable[];
    ecs: AnalyzedECSCluster[];
    eks: AnalyzedEKSCluster[];
    ecr: AnalyzedECRRepository[];
    vpc: AnalyzedVPC[];
    apiGateway: AnalyzedAPIGateway[];
  }): ImportableResource[] {
    const importable: ImportableResource[] = [];

    // EC2 instances
    for (const instance of resources.ec2) {
      importable.push({
        type: 'AWS::EC2::Instance',
        id: instance.instanceId,
        name: instance.name || instance.instanceId,
        importCommand: `cdk import ${instance.instanceId}`,
      });
    }

    // RDS instances
    for (const db of resources.rds) {
      importable.push({
        type: 'AWS::RDS::DBInstance',
        id: db.dbInstanceIdentifier,
        name: db.dbInstanceIdentifier,
        importCommand: `cdk import ${db.dbInstanceIdentifier}`,
      });
    }

    // Lambda functions
    for (const fn of resources.lambda) {
      importable.push({
        type: 'AWS::Lambda::Function',
        id: fn.functionName,
        name: fn.functionName,
        arn: fn.functionArn,
        importCommand: `cdk import ${fn.functionName}`,
      });
    }

    // S3 buckets
    for (const bucket of resources.s3) {
      importable.push({
        type: 'AWS::S3::Bucket',
        id: bucket.name,
        name: bucket.name,
        importCommand: `cdk import ${bucket.name}`,
      });
    }

    // DynamoDB tables
    for (const table of resources.dynamodb) {
      importable.push({
        type: 'AWS::DynamoDB::Table',
        id: table.tableName,
        name: table.tableName,
        arn: table.tableArn,
        importCommand: `cdk import ${table.tableName}`,
      });
    }

    // ECS clusters
    for (const cluster of resources.ecs) {
      importable.push({
        type: 'AWS::ECS::Cluster',
        id: cluster.clusterName,
        name: cluster.clusterName,
        arn: cluster.clusterArn,
        importCommand: `cdk import ${cluster.clusterName}`,
      });
    }

    // EKS clusters
    for (const cluster of resources.eks) {
      importable.push({
        type: 'AWS::EKS::Cluster',
        id: cluster.name,
        name: cluster.name,
        arn: cluster.arn,
        importCommand: `cdk import ${cluster.name}`,
      });
    }

    // ECR repositories
    for (const repo of resources.ecr) {
      importable.push({
        type: 'AWS::ECR::Repository',
        id: repo.repositoryName,
        name: repo.repositoryName,
        arn: repo.repositoryArn,
        importCommand: `cdk import ${repo.repositoryName}`,
      });
    }

    // VPCs
    for (const vpc of resources.vpc) {
      if (!vpc.isDefault) {
        importable.push({
          type: 'AWS::EC2::VPC',
          id: vpc.vpcId,
          name: vpc.tags['Name'] || vpc.vpcId,
          importCommand: `cdk import ${vpc.vpcId}`,
        });
      }
    }

    // API Gateways
    for (const api of resources.apiGateway) {
      importable.push({
        type: 'AWS::ApiGatewayV2::Api',
        id: api.apiId,
        name: api.name,
        importCommand: `cdk import ${api.apiId}`,
      });
    }

    return importable;
  }
}
