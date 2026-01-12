/**
 * AWS Infra MCP Server
 *
 * MCP server for generating AWS CDK infrastructure code.
 * Analyzes existing AWS resources and generates type-safe CDK stacks.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs';
import * as path from 'path';
import {
  type AWSInfraConfig,
  type AWSInfraState,
  type ToolContext,
  type ToolResponse,
  CONFIG_DIR,
  CONFIG_FILE,
  STATE_FILE,
} from './types.js';
import { toolRegistry, toolHandlers } from './tools/index.js';

export class AWSInfraMCPServer {
  private server: Server;
  private projectPath: string;

  constructor(projectPath: string = process.cwd()) {
    this.projectPath = path.resolve(projectPath);
    this.server = new Server(
      {
        name: 'aws-infra-mcp',
        version: '0.1.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      const tools: Tool[] = Array.from(toolRegistry.values());
      return { tools };
    });

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      const handler = toolHandlers.get(name);
      if (!handler) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                success: false,
                message: `Unknown tool: ${name}`,
              }),
            },
          ],
        };
      }

      try {
        const context = this.createToolContext();
        const result = await handler(args || {}, context);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                success: false,
                message: `Tool execution failed: ${errorMessage}`,
              }),
            },
          ],
        };
      }
    });
  }

  private createToolContext(): ToolContext {
    const configRoot = path.join(this.projectPath, CONFIG_DIR);
    let config: AWSInfraConfig | null = null;
    let state: AWSInfraState | null = null;

    // Load config if exists
    const configPath = path.join(configRoot, CONFIG_FILE);
    if (fs.existsSync(configPath)) {
      try {
        const content = fs.readFileSync(configPath, 'utf-8');
        config = JSON.parse(content) as AWSInfraConfig;
      } catch {
        // Config file corrupted or invalid
        config = null;
      }
    }

    // Load state if exists
    const statePath = path.join(configRoot, STATE_FILE);
    if (fs.existsSync(statePath)) {
      try {
        const content = fs.readFileSync(statePath, 'utf-8');
        state = JSON.parse(content) as AWSInfraState;
      } catch {
        // State file corrupted or invalid
        state = null;
      }
    }

    return { configRoot, config, state };
  }

  async run(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error(`AWS Infra MCP Server running for: ${this.projectPath}`);
  }
}

// Helper function to create default config
export function createDefaultConfig(
  projectName: string,
  region: string,
  profile?: string
): AWSInfraConfig {
  const now = new Date().toISOString();
  return {
    projectName,
    awsProfile: profile,
    region: region as AWSInfraConfig['region'],
    compute: {},
    database: {},
    storage: {},
    network: {},
    createdAt: now,
    lastModified: now,
  };
}

// Helper function to create default state
export function createDefaultState(): AWSInfraState {
  return {
    initialized: true,
    generatedStacks: [],
    generationHistory: [],
    lastModified: new Date().toISOString(),
  };
}

// Helper function to save config
export function saveConfig(configRoot: string, config: AWSInfraConfig): void {
  const configPath = path.join(configRoot, CONFIG_FILE);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
}

// Helper function to save state
export function saveState(configRoot: string, state: AWSInfraState): void {
  const statePath = path.join(configRoot, STATE_FILE);
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

// Export response helper
export function createToolResponse(
  success: boolean,
  message: string,
  options?: Partial<ToolResponse>
): ToolResponse {
  return {
    success,
    message,
    ...options,
  };
}
