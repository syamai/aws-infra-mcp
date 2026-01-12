/**
 * AWS Infra MCP - Tool Registry
 *
 * Central registry for all MCP tools and their handlers.
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ToolContext, ToolResponse } from '../types.js';

// Tool handler type
export type ToolHandler = (
  args: Record<string, unknown>,
  context: ToolContext
) => Promise<ToolResponse>;

// Tool registry maps
export const toolRegistry = new Map<string, Tool>();
export const toolHandlers = new Map<string, ToolHandler>();

// Helper to register tools
export function registerTool(tool: Tool, handler: ToolHandler): void {
  toolRegistry.set(tool.name, tool);
  toolHandlers.set(tool.name, handler);
}

// Import and register tools
// Phase 2: AWS Analysis
import { awsInitTool, handleAwsInit } from './aws-init.js';
import { awsAnalyzeTool, handleAwsAnalyze } from './aws-analyze.js';
import { awsStatusTool, handleAwsStatus } from './aws-status.js';

// Phase 3: Resource Configuration
import { awsAddComputeTool, handleAwsAddCompute } from './aws-add-compute.js';
import { awsAddDatabaseTool, handleAwsAddDatabase } from './aws-add-database.js';
import { awsAddStorageTool, handleAwsAddStorage } from './aws-add-storage.js';
import { awsAddNetworkTool, handleAwsAddNetwork } from './aws-add-network.js';

// Phase 4: CDK Generation
import { awsGenerateAllTool, handleAwsGenerateAll } from './aws-generate-all.js';

// Register all tools
registerTool(awsInitTool, handleAwsInit);
registerTool(awsAnalyzeTool, handleAwsAnalyze);
registerTool(awsStatusTool, handleAwsStatus);
registerTool(awsAddComputeTool, handleAwsAddCompute);
registerTool(awsAddDatabaseTool, handleAwsAddDatabase);
registerTool(awsAddStorageTool, handleAwsAddStorage);
registerTool(awsAddNetworkTool, handleAwsAddNetwork);
registerTool(awsGenerateAllTool, handleAwsGenerateAll);
